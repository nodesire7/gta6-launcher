use std::{
    collections::BTreeMap,
    env, fs,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::settings::{self, DEFAULT};

pub const GAME_EXE: &str = "game_scarlett_master.exe";
pub const THEME_TOKENS: &[&str] = &[
    "bg",
    "bg-elevated",
    "surface",
    "surface-hover",
    "border",
    "border-strong",
    "fg",
    "fg-muted",
    "fg-subtle",
    "accent",
    "accent-fg",
    "ok",
    "warn",
    "danger",
];

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Paths {
    pub game_dir: PathBuf,
    pub larp_exe: PathBuf,
    pub data_dir: PathBuf,
    pub cache_dir: PathBuf,
    pub bindings: PathBuf,
    pub shader_replace: PathBuf,
    /// Extra mods folder (`LARP_MODS_DIR`), searched before `mods` beside vodka.exe.
    pub mods_dir: PathBuf,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PlayStationInput {
    #[default]
    Auto,
    Native,
    Sdl,
}

// Read the old checkbox only when the new selection is absent. A serde
// alias would reject configs containing both keys as a duplicate field.
mod ds_input {
    use super::PlayStationInput;
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<PlayStationInput, D::Error> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct SavedInput {
            ds_input: Option<PlayStationInput>,
            #[serde(default)]
            ds_prefer_native: bool,
        }
        let saved = SavedInput::deserialize(deserializer)?;
        Ok(saved.ds_input.unwrap_or(if saved.ds_prefer_native {
            PlayStationInput::Native
        } else {
            PlayStationInput::Auto
        }))
    }

    pub fn serialize<S: Serializer>(mode: &PlayStationInput, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_map([("dsInput", mode)])
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct LaunchOptions {
    pub console: String,
    pub resolution: String,
    pub skip_intro: bool,
    pub stream_budget: Option<u64>,
    pub card_budget: Option<u64>,
    pub kept_mips_mb: Option<u64>,
    pub ultimate_edition: bool,
    pub vice_city_pack: bool,
    pub dlss_preset: String,
    pub dlss_int8: String,
    pub rt: String,
    pub mip_bias: Option<f32>,
    pub subrender_workers: u8,
    pub lazy_pipelines: bool,
    pub prepare_mode: String,
    pub perf_overlay: bool,
    pub hide_pipeline_banner: bool,
    pub auto_minimize: bool,
    /// v0.8.0: install the recommended missing runtimes before Play.
    pub auto_runtimes: bool,
    pub game_language: String,
    pub ultrawide: bool,
    pub disable_native_mods: bool,
    /// `LARP_NO_LETTERBOX`: the cinematic bars of cutscenes and the idle camera removed.
    pub no_letterbox: bool,
    pub allow_tearing: bool,
    pub vsync: bool,
    pub async_compute: bool,
    pub weather_fix: bool,
    /// Restore missing rainfall during free roam.
    pub rain_fix: bool,
    pub gpu_crash_diagnostics: bool,
    #[serde(flatten, with = "ds_input")]
    pub ds_input: PlayStationInput,
    pub ds_triggers: bool,
    pub ds_trigger_strength: String,
    pub ds_lightbar: String,
    pub ds_haptics: bool,
    pub dstorage_cache_gb: Option<u64>,
    pub use_mfg_unlocker: bool,
    pub mfg_unlocker: PathBuf,
}

impl LaunchOptions {
    /// Strips machine- and user-local fields (DLL path, DLC entitlements,
    /// language, mod/debug/window preferences) so shared profiles carry only
    /// portable graphics and input tuning.
    pub(crate) fn portable(&self) -> Self {
        let defaults = Self::default();
        Self {
            mfg_unlocker: defaults.mfg_unlocker,
            ultimate_edition: defaults.ultimate_edition,
            vice_city_pack: defaults.vice_city_pack,
            game_language: defaults.game_language,
            disable_native_mods: defaults.disable_native_mods,
            auto_minimize: defaults.auto_minimize,
            auto_runtimes: defaults.auto_runtimes,
            gpu_crash_diagnostics: defaults.gpu_crash_diagnostics,
            ..self.clone()
        }
    }

    /// Re-applies this machine's local and DLC fields onto a selected or
    /// imported profile so switching/deleting never drops entitlements or
    /// overwrites local paths.
    pub(crate) fn with_local_from(&self, local: &Self) -> Self {
        Self {
            mfg_unlocker: local.mfg_unlocker.clone(),
            ultimate_edition: local.ultimate_edition,
            vice_city_pack: local.vice_city_pack,
            game_language: local.game_language.clone(),
            disable_native_mods: local.disable_native_mods,
            auto_minimize: local.auto_minimize,
            auto_runtimes: local.auto_runtimes,
            gpu_crash_diagnostics: local.gpu_crash_diagnostics,
            ..self.clone()
        }
    }
}

impl Default for LaunchOptions {
    fn default() -> Self {
        Self {
            console: "series-s".into(),
            resolution: DEFAULT.into(),
            skip_intro: true,
            stream_budget: None,
            card_budget: None,
            kept_mips_mb: None,
            ultimate_edition: false,
            vice_city_pack: false,
            dlss_preset: DEFAULT.into(),
            dlss_int8: "off".into(),
            rt: "hardware".into(),
            mip_bias: None,
            subrender_workers: 0,
            lazy_pipelines: false,
            prepare_mode: "full".into(),
            perf_overlay: false,
            hide_pipeline_banner: false,
            auto_minimize: true,
            auto_runtimes: true,
            game_language: "auto".into(),
            ultrawide: false,
            disable_native_mods: false,
            no_letterbox: false,
            allow_tearing: true,
            vsync: false,
            async_compute: true,
            weather_fix: false,
            rain_fix: true,
            gpu_crash_diagnostics: false,
            ds_input: PlayStationInput::Auto,
            ds_triggers: true,
            ds_trigger_strength: "strong".into(),
            ds_lightbar: "dynamic".into(),
            ds_haptics: true,
            dstorage_cache_gb: None,
            use_mfg_unlocker: true,
            mfg_unlocker: PathBuf::new(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Theme {
    pub preset: String,
    pub colors: settings::Values,
}

impl Default for Theme {
    fn default() -> Self {
        Self {
            preset: "ember".into(),
            colors: Default::default(),
        }
    }
}

fn default_language() -> String {
    "zh-CN".into()
}

pub(crate) const CONSOLES: &[&str] = &["series-x", "series-s"];
pub(crate) const DLSS_PRESETS: &[&str] = &["default", "M", "L", "K", "J", "E", "D", "C", "B", "A"];
pub(crate) const DLSS_INT8_MODES: &[&str] = &[
    "off", "auto-precision", "auto-performance", "m-int8", "m-perf", "l-int8", "l-perf",
];
pub(crate) const PREPARE_MODES: &[&str] = &["full", "balanced", "fast"];
pub(crate) const MIN_MEMORY_BUDGET_MB: u64 = 512;
pub(crate) const MAX_BUDGET_MB: u64 = u64::MAX >> 20;
pub(crate) const MAX_CACHE_GB: u64 = u64::MAX >> 30;

pub(crate) const TRIGGER_STRENGTHS: &[&str] = &["strong", "medium", "weak", "off"];
pub(crate) const LIGHTBAR_MODES: &[&str] = &["dynamic", "off", "blue", "red", "amber", "magenta", "white"];

pub const SUPPORTED_LANGUAGES: &[&str] = &[
    "en", "zh-CN", "zh-TW", "es", "pt-BR", "fr", "de", "ru", "it", "pl", "tr", "ko",
];

pub const SUPPORTED_GAME_LANGUAGES: &[&str] = &[
    "auto", "en-US", "fr-FR", "de-DE", "it-IT", "es-ES", "es-MX", "pt-BR", "pt-PT", "ru-RU",
    "pl-PL", "ko-KR", "zh-CN", "zh-TW",
];

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct SettingsProfile {
    pub launch: LaunchOptions,
    pub settings: settings::Values,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Config {
    pub paths: Paths,
    #[serde(rename = "bindingsManual")]
    pub bindings_manual: Option<bool>,
    pub launch: LaunchOptions,
    // Missing on disk means a pre-0.9.0 save, even though new configs start migrated.
    #[serde(default, rename = "rainFixDefaultV090")]
    pub rain_fix_default_v090: bool,
    // The active profile lives in launch + settings.ini. Only inactive copies go in profiles.
    #[serde(default, rename = "activeProfile", alias = "active_profile")]
    pub active_profile: String,
    pub profiles: BTreeMap<String, SettingsProfile>,
    #[serde(rename = "trackLaunches", skip_serializing_if = "BTreeMap::is_empty")]
    pub track_launches: BTreeMap<String, LaunchOptions>,
    #[serde(rename = "selectedLaunchTrack", skip_serializing_if = "String::is_empty")]
    pub selected_launch_track: String,
    pub theme: Theme,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(rename = "autoCheckUpdates")]
    pub auto_check_updates: bool,
    #[serde(rename = "autoCheckUpstream")]
    pub auto_check_upstream: bool,
}

fn default_auto_check_updates() -> bool {
    true
}

impl Default for Config {
    fn default() -> Self {
        Self {
            paths: Paths::default(),
            bindings_manual: None,
            launch: LaunchOptions::default(),
            rain_fix_default_v090: true,
            active_profile: "Default".into(),
            profiles: BTreeMap::new(),
            track_launches: BTreeMap::new(),
            selected_launch_track: String::new(),
            theme: Theme::default(),
            language: default_language(),
            auto_check_updates: true,
            auto_check_upstream: true,
        }
    }
}

impl Config {
    pub fn initial(base: &Path) -> Self {
        let from_env = |key| {
            env::var_os(key)
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
        };
        let launcher = env::current_exe().ok();
        let beside = launcher.as_deref().and_then(Path::parent);
        let game_dir = from_env("LARP_GAME_DIR")
            .or_else(|| {
                let dir = beside?;
                [dir.join("Gamefile"), dir.join("Gamefiles"), dir.to_owned()]
                    .into_iter().find(|p| p.join(GAME_EXE).is_file())
            })
            .unwrap_or_default();
        let larp_exe = beside
            .into_iter()
            .filter(|dir| !dir.as_os_str().is_empty())
            .flat_map(|dir| {
                [
                    dir.join("VODKA").join("vodka.exe"),
                    dir.join("vodka.exe"),
                    dir.join("bin").join("vodka.exe"),
                    dir.join("larp.exe"),
                    dir.join("bin").join("larp.exe"),
                ]
            })
            .find(|file| file.is_file())
            .unwrap_or_default();
        let bindings = from_env("LARP_MNK_BINDINGS").unwrap_or_default();
        let data_dir = from_env("LARP_DATA_DIR")
            .or_else(|| existing_subdir(&game_dir, "data"))
            .or_else(|| beside.and_then(|dir| existing_subdir(dir, "data")))
            .unwrap_or_else(|| base.join("data"));
        let cache_dir = initial_cache_dir(from_env("LARP_CACHE_DIR"), &larp_exe, beside, base);
        Self {
            bindings_manual: Some(!bindings.as_os_str().is_empty()),
            paths: Paths {
                game_dir,
                larp_exe,
                data_dir,
                bindings,
                cache_dir,
                shader_replace: from_env("LARP_SHADER_REPLACE").unwrap_or_default(),
                mods_dir: PathBuf::new(),
            },
            ..Self::default()
        }
    }

    pub fn profile(base: &Path, install: &Path) -> PathBuf {
        let key = install.to_string_lossy().trim_end_matches(['/', '\\']).to_uppercase();
        base.join("installs").join(format!("{:X}", Sha256::digest(key.as_bytes())))
    }

    // Treat the old global JSON as read-only. Carry UI preferences over, but never
    // import another installation's runtime, cache, extra mods or DLL overrides.
    pub fn for_install(base: &Path, install: &Path) -> Result<Self> {
        let profile = Self::profile(base, install);
        if profile.join("launcher-config.json").try_exists()? {
            return Self::read(&profile, true, base);
        }
        let initial = Self::initial(&profile);
        let legacy = base.join("launcher-config.json");
        if !legacy.try_exists()? { return Ok(initial); }
        let mut config = Self::read(base, false, base)?;
        let owner = if config.paths.larp_exe.as_os_str().is_empty() {
            &config.paths.game_dir
        } else {
            &config.paths.larp_exe
        };
        if !owner.starts_with(install) {
            config.paths = initial.paths;
            config.bindings_manual = initial.bindings_manual;
            config.launch.mfg_unlocker.clear();
            for launch in config.track_launches.values_mut() {
                launch.mfg_unlocker.clear();
            }
            for profile in config.profiles.values_mut() {
                profile.launch.mfg_unlocker.clear();
            }
        }
        config.save(&profile)?;
        Ok(config)
    }

    pub fn load(base: &Path) -> Result<Self> {
        Self::read(base, true, base)
    }

    fn parse_saved(bytes: &[u8]) -> Result<Self> {
        // Windows editors may add a UTF-8 byte order mark on each save.
        let json = std::str::from_utf8(bytes)?;
        Ok(serde_json::from_str(json.trim_start_matches('\u{feff}'))?)
    }

    // Recover old GB-as-MB entries even in inactive profiles, before a
    // switch can restore them. The texture cache has its own smaller range.
    pub(crate) fn normalize_memory_budgets(&mut self) -> bool {
        let mut changed = false;
        for launch in std::iter::once(&mut self.launch)
            .chain(self.profiles.values_mut().map(|profile| &mut profile.launch))
        {
            for budget in [&mut launch.stream_budget, &mut launch.card_budget] {
                if budget.is_some_and(|mb| mb < MIN_MEMORY_BUDGET_MB) {
                    *budget = None;
                    changed = true;
                }
            }
        }
        changed
    }

    pub(crate) fn migrate_rain_fix(&mut self) -> bool {
        if self.rain_fix_default_v090 {
            return false;
        }
        // Older launchers serialized false even when the user never touched Rain Fix.
        self.launch.rain_fix = true;
        self.rain_fix_default_v090 = true;
        true
    }

    // Normalize only invalid values. The multi-track launcher accepts the
    // union of track resolutions and keeps its own language/theme defaults.
    fn repair_launch(options: &mut LaunchOptions) -> bool {
        let mut dirty = false;
        let defaults = LaunchOptions::default();
        for (value, allowed, fallback) in [
            (&mut options.game_language, SUPPORTED_GAME_LANGUAGES, defaults.game_language),
            (&mut options.console, CONSOLES, defaults.console),
            (&mut options.dlss_preset, DLSS_PRESETS, defaults.dlss_preset),
            (&mut options.dlss_int8, DLSS_INT8_MODES, defaults.dlss_int8),
            (&mut options.prepare_mode, PREPARE_MODES, defaults.prepare_mode),
            (&mut options.ds_trigger_strength, TRIGGER_STRENGTHS, defaults.ds_trigger_strength),
            (&mut options.ds_lightbar, LIGHTBAR_MODES, defaults.ds_lightbar),
        ] {
            if !allowed.contains(&value.as_str()) {
                *value = fallback;
                dirty = true;
            }
        }
        if !resolution_supported(&options.resolution) {
            options.resolution = defaults.resolution;
            dirty = true;
        }
        let workers = options.subrender_workers;
        if workers != 0 && !(5..=8).contains(&workers) {
            options.subrender_workers = workers.clamp(5, 8);
            dirty = true;
        }
        if options.rt != "hardware" {
            options.rt = defaults.rt;
            dirty = true;
        }
        if options.mip_bias.is_some_and(|value| !value.is_finite()) {
            options.mip_bias = None;
            dirty = true;
        }
        for budget in [&mut options.card_budget, &mut options.stream_budget] {
            if !budget_mb_supported(*budget) {
                *budget = None;
                dirty = true;
            }
        }
        if !dstorage_supported(options.dstorage_cache_gb) {
            options.dstorage_cache_gb = None;
            dirty = true;
        }
        if options.kept_mips_mb.is_some_and(|amount| !(1..=MAX_BUDGET_MB).contains(&amount)) {
            options.kept_mips_mb = None;
            dirty = true;
        }
        dirty
    }

    fn repair_saved(&mut self, stores: &Path) -> bool {
        let mut dirty = self.migrate_rain_fix();
        dirty |= Self::repair_launch(&mut self.launch);
        for profile in self.profiles.values_mut() {
            dirty |= Self::repair_launch(&mut profile.launch);
        }
        for launch in self.track_launches.values_mut() {
            dirty |= Self::repair_launch(launch);
        }
        if self.active_profile.is_empty() {
            // A legacy config has no activeProfile. Never infer a VODKA
            // profile from the shared INI: another runtime may own it.
            let stored = settings::store_path(stores, "vodka");
            let vodka = if self.selected_launch_track.is_empty() || self.selected_launch_track == "vodka" {
                Some(&self.launch)
            } else {
                self.track_launches.get("vodka")
            };
            self.active_profile = if vodka.is_some_and(|launch| launch.portable() != LaunchOptions::default())
                || settings::read_optional(&stored).is_ok_and(|text| !settings::parse(&text).is_empty())
            {
                (1..).map(|n| format!("Profile {n}"))
                    .find(|name| !self.profiles.keys().any(|key| key.eq_ignore_ascii_case(name)))
                    .expect("a free profile name")
            } else {
                "Default".into()
            };
            dirty = true;
        }
        if !SUPPORTED_LANGUAGES.contains(&self.language.as_str()) {
            self.language = default_language();
            dirty = true;
        }
        if !theme_preset_supported(&self.theme.preset) {
            self.theme.preset = Theme::default().preset;
            dirty = true;
        }
        let colors = self.theme.colors.len();
        self.theme.colors.retain(|key, value| valid_theme_color(key, value));
        dirty || self.theme.colors.len() != colors
    }

    fn read(base: &Path, persist_changes: bool, stores: &Path) -> Result<Self> {
        let path = base.join("launcher-config.json");
        match read_existing(&path)? {
            Some(bytes) => {
                let mut config = Self::parse_saved(&bytes)
                    .with_context(|| format!("Reading {}", path.display()))?;
                let beside = env::current_exe()
                    .ok()
                    .and_then(|exe| exe.parent().map(Path::to_owned));
                // Determine the owner of a legacy path before looking beside the
                // current executable. Otherwise a replaced core can mask a stale cache.
                let mut dirty = persist_changes && migrate_core_exe(&mut config.paths, beside.as_deref());
                dirty |= config.repair_saved(stores);
                if dirty && persist_changes && let Err(error) = config.save(base) {
                    eprintln!("Could not save repaired launcher config: {error:#}");
                }
                Ok(config)
            }
            None => Ok(Self::initial(base)),
        }
    }

    pub fn save(&self, base: &Path) -> Result<()> {
        self.validate()?;
        let mut bytes = serde_json::to_vec_pretty(self)?;
        bytes.push(b'\n');
        write_config(&base.join("launcher-config.json"), &bytes, backup_unreadable)
    }

    pub fn validate(&self) -> Result<()> {
        let options = &self.launch;
        ensure!(
            CONSOLES.contains(&options.console.as_str()),
            "Choose a console"
        );
        ensure!(
            resolution_supported(&options.resolution),
            "Choose a supported resolution"
        );
        ensure!(
            DLSS_PRESETS.contains(&options.dlss_preset.as_str()),
            "Choose a supported DLSS preset"
        );
        ensure!(
            DLSS_INT8_MODES.contains(&options.dlss_int8.as_str()),
            "Choose a supported DLSS INT8 mode"
        );
        ensure!(
            matches!(options.rt.as_str(), "hardware" | "off"),
            "Choose a ray tracing mode"
        );
        ensure!(
            SUPPORTED_LANGUAGES.contains(&self.language.as_str()),
            "Choose a supported launcher language"
        );
        ensure!(
            SUPPORTED_GAME_LANGUAGES.contains(&options.game_language.as_str()),
            "Choose a supported game language"
        );
        ensure!(
            options.mip_bias.is_none_or(f32::is_finite),
            "Mip bias must be a finite number"
        );
        ensure!(
            PREPARE_MODES.contains(&options.prepare_mode.as_str()),
            "Choose a supported shader preparation mode"
        );
        ensure!(
            matches!(options.subrender_workers, 0 | 5..=8),
            "Choose Auto to match your CPU or select 5 to 8 rendering threads."
        );
        for (label, value) in [
            ("Stream budget", options.stream_budget),
            ("Card budget", options.card_budget),
        ] {
            ensure!(
                budget_mb_supported(value),
                "{label} must be at least {MIN_MEMORY_BUDGET_MB} MB (in megabytes, e.g. 6144 for 6 GB)"
            );
        }
        ensure!(
            dstorage_supported(options.dstorage_cache_gb),
            "DirectStorage cache cap is too large"
        );
        ensure!(
            options.kept_mips_mb.is_none_or(|amount| (1..=MAX_BUDGET_MB).contains(&amount)),
            "Texture retention cache must be a positive number of MiB"
        );
        ensure!(TRIGGER_STRENGTHS.contains(&options.ds_trigger_strength.as_str()), "Unknown trigger strength");
        ensure!(LIGHTBAR_MODES.contains(&options.ds_lightbar.as_str()), "Unknown light bar mode");
        ensure!(theme_preset_supported(&self.theme.preset), "Unknown theme");
        for (key, value) in &self.theme.colors {
            ensure!(valid_theme_color(key, value), "Invalid theme color {key}");
        }
        Ok(())
    }
}

fn resolution_supported(value: &str) -> bool {
    value == DEFAULT || settings::resolution_choices().contains(&value)
}

fn theme_preset_supported(value: &str) -> bool {
    matches!(
        value,
        "ember" | "obsidian" | "paper" | "vice" | "ocean" | "leonida" | "zinc" | "chalk"
    )
}

fn valid_theme_color(key: &str, value: &str) -> bool {
    let digits = value.strip_prefix('#').unwrap_or("");
    THEME_TOKENS.contains(&key)
        && digits.len() == 6
        && digits.bytes().all(|digit| digit.is_ascii_hexdigit())
}

fn budget_mb_supported(amount: Option<u64>) -> bool {
    amount.is_none_or(|amount| (MIN_MEMORY_BUDGET_MB..=MAX_BUDGET_MB).contains(&amount))
}

fn dstorage_supported(amount: Option<u64>) -> bool {
    amount.is_none_or(|amount| amount <= MAX_CACHE_GB)
}

fn read_existing(path: &Path) -> Result<Option<Vec<u8>>> {
    // A scanner can briefly hold the file open, as persist_staged already
    // allows for on replace; give reads the same bounded retry so a save
    // that used to succeed does not start failing on a transient lock.
    let mut retries = 20;
    loop {
        match fs::read(path) {
            Ok(bytes) => return Ok(Some(bytes)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error)
                if error.kind() == std::io::ErrorKind::PermissionDenied && retries > 0 =>
            {
                retries -= 1;
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            Err(error) => {
                return Err(error).with_context(|| format!("Opening {}", path.display()));
            }
        }
    }
}

fn write_config(
    path: &Path,
    bytes: &[u8],
    backup: impl FnOnce(&Path, &[u8]) -> Result<()>,
) -> Result<()> {
    let existing = read_existing(path)?;
    // Parseable settings with invalid values are repaired on load.
    if let Some(original) = &existing && Config::parse_saved(original).is_err() {
        backup(path, original)?;
    }
    let staged = settings::stage_write(path, bytes)?;
    // An editor can change the file outside the launcher lock. Recheck
    // before every replacement attempt, including retries after a lock.
    settings::persist_staged(staged, path, || {
        ensure!(
            read_existing(path)? == existing,
            "{} changed while saving; refusing to overwrite it",
            path.display()
        );
        Ok(())
    })
}

/// Bootstrap falls back to defaults on a parse error. Preserve the original
/// bytes before the first save so the user can still repair the file.
fn backup_unreadable(path: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write;

    for index in 0u64.. {
        let name = if index == 0 {
            "launcher-config.json.bak".to_owned()
        } else {
            format!("launcher-config.json.bak.{index}")
        };
        let backup = path.with_file_name(name);
        let context = || format!("Preserving unreadable {} as {}", path.display(), backup.display());
        let mut file = match fs::File::create_new(&backup) {
            Ok(file) => file,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error).with_context(context),
        };
        if let Err(error) = file.write_all(bytes).and_then(|()| file.sync_all()) {
            drop(file);
            let _ = fs::remove_file(&backup);
            return Err(error).with_context(context);
        }
        eprintln!(
            "Preserved unreadable {} as {}",
            path.display(),
            backup.display()
        );
        return Ok(());
    }
    unreachable!("a free backup name always exists")
}

pub fn absolute(path: &Path) -> Result<PathBuf> {
    ensure!(path.is_absolute(), "Choose an absolute path");
    // Keep the user-facing Windows path syntax for arguments and environment variables.
    Ok(path.to_owned())
}

fn is_in_source_tree(path: &Path) -> bool {
    path.ancestors().any(|dir| dir.join(".larp-root").is_file())
}

pub fn writable_dir(path: &Path) -> Result<PathBuf> {
    let path = absolute(path)?;
    let parent = path
        .ancestors()
        .find(|dir| dir.exists())
        .context("This drive does not exist")?;
    let resolved = parent.canonicalize()?;
    ensure!(resolved.is_dir(), "{} is a file", parent.display());
    ensure!(
        !is_in_source_tree(&resolved),
        "Choose a folder outside the LARP source tree"
    );
    Ok(path)
}

/// `<dir>/<name>` when `dir` is absolute and already holds that folder:
/// the `data` and `cache` folders of a packaged or portable install.
fn existing_subdir(dir: &Path, name: &str) -> Option<PathBuf> {
    let sub = dir.join(name);
    (sub.is_absolute() && sub.is_dir()).then_some(sub)
}

// The current desktop build can sit one level above VODKA. Prefer an existing
// portable cache, then create a cache beside the selected VODKA core.
fn initial_cache_dir(explicit: Option<PathBuf>, core: &Path, beside: Option<&Path>, base: &Path) -> PathBuf {
    let vodka_dir = core.file_name()
        .filter(|name| name.eq_ignore_ascii_case("vodka.exe"))
        .and_then(|_| core.parent())
        .filter(|dir| dir.is_absolute());
    explicit
        .or_else(|| vodka_dir.and_then(|dir| existing_subdir(dir, "cache")))
        .or_else(|| beside.and_then(|dir| existing_subdir(dir, "cache")))
        .or_else(|| vodka_dir.map(|dir| dir.join("cache")))
        .or_else(|| beside.map(|dir| dir.join("VODKA/cache")))
        .unwrap_or_else(|| base.join("cache"))
}

pub fn data_dir(path: &Path) -> Result<PathBuf> {
    let dir = writable_dir(path)?;
    writable_dir(&dir.join("7952987A"))?;
    Ok(dir)
}

pub fn is_launcher_exe(path: &Path) -> bool {
    let by_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| {
            n.eq_ignore_ascii_case("vodka-launcher.exe")
                || n.eq_ignore_ascii_case("larp-launcher.exe")
        });
    if by_name {
        return true;
    }
    if let (Ok(given), Ok(current)) = (path.canonicalize(), std::env::current_exe().and_then(|p| p.canonicalize())) {
        return given == current;
    }
    false
}

pub fn validate_path(key: &str, path: &Path) -> Result<()> {
    match key {
        "gameDir" => {
            ensure!(
                absolute(path)?.join(GAME_EXE).is_file(),
                "Select the folder containing {GAME_EXE}"
            );
        }
        "larpExe" => {
            ensure!(
                absolute(path)?.is_file()
                    && path
                        .extension()
                        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe")),
                "Select the VODKA executable (vodka.exe)"
            );
            ensure!(
                !is_launcher_exe(path),
                "That is the launcher itself (vodka-launcher.exe). Select vodka.exe instead."
            );
        }
        "dataDir" => {
            data_dir(path)?;
        }
        "cacheDir" => {
            writable_dir(path)?;
        }
        "modsDir" => {
            ensure!(
                path.as_os_str().is_empty() || absolute(path)?.is_dir(),
                "Select a mods folder"
            );
        }
        "shaderReplace" => {
            ensure!(
                path.as_os_str().is_empty() || absolute(path)?.is_dir(),
                "Select a shader replacement folder"
            );
        }
        "bindings" | "mfgUnlocker" => {
            let ext = if key == "bindings" { "ini" } else { "dll" };
            ensure!(
                path.as_os_str().is_empty()
                    || (absolute(path)?.is_file()
                        && path
                            .extension()
                            .is_some_and(|given| given.eq_ignore_ascii_case(ext))),
                "Select an existing .{ext} file"
            );
        }
        _ => anyhow::bail!("Unknown path field"),
    }
    Ok(())
}

pub fn migrate_core_exe(paths: &mut Paths, beside: Option<&Path>) -> bool {
    let is_legacy_name = paths
        .larp_exe
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("larp.exe"));
    if is_legacy_name
        && let Some(parent) = paths.larp_exe.parent()
    {
        let sibling = parent.join("vodka.exe");
        if sibling.is_file() {
            paths.larp_exe = sibling;
            return true;
        }
    }
    if (paths.larp_exe.as_os_str().is_empty() || !paths.larp_exe.is_file())
        && let Some(dir) = beside
    {
        let beside_vodka = dir.join("vodka.exe");
        if beside_vodka.is_file() {
            paths.larp_exe = beside_vodka;
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_rain_fix_migrates_once_before_profile_detection() {
        for json in [r#"{"launch":{"rainFix":false}}"#, r#"{"launch":{}}"#] {
            let dir = tempfile::tempdir().unwrap();
            let base = dir.path();
            fs::write(base.join("launcher-config.json"), json).unwrap();

            let mut config = Config::load(base).unwrap();
            assert!(config.launch.rain_fix);
            assert!(config.rain_fix_default_v090);
            let saved = Config::parse_saved(&fs::read(base.join("launcher-config.json")).unwrap()).unwrap();
            assert!(saved.launch.rain_fix && saved.rain_fix_default_v090);

            config.launch.rain_fix = false;
            config.save(base).unwrap();
            assert!(!Config::load(base).unwrap().launch.rain_fix);
        }
    }

    #[test]
    fn marked_config_preserves_rain_fix_choice() {
        let fresh = Config::default();
        assert!(fresh.launch.rain_fix && fresh.rain_fix_default_v090);
        let dir = tempfile::tempdir().unwrap();
        for enabled in [false, true] {
            let json = serde_json::json!({
                "rainFixDefaultV090": true,
                "launch": { "rainFix": enabled }
            });
            fs::write(dir.path().join("launcher-config.json"), json.to_string()).unwrap();
            let loaded = Config::load(dir.path()).unwrap();
            assert!(loaded.rain_fix_default_v090);
            assert_eq!(loaded.launch.rain_fix, enabled);
        }
    }

    #[test]
    fn invalid_saved_values_are_repaired_before_they_block_saves() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("launcher-config.json");
        fs::write(
            &path,
            r##"{"language":"obsolete","launch":{"console":"series-z","resolution":"9999x9999","prepareMode":"weird","dlssPreset":"Q","dlssInt8":"m-int4","mipBias":1e39,"streamBudget":511,"cardBudget":18446744073709551615,"dstorageCacheGb":18446744073709551615},"theme":{"preset":"neon","colors":{"accent":"#xyzxyz","bg":"#123abc","obsolete":"#abcdef"}}}"##,
        )
        .unwrap();
        let loaded = Config::load(dir.path()).unwrap();
        loaded.validate().unwrap();
        assert_eq!(loaded.language, "zh-CN");
        assert_eq!(loaded.launch.console, "series-s");
        assert_eq!(loaded.launch.resolution, DEFAULT);
        assert_eq!(loaded.launch.prepare_mode, "full");
        assert_eq!(loaded.launch.dlss_preset, DEFAULT);
        assert_eq!(loaded.launch.stream_budget, None);
        assert_eq!(loaded.launch.dlss_int8, "off");
        assert_eq!(loaded.launch.mip_bias, None);
        assert_eq!(loaded.launch.card_budget, None);
        assert_eq!(loaded.launch.dstorage_cache_gb, None);
        assert_eq!(loaded.theme.preset, "ember");
        assert_eq!(loaded.theme.colors.len(), 1);
        assert_eq!(loaded.theme.colors["bg"], "#123abc");
        assert!(loaded.launch.rain_fix);
        assert!(loaded.rain_fix_default_v090);
        // The repair is persisted, so the next launch starts from valid values.
        let text = fs::read_to_string(&path).unwrap();
        for stale in [
            "xyzxyz",
            "obsolete",
            "9999x9999",
            "series-z",
            "weird",
            "m-int4",
            "18446744073709551615",
        ] {
            assert!(!text.contains(stale), "{stale} left in {text}");
        }
        assert_eq!(Config::load(dir.path()).unwrap(), loaded);
    }

    #[test]
    fn save_preserves_an_unparseable_config_before_overwriting_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("launcher-config.json");
        let backup = dir.path().join("launcher-config.json.bak");
        // One trailing comma makes every option and path in here unreadable.
        let corrupt = br#"{"language":"en","launch":{},}"#;
        fs::write(&path, corrupt).unwrap();
        assert!(Config::load(dir.path()).is_err());

        let mut config = Config::default();
        config.save(dir.path()).unwrap();
        assert_eq!(fs::read(&backup).unwrap(), corrupt);
        assert_eq!(Config::load(dir.path()).unwrap(), config.clone());

        // The repaired file is parseable now: later saves add no backups
        // and never touch the preserved copy.
        config.language = "de".into();
        config.save(dir.path()).unwrap();
        assert_eq!(fs::read(&backup).unwrap(), corrupt);
        assert!(!dir.path().join("launcher-config.json.bak.1").exists());

        // Corrupting it again preserves the new bytes beside the old copy.
        fs::write(&path, b"{").unwrap();
        config.save(dir.path()).unwrap();
        assert_eq!(fs::read(&backup).unwrap(), corrupt);
        assert_eq!(
            fs::read(dir.path().join("launcher-config.json.bak.1")).unwrap(),
            b"{"
        );
    }

    #[test]
    fn save_preserves_invalid_utf8_config_bytes_exactly() {
        let dir = tempfile::tempdir().unwrap();
        let bytes = [0xff, 0xfe, b'{', 0x80, b'}'];
        fs::write(dir.path().join("launcher-config.json"), bytes).unwrap();
        Config::default().save(dir.path()).unwrap();
        assert_eq!(
            fs::read(dir.path().join("launcher-config.json.bak")).unwrap(),
            bytes
        );
        assert!(Config::load(dir.path()).is_ok());
    }

    #[test]
    fn save_creates_no_backup_for_a_missing_or_parseable_config() {
        let dir = tempfile::tempdir().unwrap();
        let backup = dir.path().join("launcher-config.json.bak");
        Config::default().save(dir.path()).unwrap();
        assert!(!backup.exists());

        // Parseable JSON with an invalid value is repaired on load, not
        // backed up on every save.
        fs::write(
            dir.path().join("launcher-config.json"),
            concat!("\u{feff}\u{feff}", r#"{"launch":{"console":"bogus"}}"#),
        )
        .unwrap();
        Config::default().save(dir.path()).unwrap();
        assert!(!backup.exists());
    }

    #[test]
    fn failed_backup_leaves_unreadable_config_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("launcher-config.json");
        fs::write(&path, b"{").unwrap();
        let error = write_config(&path, b"{}", |_, bytes| {
            // A regular file cannot serve as the backup directory.
            backup_unreadable(&path.join("launcher-config.json"), bytes)
        })
        .unwrap_err();
        assert!(error.to_string().contains("Preserving unreadable"));
        assert_eq!(fs::read(path).unwrap(), b"{");
    }

    #[test]
    fn save_refuses_to_overwrite_a_config_changed_after_backup() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("launcher-config.json");
        fs::write(&path, b"{").unwrap();
        let edited = br#"{"language":"de"}"#;
        let error = write_config(&path, b"{}", |path, bytes| {
            backup_unreadable(path, bytes)?;
            fs::write(path, edited)?;
            Ok(())
        })
        .unwrap_err();
        assert!(error.to_string().contains("changed while saving"));
        assert_eq!(fs::read(path).unwrap(), edited);
        assert_eq!(fs::read(dir.path().join("launcher-config.json.bak")).unwrap(), b"{");
    }

    #[test]
    fn memory_budgets_reject_gb_typos_and_migrate_legacy_small_values() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::initial(dir.path());
        config.launch.card_budget = Some(8);
        assert!(config.validate().is_err());
        config.launch.card_budget = Some(511);
        assert!(config.validate().is_err());
        config.launch.card_budget = Some(512);
        assert!(config.validate().is_ok());

        config.launch.stream_budget = Some(12);
        assert!(config.validate().is_err());
        config.launch.stream_budget = Some(511);
        assert!(config.validate().is_err());
        config.launch.stream_budget = Some(512);
        config.launch.kept_mips_mb = Some(1);
        assert!(config.validate().is_ok());

        // Existing launcher-config.json with a saved small value (e.g. `8`)
        // resets to None (Default) on load so the user auto-recovers.
        fs::write(
            dir.path().join("launcher-config.json"),
            r#"{"launch": {"cardBudget": 8, "streamBudget": 16}}"#,
        )
        .unwrap();
        let loaded = Config::load(dir.path()).unwrap();
        assert_eq!(loaded.launch.card_budget, None);
        assert_eq!(loaded.launch.stream_budget, None);
    }

    #[test]
    fn migration_ignores_the_live_foreign_ini_and_preserves_old_vodka_edits() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let data = base.join("shared");
        settings::atomic_write(&settings::path(&data), b"frame_rate = 60\n").unwrap();
        let legacy = serde_json::json!({
            "paths": { "dataDir": data },
            "selectedLaunchTrack": "nvidia",
            "launch": { "vsync": true },
            "trackLaunches": {"amd": {"cardBudget": 8}},
            "profiles": {"Profile 1": {"launch": {"streamBudget": 12}, "settings": {}}}
        });
        let file = base.join("launcher-config.json");
        fs::write(&file, legacy.to_string()).unwrap();
        let config = Config::load(base).unwrap();
        assert_eq!(config.active_profile, "Default");
        assert_eq!(config.track_launches["amd"].card_budget, None);
        assert_eq!(config.profiles["Profile 1"].launch.stream_budget, None);
        settings::atomic_write(&settings::store_path(base, "vodka"), b"frame_rate = 120\n").unwrap();
        fs::write(&file, legacy.to_string()).unwrap();
        let config = Config::load(base).unwrap();
        assert_eq!(config.active_profile, "Profile 2");
        assert_eq!(Config::load(base).unwrap(), config);
    }

    #[test]
    fn portable_installations_migrate_settings_without_sharing_targets() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path().join("profile");
        let a = temp.path().join("Game");
        let b = temp.path().join("Game copy");
        let mut old = Config::default();
        old.language = "en".into();
        old.paths.larp_exe = b.join("VODKA/vodka.exe");
        old.paths.game_dir = b.join("Gamefile");
        old.paths.mods_dir = b.join("extra");
        old.paths.cache_dir = b.join("VODKA/cache");
        old.launch.mfg_unlocker = b.join("mfg.dll");
        old.track_launches.insert("vodka".into(), old.launch.clone());
        old.profiles.entry("Old".into()).or_default().launch = old.launch.clone();
        old.save(&base).unwrap();
        let original = fs::read(base.join("launcher-config.json")).unwrap();
        let mut migrated = Config::for_install(&base, &a).unwrap();
        assert_eq!(migrated.language, "en");
        assert!(migrated.track_launches["vodka"].mfg_unlocker.as_os_str().is_empty());
        assert!(migrated.profiles["Old"].launch.mfg_unlocker.as_os_str().is_empty());
        for path in [&migrated.paths.larp_exe, &migrated.paths.game_dir, &migrated.paths.cache_dir,
                     &migrated.paths.mods_dir, &migrated.launch.mfg_unlocker] {
            assert!(!path.starts_with(&b), "stale target {}", path.display());
        }
        migrated.paths.cache_dir = temp.path().join("explicit");
        migrated.save(&Config::profile(&base, &a)).unwrap();
        assert_eq!(Config::for_install(&base, &a).unwrap().paths.cache_dir, migrated.paths.cache_dir);
        assert_eq!(Config::for_install(&base, &b).unwrap().paths.cache_dir, old.paths.cache_dir);
        assert_eq!(fs::read(base.join("launcher-config.json")).unwrap(), original);
    }

    #[test]
    fn playstation_input_migrates_the_checkbox_and_round_trips_one_choice() {
        use PlayStationInput::{Auto, Native, Sdl};
        for (json, expected) in [
            (r#"{}"#, Auto),
            (r#"{"launch":{}}"#, Auto),
            (r#"{"launch":{"dsPreferNative":false}}"#, Auto),
            (r#"{"launch":{"dsPreferNative":true}}"#, Native),
            (r#"{"launch":{"dsPreferNative":true,"dsInput":"sdl"}}"#, Sdl),
            (r#"{"launch":{"dsInput":"auto","dsPreferNative":true}}"#, Auto),
        ] {
            let config: Config = serde_json::from_str(json).unwrap();
            assert_eq!(config.launch.ds_input, expected);
        }
        let mut config = Config::default();
        config.launch.ds_triggers = false;
        config.launch.ds_haptics = false;
        config.launch.ds_trigger_strength = "weak".into();
        config.launch.ds_lightbar = "amber".into();
        for (mode, value) in [(Native, "native"), (Sdl, "sdl"), (Auto, "auto")] {
            config.launch.ds_input = mode;
            config.validate().unwrap();
            let saved = serde_json::to_value(&config).unwrap();
            assert_eq!(saved["launch"]["dsInput"], value);
            assert!(saved["launch"].get("dsPreferNative").is_none());
            assert_eq!(serde_json::from_value::<Config>(saved).unwrap(), config);
        }
    }

    #[test]
    fn old_configs_keep_full_preparation_and_modes_round_trip() {
        let mut config: Config = serde_json::from_str(r#"{"launch": {"lazyPipelines": true}}"#).unwrap();
        assert_eq!(config.launch.prepare_mode, "full");
        for mode in ["fast", "balanced", "full"] {
            config.launch.prepare_mode = mode.into();
            config.validate().unwrap();
            let saved = serde_json::to_value(&config).unwrap();
            assert_eq!(saved["launch"]["prepareMode"], mode);
            let restored = serde_json::from_value::<Config>(saved).unwrap();
            assert_eq!(restored.launch.prepare_mode, mode);
            assert!(restored.launch.lazy_pipelines);
        }
        config.launch.prepare_mode = "unsupported".into();
        assert!(config.validate().is_err());
    }

    #[test]
    fn dlss_int8_defaults_to_off_and_validates_modes() {
        let mut config: Config =
            serde_json::from_str(r#"{"launch": {"dlssPreset": "K"}}"#).unwrap();
        assert_eq!(config.launch.dlss_int8, "off");
        for mode in [
            "off",
            "auto-precision",
            "auto-performance",
            "m-int8",
            "m-perf",
            "l-int8",
            "l-perf",
        ] {
            config.launch.dlss_int8 = mode.into();
            config.validate().unwrap();
        }
        config.launch.dlss_int8 = "unsupported".into();
        assert_eq!(
            config.validate().unwrap_err().to_string(),
            "Choose a supported DLSS INT8 mode"
        );
    }

    #[test]
    fn loads_a_config_saved_with_a_utf8_bom() {
        // Windows PowerShell and older Notepad write UTF-8 with a byte order mark.
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join("launcher-config.json"),
            "\u{feff}{\"language\":\"de\",\"launch\":{\"console\":\"series-x\"}}",
        )
        .unwrap();
        let loaded = Config::load(dir.path()).unwrap();
        assert_eq!(loaded.language, "de");
        assert_eq!(loaded.launch.console, "series-x");
    }

    #[test]
    fn migrates_legacy_rt_off_to_hardware() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join("launcher-config.json"),
            r#"{"launch": {"rt": "off"}}"#,
        )
        .unwrap();
        let loaded = Config::load(dir.path()).unwrap();
        assert_eq!(loaded.launch.rt, "hardware");
    }

    #[test]
    fn migrates_legacy_larp_exe_to_vodka_exe() {
        let dir = tempfile::tempdir().unwrap();
        let legacy = dir.path().join("larp.exe");
        let vodka = dir.path().join("vodka.exe");
        fs::write(&legacy, b"old").unwrap();
        fs::write(&vodka, b"new").unwrap();
        let mut paths = Paths {
            larp_exe: legacy,
            ..Paths::default()
        };
        assert!(migrate_core_exe(&mut paths, None));
        assert_eq!(paths.larp_exe, vodka);
    }

    #[test]
    fn new_themes_and_letterbox_round_trip_with_a_wide_resolution() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::default();
        assert!(!config.launch.no_letterbox);
        config.launch.no_letterbox = true;
        config.launch.resolution = "5120x2160".into();
        for preset in ["vice", "ocean", "leonida"] {
            config.theme.preset = preset.into();
            config.save(dir.path()).unwrap();
            assert_eq!(Config::load(dir.path()).unwrap(), config);
        }
    }

    #[test]
    fn config_round_trips_paths_launch_and_palette() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::initial(dir.path());
        config.launch.resolution = "2560x1440".into();
        config.launch.card_budget = Some(6144);
        config.theme.preset = "paper".into();
        config
            .theme
            .colors
            .insert("accent".into(), "#333333".into());
        config.save(dir.path()).unwrap();
        assert_eq!(Config::load(dir.path()).unwrap(), config);
        config
            .theme
            .colors
            .insert("accent".into(), "#xyzxyz".into());
        assert!(config.save(dir.path()).is_err());
        assert_eq!(
            Config::load(dir.path()).unwrap().theme.colors["accent"],
            "#333333"
        );
    }

    #[test]
    fn fresh_cache_honors_explicit_and_existing_paths_before_creating_a_vodka_default() {
        let dir = tempfile::tempdir().unwrap();
        let launcher = dir.path();
        let base = launcher.join("profile");
        let vodka = launcher.join("VODKA");
        let exe = vodka.join("vodka.exe");
        assert_eq!(initial_cache_dir(None, &exe, Some(launcher), &base), vodka.join("cache"));
        assert_eq!(initial_cache_dir(None, Path::new(""), Some(launcher), &base), vodka.join("cache"));
        assert_eq!(initial_cache_dir(None, &launcher.join("Larp/bin/larp.exe"), Some(launcher), &base), vodka.join("cache"));
        fs::create_dir(launcher.join("cache")).unwrap();
        assert_eq!(initial_cache_dir(None, &exe, Some(launcher), &base), launcher.join("cache"));
        fs::create_dir_all(vodka.join("cache")).unwrap();
        assert_eq!(initial_cache_dir(None, &exe, Some(launcher), &base), vodka.join("cache"));
        let override_dir = launcher.join("explicit");
        assert_eq!(initial_cache_dir(Some(override_dir.clone()), &exe, Some(launcher), &base), override_dir);
    }

    #[test]
    fn existing_subdir_finds_portable_folders_only_when_present() {
        let install = tempfile::tempdir().unwrap();
        fs::create_dir(install.path().join("cache")).unwrap();
        fs::write(install.path().join("data"), b"").unwrap();

        assert_eq!(
            existing_subdir(install.path(), "cache"),
            Some(install.path().join("cache"))
        );
        assert_eq!(
            existing_subdir(install.path(), "data"),
            None,
            "a file is not a folder"
        );
        assert_eq!(existing_subdir(install.path(), "missing"), None);
        assert_eq!(
            existing_subdir(Path::new(""), "src"),
            None,
            "an unset directory never resolves against the working directory"
        );
    }

    #[test]
    fn auto_runtimes_defaults_on_and_round_trips_without_touching_old_configs() {
        let mut config: Config =
            serde_json::from_str(r#"{"launch":{"autoMinimize":false}}"#).unwrap();
        assert!(config.launch.auto_runtimes);
        config.launch.auto_runtimes = false;
        let saved = serde_json::to_value(&config).unwrap();
        assert_eq!(saved["launch"]["autoRuntimes"], false);
        let restored: Config = serde_json::from_value(saved).unwrap();
        assert!(!restored.launch.auto_runtimes);
    }
}
