//! Adapter to the existing installer. No commands or executables supplied by
//! the webview are passed through to the OS.
use crate::{Config, Launcher, Reply, config, pcsetup, process::Kind, reply, settings::Values};
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Emitter, State, async_runtime};
use tempfile::NamedTempFile;

const HELPER: &[u8] = include_bytes!("../../../../../obj/GbtTools.exe");

// Keep the verified file open without write/delete sharing while the launcher
// runs. Polling track state must not read and hash the bundled runtime every time.
pub(crate) fn helper() -> Result<PathBuf> {
    static VERIFIED: std::sync::Mutex<Option<(PathBuf, fs::File)>> = std::sync::Mutex::new(None);
    let mut cached = VERIFIED.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((path, _)) = &*cached {
        return Ok(path.clone());
    }
    let dir = PathBuf::from(std::env::var_os("LOCALAPPDATA").context("LOCALAPPDATA")?)
        .join("GBTGame/Launcher");
    fs::create_dir_all(&dir)?;
    let hash = Sha256::digest(HELPER);
    let path = dir.join(format!("tools-{hash:x}.exe"));
    let verify = || -> Result<fs::File> {
        let mut options = fs::OpenOptions::new();
        options.read(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            options.share_mode(1); // FILE_SHARE_READ
        }
        let mut file = options.open(&path)?;
        let mut actual = Sha256::new();
        std::io::copy(&mut file, &mut actual)?;
        ensure!(actual.finalize() == hash, "启动器内置工具校验失败");
        Ok(file)
    };
    let file = match verify() {
        Ok(file) => file,
        Err(_) => {
            let mut staged = NamedTempFile::new_in(&dir)?;
            staged.write_all(HELPER)?;
            let result = staged.persist(&path);
            let error = result.err();
            verify().with_context(|| format!("安装工具失败 {error:?}"))?
        }
    };
    *cached = Some((path.clone(), file));
    Ok(path)
}

pub fn call(action: &str, arg: &str, game: &Path, model: &str) -> Result<Value> {
    let exe = std::env::current_exe()?;
    let out = crate::platform::command(helper()?)
        .arg("--gbt")
        .arg(exe)
        .arg(action)
        .arg(arg)
        .arg(game)
        .arg(model)
        .output()?;
    ensure!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    Ok(serde_json::from_slice(&out.stdout)?)
}

pub fn call_ui(app: &tauri::AppHandle, action: &str, arg: &str, game: &Path) -> Result<Value> {
    use std::{
        io::{BufRead, BufReader},
        process::Stdio,
    };
    let mut child = crate::platform::command(helper()?)
        .arg("--gbt")
        .arg(std::env::current_exe()?)
        .arg(action)
        .arg(arg)
        .arg(game)
        .arg("")
        .env("GBT_UI_PROGRESS", "1")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let err = child.stderr.take().context("工具通信失败")?;
    let app = app.clone();
    let event = if action == "zh-prefetch" { "tracks://zh-progress" } else { "track-progress" };
    let reader = std::thread::spawn(move || {
        let mut errors = Vec::new();
        for line in BufReader::new(err).lines().map_while(|result| result.ok()) {
            if let Some(msg) = line
                .strip_prefix("GBT ")
                .and_then(|s| serde_json::from_str::<String>(s).ok())
            {
                let _ = app.emit(event, msg);
            } else {
                errors.push(line);
            }
        }
        errors.join("\n")
    });
    let output = child.wait_with_output()?;
    let error = reader.join().unwrap_or_default();
    ensure!(output.status.success(), "{error}");
    Ok(serde_json::from_slice(&output.stdout)?)
}

pub fn swap(target: &str, pid: &str) -> Result<()> {
    let exe = std::env::current_exe()?;
    let ok = crate::platform::command(helper()?)
        .arg("--gbt")
        .arg(exe)
        .arg("self-swap")
        .arg(target)
        .arg(pid)
        .status()?;
    ensure!(ok.success(), "更新失败");
    Ok(())
}

