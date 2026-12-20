use anyhow::{Context, Result, ensure};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fs, io::Write, path::{Path, PathBuf}};
use tempfile::NamedTempFile;

const HELPER: &[u8] = include_bytes!("../../../../obj/GbtTools.exe");

fn helper() -> Result<PathBuf> {
    let dir = PathBuf::from(std::env::var_os("LOCALAPPDATA").context("LOCALAPPDATA")?).join("GBTGame/Launcher");
    fs::create_dir_all(&dir)?;
    let hash = Sha256::digest(HELPER);
    let path = dir.join(format!("tools-{hash:x}.exe"));
    if fs::read(&path).is_ok_and(|bytes| Sha256::digest(bytes) == hash) { return Ok(path); }
    let mut staged = NamedTempFile::new_in(&dir)?;
    staged.write_all(HELPER)?;
    if let Err(err) = staged.persist(&path) {
        ensure!(fs::read(&path).is_ok_and(|bytes| Sha256::digest(bytes)==hash), "安装工具失败: {err}");
    }
    Ok(path)
}

pub fn call(action: &str, arg: &str, game: &Path, model: &str) -> Result<Value> {
    let exe = std::env::current_exe()?;
    let out = crate::process::command(helper()?).arg("--gbt").arg(exe)
        .arg(action).arg(arg).arg(game).arg(model).output()?;
    ensure!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    Ok(serde_json::from_slice(&out.stdout)?)
}

pub fn call_ui(app: &tauri::AppHandle, action: &str, arg: &str, game: &Path) -> Result<Value> {
    use std::{io::{BufRead, BufReader}, process::Stdio};
    use tauri::Emitter;
    let mut child = crate::process::command(helper()?).arg("--gbt").arg(std::env::current_exe()?)
        .arg(action).arg(arg).arg(game).arg("").env("GBT_UI_PROGRESS", "1")
        .stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
    let err = child.stderr.take().context("工具通信失败")?;
    let app = app.clone();
    let reader = std::thread::spawn(move || {
        let mut errors = Vec::new();
        for line in BufReader::new(err).lines().map_while(|result| result.ok()) {
            if let Some(msg) = line.strip_prefix("GBT ").and_then(|s| serde_json::from_str::<String>(s).ok()) {
                let _ = app.emit("track-progress", msg);
            } else { errors.push(line); }
        }
        errors.join("\n")
    });
    let output = child.wait_with_output()?;
    let error = reader.join().unwrap_or_default();
    ensure!(output.status.success(), "{error}");
    Ok(serde_json::from_slice(&output.stdout)?)
}

#[derive(Deserialize)]
pub struct Prepared {
    pub exe: PathBuf, pub root: PathBuf, pub data: PathBuf, pub game: PathBuf,
    pub args: Vec<String>, pub env: BTreeMap<String,String>,
}

/// One keybindings file for every track that uses bindings.ini: if the shared file
/// does not exist yet, create it with the VODKA/larp defaults so the launcher's
/// keybind editor and the engine agree from the first start.
fn ensure_shared_bindings(track: &str, config: &crate::Config) {
    if !matches!(track, "vodka" | "vodka-rdna" | "morebetter" | "victory" | "amd") {
        return;
    }
    let path = if !config.paths.bindings.as_os_str().is_empty() {
        config.paths.bindings.clone()
    } else if !config.paths.game_dir.as_os_str().is_empty() {
        config.paths.game_dir.join("bindings.ini")
    } else {
        return;
    };
    if path.is_file() {
        return;
    }
    if let Some(parent) = path.parent() {
        if fs::create_dir_all(parent).is_err() {
            return;
        }
    }
    let _ = crate::bindings::save(&path, crate::bindings::Bindings::default());
}

pub fn prepare(track: &str, config: &crate::Config, kind: crate::process::Kind) -> Result<Prepared> {
    ensure!(matches!(track, "vodka"|"vodka-rdna"|"nvidia"|"amd"|"lowvram"|"morebetter"|"victory"), "未知线路");
    if kind == crate::process::Kind::Play {
        ensure_shared_bindings(track, config);
    }
    let action = match kind {
        crate::process::Kind::Play => "prepare",
        crate::process::Kind::Shaders => "shader-target",
        crate::process::Kind::Profile => anyhow::bail!("显卡配置无需线路启动计划"),
    };
    Ok(serde_json::from_value(call(action,track,&config.paths.game_dir,&config.launch.console)?)?)
}

pub fn swap(target: &str, pid: &str) -> Result<()> {
    let exe = std::env::current_exe()?;
    let ok = crate::process::command(helper()?).arg("--gbt").arg(exe).arg("self-swap").arg(target).arg(pid).status()?;
    ensure!(ok.success(), "更新失败");
    Ok(())
}


pub fn legacy(args: &[String]) -> Result<i32> {
    let exe = std::env::current_exe()?;
    let status = crate::process::command(helper()?).args(args)
        .env("GBT_LAUNCHER_BASE", exe.parent().context("启动器目录缺失")?).status()?;
    Ok(status.code().unwrap_or(1))
}
