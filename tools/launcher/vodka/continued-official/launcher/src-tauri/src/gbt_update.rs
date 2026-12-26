//! Chinese launcher self-update. Continued's updater owns only its engine directory.
use super::{Launcher, Reply, freeze_for_update, gbt_bridge, platform, reply};
use anyhow::{Context, ensure};
use serde_json::Value;
use std::path::Path;
use tauri::{AppHandle, State, async_runtime};

#[tauri::command]
pub async fn gbt_check_update() -> Reply<Value> {
    platform::authorize_update()?;
    async_runtime::spawn_blocking(|| reply(gbt_bridge::call("self-info", "", Path::new(""), "")))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn gbt_install_update(
    app: AppHandle,
    state: State<'_, Launcher>,
    tag: String,
) -> Reply<()> {
    platform::authorize_update()?;
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        reply(freeze_for_update(&state, || {
            ensure!(!tag.is_empty(), "请重新检查启动器版本");
            let current = std::env::current_exe()?;
            let dir = current.parent().context("无法定位启动器目录")?;
            let staged = gbt_bridge::call("self-prepare", &tag, Path::new(""), "")?;
            let path = Path::new(staged.as_str().context("发行文件缺失")?);
            ensure!(
                path.parent() == Some(dir)
                    && path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| n.starts_with(".gbt-launcher-") && n.ends_with(".exe")),
                "更新文件路径不正确"
            );
            platform::command(path)
                .current_dir(dir)
                .arg("--apply-launcher-update")
                .arg(&current)
                .arg(std::process::id().to_string())
                .spawn()?;
            app.exit(0);
            Ok(())
        }))
    })
    .await
    .map_err(|err| err.to_string())?
}

pub fn handle_cli() -> bool {
    let args: Vec<_> = std::env::args().collect();
    if args.len() == 4 && args[1] == "--apply-launcher-update" {
        std::process::exit(if gbt_bridge::swap(&args[2], &args[3]).is_ok() {
            0
        } else {
            1
        });
    }
    if args.get(1).is_some_and(|arg| {
        matches!(
            arg.as_str(),
            "--selftest"
                | "--read-version"
                | "--diag"
                | "--metrics"
                | "--dry-run"
                | "--task"
                | "--check-update"
                | "--update-now"
        )
    }) {
        std::process::exit(gbt_bridge::legacy(&args[1..]).unwrap_or(1));
    }
    false
}
