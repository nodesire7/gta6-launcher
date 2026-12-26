//! Only the selected track owns the live settings.ini in a shared save folder.
use super::*;

pub(super) fn store_base(base: &Path, data: &Path) -> Result<PathBuf> {
    let key = data
        .to_string_lossy()
        .trim_end_matches(['/', '\\'])
        .to_uppercase();
    // The containing installation already has a 64-character identifier.
    // Keep the save key compact and give tempfile a verbatim path on Windows
    // so its MoveFileExW replacement also succeeds in long user profiles.
    let digest = format!("{:X}", Sha256::digest(key.as_bytes()));
    let stores = base.join("saves").join(&digest[..24]);
    fs::create_dir_all(stores.join("track-settings"))?;
    Ok(stores.canonicalize()?)
}

pub(super) fn remember(state: &Launcher, current: &Selection) -> Result<()> {
    if current.has_shared_settings() {
        legacy_settings::capture(
            &store_base(&state.base, &current.data)?,
            &current.data,
            &current.id,
        )?;
    }
    Ok(())
}

// The live settings.ini belongs to the currently selected runtime. Keep its
// exact bytes (including F10 edits and comments). New tracks start with their
// own defaults rather than importing an incompatible set of graphics keys.
pub(super) fn switch_settings(base: &Path, data: &Path, old: &str, new: &str) -> Result<()> {
    if old == new || !data.is_dir() {
        return Ok(());
    }
    let stores = store_base(base, data)?;
    legacy_settings::capture(&stores, data, old)?;
    if new != "victory" {
        let path = legacy_settings::store_path(&stores, new);
        if !path.try_exists()? {
            // The previous launcher stored all track files globally. Import
            // only when its per-install profile confirms this save directory.
            let old = base
                .ancestors()
                .nth(3)
                .map(|base| legacy_settings::store_path(base, new));
            let contents = match old {
                Some(file)
                    if file.is_file()
                        && previous_config(base).is_some_and(|p| p.paths.data_dir == data) =>
                {
                    fs::read(file)?
                }
                _ => Vec::new(),
            };
            legacy_settings::atomic_write(&path, &contents)?;
        }
        legacy_settings::activate(&stores, data, new)?;
    }
    Ok(())
}

pub(crate) fn track_settings(
    state: &Launcher,
    track: Option<&str>,
    data: &Path,
    changes: Option<&Values>,
) -> Result<Values> {
    let selected = selected(state)?;
    ensure!(
        selected.id != CONTINUED && track.is_none_or(|id| id == selected.id),
        "线路已切换，请重新加载"
    );
    ensure!(
        selected.data.as_os_str().is_empty() || data == selected.data,
        "存档路径已变更，请重新加载"
    );
    if selected.id == "victory" {
        return Ok(Values::new());
    }
    let data = config::data_dir(data)?;
    if changes.is_some_and(|c| !c.is_empty()) {
        ensure!(!state.runner.busy(), "请先关闭游戏再保存此线路设置");
    }
    let base = store_base(&state.base, &data)?;
    read_or_edit(&base, &data, &selected.id, changes)
}

// Output size is a launch-only parameter on every legacy engine. Storing it
// in settings.ini would make an edit invisible to the game and to F10.
pub(super) fn read_or_edit(
    base: &Path,
    data: &Path,
    track: &str,
    changes: Option<&Values>,
) -> Result<Values> {
    let file = legacy_settings::store_path(base, track).with_extension("resolution");
    let mut changes = changes.cloned().unwrap_or_default();
    let resolution = changes.remove("resolution");
    if let Some(size) = &resolution {
        ensure!(
            legacy_settings::resolution_supported_for(track, size),
            "当前线路不支持此分辨率"
        );
    }
    let mut values = if changes.is_empty() {
        legacy_settings::load_for(track, data)?
    } else {
        legacy_settings::capture(base, data, track)?;
        legacy_settings::save_tracked(base, data, track, &changes)?
    };
    let size = if let Some(size) = resolution {
        legacy_settings::atomic_write(&file, size.as_bytes())?;
        size
    } else {
        legacy_settings::read_optional(&file)?
    };
    if !size.is_empty() && legacy_settings::resolution_supported_for(track, &size) {
        values.insert("resolution".into(), size);
    }
    Ok(values)
}