pub fn legacy(args: &[String]) -> Result<i32> {
    let exe = std::env::current_exe()?;
    let status = crate::platform::command(helper()?)
        .args(args)
        .env("GBT_LAUNCHER_BASE", exe.parent().context("启动器目录缺失")?)
        .status()?;
    Ok(status.code().unwrap_or(1))
}

// Keep the fork-specific settings catalogues in one place. The official
// Continued catalogue and its parser remain authoritative on that track.
#[allow(dead_code, unused_imports)]
#[path = "../../../../launcher/src-tauri/src/settings.rs"]
mod legacy_settings;

pub(crate) mod launch;
#[cfg(test)]
mod tests;
mod track_store;
pub(crate) use launch::{prepare, runtime_root};
pub(crate) use track_store::track_settings;
use track_store::{remember, switch_settings};

const CONTINUED: &str = "vodka-continued";

#[derive(Clone, Debug)]
pub(crate) struct Selection {
    id: String,
    root: PathBuf,
    game: PathBuf,
    data: PathBuf,
    installed: bool,
}

fn path_field(state: &Value, key: &str) -> PathBuf {
    state[key]
        .as_str()
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_default()
}

impl Selection {
    fn read(state: &Value) -> Result<Self> {
        let id = state["track"].as_str().context("未选择线路")?;
        let row = state["tracks"]
            .as_array()
            .and_then(|tracks| tracks.iter().find(|t| t["id"] == id))
            .context("线路配置无效")?;
        Ok(Self {
            id: id.into(),
            root: path_field(row, "root"),
            game: path_field(state, "game"),
            data: path_field(state, "save"),
            installed: row["installed"] == true,
        })
    }

    fn core(&self) -> PathBuf {
        if self.root.as_os_str().is_empty() {
            return PathBuf::new();
        }
        self.root.join(match self.id.as_str() {
            CONTINUED => "vodka-continued.exe",
            "vodka" | "vodka-rdna" => "vodka.exe",
            "victory" => "victory-amd.exe",
            _ => "bin/larp.exe",
        })
    }

    fn apply(&self, config: &mut Config) {
        if self.game.is_absolute() {
            config.paths.game_dir = self.game.clone();
        }
        if self.data.is_absolute() {
            config.paths.data_dir = self.data.clone();
        }
        config.paths.larp_exe = self.core();
        if self.id != CONTINUED {
            config.paths.cache_dir = self.root.join("cache");
            config.paths.shader_replace.clear();
            config.paths.mods_dir.clear();
        }
    }

    fn has_shared_settings(&self) -> bool {
        self.id != "victory" && self.data.is_dir()
    }
}

// An install has its own UI and profile settings. Never rewrite a v2.34
// configuration, or reuse the track paths from an unrelated game directory.
pub(crate) fn config_dir(base: &Path, install: &Path) -> PathBuf {
    let key = install
        .to_string_lossy()
        .trim_end_matches(['/', '\\'])
        .to_uppercase();
    base.join("installs")
        .join(format!("{:X}", Sha256::digest(key.as_bytes())))
        .join("continued")
}

fn previous_config(base: &Path) -> Option<Config> {
    let previous = base.parent()?;
    if previous.parent()?.file_name()? != "installs" {
        return None;
    }
    Config::read_saved(previous).ok().flatten()
}

fn carry_preferences(base: &Path, config: &mut Config) {
    let Some(prior) = previous_config(base) else {
        return;
    };
    let mut next = config.clone();
    next.theme = prior.theme;
    if config::SUPPORTED_LANGUAGES.contains(&prior.language.as_str()) {
        next.language = prior.language;
    }
    if prior.paths.bindings.is_absolute() && prior.paths.bindings.is_file() {
        next.paths.bindings = prior.paths.bindings;
    }
    if next.validate().is_ok() {
        *config = next;
    }
}

