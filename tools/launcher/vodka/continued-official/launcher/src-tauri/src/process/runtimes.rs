// VODKA Continued, 2026-12-28. Apply the desktop's NVIDIA package policy to Play native (ciborg900 #448).
use super::*;

pub fn runtime_dir(exe: &Path) -> Result<PathBuf> {
    config::validate_path("larpExe", exe)?;
    Ok(exe
        .parent()
        .context("The VODKA executable needs a parent directory")?
        .to_owned())
}

pub(super) fn resolve_runtime_dir(
    root: &Path,
    game_dir: &Path,
    subdir: &str,
    marker: &str,
) -> Option<PathBuf> {
    [root.join(subdir), game_dir.join("bin").join(subdir)]
        .into_iter()
        .find(|dir| dir.join(marker).is_file())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum DlssFg {
    NoPlugin,
    Int8,
    Unlocker,
}

/// What this launch starts with, from its environment and the saved choices.
/// F10 can change the first two while the game runs.
#[derive(Clone, Copy)]
pub(super) struct FrameGenChoice<'a> {
    pub generator: &'a str,
    pub multiplier: &'a str,
    /// The rate Intel's swap chain starts with. It replaces every other
    /// generator, whatever `generator` says.
    pub xess: Option<u32>,
}

impl<'a> FrameGenChoice<'a> {
    /// Reads `inherited` the way the game does (`settings::env` in larp-hle,
    /// `xefg::asked` in larp-gpu): numbers work as well as names, and a value
    /// it cannot read leaves the saved choice in place.
    pub(super) fn resolve<'e>(
        inherited: impl Fn(&str) -> Option<&'e std::ffi::OsStr>,
        saved: &'a Values,
    ) -> Self {
        let env = |key| {
            let text = inherited(key)?.to_str()?.trim().to_ascii_lowercase();
            (!text.is_empty()).then_some(text)
        };
        let saved = |key: &str| saved.get(key).map(String::as_str);
        let generator = match env("LARP_FRAME_GENERATOR").as_deref() {
            Some("1" | "dlss") => Some("dlss"),
            Some("2" | "fsr") => Some("fsr"),
            Some("3" | "xess") => Some("xess"),
            _ => None,
        }
        .or_else(|| saved("frame_generator"))
        .unwrap_or(DEFAULT);
        let multiplier = match env("LARP_FRAME_GENERATION").as_deref() {
            Some("0" | "off") => Some("off"),
            Some("1" | "2" | "2x") => Some("2x"),
            Some("3" | "3x") => Some("3x"),
            Some("4" | "4x") => Some("4x"),
            _ => None,
        }
        .or_else(|| saved("frame_generation"))
        .unwrap_or("off");
        let rate = |text: &str| {
            let rate = text.trim_end_matches('x').parse().ok();
            rate.filter(|n| (2..=4).contains(n))
        };
        // Once set, the variable decides alone, also when it says off.
        let xess = match env("LARP_XESS_FG") {
            Some(text) => rate(&text),
            None if generator == "xess" => rate(multiplier),
            None => None,
        };
        Self {
            generator,
            multiplier,
            xess,
        }
    }

    /// DLSS generates from the first frame. Auto tries DLSS on RTX.
    pub(super) fn starts_dlss(&self) -> bool {
        self.xess.is_none()
            && matches!(self.multiplier, "2x" | "3x" | "4x")
            && matches!(self.generator, DEFAULT | "dlss")
    }
}

// The separate Play native process reads its own settings after the
// launcher chooses the card. Share the same eligibility rules, then
// decide whether to load the unlocker once the effective rate is known.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum NvidiaHook {
    None,
    Int8,
    MfgFrom2x,
    MfgFrom3x,
}

pub(super) fn nvidia_hook(launch: &config::LaunchOptions, arch: Option<&str>) -> NvidiaHook {
    match arch {
        Some("turing" | "ampere") if launch.dlss_int8 != "off" => NvidiaHook::Int8,
        Some("turing" | "ampere") if launch.use_mfg_unlocker => NvidiaHook::MfgFrom2x,
        Some("ada") if launch.use_mfg_unlocker => NvidiaHook::MfgFrom3x,
        _ => NvidiaHook::None,
    }
}

/// Load the unlocker only for an active DLSS choice. Selecting it later
/// needs a device restart. Keep in step with launchHook in runtimePlan.ts.
pub(super) fn dlss_fg_runtime(
    launch: &config::LaunchOptions,
    streamline_present: bool,
    choice: FrameGenChoice<'_>,
    nvidia_arch: impl FnOnce() -> Option<String>,
) -> DlssFg {
    let int8 = launch.dlss_int8 != "off";
    // XeSS replaces the swap chain at startup and leaves Streamline out.
    if !streamline_present || choice.xess.is_some() || !(int8 || launch.use_mfg_unlocker) {
        return DlssFg::NoPlugin;
    }
    match nvidia_hook(launch, nvidia_arch().as_deref()) {
        NvidiaHook::Int8 => DlssFg::Int8,
        NvidiaHook::MfgFrom2x if choice.starts_dlss() => DlssFg::Unlocker,
        // Native 2x is ready without a plugin (#3798).
        NvidiaHook::MfgFrom3x if choice.starts_dlss() && choice.multiplier != "2x" => DlssFg::Unlocker,
        _ => DlssFg::NoPlugin,
    }
}

pub(super) fn resolve_mfg_unlocker(
    root: &Path,
    game_dir: &Path,
    launch: &config::LaunchOptions,
    runtime: DlssFg,
) -> Result<Option<PathBuf>> {
    if runtime != DlssFg::Unlocker {
        return Ok(None);
    }
    // A file that is gone does not stop the game: the installed one is used, or none.
    if launch.mfg_unlocker.is_file() {
        config::validate_path("mfgUnlocker", &launch.mfg_unlocker)?;
        return Ok(Some(launch.mfg_unlocker.clone()));
    }
    Ok([
        root.join("mfg").join("MFGUnlocker.dll"),
        game_dir.join("bin").join("mfg").join("MFGUnlocker.dll"),
    ]
    .into_iter()
    .find(|file| file.is_file()))
}

#[path = "../../../../native/mfg_menu.rs"]
mod mfg_menu;
pub(super) use mfg_menu::mark_mfg_menu_seen;
#[cfg(test)]
pub(super) use mfg_menu::{MFG_UI_INI, mfg_menu_marked_seen};
