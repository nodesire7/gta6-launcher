// VODKA Continued, 2026-12-29. Pass controller camera preferences to hosted Play.
// VODKA Continued, 2026-12-28. Check for empty programs before and after Native repair.
// VODKA Continued, 2026-12-28. Honor the saved Skip intro videos choice on hosted play.
// VODKA Continued, 2026-12-28. Adapt Sinkleberg's Native mod support from #446 (2b9d225b).
// VODKA Continued, 2026-12-28. Adapt Sinkleberg's launcher and tool fixes from #442 (10467411).
//! The native renderer (`native/` in the repository): another program that draws
//! from the game's own data instead of what the console version records. It
//! understands the same settings, saves and `LARP_*` variables, so its command
//! is the normal one with another program. `vodka-native.exe --hosted` prepares
//! what is missing by itself and ends everything it started with itself.
use super::*;

#[path = "native_zh.rs"]
pub(crate) mod native_zh;

pub(crate) const FOLDER: &str = "native";
pub(crate) const EXE: &str = "vodka-native.exe";

/// Whether this run is one of the native renderer's. NVIDIA's profile belongs to
/// the normal runtime.
pub(super) fn chosen(config: &Config, kind: Kind) -> bool {
    config.launch.renderer == "native" && matches!(kind, Kind::Play | Kind::Shaders)
}

/// The helper and the normal runner can be built for different CPU baselines.
pub(super) fn preflight_runner(config: &Config, root: &Path, kind: Kind) -> Option<PathBuf> {
    if chosen(config, kind) {
        // An incomplete installation may be replaced before this launch.
        let folder = root.join(FOLDER);
        crate::updater::native_binaries_present(&folder).then(|| folder.join(EXE))
    } else {
        Some(config.paths.larp_exe.clone())
    }
}

pub(super) fn command(normal: &Command, config: &Config, root: &Path, kind: Kind) -> Result<Command> {
    let nvidia = crate::hardware::detect().vendor_id == Some(0x10de);
    command_for_adapter(normal, config, root, kind, nvidia)
}

fn command_for_adapter(normal: &Command, config: &Config, root: &Path, kind: Kind, nvidia: bool) -> Result<Command> {
    command_for_helper(&root.join(FOLDER).join(EXE), normal, config, root, kind, nvidia)
}

pub(super) fn localized_command(normal: &Command, config: &Config, root: &Path, kind: Kind) -> Result<Command> {
    // The hosted Play path supplies the dictionary independently of Legacy.
    // Share its helper with shader preparation so their cache keys agree.
    let zh = root.join("vodka-continued-zh.exe");
    if (config.paths.larp_exe == zh || config.paths.larp_exe == root.join("vodka-continued.exe") || kind == Kind::Shaders)
        && let Some(helper) = native_zh::helper(root)
    {
        let nvidia = crate::hardware::detect().vendor_id == Some(0x10de);
        return command_for_helper(&helper, normal, config, root, kind, nvidia);
    }
    command(normal, config, root, kind)
}

fn command_for_helper(helper: &Path, normal: &Command, config: &Config, root: &Path, kind: Kind, nvidia: bool) -> Result<Command> {
    let mut child = command_for(helper, normal, config, root, kind, nvidia);
    if kind == Kind::Play {
        // The normal runner receives the VRAM cap in argv, outside the copied environment.
        if let Some(mb) = config.launch.card_budget {
            child.arg("--card-budget").arg(mb.to_string());
        }
        // Match the bindings selected by the desktop command, including its fallback directory.
        if let Some(file) = normal.get_envs()
            .find(|(key, _)| key.eq_ignore_ascii_case("LARP_MNK_BINDINGS"))
            .and_then(|(_, value)| value)
            && let Some((style, center)) = crate::bindings::controller_choices(Path::new(file))?
        {
            child.arg(format!("--controller-only={style}")).env("VODKA_NATIVE_CONTROLLER_CENTER", center);
        }
        if config.launch.gpu_crash_diagnostics && gpu_details::requested(&child).is_none() {
            child.args(["--dred", "full"]);
        }
    }
    Ok(child)
}

/// What it says before it prepares, and before the game starts (`PREPARING` and `STARTING` in `native/apps/launcher`).
const PREPARING: &str = "Preparing now.";
const STARTING: &str = "Starting the game.";

/// How far a start of the native renderer is. The game's window comes minutes after the program if shaders are missing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Stage {
    Preparing,
    Started,
}

