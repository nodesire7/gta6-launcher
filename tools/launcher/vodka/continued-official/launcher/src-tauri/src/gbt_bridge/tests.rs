use super::launch::Prepared;
use super::*;
use serde_json::json;
use std::ffi::OsStr;

fn snapshot(dir: &Path, id: &str) -> Value {
    json!({
        "track": id,
        "game": dir.join("game"),
        "save": dir.join("data"),
        "tracks": [
            {"id":CONTINUED,"installed":true,"root":dir.join("continued"),"version":"v1.1.1"},
            {"id":"vodka","installed":true,"root":dir.join("vanilla"),"version":"v0.9.1"},
            {"id":"amd","installed":true,"root":dir.join("amd")},
            {"id":"victory","installed":true,"root":dir.join("victory")}
        ]
    })
}

#[test]
fn selection_pins_paths_without_exposing_privileged_helper_calls() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path();
    let snap = snapshot(dir, "amd");
    let current = Selection::read(&snap).unwrap();
    let mut config = Config::default();
    config.paths.mods_dir = dir.join("continued/mods");
    config.paths.shader_replace = dir.join("continued/shaders");
    current.apply(&mut config);
    assert_eq!(config.paths.larp_exe, dir.join("amd/bin/larp.exe"));
    assert_eq!(config.paths.data_dir, dir.join("data"));
    assert_eq!(config.paths.cache_dir, dir.join("amd/cache"));
    assert!(config.paths.mods_dir.as_os_str().is_empty());
    assert!(config.paths.shader_replace.as_os_str().is_empty());
    assert_eq!(version(&snap), "1.1.1");
    assert!(Selection::read(&snapshot(dir, "../other")).is_err());
    for name in [
        "prepare",
        "self-swap",
        "network-resolve",
        "network-save",
        "network-get",
        "network-test",
    ] {
        assert!(!allowed(name));
    }
    assert!(allowed("workspace"));
}

#[test]
fn switching_round_trip_keeps_live_f10_edits_and_isolates_folders() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let base = config_dir(tmp.path(), &tmp.path().join("install"));
    let data = tmp.path().join("data");
    let live = legacy_settings::path(&data);
    let original = b"; Continued\r\nframe_rate = 30\r\n";
    legacy_settings::atomic_write(&live, original)?;
    switch_settings(&base, &data, CONTINUED, "amd")?;
    assert!(fs::read(&live)?.is_empty());
    fs::write(&live, b"; AMD F10\nframe_rate = 60\n")?;
    switch_settings(&base, &data, "amd", "victory")?;
    switch_settings(&base, &data, "victory", CONTINUED)?;
    assert_eq!(fs::read(&live)?, original);
    switch_settings(&base, &data, CONTINUED, "amd")?;
    assert_eq!(fs::read_to_string(&live)?, "; AMD F10\nframe_rate = 60\n");
    let other = tmp.path().join("other");
    legacy_settings::atomic_write(&legacy_settings::path(&other), b"; a different save")?;
    switch_settings(&base, &other, CONTINUED, "amd")?;
    assert!(fs::read(legacy_settings::path(&other))?.is_empty());
    Ok(())
}

#[test]
fn migration_is_read_only_and_requires_matching_save_folder() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let base = config_dir(tmp.path(), &tmp.path().join("install"));
    let previous = base.parent().unwrap();
    let data = tmp.path().join("data");
    fs::create_dir_all(&data)?;
    let mut old = Config::default();
    old.theme.preset = "chalk".into();
    old.paths.data_dir = data.clone();
    old.save(previous)?;
    let file = previous.join("launcher-config.json");
    let original = fs::read(&file)?;
    let old_settings = legacy_settings::store_path(tmp.path(), "amd");
    legacy_settings::atomic_write(&old_settings, b"frame_rate = 60\n")?;
    let mut config = Config::default();
    carry_preferences(&base, &mut config);
    assert_eq!(config.theme.preset, "chalk");
    switch_settings(&base, &data, CONTINUED, "amd")?;
    assert_eq!(
        fs::read(legacy_settings::path(&data))?,
        fs::read(&old_settings)?
    );
    let alternate = tmp.path().join("alternate");
    fs::create_dir_all(&alternate)?;
    switch_settings(&base, &alternate, CONTINUED, "amd")?;
    assert!(fs::read(legacy_settings::path(&alternate))?.is_empty());
    assert_eq!(fs::read(&file)?, original);
    Ok(())
}

