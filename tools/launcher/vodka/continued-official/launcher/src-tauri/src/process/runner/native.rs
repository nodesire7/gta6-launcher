// VODKA Continued, 2026-12-29. Forward the active texture cache limit on separate Play.
// VODKA Continued, 2026-12-29. Pass active desktop picture choices to separate Play.
// VODKA Continued, 2026-12-29. Pass skuza-oss's draw and density choices (225e47f8) to separate Play.
// VODKA Continued, 2026-12-29. Pass the controller camera choice without sharing a bindings file.
// VODKA Continued, 2026-12-28. Recognize missing AMD and Intel runtimes without forwarding stderr.
// VODKA Continued, 2026-12-28. Forward S3RAPH-1M's optional stereo controls on separate play.
// VODKA Continued, 2026-12-28. Carry skuzadev's Steadier sound choices on separate play (d0a59948, 5935fb30).
// VODKA Continued, 2026-12-28. Honor Skip intro videos on separate Native play.
// VODKA Continued, 2026-12-28. Carry skuzadev's Rain Fix defaults and overrides (6cbc42c8, def5a82c).
// VODKA Continued, 2026-12-28. Pass the active profile's driver cache controls to Play native.
// VODKA Continued, 2026-12-28. Apply the desktop's NVIDIA package policy to Play native (ciborg900 #448).
// VODKA Continued, 2026-12-28. Pass the desktop profile's frame generation choices to Native.
// VODKA Continued, 2026-12-28. Pass skuzadev's separate SR and RR choices (01a10509) to both Native play commands.
// VODKA Continued, 2026-12-28. Carry skuzadev's Ray Reconstruction preset (01a10509) into separate Native play.
// VODKA Continued, 2026-12-28. Pass the desktop profile's Reflex and Anti-Lag 2 choices to Native.
// VODKA Continued, 2026-12-28. Pass desktop image quality choices to Native, including Sinkleberg's RR and sharpening integrations.
// VODKA Continued, 2026-12-28. Pass the Neural Rendering choices by amazedturnip via skuzadev to Native.
// VODKA Continued, 2026-12-28. Carry skuza-oss's screen effect preferences (16cf2f16, c8f4ca2f) into Play native.
// VODKA Continued, 2026-12-28. Adapt ClemEsBot1's smooth lamp shadows (83340ca1, e4df26cc) to Native.
// VODKA Continued, 2026-12-28. Carry the active profile's Frame Warp preferences into separate Native play.
// VODKA Continued, 2026-12-28. Match ClemEsBot1's vehicles-only first-person view (abb7701c).
// VODKA Continued, 2026-12-28. Match ClemEsBot1's default frame cap (142b391f) and share desktop choices.
// VODKA Continued, 2026-12-28. Carry the active profile's HDR defaults into separate Native play.
// VODKA Continued, 2026-12-28. Forward the controller output choices to separate Native play.
// VODKA Continued, 2026-12-28. Preserve the active profile's DualSense choices on separate Native play.
// VODKA Continued, 2026-12-28. Carry the active mod profile into the separate play button.
// VODKA Continued, 2026-12-28. Carry Auto with Ultrawide through the standalone shortcut.
// VODKA Continued, 2026-12-27. Port twinsticks' touchpad controls via skuzadev (9cc2bd79).
// VODKA Continued, 2026-12-27. Port twinsticks' DualSense Edge controls via skuzadev (8cb94504).
// VODKA Continued, 2026-12-27. Port twinsticks' controller remaps via skuzadev (8cb94504).
// VODKA Continued, 2026-12-27. Adapt 60un's controller response via skuzadev (75aada96).
// VODKA Continued, 2026-12-27. Port the live performance advisor from main (f71bf6b6).
// SPDX-License-Identifier: GPL-3.0-or-later
// VODKA Continued, 2026-12-27. Carry the saved shader progress choice from main (8c65543e).
// VODKA Continued, 2026-12-27. Port the desktop controller-only switch (main 91e3fde5).
use super::*;
use crate::native_shortcuts::{BUTTON_KEYS, CAMERA, Channel, DUALSENSE, Defaults, EDGE, EFFECTS, GENERATION, HDR, IMAGE_QUALITY, KEYS, LATENCY, NEURAL, PICTURE, STICKS, TOUCH, UNSET, WARP, WORLD, neural_code};
use crate::settings;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use windows::{
    Win32::{
        Foundation::HANDLE,
        System::Threading::{CreateEventW, SetEvent},
    },
    core::{GUID, HSTRING},
};

// A manual-reset event keeps Stop pending through an in-game restart.
// No process enumeration, PID reuse or forced termination of the save writer.
fn stop_event() -> Result<(String, OwnedHandle)> {
    let id = format!("{:032x}", GUID::new()?.to_u128());
    let name = HSTRING::from(format!(r"Local\VodkaNativeStop-{id}"));
    // SAFETY: the name lives through the call and we own the returned handle.
    let handle = unsafe { CreateEventW(None, true, false, &name)? };
    Ok((id, unsafe { OwnedHandle::from_raw_handle(handle.0) }))
}

pub(super) fn signal(event: &OwnedHandle) -> Result<()> {
    // SAFETY: the runner keeps this handle open for the whole call.
    unsafe { SetEvent(HANDLE(event.as_raw_handle()))? };
    Ok(())
}

// Send only explicit desktop choices. Native will read the player's own
// overrides before deciding which of these packages, if any, to load.
fn desktop_packages(cmd: &mut Command, launch: &config::LaunchOptions, arch: &str) {
    let hook = nvidia_hook(launch, Some(arch));
    if matches!(hook, NvidiaHook::MfgFrom2x | NvidiaHook::MfgFrom3x) {
        cmd.args(["--desktop-mfg-from", if hook == NvidiaHook::MfgFrom2x { "2" } else { "3" }]);
        if launch.mfg_unlocker.is_file() {
            cmd.arg("--desktop-mfg-file").arg(&launch.mfg_unlocker);
        }
    }
    if launch.dlss_int8 != "off" {
        cmd.arg(if hook == NvidiaHook::Int8 { "--desktop-int8-fg" } else { "--desktop-int8" })
            .arg(&launch.dlss_int8);
    }
}

// Freeze the active profile at launch. The desktop may save other edits
// while the helper is starting. The only shared settings path is the
// resolved bindings file when the player explicitly chose to share it.
fn play_command(
    helper: &Path, config: &Config, id: &str, base: &Path, shared: Option<&crate::bindings::Source>,
) -> Result<Command> {
    if let Some(reason) = crate::cpu::incompatibility(helper) {
        anyhow::bail!(reason);
    }
    let launch = &config.launch;
    let mut cmd = crate::platform::command(helper);
    cmd.arg("play")
        .arg(&config.paths.game_dir)
        .args(["--desktop-stop", id])
        .env("LARP_RAIN_FIX", if launch.rain_fix { "1" } else { "0" });
    cmd.env_remove("LARP_DISPLAY");
    cmd.env_remove("LARP_KEPT_MIPS_MB");
    if let Some(mb) = launch.kept_mips_mb {
        cmd.env("LARP_KEPT_MIPS_MB", mb.to_string());
    }
    crate::process::environment::game_options(&mut cmd, launch);
    cmd.env("LARP_OVERLAY_THEME", config.theme.overlay());
    if launch.prepare_mode == "full" && !launch.lazy_pipelines {
        cmd.arg("--warmup-learned");
    }
    if let Some(display) = crate::displays::launch_value(&launch.game_display) {
        cmd.env("LARP_DISPLAY", display);
    }
    if launch.weather_fix {
        cmd.env("LARP_WEATHER_FIX", "1");
    } else {
        cmd.env_remove("LARP_WEATHER_FIX");
    }
    // The separate Play button uses the standalone cache but the same
    // installed mods as Renderer. Only forward folders the Mods page accepts.
    cmd.env_remove("VODKA_NATIVE_INSTALL_DIR").env_remove("VODKA_NATIVE_VISE");
    crate::mods::fastermp::prepare(config, &mut cmd);
    let runner = crate::mods::runner(config);
    for (key, value) in config::custom_env(&launch.custom_env)? {
        match key.as_str() {
            "LARP_DRIVER_CACHE_WARM" | "LARP_DRIVER_CACHE_TRIM" | "LARP_KEPT_TEXTURES_MB" | gpu_details::SWITCH => cmd.env(key, value),
            "LARP_SL_REFLEX_LIMIT" | "LARP_SL_REFLEX_SLEEP" | "LARP_SL_REFLEX_MARKERS_OPT"
            | "LARP_REFLEX_CPU_SLEEP" | "LARP_REFLEX_WITH_XEFG" | "LARP_ALLOW_TAA_OFF" => cmd.env(key, value),
            "LARP_DENORMALS" | "LARP_TITLE_PRIORITY_MAX" | "LARP_PRIORITY_BOOST"
            | "LARP_CORES" | "LARP_AUDIO_CORES" | "LARP_CARD_TIMES" | "LARP_AUDIO_TIMING"
            | "LARP_RECORD_POOL" => cmd.env(key, value),
            "LARP_SDL" | "LARP_SDL_PATH" => cmd.env(key, value),
            "LARP_AUDIO_BUFFER_MS" | "LARP_AUDIO_PRIORITY" | "LARP_AUDIO_MMCSS" | "LARP_STEREO_AUDIO"
            | "LARP_SPATIAL_FRAMES" | "LARP_SPATIAL_LATENCY_MS" | "LARP_SPATIAL_LOG"
            | "LARP_SPATIAL_GAIN_DB" | "LARP_SPATIAL_BASS_DB" | "LARP_SPATIAL_BASS_HZ"
            | "LARP_SPATIAL_LFE_DB" => cmd.env(key, value),
            "LARP_NO_MODS" | "LARP_MODS_DIR_ONLY" if runner.is_ok() => cmd.env(key, value),
            _ => continue,
        };
    }
    if launch.steadier_sound {
        crate::process::environment::audio_defaults(&mut cmd, |key| std::env::var_os(key).is_some());
    }
    if let Ok(root) = runner {
        cmd.env("VODKA_NATIVE_INSTALL_DIR", root);
        if let Some(identity) = crate::mods::native_vise_identity(root) {
            cmd.env("VODKA_NATIVE_VISE", identity);
        }
        if launch.disable_native_mods || crate::mods::inherited_mod_opt_out() {
            cmd.env("LARP_NO_MODS", "1");
        }
        if !launch.disable_native_mods {
            cmd.arg("--mods");
            if let Ok(Some(dir)) = crate::mods::extra_dir(config) {
                cmd.arg("--mods-dir").arg(dir);
            }
        }
    }
    // Match the profile used for hosted play without inheriting forced
    // effects from a parent process. Enabled still means Auto.
    for key in ["LARP_DS_HAPTICS", "LARP_DS_TRIGGERS", "LARP_DS_TRIGGER_STRENGTH", "LARP_DS_LIGHTBAR"] {
        cmd.env_remove(key);
    }
    crate::process::environment::playstation_input(&mut cmd, launch);
    crate::process::environment::dualsense_output(&mut cmd, launch);
    // Do not inherit stale overrides when the active profile asks for Auto.
    cmd.env_remove("LARP_RR_PRESET").env_remove("LARP_DLSS_PRESET");
    crate::process::environment::dlss_presets(&mut cmd, launch);
    if launch.resolution != DEFAULT {
        cmd.arg("--resolution").arg(&launch.resolution);
    } else if launch.ultrawide {
        cmd.arg("--ultrawide");
    }
    for (arg, value) in [
        ("--card-budget", launch.card_budget),
        ("--stream-budget", launch.stream_budget),
        ("--dstorage-cache-gb", launch.dstorage_cache_gb),
    ] {
        if let Some(value) = value {
            cmd.arg(arg).arg(value.to_string());
        }
    }
    if launch.gpu_crash_diagnostics && gpu_details::requested(&cmd).is_none() {
        cmd.args(["--dred", "full"]);
    }
    if !launch.skip_intro {
        cmd.args(["--intro", "show"]);
    }
    let paths = &config.paths;
    let bindings =
        crate::bindings::resolve_path(&paths.bindings, &paths.game_dir, &paths.data_dir, base);
    if let Some(expected) = shared {
        crate::bindings::check_shared(&bindings, expected)?;
        cmd.arg("--bindings").arg(&bindings);
    } else if let Some((style, center)) = crate::bindings::controller_choices(&bindings)? {
        cmd.arg(format!("--controller-only={style}")).env("VODKA_NATIVE_CONTROLLER_CENTER", center);
    }
    Ok(cmd)
}