pub(super) fn stage(line: &Line) -> Option<Stage> {
    if line.source != "stdout" {
        None
    } else if line.text.trim_end().ends_with(PREPARING) {
        Some(Stage::Preparing)
    } else {
        (line.text.trim_end() == STARTING).then_some(Stage::Started)
    }
}

/// Lets a tester start it on a Radeon card nevertheless, as a custom environment variable.
pub(super) const ANY_RADEON: &str = "LARP_NATIVE_RADEON";

/// Why this PC cannot run it, as far as the launcher knows (`nativeBlocked` in `controls.ts` says the same).
/// The renderer itself checks the card before it prepares anything.
pub(super) fn refused(arch: &str, os: &str, any_radeon: bool) -> Option<&'static str> {
    if matches!(arch, "rdna2" | "rdna3") && !any_radeon {
        return Some("Native does not run reliably on Radeon RX 6000 and RX 7000 cards yet. Choose Legacy.");
    }
    let build: u32 = os.split("10.0.").nth(1)?.split(|c: char| !c.is_ascii_digit()).next()?.parse().ok()?;
    (build < 19045).then_some("Native needs Windows 10 22H2 or newer.")
}

pub(super) fn ensure_ready(
    root: &Path,
    can_fetch: bool,
    fetch: impl FnOnce() -> Result<()>,
    check: impl FnOnce(&Path) -> Option<String>,
) -> Result<()> {
    ensure_there(root, can_fetch, fetch)?;
    if let Some(reason) = check(&root.join(FOLDER).join(EXE)) {
        anyhow::bail!(reason);
    }
    Ok(())
}

/// Fetches the native renderer if an update by an older launcher left it out.
pub(super) fn ensure_there(root: &Path, can_fetch: bool, fetch: impl FnOnce() -> Result<()>) -> Result<()> {
    const MISSING: &str = "The native renderer is missing next to vodka-continued.exe. Extract the complete vodka-continued-win64.zip again or choose Legacy under Settings → Graphics → Renderer.";
    let folder = root.join(FOLDER);
    let complete = || crate::updater::native_binaries_present(&folder);
    if !complete() {
        ensure!(can_fetch, MISSING);
        fetch().context(MISSING)?;
        ensure!(complete(), MISSING);
    }
    Ok(())
}