#[test]
fn external_launch_uses_only_the_selected_tracks_resolution() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let state = Launcher::new(tmp.path().join("base"));
    let selected = refresh(&state, &snapshot(tmp.path(), "amd"))?;
    fs::create_dir_all(&selected.data)?;
    let change = |size: &str| Values::from([("resolution".into(), size.into())]);
    assert!(
        track_settings(
            &state,
            Some("vodka"),
            &selected.data,
            Some(&change("1920x1080"))
        )
        .is_err()
    );
    assert!(
        track_settings(
            &state,
            Some("amd"),
            &selected.data,
            Some(&change("5120x2160"))
        )
        .is_err()
    );
    let values = track_settings(
        &state,
        Some("amd"),
        &selected.data,
        Some(&change("1920x1080")),
    )?;
    assert_eq!(values["resolution"], "1920x1080");
    let plan = Prepared {
        exe: selected.core(),
        root: selected.root,
        game: selected.game,
        data: selected.data,
        args: vec!["run".into()],
        env: Default::default(),
    };
    let (cmd, _) = plan.external_command(&state, &Values::new())?;
    assert!(
        cmd.get_envs()
            .any(|(k, v)| k == "LARP_RESOLUTION" && v == Some(OsStr::new("1920x1080")))
    );
    assert!(!legacy_settings::path(&plan.data).exists());
    Ok(())
}

#[test]
fn translated_launch_preserves_official_data_cache_and_mod_overrides() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    let overlay = root.join("overlay.txt");
    fs::write(&overlay, b"translation")?;
    let mut config = Config::default();
    config.paths.mods_dir = root.join("chosen");
    let mut plan = Prepared {
        exe: root.join("vodka-continued-zh.exe"),
        root: root.into(),
        game: root.into(),
        data: root.into(),
        args: Vec::new(),
        env: [
            ("LARP_LANGUAGE".into(), "zh-CN".into()),
            (
                "LARP_ZH_OVERLAY".into(),
                overlay.to_string_lossy().into_owned(),
            ),
            ("LARP_DATA_DIR".into(), "wrong".into()),
            ("LARP_CACHE_DIR".into(), "wrong".into()),
            ("LARP_MODS_DIR".into(), "wrong".into()),
        ]
        .into(),
    };
    assert!(plan.localized(CONTINUED));
    let mut cmd = crate::platform::command(&plan.exe);
    plan.apply_translation(&mut cmd, &config);
    assert!(
        cmd.get_envs()
            .any(|(k, v)| k == "LARP_LANGUAGE" && v == Some(OsStr::new("zh-CN")))
    );
    assert!(cmd.get_envs().all(|(_, v)| v != Some(OsStr::new("wrong"))));
    assert!(plan.translation_notice().is_none());
    let mut original = Selection::read(&snapshot(root, CONTINUED))?;
    original.root = root.to_owned();
    plan.use_original(&original);
    assert!(!plan.localized(CONTINUED));
    assert!(plan.translation_notice().is_some());
    assert_eq!(plan.exe, root.join("vodka-continued.exe"));
    assert!(!plan.env.contains_key("LARP_ZH_OVERLAY"));
    assert!(!plan.env.contains_key("LARP_LANGUAGE"));
    Ok(())
}

#[test]
fn long_profile_paths_allow_atomic_switching() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let long_profile = tmp
        .path()
        .join("profile-".repeat(21))
        .join("AppData/Roaming/me.gbtgame.vodka-launcher");
    let base = config_dir(&long_profile, tmp.path());
    let data = tmp.path().join("saves");
    let live = legacy_settings::path(&data);
    legacy_settings::atomic_write(&live, b"frame_rate = 60\n")?;
    switch_settings(&base, &data, CONTINUED, "vodka")?;
    let stores = track_store::store_base(&base, &data)?;
    assert_eq!(stores.file_name().unwrap().len(), 24);
    assert!(legacy_settings::store_path(&stores, "vodka").is_file());
    switch_settings(&base, &data, "vodka", CONTINUED)?;
    assert_eq!(fs::read(&live)?, b"frame_rate = 60\n");
    Ok(())
}