fn selected(state: &Launcher) -> Result<Selection> {
    state
        .track
        .lock()
        .unwrap()
        .clone()
        .context("线路尚未加载，请重新打开启动器")
}

pub(crate) fn continued(state: &Launcher) -> bool {
    state
        .track
        .lock()
        .unwrap()
        .as_ref()
        .is_none_or(|s| s.id == CONTINUED)
}

pub(crate) fn continued_core(state: &Launcher) -> Option<PathBuf> {
    selected(state).ok().filter(|s| s.id == CONTINUED && s.installed).map(|s| s.core())
}

#[cfg(windows)]
pub(crate) fn native_cli_core() -> std::io::Result<PathBuf> {
    let snapshot = call("state", "", Path::new(""), "").map_err(std::io::Error::other)?;
    let selected = Selection::read(&snapshot).map_err(std::io::Error::other)?;
    if selected.id != CONTINUED || !selected.installed || !selected.core().is_file() {
        return Err(std::io::Error::new(std::io::ErrorKind::NotFound, "请先安装并选择 Vodka Continued"));
    }
    Ok(selected.core())
}

pub(crate) fn configured(state: &Launcher) -> bool {
    selected(state).is_ok_and(|s| {
        s.game.join(config::GAME_EXE).is_file() && (s.id == "victory" || s.data.is_dir())
    })
}

pub(crate) fn require_continued(state: &Launcher) -> Reply<()> {
    if continued(state) {
        Ok(())
    } else {
        Err("此操作只适用于 Vodka Continued 线路".into())
    }
}

fn refresh(state: &Launcher, snapshot: &Value) -> Result<Selection> {
    let next = Selection::read(snapshot)?;
    let mut active = state.track.lock().unwrap();
    if active
        .as_ref()
        .is_none_or(|s| s.id != next.id || s.data != next.data)
        && !state.runner.busy()
        && next.has_shared_settings()
    {
        // Opening the launcher must not overwrite the player's settings.ini.
        // Archive the latest F10 edits before switching or launching instead.
        remember(state, &next)?;
    }
    *active = Some(next.clone());
    Ok(next)
}

pub(crate) fn bootstrap(state: &Launcher, config: &mut Config, fresh: bool) -> Result<Value> {
    if cfg!(test) {
        return Ok(Value::Null);
    }
    let snapshot = call("state", "", Path::new(""), "")?;
    let selected = refresh(state, &snapshot)?;
    if fresh {
        config.language = "zh-CN".into();
        if let Some(console @ ("series-x" | "series-s")) = snapshot["console"].as_str() {
            config.launch.console = console.into();
        }
        if selected.game.is_absolute() {
            let keys = selected.game.join("bindings.ini");
            if keys.is_file() {
                config.paths.bindings = keys;
            }
        }
        carry_preferences(&state.base, config);
    }
    selected.apply(config);
    Ok(snapshot)
}