fn command_for(exe: &Path, normal: &Command, config: &Config, root: &Path, kind: Kind, nvidia: bool) -> Command {
    let mut child = crate::platform::command(exe);
    child
        .current_dir(root)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // Clear a parent cap before copying explicit overrides from this profile.
    child.env_remove("LARP_STREAM_BUDGET_MB");
    for (key, value) in normal.get_envs() {
        match value {
            Some(value) => child.env(key, value),
            None => child.env_remove(key),
        };
    }
    let launch = &config.launch;
    // The normal runtime takes these settings as arguments.
    child.env("LARP_CONSOLE", &launch.console);
    if let Some(mb) = launch.stream_budget {
        child.env("LARP_STREAM_BUDGET_MB", mb.to_string());
    }
    if let Some(mb) = launch.card_budget {
        child.env("LARP_CARD_BUDGET_MB", mb.to_string());
    } else {
        child.env_remove("LARP_CARD_BUDGET_MB");
    }
    child.env_remove("VODKA_NATIVE_VISE");
    if launch.disable_native_mods || crate::mods::inherited_mod_opt_out() {
        // A diagnostic override cannot re-enable code disabled by the profile or host.
        child.env("LARP_NO_MODS", "1");
    }
    if kind == Kind::Play && let Some(identity) = crate::mods::native_vise_identity(root) {
        child.env("VODKA_NATIVE_VISE", identity);
    }
    child.env("VODKA_NATIVE_ROOT", config.paths.cache_dir.join(FOLDER));
    child
        .arg(if kind == Kind::Play { "play" } else { "prepare" })
        .arg(&config.paths.game_dir)
        .arg("--hosted");
    if nvidia {
        child.arg("--nvidia");
    }
    if kind == Kind::Play && launch.prepare_mode == "full" && !launch.lazy_pipelines {
        child.arg("--warmup-learned");
    }
    if kind == Kind::Play && !launch.skip_intro {
        child.args(["--intro", "show"]);
    }
    child
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(folder: &Path) -> Config {
        let game = folder.join("game");
        fs::create_dir_all(&game).unwrap();
        fs::write(game.join(config::GAME_EXE), b"exe").unwrap();
        let mut config = Config {
            paths: config::Paths {
                game_dir: game,
                larp_exe: folder.join("app").join("vodka-continued.exe"),
                data_dir: folder.join("data"),
                cache_dir: folder.join("cache"),
                ..Default::default()
            },
            ..Default::default()
        };
        config.launch.renderer = "native".into();
        config.launch.console = "series-x".into();
        config.launch.stream_budget = Some(4096);
        config.launch.card_budget = Some(6144);
        config
    }

    #[test]
    fn cpu_requirements_follow_the_executable_being_started() {
        let temp = tempfile::tempdir().unwrap();
        let mut config = config(temp.path());
        let root = temp.path().join("app");
        let helper = root.join(FOLDER).join(EXE);
        fs::create_dir_all(helper.parent().unwrap()).unwrap();
        for name in ["hustler.exe", "hustler_game.dll", "shadermaker.exe", "packtool.exe"] {
            fs::write(root.join(FOLDER).join(name), b"binary").unwrap();
        }
        for marked in [&helper, &config.paths.larp_exe] {
            for exe in [&helper, &config.paths.larp_exe] {
                let contents: &[u8] = if exe == marked { b"VODKA-CPU:x86-64-v3;" } else { b"unmarked" };
                fs::write(exe, contents).unwrap();
            }
            for native in [true, false] {
                config.launch.renderer = if native { "native" } else { config::RENDERERS[0] }.into();
                for kind in [Kind::Play, Kind::Shaders, Kind::Profile] {
                    let actual = preflight_runner(&config, &root, kind).unwrap();
                    let expected = if native && kind != Kind::Profile { &helper } else { &config.paths.larp_exe };
                    assert_eq!(crate::cpu::incompatibility_for(&actual, &["avx2"]).is_some(), expected == marked);
                    assert!(crate::cpu::incompatibility_for(&actual, &[]).is_none());
                    assert_eq!(&actual, expected);
                }
            }
        }
    }

    #[test]
    fn an_incomplete_helper_must_not_block_repair() {
        let temp = tempfile::tempdir().unwrap();
        let config = config(temp.path());
        let root = temp.path().join("app");
        let folder = root.join(FOLDER);
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join(EXE), b"VODKA-CPU:x86-64-v3;").unwrap();
        for kind in [Kind::Play, Kind::Shaders] {
            assert_eq!(preflight_runner(&config, &root, kind), None);
        }
    }

    #[test]
    fn cpu_check_uses_the_repaired_helper() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let folder = root.join(FOLDER);
        fs::create_dir(&folder).unwrap();
        for name in ["hustler.exe", "hustler_game.dll", "shadermaker.exe"] {
            fs::write(folder.join(name), b"binary").unwrap();
        }
        let check = |exe: &Path| crate::cpu::incompatibility_for(exe, &["avx2"]);
        let repair = |bytes: &[u8]| ensure_ready(root, true, || {
            fs::write(folder.join(EXE), bytes)?;
            fs::write(folder.join("packtool.exe"), b"binary")?;
            Ok(())
        }, check);
        assert!(repair(b"VODKA-CPU:x86-64-v3;").unwrap_err().to_string().contains("AVX2"));
        fs::remove_file(folder.join("packtool.exe")).unwrap();
        repair(b"unmarked").unwrap();
    }

    #[test]
    fn the_native_renderer_gets_the_players_settings_and_its_own_folder() {
        let temp = tempfile::tempdir().unwrap();
        let config = config(temp.path());
        let root = temp.path().join("app");
        let normal = prepare_command(&config, &root, Kind::Play).unwrap();
        let exe = root.join(FOLDER).join(EXE);
        for (kind, nvidia, args) in [(Kind::Play, true, "play"), (Kind::Shaders, false, "prepare")] {
            let child = command_for(&exe, &normal, &config, &root, kind, nvidia);
            assert_eq!(child.get_program(), exe);
            let mut want = vec![args.into(), config.paths.game_dir.clone().into_os_string(), "--hosted".into()];
            want.extend(nvidia.then(|| std::ffi::OsString::from("--nvidia")));
            if kind == Kind::Play {
                want.push("--warmup-learned".into());
            }
            assert_eq!(child.get_args().collect::<Vec<_>>(), want);
            let envs: std::collections::HashMap<_, _> = child.get_envs().collect();
            let has = |name: &str| envs[std::ffi::OsStr::new(name)].unwrap().to_owned();
            assert_eq!(has("LARP_CARD_BUDGET_MB"), "6144");
            assert_eq!(has("LARP_CONSOLE"), "series-x");
            assert_eq!(has("LARP_STREAM_BUDGET_MB"), "4096");
            assert_eq!(Path::new(&has("LARP_DATA_DIR")), config.paths.data_dir);
            assert_eq!(Path::new(&has("VODKA_NATIVE_ROOT")), config.paths.cache_dir.join("native"));
        }
    }

    #[test]
    fn intro_opt_out_only_reaches_hosted_play() {
        let temp = tempfile::tempdir().unwrap();
        let mut config = config(temp.path());
        let root = temp.path().join("app");
        let exe = root.join(FOLDER).join(EXE);
        for skip in [true, false] {
            config.launch.skip_intro = skip;
            for kind in [Kind::Play, Kind::Shaders] {
                let normal = prepare_command(&config, &root, kind).unwrap();
                let child = command_for(&exe, &normal, &config, &root, kind, false);
                let mut args = child.get_args();
                let intro = args.find(|a| *a == "--intro").and_then(|_| args.next());
                assert_eq!(intro, (!skip && kind == Kind::Play).then_some(std::ffi::OsStr::new("show")));
            }
        }
    }

    #[test]
    fn hosted_diagnostics_respect_an_explicit_override() {
        let temp = tempfile::tempdir().unwrap();
        let mut config = config(temp.path());
        config.launch.gpu_crash_diagnostics = true;
        for value in ["off", "0", "", "hw", "full"] {
            let mut normal = Command::new("normal");
            normal.env("Larp_D3D12_Dred", value);
            let child = command_for_adapter(&normal, &config, temp.path(), Kind::Play, false).unwrap();
            assert!(!child.get_args().any(|a| a == "--dred"));
            assert_eq!(gpu_details::requested(&child).as_deref(), Some(std::ffi::OsStr::new(value)));
        }
    }

    #[test]
    fn hosted_input_and_diagnostics_follow_play_only() {
        let temp = tempfile::tempdir().unwrap();
        let mut config = config(temp.path());
        config.launch.gpu_crash_diagnostics = true;
        config.launch.card_budget = Some(6144);
        let file = temp.path().join("bindings.ini");
        fs::write(&file, "Enabled=0\nPrompts=ps\nVehicleAutoCenter=never").unwrap();
        let mut normal = Command::new("normal");
        normal.env("Larp_Mnk_Bindings", &file);
        normal.env_remove(gpu_details::SWITCH);
        for kind in [Kind::Play, Kind::Shaders] {
            let child = command_for_adapter(&normal, &config, temp.path(), kind, false).unwrap();
            assert_eq!(child.get_args().any(|a| a == "--controller-only=playstation"), kind == Kind::Play);
            let center = child.get_envs().find(|(k, _)| k.eq_ignore_ascii_case("VODKA_NATIVE_CONTROLLER_CENTER"));
            assert_eq!(center.and_then(|(_, v)| v), (kind == Kind::Play).then_some(std::ffi::OsStr::new("off")));
            assert_eq!(child.get_args().any(|a| a == "--dred"), kind == Kind::Play);
            let mut args = child.get_args();
            let budget = args.find(|a| *a == "--card-budget").and_then(|_| args.next());
            assert_eq!(budget, (kind == Kind::Play).then_some(std::ffi::OsStr::new("6144")));
            assert!(child.get_envs().any(|(k,v)| k == "LARP_STREAM_BUDGET_MB" && v == Some(std::ffi::OsStr::new("4096"))));
        }
    }

    #[test]
    fn hosted_streaming_budget_uses_the_profile_instead_of_the_parent_environment() {
        const KEY: &str = "LARP_STREAM_BUDGET_MB";
        let temp = tempfile::tempdir().unwrap();
        let mut config = config(temp.path());
        for kind in [Kind::Play, Kind::Shaders] {
            for (custom, budget, expected) in [
                ("", None, None),
                ("", Some(512), Some("512")),
                ("larp_stream_budget_mb=2048", None, Some("2048")),
                ("larp_stream_budget_mb=2048", Some(4096), Some("4096")),
            ] {
                config.launch.stream_budget = budget;
                config.launch.custom_env = custom.into();
                let mut normal = Command::new("normal");
                normal.envs(config::custom_env(custom).unwrap());
                let child = command_for(Path::new(EXE), &normal, &config, temp.path(), kind, false);
                let entry = child.get_envs().find(|(name, _)| name.eq_ignore_ascii_case(KEY));
                // An absent entry would still inherit a cap from the desktop process.
                assert_eq!(entry.map(|(_, v)| v), Some(expected.map(std::ffi::OsStr::new)));
            }
        }
    }

    #[test]
    fn an_unset_card_budget_clears_a_stale_override() {
        let temp = tempfile::tempdir().unwrap();
        let mut config = config(temp.path());
        config.launch.card_budget = None;
        let mut normal = Command::new("normal");
        normal.env("LARP_CARD_BUDGET_MB", "8192");
        let child = command_for(Path::new(EXE), &normal, &config, temp.path(), Kind::Play, false);
        let envs: std::collections::HashMap<_, _> = child.get_envs().collect();
        assert_eq!(envs[std::ffi::OsStr::new("LARP_CARD_BUDGET_MB")], None);
    }

    #[test]
    fn only_play_forwards_the_verified_vise_adapter_independently_of_native_mods() {
        use std::ffi::OsStr;
        let temp = tempfile::tempdir().unwrap();
        let mut config = config(temp.path());
        let root = temp.path().join("app");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("vise_core.dll"), []).unwrap();
        let mut proxy = b"MZ...vise_core_bootstrap\0".to_vec();
        proxy.extend("VISE_XINPUT_NO_BOOTSTRAP\0".encode_utf16().flat_map(u16::to_le_bytes));
        fs::write(root.join("xinput1_4.dll"), proxy).unwrap();
        let exe = root.join(FOLDER).join(EXE);
        let mut normal = Command::new("normal");
        let identity = crate::mods::native_vise_identity(&root).unwrap();
        normal.env("VODKA_NATIVE_VISE", "stale").env("LARP_NO_MODS", "0").env("LARP_MODS_DIR", "custom")
            .env("LARP_MODS_DIR_ONLY", "1").env("LARP_ULTRAWIDE", "1");
        for (kind, disabled, expected) in [(Kind::Play, false, true), (Kind::Play, true, true), (Kind::Shaders, false, false)] {
            config.launch.disable_native_mods = disabled;
            let child = command_for(&exe, &normal, &config, &root, kind, false);
            let envs: std::collections::HashMap<_, _> = child.get_envs().collect();
            assert_eq!(envs[OsStr::new("VODKA_NATIVE_VISE")], expected.then_some(OsStr::new(&identity)));
            let off = disabled || crate::mods::inherited_mod_opt_out();
            assert_eq!(envs[OsStr::new("LARP_NO_MODS")], Some(OsStr::new(if off { "1" } else { "0" })));
            assert_eq!(envs[OsStr::new("LARP_MODS_DIR")], Some(OsStr::new("custom")));
            for key in ["LARP_MODS_DIR_ONLY", "LARP_ULTRAWIDE"] {
                assert_eq!(envs[OsStr::new(key)], Some(OsStr::new("1")));
            }
        }
    }

    #[test]
    fn hosted_play_keeps_an_inherited_mod_opt_out_over_a_saved_override() {
        use std::ffi::OsStr;
        if !crate::mods::inherited_mod_opt_out() {
            assert!(std::env::var_os("VODKA_TEST_MOD_OPT_OUT").is_none());
            let result = Command::new(std::env::current_exe().unwrap())
                .args(["--exact", std::thread::current().name().unwrap()])
                .env("VODKA_TEST_MOD_OPT_OUT", "1")
                .env("LARP_NO_MODS", "1")
                .output().unwrap();
            let log = String::from_utf8_lossy(&result.stdout);
            assert!(result.status.success() && log.contains("1 passed"), "{log}");
            return;
        }
        let temp = tempfile::tempdir().unwrap();
        let mut config = config(temp.path());
        config.launch.custom_env = "LARP_NO_MODS=0".into();
        let root = temp.path().join("app");
        let normal = prepare_command(&config, &root, Kind::Play).unwrap();
        let exe = root.join(FOLDER).join(EXE);
        let cmd = command_for(&exe, &normal, &config, &root, Kind::Play, false);
        assert!(cmd.get_envs().any(|(k, v)| k == "LARP_NO_MODS" && v == Some(OsStr::new("1"))));
    }

    #[test]
    fn cards_and_windows_versions_it_does_not_run_on_are_refused() {
        let new = "Windows 11 · 10.0.26300";
        for arch in ["turing", "ampere", "ada", "blackwell", "rdna4", "unknown"] {
            assert_eq!(refused(arch, new, false), None, "{arch}");
        }
        for arch in ["rdna2", "rdna3"] {
            assert!(refused(arch, new, false).unwrap().contains("Radeon"), "{arch}");
            assert_eq!(refused(arch, new, true), None, "{arch}");
        }
        assert!(refused("rdna2", "Windows 10 · 10.0.19044", true).unwrap().contains("22H2"));
        for os in ["Windows 11 · 10.0.26100", "Windows 11 · 10.0.22631", "Windows 10 · 10.0.19045"] {
            assert_eq!(refused("ada", os, false), None, "{os}");
        }
        assert_eq!(refused("ada", "Windows 11", false), None);
    }

    #[test]
    fn the_launcher_knows_when_the_native_renderer_prepares_and_when_the_game_starts() {
        let line = |source, text: &str| Line { source, text: text.into() };
        assert_eq!(stage(&line("stdout", "Run native prepare first Preparing now.")), Some(Stage::Preparing));
        assert_eq!(stage(&line("stdout", "Starting the game.")), Some(Stage::Started));
        assert_eq!(stage(&line("stderr", "Starting the game.")), None);
        assert_eq!(stage(&line("stdout", "PROGRESS 64/25905")), None);
        let starter = include_str!("../../../../native/apps/launcher/src/main.rs");
        for (name, text) in [("PREPARING", PREPARING), ("STARTING", STARTING)] {
            assert!(starter.contains(&format!("const {name}: &str = \"{text}\";")), "{name}");
        }
    }

    #[test]
    fn shorter_preparation_and_lazy_pipelines_skip_learned_warmup() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let mut config = config(root);
        for (mode, lazy) in [("balanced", false), ("fast", false), ("full", true)] {
            config.launch.prepare_mode = mode.into();
            config.launch.lazy_pipelines = lazy;
            let child = command_for(Path::new(EXE), &Command::new("normal"), &config, root, Kind::Play, false);
            assert!(!child.get_args().any(|arg| arg == "--warmup-learned"));
        }
    }

    #[test]
    fn only_complete_native_installations_can_start() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let missing = ensure_there(root, false, || unreachable!()).unwrap_err();
        assert!(format!("{missing:#}").ends_with("Graphics → Renderer."));
        let offline = ensure_there(root, true, || anyhow::bail!("offline")).unwrap_err();
        assert_eq!(format!("{offline:#}"), format!("{missing}: offline"));
        let folder = root.join(FOLDER);
        fs::create_dir(&folder).unwrap();
        let helper = || crate::native_helper(&root.join("vodka-continued.exe"));
        let binaries = [EXE, "hustler.exe", "hustler_game.dll", "shadermaker.exe", "packtool.exe"];
        for name in binaries {
            fs::write(folder.join(name), b"binary").unwrap();
        }
        for name in binaries {
            let path = folder.join(name);
            fs::remove_file(&path).unwrap();
            fs::create_dir(&path).unwrap();
            assert_eq!(helper(), None);
            assert!(ensure_there(root, false, || unreachable!()).is_err());
            fs::remove_dir(&path).unwrap();
            for empty in [false, true] {
                if empty {
                    fs::write(&path, []).unwrap();
                }
                assert_eq!(helper(), None, "{name}, empty={empty}");
                for can_fetch in [false, true] {
                    let error = ensure_there(root, can_fetch, || {
                        assert!(can_fetch);
                        Ok(())
                    }).unwrap_err();
                    assert_eq!(format!("{error:#}"), missing.to_string());
                }
                ensure_there(root, true, || Ok(fs::write(&path, b"binary")?)).unwrap();
                ensure_there(root, true, || unreachable!()).unwrap();
                assert_eq!(helper(), Some(folder.join(EXE)));
            }
        }
    }

    #[test]
    fn only_play_and_preparation_are_the_native_renderers() {
        let temp = tempfile::tempdir().unwrap();
        let mut config = config(temp.path());
        assert!(chosen(&config, Kind::Play) && chosen(&config, Kind::Shaders) && !chosen(&config, Kind::Profile));
        let normal = Command::new("normal");
        let root = temp.path().join("app");
        command(&normal, &config, &root, Kind::Play).unwrap();
        config.launch.renderer = "normal".into();
        assert!(!chosen(&config, Kind::Play));
        config.launch.renderer = "vulkan".into();
        assert!(config.validate().is_err());
    }
}
