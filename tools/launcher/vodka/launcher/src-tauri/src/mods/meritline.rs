//! Manage the selected runtime's local copy. Extra and shared search paths are read-only.
use super::{check_dir, create_dir, extra_dir, metadata, move_file, read_optional};
use crate::{config::Config, gbt};
use anyhow::{Context, Result, bail, ensure};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::Write,
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

const DLL: &str = "Achievements.dll";
const NOTICE: &[u8] = include_bytes!("Meritline-LICENSE.txt");
const LIMIT: u64 = 4 * 1024 * 1024;
// SHA-256 from the GitHub release assets. Never trust a digest returned by a mirror.
const RELEASES: &[(&str, &str)] = &[
    (
        "v1.2.0",
        "7fa89602a9791eb199d73d695c37e94c2b52741172a310eaa9491a5d0a9c8241",
    ),
    (
        "v1.1.0",
        "ef0a9709defbd341646112f527b5cf7514b3d1dba03f80d5b9b1a13309ece90c",
    ),
    (
        "v1.0.0",
        "6135f5a3e44fce31ebf022e92f737e3d9e54f78c1b1d087d91555eb8018f5108",
    ),
];

#[derive(Serialize, Debug, PartialEq)]
pub struct Status {
    folder: PathBuf,
    available: &'static str,
    installed: Option<&'static str>,
    enabled: bool,
    #[serde(skip)]
    file: Option<PathBuf>,
}

fn identify(bytes: &[u8]) -> Result<&'static str> {
    let digest = format!("{:x}", Sha256::digest(bytes));
    RELEASES
        .iter()
        .find(|(_, hash)| digest == *hash)
        .map(|r| r.0)
        .context("无法识别 Achievements.dll 的版本。请先备份并移走同名文件，启动器不会覆盖它。")
}

fn inspect(folder: &Path, others: &[PathBuf]) -> Result<Status> {
    let mut status = Status {
        folder: folder.to_owned(),
        available: RELEASES[0].0,
        installed: None,
        enabled: false,
        file: None,
    };
    let exists = check_dir(folder)?;
    for dir in others {
        if !check_dir(dir)? || (exists && dir.canonicalize()? == folder.canonicalize()?) {
            continue;
        }
        let path = dir.join(DLL);
        ensure!(
            metadata(&path)?.is_none(),
            "其他模组目录已有 Achievements.dll，请先处理重复安装：{}",
            path.display()
        );
    }
    if exists {
        for suffix in ["", ".disabled", ".off"] {
            let path = folder.join(format!("{DLL}{suffix}"));
            if let Some(bytes) = read_optional(&path, LIMIT)? {
                ensure!(
                    status.file.is_none(),
                    "存在多份 Achievements.dll，请先处理同名文件冲突。"
                );
                status.installed = Some(identify(&bytes)?);
                status.enabled = suffix.is_empty();
                status.file = Some(path);
            }
        }
    }
    Ok(status)
}

fn stage(folder: &Path, bytes: &[u8]) -> Result<NamedTempFile> {
    let mut temp = NamedTempFile::new_in(folder)?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    Ok(temp)
}

fn notice(folder: &Path) -> Result<()> {
    let target = folder.join("Meritline-LICENSE.txt");
    if let Some(existing) = read_optional(&target, 64 * 1024)? {
        ensure!(
            existing == NOTICE,
            "已有其他版本的 Meritline-LICENSE.txt，请先备份并移走。"
        );
    } else {
        stage(folder, NOTICE)?.persist_noclobber(target)?;
    }
    Ok(())
}

fn download() -> Result<Vec<u8>> {
    let (version, digest) = RELEASES[0];
    let source = gbt::call(
        "meritline-fetch",
        &format!("{version}/{digest}"),
        Path::new(""),
        "",
    )
    .context("下载成就模组失败，请检查网络或在开始游戏页设置更新代理")?;
    let path = Path::new(source.as_str().context("成就模组下载路径无效")?);
    read_optional(path, LIMIT)?.context("找不到已下载的成就模组")
}