pub(crate) fn save_config(state: &Launcher, mut config: Config) -> Result<()> {
    config.validate()?;
    let mut current = selected(state)?;
    let paths = &config.paths;
    let new_game = paths.game_dir != current.game && paths.game_dir.is_absolute();
    let new_data = paths.data_dir != current.data && paths.data_dir.is_absolute();
    let new_core =
        current.id == CONTINUED && paths.larp_exe != current.core() && paths.larp_exe.is_file();
    if new_game || new_data || new_core {
        ensure!(!state.runner.busy(), "请先关闭游戏再修改路径");
        if new_game {
            config::validate_path("gameDir", &paths.game_dir)?;
            call(
                "set-game",
                &paths.game_dir.to_string_lossy(),
                &paths.game_dir,
                "",
            )?;
            current.game = paths.game_dir.clone();
        }
        if new_data {
            remember(state, &current)?;
            let normalized = call(
                "set-save",
                &paths.data_dir.to_string_lossy(),
                &paths.game_dir,
                "",
            )?;
            current.data = PathBuf::from(normalized.as_str().context("无效的存档目录")?);
        }
        if new_core {
            let folder = paths.larp_exe.parent().context("无效的线路目录")?;
            ensure!(
                paths
                    .larp_exe
                    .file_name()
                    .is_some_and(|n| n.eq_ignore_ascii_case("vodka-continued.exe")),
                "请选择 Vodka Continued 目录的 vodka-continued.exe"
            );
            let q = serde_json::json!({"op":"relocate", "track":CONTINUED, "value":folder});
            call("workspace", &q.to_string(), &paths.game_dir, "")?;
            current.root = folder.to_owned();
            current.installed = true;
        }
        *state.track.lock().unwrap() = Some(current.clone());
    }
    if current.id != CONTINUED {
        // The official config retains the user's custom cache, shaders and
        // mod folders while the other runtimes use their own directories.
        let original =
            Config::read_saved(&state.base)?.unwrap_or_else(|| Config::initial(&state.base));
        config.paths.larp_exe = original.paths.larp_exe;
        config.paths.cache_dir = original.paths.cache_dir;
        config.paths.shader_replace = original.paths.shader_replace;
        config.paths.mods_dir = original.paths.mods_dir;
    }
    config.paths.data_dir = current.data;
    config.save(&state.base)
}

pub(crate) fn version(snapshot: &Value) -> String {
    snapshot["tracks"]
        .as_array()
        .and_then(|rows| rows.iter().find(|r| r["id"] == CONTINUED))
        .and_then(|r| r["version"].as_str())
        .filter(|v| !v.trim().is_empty())
        .unwrap_or(crate::updater::CURRENT_VERSION)
        .trim_start_matches('v')
        .to_owned()
}

fn allowed(action: &str) -> bool {
    matches!(
        action,
        "state"
            | "select"
            | "install"
            | "sources"
            | "check-save"
            | "set-save"
            | "set-game"
            | "set-core"
            | "workspace"
            | "trainer-status"
            | "vodka-zh-status"
            | "vodka-continued-zh-status"
            | "vodka-latest"
    )
}

fn mutate(
    app: &AppHandle,
    state: &Launcher,
    action: &str,
    arg: &str,
    game: &Path,
) -> Result<Value> {
    ensure!(allowed(action), "未知操作");
    let workspace = if action == "workspace" {
        serde_json::from_str::<Value>(arg)?
    } else {
        Value::Null
    };
    let op = workspace["op"].as_str().unwrap_or_default();
    #[cfg(windows)]
    if action == "vodka-continued-zh-status" {
        let current = selected(state)?;
        let legacy = call(action, arg, game, "")?;
        if current.id == CONTINUED && current.root.join("native").is_dir() {
            let legacy_ready = legacy["ready"] == true;
            let native_ready = crate::process::native_zh::ready(&current.root);
            let message = match (native_ready, legacy_ready) {
                (true, true) => "Native 和 Legacy 游戏内中文均已就绪，新词条保留英文。",
                (true, false) => "Native 中文已就绪，Legacy 中文或共享词库待修复。",
                (false, true) => "Legacy 中文已就绪，Native 中文待修复。",
                _ => "Native 和 Legacy 中文待修复。",
            };
            return Ok(serde_json::json!({
                "ready": native_ready && legacy_ready, "message": message,
                "nativeReady": native_ready, "legacyReady": legacy_ready
            }));
        }
        return Ok(legacy);
    }
    ensure!(
        !op.starts_with("network-") && !matches!(op, "proxy" | "proxy-save"),
        "请使用统一网络设置"
    );
    if matches!(
        action,
        "state"
            | "sources"
            | "check-save"
            | "vodka-zh-status"
            | "vodka-continued-zh-status"
            | "vodka-latest"
    ) || matches!(
        op,
        "offer" | "vodka-history" | "unified-input" | "unified-input-status" | "pad-list"
    ) {
        return call(action, arg, game, "");
    }
    let _operation = state
        .operations
        .try_lock()
        .map_err(|_| anyhow::anyhow!("请等待当前操作完成"))?;
    ensure!(!state.runner.busy(), "请先关闭游戏");
    if action != "trainer-status" {
        crate::cancel_and_wait_automatic_runtimes(state, std::time::Duration::from_secs(5))
            .map_err(anyhow::Error::msg)?;
    }
    let changed = matches!(
        action,
        "select" | "install" | "set-save" | "set-game" | "set-core"
    ) || matches!(
        op,
        "relocate"
            | "reset-paths"
            | "install-vodka"
            | "install-vodka-original"
            | "vodka-rollback"
            | "vodka-rollback-original"
    );
    // Do not block synchronous config edits on a network download.
    let mut settings = if changed && !matches!(action, "install") && !op.starts_with("install-") {
        Some(crate::settings_write(&state.settings_io).map_err(anyhow::Error::msg)?)
    } else {
        None
    };
    if action == "select" {
        let current = selected(state)?;
        let mut next = call("state", "", game, "")?;
        next["track"] = arg.into();
        Selection::read(&next)?;
        switch_settings(&state.base, &current.data, &current.id, arg)?;
        if let Err(err) = call("select", arg, game, "") {
            switch_settings(&state.base, &current.data, arg, &current.id)?;
            return Err(err);
        }
        refresh(state, &next)?;
        app.emit("tracks://changed", &next)?;
        return Ok(arg.into());
    }
    if action == "set-save" {
        remember(state, &selected(state)?)?;
    }
    let result = call_ui(app, action, arg, game)?;
    if changed {
        if settings.is_none() {
            settings = Some(crate::settings_write(&state.settings_io).map_err(anyhow::Error::msg)?);
        }
        let snapshot = call("state", "", game, "")?;
        refresh(state, &snapshot)?;
        drop(settings);
        app.emit("tracks://changed", &snapshot)?;
    }
    Ok(result)
}