// The standalone helper prints this line only after it writes game output.
// Never pass stderr to the webview or search the folder for a recent file.
fn current_play_log(line: &str, pid: u32, since: SystemTime, root: &Path) -> Option<String> {
    let name =
        line.strip_prefix(r"Play log for this launch: %LOCALAPPDATA%\VodkaContinued\Native\")?;
    let stem = name.strip_suffix(".log")?;
    let suffix = stem.strip_prefix(&format!("play-{pid}"))?;
    if !suffix.is_empty() {
        let stamp = suffix.strip_prefix('-')?;
        if stamp.is_empty() || stamp.len() > 39 || !stamp.bytes().all(|c| c.is_ascii_digit()) {
            return None;
        }
    }
    let file = fs::symlink_metadata(root.join(name)).ok()?;
    (file.is_file() && file.len() > 0 && file.modified().ok()? >= since).then(|| name.to_owned())
}

fn play_failure(stderr: &[u8], pid: u32, since: SystemTime, root: Option<&Path>) -> String {
    let text = String::from_utf8_lossy(&stderr[..stderr.len().min(2048)]);
    let mut lines = text.lines();
    let first = lines.next().unwrap_or_default();
    if first.starts_with("Play log for this launch:") {
        // A write failure can be the only error after a successful game.
        let partial = lines.next() == Some("The play log may be incomplete.");
        let file = root.and_then(|dir| current_play_log(first, pid, since, dir));
        return match (file, partial) {
            (Some(name), true) => format!("partial:{name}"),
            (Some(name), false) => format!("log:{name}"),
            (None, true) => "partial".into(),
            (None, false) => "game".into(),
        };
    }
    match first {
        s if s.starts_with("Unsupported native resolution.") => "resolution",
        "Run native prepare first"
        | "Invalid native generation. Run prepare again."
        | "Native files are incomplete or damaged. Run prepare again."
        | "Missing or changed amd runtime. Run prepare again."
        | "Missing or changed intel runtime. Run prepare again."
        | "Missing or changed direct3d runtime. Run prepare again."
        | "Missing or changed nvidia runtime. Run prepare again." => "prepare",
        s if s.starts_with("Native inputs or settings changed. Run prepare again.") => "prepare",
        s if s.starts_with("Cannot query graphics settings.") => {
            if text.contains("Native cannot start on Radeon RX 6000 cards yet.") {
                "rx6000"
            } else {
                "graphics"
            }
        }
        s if s.starts_with("Native game exited with ") => "game",
        _ => "",
    }
    .into()
}

fn emit_native(app: &AppHandle, status: &Status) {
    let mut payload = serde_json::json!(status);
    payload["native"] = true.into();
    let _ = app.emit("process-status", payload);
}

// The desktop catalog may be older than Native's. Preserve 5x and 6x
// requests from newer profiles without enabling them for Normal. As in the
// Native INI, bare numbers count extra frames, not the final multiplier.
fn generation_default(key: &str, text: &str) -> u8 {
    let Some(def) = settings::SETTINGS.iter().find(|def| def.key == key) else { return UNSET };
    settings::entries(text).filter(|&(name, _)| name == key).filter_map(|(_, raw)| {
        if def.is_default_value(raw) {
            return Some(UNSET);
        }
        if let Some(i) = def.choice_index(raw) {
            return Some(def.choices[i].value as u8);
        }
        if key == "frame_generator" {
            return (raw.eq_ignore_ascii_case("auto") || raw.parse::<f64>().ok() == Some(0.0)).then_some(0);
        }
        ["5x", "6x"].iter().enumerate().find_map(|(i, label)| {
            let extra = 4 + i as u8;
            (raw.eq_ignore_ascii_case(label)
                || raw.parse::<f64>().is_ok_and(|v| (v - f64::from(extra)).abs() < 1e-4)).then_some(extra)
        })
    }).last().unwrap_or(UNSET)
}

// The active profile is already saved under the settings gate. Read only
// its title settings, never inactive profiles, arbitrary variables or an
// alternative native data directory. No file is created for missing settings.
fn profile_defaults(data: &Path) -> Defaults {
    if !data.is_absolute() {
        return Defaults::default();
    }
    let Ok(text) = settings::read_optional(&settings::path(data)) else {
        return Defaults::default();
    };
    let values = settings::parse(&text);
    let choice = |key: &str, inherit: bool, unit: f64| {
        let def = settings::SETTINGS.iter().find(|def| def.key == key)?;
        let value = values
            .get(key)
            .map(String::as_str)
            .or_else(|| if inherit { def.layer_default() } else { None })?;
        Some((def.choices[def.choice_index(value)?].value * unit).round() as u8)
    };
    let integer = |key: &str| {
        let def = settings::SETTINGS.iter().find(|def| def.key == key)?;
        let index = def.choice_index(values.get(key)?)?;
        Some(def.choices[index].value as u16)
    };
    Defaults {
        hide_pipeline_banner: false,
        keys: KEYS.map(|key| choice(key, false, 1.0).unwrap_or(UNSET)),
        mode: choice("perf_overlay", false, 1.0).unwrap_or(UNSET),
        alerts: choice("perf_alerts", false, 1.0).unwrap_or(UNSET),
        position: choice("panel_position", true, 1.0).unwrap_or(UNSET),
        opacity: choice("overlay_opacity", true, 100.0).unwrap_or(UNSET),
        scale: choice("panel_scale", true, 100.0).unwrap_or(UNSET),
        sticks: STICKS.map(|(key, unit)| choice(key, false, f64::from(unit)).unwrap_or(UNSET)),
        edge: EDGE.map(|key| choice(key, false, 1.0).unwrap_or(UNSET)),
        dualsense: DUALSENSE.map(|(key, unit)| choice(key, false, f64::from(unit)).unwrap_or(UNSET)),
        hdr: HDR.map(integer),
        frame_rate: integer("frame_rate"),
        camera: CAMERA.map(|key| choice(key, false, 1.0)),
        world: WORLD.map(|(key, unit)| choice(key, false, f64::from(unit)).unwrap_or(UNSET)),
        picture: PICTURE.map(|(key, unit)| {
            // Normal's switch enables 16x. Native offers several levels.
            match (key, choice(key, false, f64::from(unit))) {
                ("anisotropic_filtering", Some(1)) => 16,
                (_, value) => value.unwrap_or(UNSET),
            }
        }),
        shadow_smoothing: choice("shadow_smoothing", false, 1.0).map(|n| n != 0),
        rain_fix: choice("rain_fix", false, 1.0).map(|n| n != 0),
        raw_reflections: choice("raw_reflections", false, 1.0).map(|n| n != 0),
        generation: GENERATION.map(|(key, _)| generation_default(key, &text)),
        latency: LATENCY.map(|(key, unit)| choice(key, false, f64::from(unit)).unwrap_or(UNSET)),
        image_quality: IMAGE_QUALITY.map(|(key, unit)| choice(key, false, f64::from(unit)).unwrap_or(UNSET)),
        neural: NEURAL.map(|(key, unit)| {
            let Some(value) = values.get(key) else { return UNSET };
            let Some(def) = settings::SETTINGS.iter().find(|def| def.key == key) else { return UNSET };
            let Some(index) = def.choice_index(value) else { return UNSET };
            neural_code(def.choices[index].value, unit)
        }),
        effects: EFFECTS.map(|(key, unit)| choice(key, false, f64::from(unit)).unwrap_or(UNSET)),
        warp: WARP.map(|(key, unit)| choice(key, false, f64::from(unit)).unwrap_or(UNSET)),
        touch: TOUCH.map(|(key, unit)| choice(key, false, f64::from(unit)).unwrap_or(UNSET)),
        buttons: Some(BUTTON_KEYS.map(|row| row.map(|key| choice(key, false, 1.0).unwrap_or(0)))),
    }
}

// This is a launch setting, independent of a missing or unreadable title INI.
fn launch_defaults(saved: &Config) -> Defaults {
    Defaults {
        hide_pipeline_banner: saved.launch.hide_pipeline_banner,
        ..profile_defaults(&saved.paths.data_dir)
    }
}

fn menu_label(vk: u8) -> Option<String> {
    let def = settings::SETTINGS
        .iter()
        .find(|def| def.key == "menu_key")?;
    let choice = def.choices.iter().find(|c| c.value == f64::from(vk))?;
    Some(choice.text.to_ascii_uppercase())
}

// Keep the helper's output private. Only the first game start changes the
// desktop clock and window, even if the game asks its helper to restart.
#[derive(Default)]
struct DesktopPlay {
    started: bool,
    last_key_check: Option<Instant>,
    clock: Option<crate::playtime::Session>,
}

impl DesktopPlay {
    fn confirmed(&mut self, line: Option<&Line>, runner: &Runner, base: &Path, now: Instant) -> bool {
        if self.started {
            return false;
        }
        if line.and_then(hosted::stage) != Some(hosted::Stage::Started) {
            // Older separate helpers are silent. Only the game writes the live key.
            if self.last_key_check.is_some_and(|last| now.duration_since(last) < Duration::from_millis(250)) {
                return false;
            }
            self.last_key_check = Some(now);
            if runner.native_menu_key().is_none() {
                return false;
            }
        }
        self.started = true;
        self.clock = crate::playtime::Session::start(base, Kind::Play, false, now);
        true
    }

    fn observe(&mut self, now: Instant, poll: &Result<Option<ExitStatus>>) -> bool {
        self.clock.as_mut().is_some_and(|clock| clock.observe(now, poll))
    }
}

fn native_outcome(status: &mut Status, stopped: bool, result: &Result<ExitStatus>) -> crate::diagnostics::Outcome {
    use crate::diagnostics::Outcome;
    status.cancelled = stopped && result.is_ok();
    status.failed = !status.cancelled && !result.as_ref().is_ok_and(|exit| exit.success());
    if status.cancelled {
        Outcome::Stopped
    } else if status.failed {
        Outcome::Failed("Native play failed.".into())
    } else {
        Outcome::Finished
    }
}

fn failure_output(mut stderr: impl Read) -> Vec<u8> {
    let mut prefix = Vec::new();
    let _ = (&mut stderr).take(2048).read_to_end(&mut prefix);
    let _ = std::io::copy(&mut stderr, &mut std::io::sink());
    prefix
}

fn native_details_after_run(
    base: &Path, launch: &config::LaunchOptions, requested: Option<&std::ffi::OsStr>,
    stopped: bool, result: &Result<ExitStatus>,
) {
    if stopped {
        return;
    }
    // Only the final supervised game's device failure reaches us as a DXGI exit.
    // Setup, logging and supervision failures are neither GPU failures nor clean runs.
    let Ok(exit) = result else { return };
    let crash = match exit.code().map(|value| value as u32) {
        Some(0) => None,
        Some(0x887A_0005 | 0x887A_0006 | 0x887A_0007) => Some("gpu"),
        _ => return,
    };
    gpu_details::after_run(base, launch, requested, crash);
}

impl Runner {
    pub fn native_menu_key(&self) -> Option<String> {
        let active = self.active.lock().unwrap();
        let bytes = active.native_shortcuts.as_ref()?.read().ok()?;
        menu_label(bytes[3])
    }

    pub fn start_native(
        &self, app: AppHandle, base: &Path, config: Config, shared: Option<&crate::bindings::Source>,
    ) -> Result<()> {
        self.native_attempt(|slot| self.launch_native(slot, app, base, config, shared))
    }

    fn native_attempt(
        &self, launch: impl FnOnce(&mut Option<(EndOnPanic, Operation)>) -> Result<()>,
    ) -> Result<()> {
        let operation = self.reserve(Kind::Play)?;
        let attempt = self.history.lock().unwrap().begin(Kind::Play);
        let ends = EndOnPanic { history: self.history.clone(), attempt };
        let mut slot = Some((ends, operation));
        self.history.lock().unwrap().adjusted(attempt, "Play native (Series X), desktop defaults only");
        let result = launch(&mut slot);
        if let Err(error) = &result {
            // A path error may contain player data. Keep the original error local.
            let outcome = if error.is::<Cancelled>() {
                crate::diagnostics::Outcome::Stopped
            } else {
                crate::diagnostics::Outcome::Failed("Native play could not start.".into())
            };
            self.history.lock().unwrap().end(attempt, outcome);
        }
        result
    }

    // Sample Stop with the nonblocking poll, before final writes and UI events.
    fn native_poll(
        &self, poll: impl FnOnce() -> std::io::Result<Option<ExitStatus>>,
    ) -> (Result<Option<ExitStatus>>, bool) {
        let active = self.active.lock().unwrap();
        let result = poll().map_err(anyhow::Error::from);
        // The waiting game signals this same launch event if the first-run prompt was closed.
        let closed = matches!(&result, Ok(Some(exit)) if exit.success())
            && active.native_stop.as_ref().is_some_and(|event| {
                use windows::Win32::{Foundation::WAIT_OBJECT_0, System::Threading::WaitForSingleObject};
                // SAFETY: the active operation owns the event under this lock.
                unsafe { WaitForSingleObject(HANDLE(event.as_raw_handle()), 0) == WAIT_OBJECT_0 }
            });
        (result, active.cancelled || closed)
    }

    fn launch_native(
        &self, slot: &mut Option<(EndOnPanic, Operation)>, app: AppHandle, base: &Path,
        config: Config, shared: Option<&crate::bindings::Source>,
    ) -> Result<()> {
        // The separate play button must respect the same startup limits as Renderer.
        let hardware = crate::hardware::detect();
        // Standalone play does not forward the hosted launcher’s custom environment.
        if let Some(why) = super::hosted::refused(&hardware.arch, &hardware.os, false) {
            anyhow::bail!(why);
        }
        let launcher = crate::shortcut::launcher_path(&app)?;
        let state = app.state::<crate::Launcher>();
        let root = crate::gbt_bridge::runtime_root(&state, &config, Kind::Play)?;
        let mut installation = crate::instance::lock_runner(&app, &root, &launcher)?;
        let helper = crate::native_helper(&config.paths.larp_exe).context("Missing native package")?;
        let mut saved = Config::read_saved(base)?.context("Save the active profile first")?;
        saved.migrate_rain_fix();
        ensure!(
            saved.active_profile == config.active_profile
                && saved.paths.game_dir == config.paths.game_dir
                && saved.paths.data_dir == config.paths.data_dir
                && saved.paths.bindings == config.paths.bindings
                && saved.paths.mods_dir == config.paths.mods_dir
                && saved.paths.larp_exe == config.paths.larp_exe
                && saved.launch == config.launch,
            "Save the active profile before native play"
        );
        config::validate_path("gameDir", &saved.paths.game_dir)?;
        // As for hosted play, ignore NVIDIA choices on other adapters for this run only.
        configure_for_vendor(&mut saved, Kind::Play, hardware.vendor_id)?;
        // The separate button always starts Native, even from a Normal profile.
        let mut defaults = saved.launch.clone();
        defaults.renderer = "native".into();
        defaults.console = "series-x".into();
        let attempt = slot.as_ref().unwrap().0.attempt;
        self.history.lock().unwrap().snapshot(attempt, &defaults, None);
        let (id, stop) = stop_event()?;
        let shortcuts = Channel::connect(&id, Some(launch_defaults(&saved))).ok();
        let mut cmd = play_command(&helper, &saved, &id, base, shared)?;
        let requested = gpu_details::requested(&cmd);
        if gpu_details::apply(&mut cmd, Kind::Play, &saved.launch, base, requested.as_deref()) {
            self.history.lock().unwrap().adjusted(attempt, "LARP_D3D12_DRED=hw (after a graphics failure)");
        }
        desktop_packages(&mut cmd, &saved.launch, &hardware.arch);
        cmd.current_dir(helper.parent().unwrap())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        {
            let mut active = self.active.lock().unwrap();
            ensure!(!active.cancelled, Cancelled);
            active.native_stop = Some(stop);
            active.native_shortcuts = shortcuts;
        }
        let since = SystemTime::now();
        let mut child = installation.spawn(cmd)?;
        let pid = child.id();
        let (ends, operation) = slot.take().expect("reserved native play");
        let base = base.to_owned();
        let auto_minimize = saved.launch.auto_minimize;
        let mut status = Status::starting(Kind::Play);
        status.waiting_for_game = true;
        emit_native(&app, &status);
        tauri::async_runtime::spawn_blocking(move || {
            let guard = ends;
            let stdout = child.stdout.take().unwrap();
            let stderr = child.stderr.take().unwrap();
            let (send, receive) = mpsc::sync_channel(32);
            thread::spawn(move || read_lines(stdout, "stdout", send));
            let errors = thread::spawn(move || failure_output(stderr));
            let mut play = DesktopPlay::default();
            let mut minimized = None;
            let interval = Duration::from_millis(60);
            let (result, stopped) = loop {
                let line = match receive.recv_timeout(interval) {
                    Ok(line) => Some(line),
                    Err(mpsc::RecvTimeoutError::Timeout) => None,
                    Err(mpsc::RecvTimeoutError::Disconnected) => {
                        thread::sleep(interval);
                        None
                    }
                };
                let (poll, cancelled) = operation.0.native_poll(|| child.try_wait());
                let now = Instant::now();
                if matches!(poll, Ok(None))
                    && !cancelled
                    && play.confirmed(line.as_ref(), &operation.0, &base, now)
                {
                    status.waiting_for_game = false;
                    emit_native(&app, &status);
                    if auto_minimize && let Some(window) = app.get_webview_window("main")
                        && !window.is_minimized().unwrap_or(true) && window.minimize().is_ok()
                    {
                        minimized = Some(window);
                    }
                }
                if play.observe(now, &poll) {
                    let _ = app.emit("playtime-changed", ());
                }
                match poll {
                    Ok(None) => continue,
                    Ok(Some(exit)) => break (Ok(exit), cancelled),
                    Err(error) => break (Err(error), cancelled),
                }
            };
            if let Some(window) = minimized {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            if result.is_ok() {
                installation.reaped();
            } else {
                thread::spawn(move || { let _ = child.wait(); });
            }
            drop(installation);
            let outcome = native_outcome(&mut status, stopped, &result);
            native_details_after_run(&base, &saved.launch, requested.as_deref(), stopped, &result);
            let message = if status.failed && result.is_ok() {
                play_failure(&errors.join().unwrap_or_default(), pid, since, crate::native_log_folder().as_deref())
            } else {
                String::new()
            };
            guard.history.lock().unwrap().end(guard.attempt, outcome);
            operation.finish(status, message, |event| emit_native(&app, event));
        });
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn older_helpers_can_confirm_start_only_through_the_live_menu_key() {
        let dir = tempfile::tempdir().unwrap();
        let runner = Runner::default();
        let _operation = runner.reserve(Kind::Play).unwrap();
        let (id, _stop) = stop_event().unwrap();
        let desktop = Channel::connect(&id, Some(Defaults::default())).unwrap();
        runner.active.lock().unwrap().native_shortcuts = Some(desktop);
        let mut play = DesktopPlay::default();
        let at = Instant::now();
        assert!(!play.confirmed(None, &runner, dir.path(), at));
        let game = Channel::connect(&id, None).unwrap();
        game.report(0x79).unwrap();
        assert!(!play.confirmed(None, &runner, dir.path(), at));
        assert!(play.confirmed(None, &runner, dir.path(), at + Duration::from_secs(1)));
        assert!(!play.confirmed(None, &runner, dir.path(), at + Duration::from_secs(2)));
    }

    #[test]
    fn helper_startup_does_not_count_and_restarts_keep_one_clock() {
        use std::os::windows::process::ExitStatusExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("playtime.json");
        let start = Instant::now();
        let at = |s| start + Duration::from_secs(s);
        let line = |source, value: &str| Line { source, text: value.into() };
        let runner = Runner::default();
        let mut play = DesktopPlay::default();
        for event in [
            line("stdout", "Preparing now."),
            line("stderr", "Starting the game."),
            line("stdout", "log: Starting the game."),
        ] {
            assert!(!play.confirmed(Some(&event), &runner, dir.path(), at(0)));
        }
        assert!(!play.observe(at(120), &Ok(Some(ExitStatus::from_raw(1)))));
        assert!(!path.exists());
        let started = line("stdout", "Starting the game.");
        assert!(play.confirmed(Some(&started), &runner, dir.path(), at(200)));
        assert!(!play.confirmed(Some(&started), &runner, dir.path(), at(214)));
        for sec in [220, 240] {
            assert!(!play.observe(at(sec), &Ok(None)));
        }
        assert!(play.observe(at(260), &Ok(None)));
        let record = || serde_json::from_slice::<serde_json::Value>(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(record()["totalSeconds"], 60);
        assert!(play.observe(at(268), &Ok(Some(ExitStatus::from_raw(1)))));
        assert_eq!(record()["lastSessionSeconds"], 68);
        assert!(!play.observe(at(269), &Ok(None)));
    }

    #[test]
    fn native_attempts_preserve_the_previous_failure_without_private_data() {
        let dir = tempfile::tempdir().unwrap();
        let runner = Runner::default();
        let report = || crate::diagnostics::report_for_tests(
            &Config::default(), dir.path(), &runner.history.lock().unwrap()
        );
        let failure = runner.native_attempt(|_| anyhow::bail!("private folder")).unwrap_err();
        assert_eq!(failure.to_string(), "private folder");
        assert!(!runner.busy());
        runner.native_attempt(|_| {
            runner.stop()?;
            runner.check_cancelled()
        }).unwrap_err();
        let text = report();
        assert!(text.contains("Latest attempt: #2 Play, "));
        assert!(text.contains(", stopped from the launcher"));
        assert!(text.contains("Last failed attempt: #1 Play, "));
        assert!(text.contains("failed: Native play could not start."));
        assert!(text.contains("Play native (Series X)"));
        assert!(!text.contains("private folder"));
        let panicked = runner.clone();
        assert!(thread::spawn(move || panicked.native_attempt(|_| panic!("private panic"))).join().is_err());
        assert!(!runner.busy());
        let text = report();
        assert!(text.contains("Latest attempt: #3 Play, "));
        assert!(text.contains("The launcher stopped this operation after an internal error."));
        assert!(!text.contains("private panic") && !text.contains("still running"));
    }

    #[test]
    fn stop_during_final_playtime_save_cannot_hide_an_observed_failure() {
        use std::os::windows::process::ExitStatusExt;
        let runner = Runner::default();
        let _operation = runner.reserve(Kind::Play).unwrap();
        let (poll, stopped) = runner.native_poll(|| Ok(Some(ExitStatus::from_raw(7))));
        runner.stop().unwrap();
        let mut status = Status::starting(Kind::Play);
        let outcome = native_outcome(&mut status, stopped, &poll.map(Option::unwrap));
        assert!(matches!(outcome, crate::diagnostics::Outcome::Failed(_)));
        assert!(!status.cancelled && status.failed);
    }

    #[test]
    fn separate_gpu_diagnostics_ignore_a_closed_preparation_window() {
        use std::os::windows::process::ExitStatusExt;
        let dir = tempfile::tempdir().unwrap();
        let runner = Runner::default();
        let _operation = runner.reserve(Kind::Play).unwrap();
        let (_, event) = stop_event().unwrap();
        signal(&event).unwrap();
        runner.active.lock().unwrap().native_stop = Some(event);
        let launch = config::LaunchOptions::default();
        assert!(gpu_details::after_run(dir.path(), &launch, None, Some("gpu")));
        let (poll, stopped) = runner.native_poll(|| Ok(Some(ExitStatus::from_raw(0))));
        assert!(stopped);
        native_details_after_run(dir.path(), &launch, None, stopped, &poll.map(Option::unwrap));
        for _ in 0..3 {
            assert!(gpu_details::apply(&mut Command::new("helper"), Kind::Play, &launch, dir.path(), None));
            gpu_details::after_run(dir.path(), &launch, None, None);
        }
        assert!(!runner.native_poll(|| Ok(Some(ExitStatus::from_raw(23)))).1);
    }

    #[test]
    fn native_stop_preserves_wait_errors_and_bounds_private_output() {
        use std::os::windows::process::ExitStatusExt;
        use crate::diagnostics::Outcome;
        for stopped in [false, true] {
            let mut status = Status::starting(Kind::Play);
            for code in [0, 1] {
                let outcome = native_outcome(&mut status, stopped, &Ok(ExitStatus::from_raw(code)));
                assert_eq!(matches!(outcome, Outcome::Stopped), stopped);
                assert_eq!(status.cancelled, stopped);
                assert_eq!(status.failed, !stopped && code != 0);
                assert_eq!(matches!(outcome, Outcome::Finished), !stopped && code == 0);
            }
            let result = Err(anyhow::anyhow!("private wait failure"));
            let outcome = native_outcome(&mut status, stopped, &result);
            assert!(status.failed && !status.cancelled);
            assert!(matches!(outcome, Outcome::Failed(why) if why == "Native play failed."));
        }
        let mut input = std::io::Cursor::new(vec![b'x'; 200_000]);
        assert_eq!(failure_output(&mut input).len(), 2048);
        assert_eq!(input.position(), 200_000);
    }

    #[test]
    fn native_failures_do_not_forward_stderr() {
        for (error, code) in [
            (
                "Unsupported native resolution. Select Default",
                "resolution",
            ),
            (
                "Run native prepare first\r\nNative launch stopped.",
                "prepare",
            ),
            ("Invalid native generation. Run prepare again.", "prepare"),
            (
                "Native inputs or settings changed. Run prepare again. For NVIDIA support, use prepare --nvidia.",
                "prepare",
            ),
            (
                "Native files are incomplete or damaged. Run prepare again.",
                "prepare",
            ),
            (
                "Missing or changed direct3d runtime. Run prepare again.",
                "prepare",
            ),
            (
                "Missing or changed nvidia runtime. Run prepare again.",
                "prepare",
            ),
            ("Missing or changed amd runtime. Run prepare again.", "prepare"),
            ("Missing or changed intel runtime. Run prepare again.\r\nprivate", "prepare"),
            ("Missing or changed amd runtime. Run prepare again. private", ""),
            ("Missing or changed unknown runtime. Run prepare again.", ""),
            (
                "Cannot query graphics settings. \nNative cannot start on Radeon RX 6000 cards yet. Use the Legacy renderer.",
                "rx6000",
            ),
            (
                "Cannot query graphics settings. Other driver message",
                "graphics",
            ),
            ("Native game exited with exit code: 9", "game"),
            (
                "private\nNative cannot start on Radeon RX 6000 cards yet.",
                "",
            ),
            ("", ""),
        ] {
            assert_eq!(play_failure(error.as_bytes(), 42, UNIX_EPOCH, None), code);
        }
    }

    #[test]
    fn incomplete_log_is_not_a_game_exit() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("play-42.log");
        let error = b"Play log for this launch: %LOCALAPPDATA%\\VodkaContinued\\Native\\play-42.log\r\nThe play log may be incomplete.\r\nWrite failed";
        let classify = |since| play_failure(error, 42, since, Some(folder.path()));
        assert_eq!(classify(UNIX_EPOCH), "partial");
        fs::write(&path, b"partial output").unwrap();
        assert_eq!(classify(UNIX_EPOCH), "partial:play-42.log");
        assert_eq!(
            classify(SystemTime::now() + Duration::from_secs(60)),
            "partial"
        );
    }

    #[test]
    fn only_an_existing_nonempty_log_from_this_helper_is_named() {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path();
        let classify = |name: &str, since| {
            let text = format!(
                "Play log for this launch: %LOCALAPPDATA%\\VodkaContinued\\Native\\{name}\r\nNative game exited with exit code: 9"
            );
            play_failure(text.as_bytes(), 42, since, Some(root))
        };
        for name in ["play-42.log", "play-42-123.log"] {
            let path = root.join(name);
            assert_eq!(classify(name, UNIX_EPOCH), "game");
            fs::write(&path, b"").unwrap();
            assert_eq!(classify(name, UNIX_EPOCH), "game");
            fs::write(&path, b"fixture").unwrap();
            assert_eq!(classify(name, UNIX_EPOCH), format!("log:{name}"));
            assert_eq!(
                classify(name, SystemTime::now() + Duration::from_secs(60)),
                "game"
            );
        }
        for name in [
            "play-420.log",
            "play-42-.log",
            "play-42-other.log",
            "play-42.log.exe",
        ] {
            fs::write(root.join(name), b"fixture").unwrap();
            assert_eq!(classify(name, UNIX_EPOCH), "game");
        }
        assert_eq!(classify("play-42-../play-42.log", UNIX_EPOCH), "game");
    }

    #[test]
    fn separate_native_uses_the_desktop_hook_policy_and_preserves_the_profile() {
        let options = |config: &Config, vendor, arch| {
            let mut saved = config.clone();
            configure_for_vendor(&mut saved, Kind::Play, vendor).unwrap();
            let mut cmd = Command::new("unused");
            desktop_packages(&mut cmd, &saved.launch, arch);
            cmd.get_args().map(|v| v.to_str().unwrap().to_owned()).collect::<Vec<_>>()
        };
        let mut config = Config::default();
        let rtx = Some(0x10de);
        for arch in ["turing", "ampere", "ada", "blackwell", "unknown"] {
            let minimum = match arch {
                "turing" | "ampere" => Some("2"),
                "ada" => Some("3"),
                _ => None,
            };
            for enabled in [false, true] {
                config.launch.use_mfg_unlocker = enabled;
                for &mode in config::DLSS_INT8_MODES {
                    config.launch.dlss_int8 = mode.into();
                    let fg = minimum == Some("2") && mode != "off";
                    let mut want = Vec::new();
                    if let Some(rate) = minimum.filter(|_| enabled && !fg) {
                        want.extend(["--desktop-mfg-from", rate]);
                    }
                    if mode != "off" {
                        want.extend([if fg { "--desktop-int8-fg" } else { "--desktop-int8" }, mode]);
                    }
                    assert_eq!(options(&config, rtx, arch), want, "{arch} {enabled} {mode}");
                    for vendor in [Some(0x1002), Some(0x8086), None] {
                        assert!(options(&config, vendor, arch).is_empty());
                    }
                    assert_eq!(config.launch.dlss_int8, mode);
                    assert_eq!(config.launch.use_mfg_unlocker, enabled);
                }
            }
        }
        let custom = tempfile::tempdir().unwrap();
        config.launch.mfg_unlocker = custom.path().join("custom path.dll");
        config.launch.dlss_int8 = "off".into();
        assert_eq!(options(&config, rtx, "ada"), ["--desktop-mfg-from", "3"], "a file that is gone is left out");
        fs::write(&config.launch.mfg_unlocker, []).unwrap();
        assert_eq!(options(&config, rtx, "ada"), [
            "--desktop-mfg-from", "3", "--desktop-mfg-file", config.launch.mfg_unlocker.to_str().unwrap(),
        ]);
        assert!(options(&config, rtx, "blackwell").is_empty());
    }

    #[test]
    fn generation_follows_the_last_valid_active_profile_choices() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        let empty = [UNSET; GENERATION.len()];
        assert_eq!(profile_defaults(dir).generation, empty);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        for (rate, extra) in [("off", 0), ("2x", 1), ("3x", 2), ("4x", 3), ("5x", 4), ("6X", 5)] {
            for (provider, code) in [("auto", 0), ("dlss", 1), ("fsr", 2), ("XeSS", 3)] {
                let text = format!("\u{feff}frame_generation = {rate} ; old\nframe_generator = {provider} # saved\n");
                std::fs::write(&path, &text).unwrap();
                assert_eq!(profile_defaults(dir).generation, [extra, code], "{text}");
                assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
            }
        }
        for (text, expected) in [
            ("frame_generation = 5x\nframe_generation = 7x\nframe_generator = invalid", [4, UNSET]),
            ("frame_generation = 2x\nframe_generation = 6x", [5, UNSET]),
            ("frame_generation = 5x\nframe_generation = off", [0, UNSET]),
            ("frame_generation = 4.0\nframe_generator = 3", [4, 3]),
            ("frame_generation = 5\nframe_generator = 0", [5, 0]),
            ("frame_generation = 6\nframe_generator = 5", empty),
            ("frame_generation = 6x\nframe_generation = default\nframe_generator = fsr\nframe_generator = default", empty),
        ] {
            std::fs::write(&path, text).unwrap();
            assert_eq!(profile_defaults(dir).generation, expected, "{text}");
        }
    }

    #[test]
    fn latency_passes_explicit_desktop_values_and_leaves_default_choices_unset() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        let empty = [UNSET; LATENCY.len()];
        assert_eq!(profile_defaults(dir).latency, empty);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        for (text, expected) in [
            ("reflex = off", [0, UNSET]),
            ("reflex = on", [1, UNSET]),
            ("reflex = boost", [2, UNSET]),
            ("anti_lag = off", [UNSET, 0]),
            ("anti_lag = on", [UNSET, 1]),
            ("reflex = boost\nreflex = off\nanti_lag = off", [0, 0]),
            ("reflex = 2\nanti_lag = 1", [2, 1]),
            ("reflex = on\nreflex = default\nanti_lag = invalid", empty),
        ] {
            std::fs::write(&path, text).unwrap();
            assert_eq!(profile_defaults(dir).latency, expected, "{text}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        }
    }

    #[test]
    fn image_quality_passes_explicit_desktop_values_and_leaves_default_choices_unset() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        let empty = [UNSET; IMAGE_QUALITY.len()];
        assert_eq!(profile_defaults(dir).image_quality, empty);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let mut count = 0;
        for (index, (key, unit)) in IMAGE_QUALITY.into_iter().enumerate() {
            let def = settings::SETTINGS.iter().find(|d| d.key == key).unwrap();
            for choice in def.choices {
                let text = format!("[picture]\n{key} = {}\n", choice.text);
                std::fs::write(&path, &text).unwrap();
                let mut expected = empty;
                expected[index] = (choice.value * f64::from(unit)).round() as u8;
                assert_eq!(profile_defaults(dir).image_quality, expected, "{text}");
                assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
                count += 1;
            }
            for value in ["default", "invalid"] {
                std::fs::write(&path, format!("[picture]\n{key} = {value}\n")).unwrap();
                assert_eq!(profile_defaults(dir).image_quality, empty, "{key} = {value}");
            }
        }
        assert_eq!(count, 26);
        std::fs::write(&path, "[picture]\nupscaler = dlss\nupscaler_mode = quality\n\
            upscaler_sharpening = off\nupscaler_sharpener = rcas\nray_reconstruction = off\n").unwrap();
        assert_eq!(profile_defaults(dir).image_quality, [1, 67, 0, 0, 0]);
        std::fs::write(&path, "upscaler = xess\nupscaler = off\nupscaler_mode = auto\n").unwrap();
        assert_eq!(profile_defaults(dir).image_quality, [0, UNSET, UNSET, UNSET, UNSET]);
    }

    #[test]
    fn raw_reflections_use_the_active_profile_without_rewriting_it() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        assert_eq!(profile_defaults(dir).raw_reflections, None);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        for (value, expected) in [("off", Some(false)), ("on", Some(true)), ("default", None), ("invalid", None)] {
            let text = format!("[picture]\nraw_reflections = {value}\n");
            std::fs::write(&path, &text).unwrap();
            assert_eq!(profile_defaults(dir).raw_reflections, expected, "{value}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        }
    }

    #[test]
    fn native_neural_preferences_include_auto_and_explicit_zero_but_skip_absent_values() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        let empty = [UNSET; NEURAL.len()];
        assert_eq!(profile_defaults(dir).neural, empty);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let mut count = 0;
        for (index, (key, unit)) in NEURAL.into_iter().enumerate() {
            let def = settings::SETTINGS.iter().find(|d| d.key == key).unwrap();
            for choice in def.choices {
                let text = format!("[picture]\n{key} = {}\n", choice.text);
                std::fs::write(&path, &text).unwrap();
                let mut expected = empty;
                expected[index] = neural_code(choice.value, unit);
                assert_ne!(expected[index], UNSET);
                assert_eq!(profile_defaults(dir).neural, expected, "{text}");
                assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
                count += 1;
            }
            for value in ["default", "invalid"] {
                std::fs::write(&path, format!("[picture]\n{key} = {value}\n")).unwrap();
                assert_eq!(profile_defaults(dir).neural, empty, "{key} = {value}");
            }
        }
        assert_eq!(count, 38);
        std::fs::write(&path, "[picture]\nneural_rendering = off\nneural_rendering_skin_detail = auto\n").unwrap();
        let values = profile_defaults(dir).neural;
        assert_eq!((values[0], values[7]), (0, 101));
    }

    #[test]
    fn native_screen_effects_only_inherit_explicit_desktop_choices() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        let empty = [UNSET; EFFECTS.len()];
        assert_eq!(profile_defaults(dir).effects, empty);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        for (index, (key, _)) in EFFECTS.into_iter().enumerate() {
            for (value, want) in [("off", 0), ("on", 1), ("default", UNSET), ("invalid", UNSET)] {
                let text = format!("[picture]\n{key} = {value}\n");
                std::fs::write(&path, &text).unwrap();
                let mut expected = empty;
                expected[index] = want;
                assert_eq!(profile_defaults(dir).effects, expected, "{key} = {value}");
                assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
            }
        }
    }

    #[test]
    fn native_lamp_shadows_follow_the_active_profile_without_writing_it() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        assert_eq!(profile_defaults(dir).shadow_smoothing, None);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        for (mode, expected) in [("off", Some(false)), ("on", Some(true)), ("default", None), ("bad", None)] {
            let ini = format!("[picture]\nshadow_smoothing = {mode}\n");
            std::fs::write(&path, &ini).unwrap();
            assert_eq!(profile_defaults(dir).shadow_smoothing, expected);
            assert_eq!(std::fs::read_to_string(&path).unwrap(), ini);
        }
    }

    #[test]
    fn native_warp_distinguishes_off_default_and_every_reach() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        assert_eq!(profile_defaults(dir).warp, [UNSET; 2]);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        for (mode, reach, expected) in [
            ("off", "1.0", [0, 10]), ("on", "1.5", [1, 15]),
            ("on", "1.9", [1, 19]), ("on", "2.5", [1, 25]),
            ("on", "3.0", [1, 30]), ("on", "4.0", [1, 40]),
            ("default", "default", [UNSET, UNSET]), ("unknown", "NaN", [UNSET, UNSET]),
        ] {
            let ini = format!("[picture]\nframe_warp = {mode}\nframe_warp_reach = {reach}\n");
            std::fs::write(&path, &ini).unwrap();
            assert_eq!(profile_defaults(dir).warp, expected, "{ini}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), ini);
        }
    }

    #[test]
    fn separate_play_carries_explicit_picture_choices_without_writing_the_profile() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        let unset = [UNSET; PICTURE.len()];
        assert_eq!(profile_defaults(dir).picture, unset);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let ini = concat!(
            "\u{feff}[picture]\ndisplay_mode=windowed\ngamma=30\nframe_pacing=off\n",
            "texture_detail=2 levels down\ntexture_sharpness=soft\nanisotropic_filtering=on\n",
            "full_reflections=off\ncolor_filter=75% ; saved\nmotion_blur=on\nmotion_blur_scale=0.75\n",
            "motion_blur_limit=24\nscaling_mode=29/30\ntaa=0\nsync_interval=4\n",
        );
        std::fs::write(&path, ini).unwrap();
        assert_eq!(profile_defaults(dir).picture, [0, 30, 0, 2, 1, 16, 0, 75, 1, 3, 24, 10, 0, 4]);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), ini);
        let mut reset = ini.to_owned();
        for (key, _) in PICTURE {
            reset.push_str(&format!("{key}=default\n{key}=-1\n"));
        }
        std::fs::write(&path, reset).unwrap();
        assert_eq!(profile_defaults(dir).picture, unset);
        std::fs::write(&path, "anisotropic_filtering=off\ncolor_filter=0%\ncolor_filter=-25%\nmotion_blur_scale=1.5\n").unwrap();
        let picture = profile_defaults(dir).picture;
        assert_eq!((picture[5], picture[7], picture[9]), (0, 0, 6));
    }

    #[test]
    fn separate_play_carries_draw_and_density_from_the_active_profile() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, "").unwrap();
        let empty = profile_defaults(dir);
        let text = "[picture]\ndraw_scale = 125%\ncrowd_density = 0%\ntraffic_density = 85%\n";
        std::fs::write(&path, text).unwrap();
        assert_ne!(profile_defaults(dir), empty);
        assert_eq!(profile_defaults(dir).world, [125, 0, 85]);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        let mut count = 0;
        for (index, (key, unit)) in WORLD.into_iter().enumerate() {
            let def = settings::SETTINGS.iter().find(|d| d.key == key).unwrap();
            for choice in def.choices {
                let ini = format!("[picture]\n{key} = {}\n", choice.text);
                std::fs::write(&path, &ini).unwrap();
                let mut expected = [UNSET; WORLD.len()];
                expected[index] = (choice.value * f64::from(unit)).round() as u8;
                assert_eq!(profile_defaults(dir).world, expected, "{ini}");
                assert_eq!(std::fs::read_to_string(&path).unwrap(), ini);
                count += 1;
            }
            for invalid in ["invalid", "default", "55%", "155%"] {
                std::fs::write(&path, format!("{key} = {invalid}\n")).unwrap();
                assert_eq!(profile_defaults(dir).world, empty.world);
            }
        }
        assert_eq!(count, 33);
        std::fs::write(&path, "draw_scale = 20%\ncrowd_density = 0%\ncrowd_density = default\ntraffic_density = 1.5\n").unwrap();
        assert_eq!(profile_defaults(dir).world, [20, UNSET, 150]);
    }

    #[test]
    fn native_camera_uses_the_active_profile_without_modifying_it() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        assert_eq!(profile_defaults(dir).camera, [None, None]);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        for (view, fov, expected) in [
            ("off", "70", [Some(0), Some(70)]),
            ("on", "91", [Some(1), Some(91)]),
            ("vehicles", "120", [Some(2), Some(120)]),
            ("default", "default", [None, None]),
            ("unknown", "121", [None, None]),
        ] {
            let ini = format!("[picture]\nfirst_person = {view}\nfirst_person_fov = {fov}\n");
            std::fs::write(&path, &ini).unwrap();
            assert_eq!(profile_defaults(dir).camera, expected, "{ini}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), ini);
        }
    }

    #[test]
    fn native_frame_cap_uses_the_active_profile_in_fps() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        assert_eq!(profile_defaults(dir).frame_rate, None);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        for (text, expected) in [
            ("25", Some(25)), ("30", Some(30)), ("60", Some(60)), ("120", Some(120)),
            ("default", None), ("0", None), ("-1", None),
        ] {
            let ini = format!("[picture]\nframe_rate = {text}\n");
            std::fs::write(&path, &ini).unwrap();
            assert_eq!(profile_defaults(dir).frame_rate, expected, "{text}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), ini);
        }
    }

    #[test]
    fn native_hdr_defaults_use_only_the_active_title_settings() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        assert_eq!(profile_defaults(dir).hdr, [None; HDR.len()]);
        assert!(!path.exists());
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let ini = "[picture]\nhdr=on\nhdr_peak_brightness=4000\nhdr_black_level=0\nhdr_brightness=75\nhdr_paper_white=500\n";
        std::fs::write(&path, ini).unwrap();
        assert_eq!(profile_defaults(dir).hdr, [Some(1), Some(4000), Some(0), Some(75), Some(500)]);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), ini);
        let next = "hdr=off\nhdr_peak_brightness=9999\nhdr_brightness=20\nhdr_brightness=default\nhdr_paper_white=203\n";
        std::fs::write(&path, next).unwrap();
        assert_eq!(profile_defaults(dir).hdr, [Some(0), None, None, None, Some(203)]);
        for (i, key) in HDR.into_iter().enumerate() {
            let def = settings::SETTINGS.iter().find(|def| def.key == key).unwrap();
            for c in def.choices {
                let text = format!("{key} = {}\n", c.text);
                std::fs::write(&path, &text).unwrap();
                let mut expected = [None; HDR.len()];
                let value = c.value as u16;
                assert_eq!(f64::from(value), c.value);
                expected[i] = Some(value);
                assert_eq!(profile_defaults(dir).hdr, expected, "{text}");
            }
        }
    }

    #[test]
    fn desktop_shortcuts_follow_the_saved_profile_without_writing_it() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let path = settings::path(dir);
        let usual = Defaults {
            buttons: Some([[0; 16]; 5]),
            position: 0,
            opacity: 80,
            scale: 100,
            ..Defaults::default()
        };
        assert_eq!(profile_defaults(Path::new("relative")), Defaults::default());
        assert_eq!(profile_defaults(dir), usual);
        assert!(!path.parent().unwrap().exists());
        std::fs::create_dir(path.parent().unwrap()).unwrap();
        let ini =
            "menu_key = F2\npanel_key = PgUp\nfirst_person_key = Disabled\nperf_overlay = Simple\n";
        std::fs::write(&path, ini).unwrap();
        assert_eq!(
            profile_defaults(dir),
            Defaults {
                keys: [0x71, 0x21, 0],
                mode: 1,
                ..usual
            }
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), ini);
        std::fs::write(
            &path,
            "menu_key = F5\npanel_key = f10\nfirst_person_key = default\n",
        )
        .unwrap();
        assert_eq!(profile_defaults(dir), usual);
        for (mode, expected) in [
            ("off", 0),
            ("full", 2),
            ("default", UNSET),
            ("broken", UNSET),
        ] {
            std::fs::write(&path, format!("perf_overlay = {mode}\n")).unwrap();
            assert_eq!(
                profile_defaults(dir),
                Defaults {
                    mode: expected,
                    ..usual
                }
            );
        }
        for (value, expected) in [
            ("off", 0),
            ("auto", 1),
            ("always", 2),
            ("default", UNSET),
            ("oops", UNSET),
        ] {
            let text = format!("perf_alerts = {value}\n");
            std::fs::write(&path, &text).unwrap();
            assert_eq!(
                profile_defaults(dir),
                Defaults {
                    alerts: expected,
                    ..usual
                }
            );
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        }
        let sticks = "left_stick_sensitivity=25%\nleft_stick_curve=linear\nright_stick_sensitivity=175%\nright_stick_curve=quadratic\n";
        std::fs::write(&path, sticks).unwrap();
        assert_eq!(profile_defaults(dir), Defaults { sticks: [25, 0, 175, 1], ..usual });
        assert_eq!(std::fs::read_to_string(&path).unwrap(), sticks);
        std::fs::write(&path, "left_stick_sensitivity=30%\nright_stick_curve=cubic\n").unwrap();
        assert_eq!(profile_defaults(dir), usual);
        let buttons = "[controller]\ncontroller_remap_cross=triangle / Y\ncontroller_remap_fly_l1=R1 / RB\ncontroller_remap_drone_r2=bad\n";
        std::fs::write(&path, buttons).unwrap();
        let mut expected = [[0; 16]; 5];
        expected[0][0] = 4;
        expected[3][4] = 6;
        assert_eq!(profile_defaults(dir), Defaults { buttons: Some(expected), ..usual });
        assert_eq!(std::fs::read_to_string(&path).unwrap(), buttons);
        let edge = "[controller]\ncontroller_edge_left_paddle=touchpad click\ncontroller_edge_right_paddle=off\ncontroller_edge_left_fn=7\ncontroller_edge_right_fn=bad\n";
        std::fs::write(&path, edge).unwrap();
        assert_eq!(profile_defaults(dir), Defaults { edge: [16, 0, 7, UNSET], ..usual });
        assert_eq!(std::fs::read_to_string(&path).unwrap(), edge);
        let touch = "[controller]\ncontroller_touchpad=swipes\ncontroller_touchpad_sensitivity=10\ncontroller_touchpad_invert=on\ncontroller_swipe_up=off\ncontroller_swipe_right_hold=touchpad click\ncontroller_swipe_left=bad\n";
        std::fs::write(&path, touch).unwrap();
        assert_eq!(profile_defaults(dir), Defaults {
            touch: [3, 60, 1, 0, UNSET, UNSET, UNSET, UNSET, UNSET, UNSET, 16],
            ..usual
        });
        assert_eq!(std::fs::read_to_string(&path).unwrap(), touch);
        let pad = "[controller]\ncontroller_connection=usb\ncontroller_vibration_strength=7\ncontroller_haptics_boost=high\ncontroller_trigger_strength=13\ncontroller_speaker=off\ncontroller_light_bar=bad\n";
        std::fs::write(&path, pad).unwrap();
        let mut dualsense = [UNSET; DUALSENSE.len()];
        dualsense[..4].copy_from_slice(&[2, 7, 31, 13]);
        dualsense[9] = 0;
        assert_eq!(profile_defaults(dir), Defaults { dualsense, ..usual });
        assert_eq!(std::fs::read_to_string(&path).unwrap(), pad);
        let appearance = "panel_position=bottom-center\npanel_scale=125%\noverlay_opacity=55%\n";
        std::fs::write(&path, appearance).unwrap();
        assert_eq!(
            profile_defaults(dir),
            Defaults {
                position: 5,
                opacity: 55,
                scale: 125,
                ..usual
            }
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), appearance);
        std::fs::write(
            &path,
            "panel_position=middle\npanel_scale=90%\noverlay_opacity=2%\n",
        )
        .unwrap();
        assert_eq!(profile_defaults(dir), usual);
        for key in [0, 0x74, 0x78, UNSET] {
            assert_eq!(menu_label(key), None);
        }
        for (key, label) in [
            (0x70, "F1"),
            (0x71, "F2"),
            (0x72, "F3"),
            (0x73, "F4"),
            (0x79, "F10"),
        ] {
            assert_eq!(menu_label(key).as_deref(), Some(label));
        }
    }

    #[test]
    fn shader_progress_uses_the_active_launch_even_without_title_settings() {
        let mut saved = Config::default();
        saved.paths.data_dir = "relative".into();
        assert!(!launch_defaults(&saved).hide_pipeline_banner);
        saved.launch.hide_pipeline_banner = true;
        let frozen = launch_defaults(&saved);
        saved.launch.hide_pipeline_banner = false;
        assert!(frozen.hide_pipeline_banner);
        assert!(!launch_defaults(&saved).hide_pipeline_banner);
        assert_eq!(frozen.alerts, UNSET);
    }

    #[test]
    fn separate_play_uses_the_same_game_options_as_hosted_play() {
        let dir = tempfile::tempdir().unwrap();
        let mut saved = Config::default();
        saved.paths.game_dir = dir.path().join("game");
        saved.paths.data_dir = dir.path().join("data");
        for active in [true, false] {
            saved.launch.ultimate_edition = active;
            saved.launch.vice_city_pack = active;
            saved.launch.subrender_workers = if active { 6 } else { 0 };
            saved.launch.game_language = if active { "es-MX" } else { "auto" }.into();
            saved.launch.allow_tearing = !active;
            saved.launch.kept_mips_mb = active.then_some(384);
            saved.launch.vsync = active;
            saved.launch.mip_bias = active.then_some(-0.5);
            saved.launch.resizable_bar = !active;
            saved.launch.no_letterbox = active;
            saved.launch.async_compute = !active;
            saved.theme.preset = "paper".into();
            saved.theme.colors.insert("accent".into(), "#abcdef".into());
            saved.launch.lazy_pipelines = !active;
            saved.launch.custom_env = "larp_sl_reflex_limit=40;LARP_ALLOW_TAA_OFF=1;LARP_SL_UNKNOWN=1;LARP_KEPT_TEXTURES_MB=256".into();
            let cmd = play_command(Path::new("helper"), &saved, "id", dir.path(), None).unwrap();
            assert_eq!(cmd.get_args().any(|arg| arg == "--warmup-learned"), active);
            for (key, value) in [("LARP_OVERLAY_THEME", "paper;accent=#abcdef"),
                ("LARP_SL_REFLEX_LIMIT", "40"), ("LARP_ALLOW_TAA_OFF", "1"), ("LARP_KEPT_TEXTURES_MB", "256")] {
                assert!(cmd.get_envs().any(|(k, v)| k == key && v == Some(std::ffi::OsStr::new(value))), "{key}");
            }
            assert!(!cmd.get_envs().any(|(key, _)| key == "LARP_SL_UNKNOWN"));
            for (key, value) in [
                ("LARP_KEPT_MIPS_MB", "384"),
                ("LARP_GAME_LANGUAGE", "es-MX"), ("LARP_NO_TEARING", "1"),
                ("LARP_SUBRENDER_WORKERS", "6"), ("LARP_OWNED", "9PN4LLBR8RCH,9PLVSSH8849X"),
                ("LARP_VSYNC", "1"), ("LARP_MIP_BIAS", "-0.5"), ("LARP_RESIZABLE_BAR", "off"),
                ("LARP_NO_LETTERBOX", "1"), ("LARP_ASYNC_COMPUTE", "0"),
            ] {
                let actual = cmd.get_envs().find(|(k, _)| *k == key).map(|(_, v)| v);
                assert_eq!(actual, Some(active.then(|| std::ffi::OsStr::new(value))), "{key}");
            }
        }
    }

    #[test]
    fn separate_play_forwards_the_active_display_or_clears_it_for_last_used() {
        let dir = tempfile::tempdir().unwrap();
        let mut saved = Config::default();
        saved.paths.game_dir = dir.path().join("game");
        saved.paths.data_dir = dir.path().join("data");
        let id = r"\\?\DISPLAY#TEST#uid2";
        for (choice, expected) in [("last", None), ("invalid", None), ("primary", Some("primary")), (id, Some(id))] {
            saved.launch.game_display = choice.into();
            let cmd = play_command(Path::new("helper"), &saved, "id", dir.path(), None).unwrap();
            let value = cmd.get_envs().find(|(k, _)| *k == "LARP_DISPLAY").map(|(_, v)| v);
            assert_eq!(value, Some(expected.map(std::ffi::OsStr::new)), "{choice}");
        }
    }

    #[test]
    fn separate_play_carries_only_the_supported_stereo_switches() {
        let dir = tempfile::tempdir().unwrap();
        let mut saved = Config::default();
        saved.paths.game_dir = dir.path().join("game");
        saved.paths.data_dir = dir.path().join("data");
        std::fs::create_dir(&saved.paths.game_dir).unwrap();
        std::fs::create_dir(&saved.paths.data_dir).unwrap();
        for stereo in ["0", "1"] {
            let options = [
                ("LARP_STEREO_AUDIO", stereo), ("LARP_SPATIAL_FRAMES", "480"), ("LARP_SPATIAL_LATENCY_MS", "40"),
                ("LARP_SPATIAL_LOG", "1"), ("LARP_SPATIAL_GAIN_DB", "-3"), ("LARP_SPATIAL_BASS_DB", "2"),
                ("LARP_SPATIAL_BASS_HZ", "95"), ("LARP_SPATIAL_LFE_DB", "0"),
            ];
            saved.launch.custom_env = format!("LARP_SPATIAL_UNLISTED=1;{}", options.map(|(k, v)| format!("{k}={v}")).join(";"));
            let cmd = play_command(Path::new("helper"), &saved, "id", dir.path(), None).unwrap();
            for (name, value) in options {
                let set = cmd.get_envs().find(|(key, _)| *key == name).and_then(|(_, v)| v?.to_str());
                assert_eq!(set, Some(value));
            }
            assert!(!cmd.get_envs().any(|(key, value)| key == "LARP_SPATIAL_UNLISTED" && value.is_some()));
        }
    }

    #[test]
    fn separate_play_preserves_both_custom_sound_values() {
        let dir = tempfile::tempdir().unwrap();
        let mut saved = Config::default();
        saved.paths.game_dir = dir.path().join("game");
        saved.paths.data_dir = dir.path().join("data");
        std::fs::create_dir(&saved.paths.game_dir).unwrap();
        std::fs::create_dir(&saved.paths.data_dir).unwrap();
        for enabled in [false, true] {
            saved.launch.steadier_sound = enabled;
            for custom in ["", "larp_audio_buffer_ms=200; LARP_AUDIO_MMCSS=off; larp_audio_priority=0"] {
                saved.launch.custom_env = custom.into();
                let cmd = play_command(Path::new("helper"), &saved, "id", dir.path(), None).unwrap();
                let priority = cmd.get_envs().find(|(key, _)| *key == "LARP_AUDIO_PRIORITY").and_then(|(_, v)| v?.to_str());
                assert_eq!(priority, (!custom.is_empty()).then_some("0"));
                for (name, value, default) in [("LARP_AUDIO_BUFFER_MS", "200", "150"), ("LARP_AUDIO_MMCSS", "off", "1")] {
                    let actual = cmd.get_envs().find(|(key, _)| *key == name).and_then(|(_, v)| v?.to_str());
                    let expected = if custom.is_empty() {
                        (enabled && std::env::var_os(name).is_none()).then_some(default)
                    } else {
                        Some(value)
                    };
                    assert_eq!(actual, expected);
                }
            }
        }
    }

    #[test]
    fn separate_play_can_show_the_intro_videos() {
        let dir = tempfile::tempdir().unwrap();
        let mut saved = Config::default();
        saved.paths.game_dir = dir.path().join("game");
        saved.paths.data_dir = dir.path().join("data");
        std::fs::create_dir(&saved.paths.game_dir).unwrap();
        std::fs::create_dir(&saved.paths.data_dir).unwrap();
        for skip in [true, false] {
            saved.launch.skip_intro = skip;
            let cmd = play_command(Path::new("helper"), &saved, "id", dir.path(), None).unwrap();
            let mut args = cmd.get_args();
            let intro = args.find(|a| *a == "--intro").and_then(|_| args.next());
            assert_eq!(intro, (!skip).then_some(std::ffi::OsStr::new("show")));
        }
    }

    #[test]
    fn rain_override_is_distinct_from_the_launch_fallback() {
        let dir = tempfile::tempdir().unwrap();
        let mut saved = Config::default();
        saved.paths.game_dir = dir.path().join("game");
        saved.paths.data_dir = dir.path().join("data");
        std::fs::create_dir(&saved.paths.game_dir).unwrap();
        std::fs::create_dir(&saved.paths.data_dir).unwrap();
        let path = settings::path(&saved.paths.data_dir);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        for enabled in [true, false] {
            saved.launch.rain_fix = enabled;
            saved.launch.weather_fix = !enabled;
            for (text, choice) in [
                ("", None),
                ("rain_fix = on", Some(true)),
                ("rain_fix = off", Some(false)),
                ("rain_fix = on\nrain_fix = default", None),
                ("rain_fix = invalid", None),
            ] {
                std::fs::write(&path, text).unwrap();
                let cmd = play_command(Path::new("helper"), &saved, "id", dir.path(), None).unwrap();
                let (_, value) = cmd.get_envs().find(|(k, _)| *k == "LARP_RAIN_FIX").unwrap();
                assert_eq!(value.and_then(|v| v.to_str()), Some(if enabled { "1" } else { "0" }));
                let (_, weather) = cmd.get_envs().find(|(k, _)| *k == "LARP_WEATHER_FIX").unwrap();
                assert_eq!(weather.and_then(|v| v.to_str()), (!enabled).then_some("1"));
                assert_eq!(launch_defaults(&saved).rain_fix, choice);
                assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
            }
        }
    }

    #[test]
    fn separate_play_keeps_only_supported_thread_overrides() {
        let dir = tempfile::tempdir().unwrap();
        let mut saved = Config::default();
        saved.paths.game_dir = dir.path().join("game");
        saved.paths.data_dir = dir.path().join("data");
        std::fs::create_dir(&saved.paths.game_dir).unwrap();
        std::fs::create_dir(&saved.paths.data_dir).unwrap();
        saved.launch.custom_env = "larp_denormals = keep; LARP_TITLE_PRIORITY_MAX=off; larp_priority_boost=title; larp_cores=title; larp_audio_cores=primary; larp_card_times=1; larp_audio_timing=1; larp_record_pool=30000; LARP_TITLE_OTHER=1".into();
        let cmd = play_command(Path::new("helper"), &saved, "id", dir.path(), None).unwrap();
        let value = |key: &str| cmd.get_envs().find(|(k, _)| k.eq_ignore_ascii_case(key)).and_then(|(_, v)| v?.to_str());
        assert_eq!(value("LARP_DENORMALS"), Some("keep"));
        assert_eq!(value("LARP_TITLE_PRIORITY_MAX"), Some("off"));
        assert_eq!(value("LARP_PRIORITY_BOOST"), Some("title"));
        assert_eq!(value("LARP_CORES"), Some("title"));
        assert_eq!(value("LARP_AUDIO_CORES"), Some("primary"));
        assert_eq!(value("LARP_CARD_TIMES"), Some("1"));
        assert_eq!(value("LARP_AUDIO_TIMING"), Some("1"));
        assert_eq!(value("LARP_RECORD_POOL"), Some("30000"));
        assert_eq!(value("LARP_TITLE_OTHER"), None);
    }

    #[test]
    fn native_cache_controls_do_not_require_a_mod_runner() {
        let dir = tempfile::tempdir().unwrap();
        let mut saved = Config::default();
        saved.paths.game_dir = dir.path().join("game");
        saved.paths.data_dir = dir.path().join("data");
        std::fs::create_dir(&saved.paths.game_dir).unwrap();
        std::fs::create_dir(&saved.paths.data_dir).unwrap();
        assert!(crate::mods::runner(&saved).is_err());
        saved.launch.custom_env = "larp_driver_cache_warm = off; LARP_DRIVER_CACHE_TRIM=pressure; LARP_DRIVER_CACHE_OTHER=1".into();
        let cmd = play_command(Path::new("helper"), &saved, "id", dir.path(), None).unwrap();
        let value = |key: &str| cmd.get_envs().find(|(k, _)| k.eq_ignore_ascii_case(key)).and_then(|(_, v)| v?.to_str());
        assert_eq!(value("LARP_DRIVER_CACHE_WARM"), Some("off"));
        assert_eq!(value("LARP_DRIVER_CACHE_TRIM"), Some("pressure"));
        assert_eq!(value("LARP_DRIVER_CACHE_OTHER"), None);
    }

    #[test]
    fn native_play_passes_the_saved_dlss_presets_only_on_nvidia() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let mut saved = Config::default();
        saved.paths.game_dir = base.join("game");
        saved.paths.data_dir = base.join("data");
        std::fs::create_dir(&saved.paths.game_dir).unwrap();
        std::fs::create_dir(&saved.paths.data_dir).unwrap();
        for &rr in config::RR_PRESETS {
            for &sr in config::DLSS_PRESETS {
                saved.launch.rr_preset = rr.into();
                saved.launch.dlss_preset = sr.into();
                for vendor in [Some(0x10de), Some(0x1002), None] {
                    let mut effective = saved.clone();
                    configure_for_vendor(&mut effective, Kind::Play, vendor).unwrap();
                    let cmd = play_command(Path::new("helper"), &effective, "id", base, None).unwrap();
                    for (key, preset, auto) in [("LARP_RR_PRESET", rr, "auto"), ("LARP_DLSS_PRESET", sr, DEFAULT)] {
                        let (_, value) = cmd.get_envs().find(|(k, _)| *k == key).unwrap();
                        let expected = (vendor == Some(0x10de) && preset != auto).then_some(preset);
                        assert_eq!(value.and_then(|v| v.to_str()), expected, "{key} with {sr} and {rr}");
                    }
                    assert_eq!(saved.launch.rr_preset, rr);
                    assert_eq!(saved.launch.dlss_preset, sr);
                }
            }
        }
    }

    #[test]
    fn native_play_passes_only_the_profiles_controller_output_choices() {
        use std::ffi::OsStr;
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let mut c = Config::default();
        c.paths.game_dir = base.join("game");
        c.paths.data_dir = base.join("data");
        std::fs::create_dir(&c.paths.game_dir).unwrap();
        std::fs::create_dir(&c.paths.data_dir).unwrap();
        let make = |c: &Config| play_command(Path::new("helper"), c, "id", base, None).unwrap();
        let ordinary = make(&c);
        let env = ordinary.get_envs().collect::<std::collections::HashMap<_, _>>();
        for name in ["LARP_DS_HAPTICS", "LARP_DS_TRIGGERS", "LARP_DS_LIGHTBAR"] {
            assert_eq!(env.get(OsStr::new(name)), Some(&None));
        }
        assert_eq!(env[OsStr::new("LARP_DS_TRIGGER_STRENGTH")], Some(OsStr::new("strong")));
        c.launch.ds_triggers = false;
        c.launch.ds_haptics = false;
        c.launch.ds_trigger_strength = "weak".into();
        c.launch.ds_lightbar = "amber".into();
        let custom = make(&c);
        let env = custom.get_envs().collect::<std::collections::HashMap<_, _>>();
        for (key, value) in [
            ("LARP_DS_HAPTICS", "0"),
            ("LARP_DS_TRIGGERS", "0"),
            ("LARP_DS_TRIGGER_STRENGTH", "weak"),
            ("LARP_DS_LIGHTBAR", "amber"),
        ] {
            assert_eq!(env[OsStr::new(key)], Some(OsStr::new(value)));
        }
    }

    #[test]
    fn controller_input_follows_the_active_profile_and_keeps_the_sdl_opt_out() {
        use crate::config::PlayStationInput::*;
        let dir = tempfile::tempdir().unwrap();
        let mut c = Config::default();
        c.paths.game_dir = dir.path().join("game");
        c.paths.data_dir = dir.path().join("data");
        std::fs::create_dir(&c.paths.game_dir).unwrap();
        std::fs::create_dir(&c.paths.data_dir).unwrap();
        c.launch.custom_env = format!("LARP_SDL=off; LARP_SDL_PATH={}; LARP_OTHER=ignored", dir.path().display());
        for (mode, hid, sdl) in [(Auto, None, None), (Native, Some("native"), Some("0")), (Sdl, Some("auto"), Some("1"))] {
            c.launch.ds_input = mode;
            let cmd = play_command(Path::new("helper"), &c, "id", dir.path(), None).unwrap();
            let value = |name: &str| cmd.get_envs().find(|(k, _)| k.eq_ignore_ascii_case(name)).and_then(|(_, v)| v);
            assert_eq!(value("LARP_DUALSENSE"), hid.map(std::ffi::OsStr::new));
            assert_eq!(value("LARP_DS_SDL"), sdl.map(std::ffi::OsStr::new));
            assert_eq!(value("LARP_SDL"), Some(std::ffi::OsStr::new("off")));
            assert_eq!(value("LARP_SDL_PATH"), Some(dir.path().as_os_str()));
            assert_eq!(value("LARP_OTHER"), None);
        }
    }

    #[test]
    fn native_play_only_forwards_the_saved_controller_choice_by_default() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let mut c = Config::default();
        c.launch.prepare_mode = "balanced".into();
        c.paths.game_dir = base.join("game");
        c.paths.data_dir = base.join("data");
        c.paths.bindings = base.join("custom.ini");
        for path in [&c.paths.game_dir, &c.paths.data_dir] {
            std::fs::create_dir(path).unwrap();
        }
        let game = c.paths.game_dir.join("bindings.ini");
        let data = c.paths.data_dir.join("bindings.ini");
        let options = || {
            play_command(Path::new("helper"), &c, "id", base, None)
                .unwrap()
                .get_args()
                .skip(4)
                .map(|s| s.to_string_lossy().into_owned())
                .collect::<Vec<_>>()
        };
        assert!(options().is_empty());
        assert!(!game.exists() && !data.exists() && !c.paths.bindings.exists());
        std::fs::write(&data, "Enabled=0\nPrompts=PS").unwrap();
        assert_eq!(options(), ["--controller-only=playstation"]);
        std::fs::write(&game, "Enabled=off\nPrompts=keyboard").unwrap();
        assert_eq!(options(), ["--controller-only=auto"]);
        let custom = "\u{FEFF}Enabled=1\nENABLED=No # disabled\nbroken\nPrompts=ps\nPrompts=XBOX";
        std::fs::write(&c.paths.bindings, custom).unwrap();
        assert_eq!(options(), ["--controller-only=xbox"]);
        assert_eq!(std::fs::read_to_string(&c.paths.bindings).unwrap(), custom);
        for (value, mode) in [("never", "off"), ("pc", "auto"), ("yes", "on"), ("?", "off")] {
            let saved = format!("Enabled=0\nVehicleAutoCenter=no\nnoise\nvehicle_auto_center={value}");
            std::fs::write(&c.paths.bindings, &saved).unwrap();
            assert_eq!(options(), ["--controller-only=auto"]);
            let cmd = play_command(Path::new("helper"), &c, "id", base, None).unwrap();
            let center = cmd.get_envs().find(|(k, _)| k.eq_ignore_ascii_case("VODKA_NATIVE_CONTROLLER_CENTER"));
            assert_eq!(center.and_then(|(_, v)| v), Some(std::ffi::OsStr::new(mode)));
            assert_eq!(std::fs::read_to_string(&c.paths.bindings).unwrap(), saved);
        }
        std::fs::write(&c.paths.bindings, "Enabled=0\nEnabled=yes").unwrap();
        assert!(options().is_empty());
        std::fs::write(&c.paths.bindings, "Enabled=false").unwrap();
        assert_eq!(options(), ["--controller-only=auto"]);
        c.paths.bindings = base.join("wrong.txt");
        std::fs::write(&c.paths.bindings, "Enabled=0").unwrap();
        assert!(play_command(Path::new("helper"), &c, "id", base, None).is_err());
    }

    #[test]
    fn sharing_requires_the_same_enabled_file_and_revision() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let mut c = Config::default();
        c.launch.prepare_mode = "balanced".into();
        c.paths.game_dir = base.join("game");
        c.paths.data_dir = base.join("data");
        std::fs::create_dir(&c.paths.data_dir).unwrap();
        std::fs::create_dir(&c.paths.game_dir).unwrap();
        let data = c.paths.data_dir.join("bindings.ini");
        let game = c.paths.game_dir.join("bindings.ini");
        c.paths.bindings = base.join("Saved keys.ini");
        let file = &c.paths.bindings;
        let source = |p: &Path| crate::bindings::load(p).unwrap().source;
        let play = |expected: &crate::bindings::Source| {
            play_command(Path::new("helper"), &c, "id", base, Some(expected))
        };
        let keys = "Enabled = yes\nMoveUp = Z\nA = Enter, Mouse4\n";
        assert!(play(&source(&data)).is_err());
        assert!(!data.exists());
        for (path, old) in [(&data, None), (&game, Some(&data)), (file, Some(&game))] {
            std::fs::write(path, keys).unwrap();
            if let Some(previous) = old {
                assert!(play(&source(previous)).is_err());
            }
            let cmd = play(&source(path)).unwrap();
            assert_eq!(cmd.get_args().skip(4).collect::<Vec<_>>(), [std::ffi::OsStr::new("--bindings"), path.as_os_str()]);
            assert_eq!(std::fs::read_to_string(path).unwrap(), keys);
        }
        let saved = source(file);
        std::fs::write(file, "MoveUp = W").unwrap();
        assert!(play(&saved).is_err());
        for invalid in ["Enabled = off", "A = NoSuchKey"] {
            std::fs::write(file, invalid).unwrap();
            assert!(play(&source(file)).is_err());
        }
        std::fs::remove_file(file).unwrap();
        assert!(play(&saved).is_err());
    }

    #[test]
    fn separate_play_uses_the_saved_mod_profile_and_independent_vise_switch() {
        use std::ffi::OsStr;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("runner");
        let mut config = Config::default();
        config.launch.prepare_mode = "balanced".into();
        config.paths.larp_exe = root.join("vodka-continued.exe");
        config.paths.mods_dir = dir.path().join("extra mods");
        config.paths.game_dir = dir.path().join("game");
        for path in [&root, &config.paths.mods_dir, &config.paths.game_dir] {
            fs::create_dir(path).unwrap();
        }
        fs::write(&config.paths.larp_exe, []).unwrap();
        fs::write(root.join("vise_core.dll"), []).unwrap();
        let mut proxy = b"MZ...vise_core_bootstrap\0".to_vec();
        proxy.extend("VISE_XINPUT_NO_BOOTSTRAP\0".encode_utf16().flat_map(u16::to_le_bytes));
        fs::write(root.join("xinput1_4.dll"), proxy).unwrap();
        let identity = crate::mods::native_vise_identity(&root).unwrap();
        let inherited = crate::mods::inherited_mod_opt_out();
        if !inherited {
            // Repeat in a child to check inherited opt-out vs a saved zero.
            assert!(std::env::var_os("VODKA_TEST_MOD_OPT_OUT").is_none());
            let result = Command::new(std::env::current_exe().unwrap())
                .args(["--exact", std::thread::current().name().unwrap()])
                .env("VODKA_TEST_MOD_OPT_OUT", "1")
                .env("LARP_NO_MODS", "1")
                .output().unwrap();
            let log = String::from_utf8_lossy(&result.stdout);
            assert!(result.status.success() && log.contains("1 passed"), "{log}");
        }
        for vise in [true, false] {
            for off in [false, true] {
                config.launch.disable_native_mods = off;
                let diagnostic = if off || inherited { "0" } else { "1" };
                config.launch.custom_env = format!("LARP_NO_MODS={diagnostic}; LARP_MODS_DIR_ONLY=1; LARP_KILLS_GO_ON=all");
                let cmd = play_command(Path::new("helper"), &config, "id", dir.path(), None).unwrap();
                let args: Vec<_> = cmd.get_args().skip(4).collect();
                if off {
                    assert!(args.is_empty());
                } else {
                    assert_eq!(args, [OsStr::new("--mods"), OsStr::new("--mods-dir"), config.paths.mods_dir.as_os_str()]);
                }
                let env: std::collections::HashMap<_, _> = cmd.get_envs().collect();
                assert_eq!(env[OsStr::new("VODKA_NATIVE_INSTALL_DIR")], Some(root.as_os_str()));
                assert_eq!(env[OsStr::new("VODKA_NATIVE_VISE")], vise.then_some(OsStr::new(&identity)));
                assert_eq!(env[OsStr::new("LARP_NO_MODS")], Some(OsStr::new("1")));
                assert_eq!(env[OsStr::new("LARP_MODS_DIR_ONLY")], Some(OsStr::new("1")));
                assert!(!env.contains_key(OsStr::new("LARP_KILLS_GO_ON")));
            }
            if vise {
                fs::rename(root.join("xinput1_4.dll"), root.join("xinput1_4.dll.off")).unwrap();
            }
        }
    }

    #[test]
    fn separate_gpu_diagnostics_count_only_completed_runs_and_respect_overrides() {
        use std::os::windows::process::ExitStatusExt;
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path();
        let mut saved = Config::default();
        saved.paths.game_dir = base.join("game");
        saved.paths.data_dir = base.join("data");
        let finished = |code| Ok(ExitStatus::from_raw(code));
        let light = || {
            let mut cmd = Command::new("helper");
            gpu_details::apply(&mut cmd, Kind::Play, &saved.launch, base, None)
        };
        assert!(!light());
        for unrelated in [1, 23, 0xC000_0005, 0x887A_0004, 0x887A_0008] {
            native_details_after_run(base, &saved.launch, None, false, &finished(unrelated));
            assert!(!light());
        }
        for code in [0x887A_0005, 0x887A_0006, 0x887A_0007] {
            native_details_after_run(base, &saved.launch, None, true, &finished(code));
            assert!(!light());
            native_details_after_run(base, &saved.launch, None, false, &finished(code));
            assert!(light());
            native_details_after_run(base, &saved.launch, None, true, &finished(0));
            native_details_after_run(base, &saved.launch, None, false, &Err(anyhow::anyhow!("wait")));
            native_details_after_run(base, &saved.launch, None, false, &finished(1));
            for _ in 0..3 {
                assert!(light());
                native_details_after_run(base, &saved.launch, None, false, &finished(0));
            }
            assert!(!light());
        }
        saved.launch.gpu_crash_diagnostics = true;
        for value in ["0", "off", "hw", "full"] {
            saved.launch.custom_env = format!("larp_d3d12_dred={value}");
            let cmd = play_command(Path::new("helper"), &saved, "id", base, None).unwrap();
            assert_eq!(gpu_details::requested(&cmd).as_deref(), Some(std::ffi::OsStr::new(value)));
            assert!(!cmd.get_args().any(|a| a == "--dred"));
        }
    }

    #[test]
    fn desktop_play_freezes_only_supported_options() {
        let mut config = Config::default();
        let dir = tempfile::tempdir().unwrap();
        config.paths.game_dir = dir.path().join("Test Folder");
        config.paths.data_dir = dir.path().join("data");
        let args = |c: &Config| {
            play_command(Path::new("helper"), c, "id", Path::new(""), None)
                .unwrap()
                .get_args()
                .map(|v| v.to_string_lossy().into_owned())
                .collect::<Vec<_>>()
        };
        assert_eq!(
            args(&config),
            [
                "play",
                config.paths.game_dir.to_str().unwrap(),
                "--desktop-stop",
                "id",
                "--warmup-learned"
            ]
        );
        config.launch.prepare_mode = "balanced".into();
        config.launch.ultrawide = true;
        assert_eq!(&args(&config)[4..], ["--ultrawide"]);
        for size in ["3840x1080", "5120x1440", "3440x1440", "2880x1920", "1600x1200"] {
            config.launch.resolution = size.into();
            assert_eq!(&args(&config)[4..], ["--resolution", size]);
        }
        config.launch.resolution = "1920x1080".into();
        config.launch.card_budget = Some(6144);
        config.launch.stream_budget = Some(2048);
        config.launch.dstorage_cache_gb = Some(0);
        config.launch.gpu_crash_diagnostics = true;
        let args = args(&config);
        assert_eq!(
            &args[4..12],
            [
                "--resolution",
                "1920x1080",
                "--card-budget",
                "6144",
                "--stream-budget",
                "2048",
                "--dstorage-cache-gb",
                "0"
            ]
        );
        if std::env::var_os(gpu_details::SWITCH).is_some() {
            assert!(args[12..].is_empty());
        } else {
            assert_eq!(&args[12..], ["--dred", "full"]);
        }
    }

    #[test]
    fn stop_remains_set_for_replacement_and_isolated_from_next_run() {
        use windows::Win32::{
            Foundation::{WAIT_OBJECT_0, WAIT_TIMEOUT},
            System::Threading::{OpenEventW, SYNCHRONIZATION_SYNCHRONIZE, WaitForSingleObject},
        };
        let (id, first) = stop_event().unwrap();
        let (_, second) = stop_event().unwrap();
        let name = HSTRING::from(format!(r"Local\VodkaNativeStop-{id}"));
        signal(&first).unwrap();
        // SAFETY: both handles are live and each owned handle closes once.
        unsafe {
            let reopened = OpenEventW(SYNCHRONIZATION_SYNCHRONIZE, false, &name).unwrap();
            let replacement = OwnedHandle::from_raw_handle(reopened.0);
            for _ in 0..2 {
                assert_eq!(
                    WaitForSingleObject(HANDLE(replacement.as_raw_handle()), 0),
                    WAIT_OBJECT_0
                );
            }
            assert_eq!(
                WaitForSingleObject(HANDLE(second.as_raw_handle()), 0),
                WAIT_TIMEOUT
            );
        }
    }
}