fn change(
    status: &Status,
    action: &str,
    fetch: impl FnOnce() -> Result<Vec<u8>>,
    rescan: impl Fn() -> Result<Status>,
) -> Result<()> {
    let folder = &status.folder;
    let active = folder.join(DLL);
    let current = status.file.as_deref();
    match (action, current) {
        ("install", None) | ("update", Some(_)) if status.installed != Some(status.available) => {
            let bytes = fetch()?;
            ensure!(
                identify(&bytes)? == status.available,
                "下载的成就模组版本不匹配"
            );
            ensure!(rescan()? == *status, "下载期间模组状态已变化，请刷新后重试");
            create_dir(folder)?;
            notice(folder)?;
            let staged = stage(folder, &bytes)?;
            if let Some(old) = current {
                // Preserve the parked suffix when upgrading a disabled version.
                ensure!(rescan()? == *status, "原文件已变化，请刷新后重试");
                staged
                    .persist(old)
                    .context("更新成就模组失败，请先关闭游戏")?;
            } else {
                staged
                    .persist_noclobber(&active)
                    .context("安装失败，请检查同名文件")?;
            }
        }
        ("disable", Some(file)) if status.enabled => {
            move_file(file, &folder.join("Achievements.dll.disabled"))?
        }
        ("enable", Some(file)) if !status.enabled => move_file(file, &active)?,
        ("remove", Some(file)) if status.installed == Some(status.available) => {
            // Keep local achievements, preferences and themes, including across reinstalls.
            fs::remove_file(file).context("移除成就模组失败，请先关闭游戏")?;
            let license = folder.join("Meritline-LICENSE.txt");
            if read_optional(&license, 64 * 1024).ok().flatten().as_deref() == Some(NOTICE) {
                let _ = fs::remove_file(license);
            }
        }
        _ => bail!("成就模组状态已改变，请刷新后重试"),
    }
    Ok(())
}

fn scan_track(config: &Config, track: &str, root: &Path, writing: bool) -> Result<Status> {
    ensure!(crate::gbt_track(track), "未知线路");
    // Resolve via the same helper as Play. Never use the WebView path as an unchecked destination.
    if writing {
        let selected = gbt::call("meritline-target", track, &config.paths.game_dir, "")?;
        ensure!(
            selected.as_str().is_some_and(|s| Path::new(s) == root),
            "线路已变化，请重新选择线路"
        );
    }
    let mut others = Vec::new();
    let exe = if track == "vodka" {
        others.extend(extra_dir(config)?);
        root.join("vodka.exe")
    } else {
        others.push(root.join("bin/mods"));
        if let Some(home) = env::var_os("LOCALAPPDATA") {
            others.push(PathBuf::from(home).join("larp/mods"));
        }
        root.join("bin/larp.exe")
    };
    ensure!(
        check_dir(exe.parent().unwrap())? && metadata(&exe)?.is_some_and(|m| m.is_file()),
        "找不到所选线路的运行程序"
    );
    let folder = root.join("mods");
    inspect(&folder, &others).with_context(|| format!("请检查成就模组目录 {}", folder.display()))
}

pub fn run(config: &Config, track: &str, root: &Path, action: &str) -> Result<Status> {
    let scan = || scan_track(config, track, root, action != "status");
    let status = scan()?;
    if action == "status" {
        return Ok(status);
    }
    change(&status, action, download, scan)?;
    scan_track(config, track, root, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_unknown_local_shared_and_parked_files() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let dir = tmp.path().join("mods");
        let other = tmp.path().join("shared");
        create_dir(&other)?;
        fs::write(other.join(DLL), b"external")?;
        assert!(inspect(&dir, &[other]).is_err());
        create_dir(&dir)?;
        for ext in ["", ".disabled", ".off"] {
            let file = dir.join(format!("{DLL}{ext}"));
            fs::write(&file, b"custom")?;
            assert!(inspect(&dir, &[]).is_err());
            assert_eq!(fs::read(&file)?, b"custom");
            fs::remove_file(file)?;
        }
        Ok(())
    }

    #[test]
    fn failed_download_never_deploys_a_plugin_or_changes_existing_mods() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let scan = || inspect(tmp.path(), &[]);
        fs::write(tmp.path().join("Example.asi"), b"other")?;
        assert!(change(&scan()?, "install", || Ok(b"broken".to_vec()), scan).is_err());
        assert!(change(&scan()?, "remove", || unreachable!(), scan).is_err());
        assert_eq!(fs::read_dir(tmp.path())?.count(), 1);
        assert_eq!(fs::read(tmp.path().join("Example.asi"))?, b"other");
        Ok(())
    }
}