#[tauri::command]
pub(crate) async fn gbt_action(
    app: AppHandle,
    state: State<'_, Launcher>,
    action: String,
    arg: String,
    game: PathBuf,
) -> Reply<Value> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || reply(mutate(&app, &state, &action, &arg, &game)))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) async fn gbt_track_settings(
    state: State<'_, Launcher>,
    track: String,
    data_dir: PathBuf,
    changes: Option<Values>,
) -> Reply<Value> {
    crate::launcher_io(&state, move |state| {
        let _lock = crate::settings_write(&state.settings_io)?;
        let values = reply(track_settings(
            state,
            Some(&track),
            &data_dir,
            changes.as_ref(),
        ))?;
        let definitions = if track == "victory" {
            vec![]
        } else {
            legacy_settings::definitions_for(&track)
        };
        Ok(serde_json::json!({"definitions":definitions,"values":values}))
    }).await
}

pub(crate) fn checks(state: &Launcher, config: &Config) -> Vec<pcsetup::Check> {
    use pcsetup::{Check, Status};
    let ok = |valid| if valid { Status::Ok } else { Status::Bad };
    let current = selected(state).ok();
    let available = current
        .as_ref()
        .is_some_and(|s| s.installed && s.core().is_file());
    let data = if current.is_some_and(|s| s.id == "victory") {
        Check::new(
            "data-folder",
            "存档目录",
            Status::Info,
            "VIctory 由官方脚本管理存档",
        )
    } else {
        Check::new(
            "data-folder",
            "共用存档",
            ok(config.paths.data_dir.is_dir()),
            config.paths.data_dir.display().to_string(),
        )
    };
    vec![
        Check::new(
            "track",
            "线路运行时",
            ok(available),
            if available {
                config.paths.larp_exe.display().to_string()
            } else {
                "请在「线路」安装当前运行时".into()
            },
        ),
        Check::new(
            "gamefiles",
            "游戏目录",
            ok(config::validate_path("gameDir", &config.paths.game_dir).is_ok()),
            config.paths.game_dir.display().to_string(),
        ),
        data,
    ]
}
