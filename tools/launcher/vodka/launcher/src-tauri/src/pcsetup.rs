//! PC Setup: checks of the PC that the usual crashes and slowdowns come from
//! (pagefile, NVIDIA shader heap profile, GPU choice, hardware scheduling,
//! driver, game files, remappers and overlays, RAM and disk), each with its
//! fix where one can be applied from here, and the import of saves from a
//! LarpCity install.
//!
//! The graphics preset by VRAM is decided here ([`recommended_preset`]) but
//! applied by the frontend, which owns the launcher config and settings.ini.

use std::{
    fs,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result, bail};
use serde::Serialize;

use crate::{config::Config, process::command};

include!(concat!(env!("OUT_DIR"), "/shipped_shaders.rs"));

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Ok,
    Warn,
    Bad,
    Info,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub id: &'static str,
    pub title: &'static str,
    pub status: Status,
    pub detail: String,
    /// Label of the button that fixes it, when it can be fixed from here.
    pub fix: Option<&'static str>,
    /// The fix asks for administrator rights (one UAC prompt).
    pub admin: bool,
    /// The fix takes effect after a restart of Windows.
    pub reboot: bool,
}

impl Check {
    fn new(id: &'static str, title: &'static str, status: Status, detail: impl Into<String>) -> Self {
        Self { id, title, status, detail: detail.into(), fix: None, admin: false, reboot: false }
    }
    fn fix(mut self, label: &'static str, admin: bool, reboot: bool) -> Self {
        if self.status != Status::Ok {
            self.fix = Some(label);
            self.admin = admin;
            self.reboot = reboot;
        }
        self
    }
}

/// Recommended console profile and texture detail for a card with
/// `vram_gb` GB: Series S up to 10 GB, textures two levels down up to 6 GB
/// (suggested, never forced: the Setup tab applies it on request).
pub fn recommended_preset(vram_gb: f64) -> Option<(&'static str, &'static str)> {
    if vram_gb <= 0.0 {
        None
    } else if vram_gb < 7.0 {
        Some(("series-s", "2 levels down"))
    } else if vram_gb < 11.0 {
        Some(("series-s", "default"))
    } else {
        None
    }
}

// ---------------------------------------------------------------------------
// Small Windows readers, through the tools every Windows has (reg, tasklist).
// ---------------------------------------------------------------------------

fn run(program: &str, args: &[&str]) -> Option<String> {
    let out = command(program).args(args).output().ok()?;
    Some(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// The data of value `name` under `key` as `reg query` prints it.
fn reg_value(key: &str, name: &str) -> Option<String> {
    let text = run("reg.exe", &["query", key, "/v", name])?;
    parse_reg_value(&text, name)
}

fn parse_reg_value(text: &str, name: &str) -> Option<String> {
    text.lines().find_map(|line| {
        let line = line.trim();
        let rest = line.strip_prefix(name)?;
        if !rest.starts_with(char::is_whitespace) {
            return None;
        }
        let rest = rest.trim_start();
        // An empty value has nothing after its type.
        let (kind, data) = rest.split_once(char::is_whitespace).unwrap_or((rest, ""));
        kind.starts_with("REG_").then(|| data.trim().to_owned())
    })
}

fn dword(data: &str) -> Option<u32> {
    u32::from_str_radix(data.trim().trim_start_matches("0x"), 16).ok()
}

/// Lower-case image names of the running processes.
fn processes() -> Vec<String> {
    run("tasklist.exe", &["/FO", "CSV", "/NH"])
        .unwrap_or_default()
        .lines()
        .filter_map(|l| l.trim().strip_prefix('"')?.split('"').next().map(str::to_ascii_lowercase))
        .collect()
}

/// Runs `script` in an elevated PowerShell (one UAC prompt) and waits for it.
fn elevated_powershell(script: &str) -> Result<()> {
    let inner = script.replace('\'', "''");
    let outer = format!(
        "$p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile','-NonInteractive','-Command','{inner}'; exit $p.ExitCode"
    );
    let status = command("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &outer])
        .status()
        .context("Starting PowerShell")?;
    if !status.success() {
        bail!("The change was not made (administrator approval canceled or failed).");
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Hardware facts
// ---------------------------------------------------------------------------

#[derive(Debug, Default)]
struct Facts {
    gpu: String,
    vendor: u32,
    vram_gb: f64,
    /// NVIDIA's driver version (e.g. 572.16), from the user-mode driver version.
    nvidia_driver: Option<(u32, u32)>,
    /// Hardware (non-software) adapters.
    adapters: usize,
    ram_gb: f64,
}

#[cfg(windows)]
fn facts() -> Facts {
    use windows::Win32::{
        Graphics::Dxgi::{CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, IDXGIAdapter1, IDXGIDevice, IDXGIFactory1, IDXGIFactory6, DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE},
        System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX},
    };
    use windows::core::Interface;
    let mut facts = Facts::default();
    // SAFETY: plain DXGI queries; the descriptors are filled by DXGI.
    unsafe {
        if let Ok(factory) = CreateDXGIFactory1::<IDXGIFactory1>() {
            let mut adapters: Vec<IDXGIAdapter1> = Vec::new();
            if let Ok(f6) = factory.cast::<IDXGIFactory6>() {
                let mut i = 0;
                while let Ok(a) = f6.EnumAdapterByGpuPreference::<IDXGIAdapter1>(i, DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE) {
                    adapters.push(a);
                    i += 1;
                }
            } else {
                let mut i = 0;
                while let Ok(a) = factory.EnumAdapters1(i) {
                    adapters.push(a);
                    i += 1;
                }
            }
            let hardware: Vec<_> = adapters
                .into_iter()
                .filter_map(|a| a.GetDesc1().ok().map(|d| (a, d)))
                .filter(|(_, d)| d.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0)
                // Real GPUs only: virtual display adapters (Parsec, remote
                // desktop) have no video memory and are no choice for a game.
                .filter(|(_, d)| d.DedicatedVideoMemory > 0 || matches!(d.VendorId, 0x10de | 0x1002 | 0x8086))
                .collect();
            facts.adapters = hardware.len();
            if let Some((adapter, desc)) = hardware.first() {
                facts.gpu = String::from_utf16_lossy(&desc.Description).trim_end_matches('\0').to_owned();
                facts.vendor = desc.VendorId;
                facts.vram_gb = desc.DedicatedVideoMemory as f64 / (1u64 << 30) as f64;
                if desc.VendorId == 0x10de {
                    if let Ok(umd) = adapter.CheckInterfaceSupport(&IDXGIDevice::IID) {
                        facts.nvidia_driver = Some(nvidia_version(umd as u64));
                    }
                }
            }
        }
        let mut memory = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
        if GlobalMemoryStatusEx(&mut memory).is_ok() {
            facts.ram_gb = memory.ullTotalPhys as f64 / (1u64 << 30) as f64;
        }
    }
    facts
}

#[cfg(not(windows))]
fn facts() -> Facts {
    Facts::default()
}

/// NVIDIA's version from the user-mode driver version `a.b.c.d` (e.g.
/// 32.0.15.7216 → 572.16): the last digit of `c` and the four of `d`.
fn nvidia_version(umd: u64) -> (u32, u32) {
    let c = ((umd >> 16) & 0xffff) as u32;
    let d = (umd & 0xffff) as u32;
    let joined = (c % 10) * 10000 + d;
    (joined / 100, joined % 100)
}

/// The oldest NVIDIA driver the Setup tab is happy with.
const MIN_NVIDIA_DRIVER: (u32, u32) = (572, 16);

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

const MEMORY_KEY: &str = r"HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management";
const GRAPHICS_KEY: &str = r"HKLM\SYSTEM\CurrentControlSet\Control\GraphicsDrivers";
const GPU_PREFS_KEY: &str = r"HKCU\Software\Microsoft\DirectX\UserGpuPreferences";

/// How the pagefile is set, from the `PagingFiles` value.
#[derive(Debug, PartialEq)]
enum Pagefile {
    None,
    /// System managed (on some drive, or on all of them).
    Managed,
    /// Fixed sizes: the largest maximum in MB.
    Custom(u64),
}

fn parse_pagefile(data: &str) -> Pagefile {
    let entries: Vec<&str> = data.split("\\0").map(str::trim).filter(|e| !e.is_empty()).collect();
    if entries.is_empty() {
        return Pagefile::None;
    }
    let mut largest = 0;
    for entry in entries {
        let parts: Vec<&str> = entry.split_whitespace().collect();
        let sizes: Vec<u64> = parts.iter().skip(1).filter_map(|p| p.parse().ok()).collect();
        if entry.starts_with('?') || sizes.is_empty() || sizes.iter().all(|&s| s == 0) {
            return Pagefile::Managed;
        }
        largest = largest.max(*sizes.last().unwrap_or(&0));
    }
    Pagefile::Custom(largest)
}

fn extract_drive(entry: &str) -> Option<String> {
    let trimmed = entry.trim().trim_start_matches(r"\??\");
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        Some(format!("{}:", (bytes[0] as char).to_ascii_uppercase()))
    } else {
        None
    }
}

/// Drives that have a system-managed pagefile according to `PagingFiles` (and
/// `ExistingPageFiles` when `PagingFiles` uses `?:\pagefile.sys`), falling back
/// to `sys_drive` when no explicit drive letter is present (#236).
fn managed_pagefile_drives(paging_files: &str, existing: Option<&str>, sys_drive: &str) -> Vec<String> {
    let mut drives = Vec::new();
    let mut saw_auto = false;
    for entry in paging_files.split("\\0").map(str::trim).filter(|e| !e.is_empty()) {
        let parts: Vec<&str> = entry.split_whitespace().collect();
        let sizes: Vec<u64> = parts.iter().skip(1).filter_map(|p| p.parse().ok()).collect();
        let is_managed = entry.starts_with('?') || sizes.is_empty() || sizes.iter().all(|&s| s == 0);
        if !is_managed {
            continue;
        }
        if entry.starts_with('?') {
            saw_auto = true;
        } else if let Some(d) = extract_drive(entry)
            && !drives.contains(&d)
        {
            drives.push(d);
        }
    }
    if saw_auto
        && let Some(existing) = existing
    {
        for entry in existing.split("\\0").map(str::trim).filter(|e| !e.is_empty()) {
            if let Some(d) = extract_drive(entry)
                && !drives.contains(&d)
            {
                drives.push(d);
            }
        }
    }
    if drives.is_empty() {
        drives.push(extract_drive(sys_drive).unwrap_or_else(|| "C:".to_owned()));
    }
    drives
}

fn check_pagefile(facts: &Facts) -> Check {
    let title = "Windows pagefile";
    let raw = reg_value(MEMORY_KEY, "PagingFiles");
    let state = raw.as_deref().map(parse_pagefile);
    let ram_mb = (facts.ram_gb.max(0.0) * 1024.0) as u64;
    let min_commit_mb: u64 = 36 * 1024;
    let wanted_mb = min_commit_mb.saturating_sub(ram_mb).max(16 * 1024);
    let sys_drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
    match state {
        Some(Pagefile::Managed) => {
            let existing = reg_value(MEMORY_KEY, "ExistingPageFiles");
            let drives = managed_pagefile_drives(raw.as_deref().unwrap_or(""), existing.as_deref(), &sys_drive);
            let best = drives
                .iter()
                .filter_map(|d| free_gb(Path::new(&format!("{d}\\"))).map(|free| (d.as_str(), free)))
                .max_by(|a, b| a.1.total_cmp(&b.1));
            if let Some((drive, free)) = best
                && free < 20.0
            {
                Check::new(
                    "pagefile",
                    title,
                    Status::Warn,
                    format!(
                        "System managed, but only {free:.1} GB free on {drive} — Windows needs ~20 GB free to grow the pagefile or the game can crash with os error 1455."
                    ),
                )
            } else {
                Check::new("pagefile", title, Status::Ok, "System managed: Windows grows it when the game needs more memory.")
            }
        }
        Some(Pagefile::Custom(mb)) if mb >= wanted_mb => {
            Check::new("pagefile", title, Status::Ok, format!("Custom, up to {} GB.", mb / 1024))
        }
        Some(Pagefile::Custom(mb)) => Check::new(
            "pagefile",
            title,
            Status::Bad,
            format!(
                "Custom and small (up to {} GB; commit limit ~{} GB). The game and shader compiler can crash with os error 1455 / 0xC0000409 when commit runs out.",
                mb / 1024,
                (ram_mb + mb) / 1024
            ),
        )
        .fix("Set to System Managed", true, true),
        Some(Pagefile::None) => Check::new("pagefile", title, Status::Bad, "Turned off. The game needs one: crashes with os error 1455 are likely.")
            .fix("Set to System Managed", true, true),
        None => Check::new("pagefile", title, Status::Info, "Could not be read."),
    }
}

fn check_gpu(facts: &Facts) -> Check {
    let title = "Graphics card";
    if facts.gpu.is_empty() {
        return Check::new("gpu", title, Status::Info, "Could not be read.");
    }
    let vram = format!("{} · {:.0} GB VRAM", facts.gpu, facts.vram_gb);
    match facts.vendor {
        0x10de => Check::new("gpu", title, Status::Ok, vram),
        0x1002 => Check::new("gpu", title, Status::Info, format!("{vram} · AMD Radeon（VODKA 0.7 起提供实验性支持）")),
        _ => Check::new("gpu", title, Status::Warn, vram),
    }
}

fn check_driver(facts: &Facts) -> Option<Check> {
    if facts.vendor != 0x10de { return None; }
    let (major, minor) = facts.nvidia_driver?;
    let title = "NVIDIA driver";
    let detail = format!("Version {major}.{minor:02}.");
    Some(if (major, minor) >= MIN_NVIDIA_DRIVER {
        Check::new("driver", title, Status::Ok, detail)
    } else {
        Check::new(
            "driver",
            title,
            Status::Warn,
            format!("{detail} Older than {}.{:02}: update for DLSS 4 / Frame Generation and fewer driver resets.", MIN_NVIDIA_DRIVER.0, MIN_NVIDIA_DRIVER.1),
        )
        .fix("Get the latest driver", false, false)
    })
}

fn check_preset(facts: &Facts, console: &str, texture: &str) -> Option<Check> {
    let (want_console, want_texture) = recommended_preset(facts.vram_gb)?;
    let title = "Settings for your VRAM";
    let ok = console == want_console && (want_texture == "default" || texture == want_texture);
    let wanted = if want_texture == "default" {
        "Series S".to_owned()
    } else {
        "Series S and Texture Detail −2 levels (fixes textures staying black or blurry on 6 GB cards)".to_owned()
    };
    Some(if ok {
        Check::new("preset", title, Status::Ok, format!("Matches the recommendation for {:.0} GB: {wanted}.", facts.vram_gb))
    } else {
        Check::new("preset", title, Status::Warn, format!("Recommended for {:.0} GB: {wanted}.", facts.vram_gb))
            .fix("Apply recommended", false, false)
    })
}

fn check_nvprofile(facts: &Facts, exe: &Path, root: &Path) -> Option<Check> {
    if facts.vendor != 0x10de || !exe.is_file() {
        return None;
    }
    let title = "NVIDIA shader cache profile";
    let code = command(exe).current_dir(root).arg("nvprofile").status().ok()?.code();
    Some(match code {
        Some(0) => Check::new("nvprofile", title, Status::Ok, "The driver's shader heap is raised for vodka.exe (fewer 0x887A0005 device resets)."),
        Some(2) => Check::new("nvprofile", title, Status::Warn, "The driver's shader heap is at its default 512 MB: 8 GB cards can hit 0x887A0005 device resets.")
            .fix("Apply NVIDIA profile", true, false),
        _ => Check::new("nvprofile", title, Status::Info, "Could not be checked."),
    })
}

fn gpu_pref_value(exe: &Path) -> Option<String> {
    reg_value(GPU_PREFS_KEY, &exe.to_string_lossy())
}

fn check_gpu_preference(facts: &Facts, exe: &Path) -> Option<Check> {
    if facts.adapters < 2 || !exe.is_file() {
        return None;
    }
    let title = "GPU used by vodka.exe";
    Some(if gpu_pref_value(exe).is_some_and(|v| v.contains("GpuPreference=2")) {
        Check::new("gpupref", title, Status::Ok, "Set to High performance.")
    } else {
        Check::new(
            "gpupref",
            title,
            Status::Warn,
            "This PC has more than one GPU. Windows may run the game on the integrated one (very slow, or 0xC0000409 crashes).",
        )
        .fix("Use High performance GPU", false, false)
    })
}

fn check_hags(facts: &Facts) -> Option<Check> {
    if facts.vendor != 0x10de {
        return None;
    }
    let title = "Hardware-accelerated GPU scheduling";
    let mode = reg_value(GRAPHICS_KEY, "HwSchMode").and_then(|d| dword(&d));
    Some(match mode {
        Some(2) => Check::new("hags", title, Status::Ok, "On (needed for DLSS Frame Generation)."),
        _ => Check::new("hags", title, Status::Warn, "Off: DLSS Frame Generation cannot run without it.").fix("Turn on", true, true),
    })
}

/// Files of the game dump whose absence the title asserts on.
const GAME_FILES: &[(&str, &str)] = &[
    ("appdata0.rpf", "appdata0.rpf next to game_scarlett_master.exe"),
    (r"data\ttdb\graphics\ttdb_graphics.ttpf", r"data\ttdb\graphics\ttdb_graphics.ttpf"),
];

fn check_game_files(game_dir: &Path) -> Check {
    let title = "Game files";
    if game_dir.as_os_str().is_empty() {
        return Check::new("gamefiles", title, Status::Info, "Choose the game folder in Settings → Game & Paths first.");
    }
    let missing: Vec<&str> = GAME_FILES.iter().filter(|(p, _)| !game_dir.join(p).is_file()).map(|(_, l)| *l).collect();
    if missing.is_empty() {
        Check::new("gamefiles", title, Status::Ok, "The files the game checks at start are there.")
    } else {
        Check::new("gamefiles", title, Status::Bad, format!("Missing: {}. Re-copy your game dump.", missing.join(", ")))
    }
}

/// Summary of files inside `shader-replace/` compared against VODKA's own shipped list.
#[derive(Debug, Default)]
pub struct ShaderPackAudit {
    pub vodka_files: usize,
    /// Shader files and pack markers that are not VODKA's (see [`release_shader_name`]).
    pub foreign_files: Vec<PathBuf>,
    pub foreign_dxil: usize,
    pub has_victory_marker: bool,
    pub is_source_tree: bool,
}

/// Resolves the active `shader-replace` directory the same way `process.rs` does.
pub fn resolve_shader_replace_dir(config: &Config, root: &Path) -> Option<PathBuf> {
    if !config.paths.shader_replace.as_os_str().is_empty() {
        return config.paths.shader_replace.is_dir().then(|| config.paths.shader_replace.clone());
    }
    let source_shaders = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../shaders/replace");
    [root.join("shader-replace"), source_shaders]
        .into_iter()
        .find(|p| p.is_dir())
}

/// Match the shader filenames packaged by scripts/build-release.ps1.
pub(crate) fn release_shader_name(name: &str) -> bool {
    let mut parts = name.split('.');
    let hash = parts.next().unwrap_or_default();
    hash.len() == 16
        && hash.bytes().all(|b| b.is_ascii_hexdigit())
        && matches!(parts.next(), Some("compute" | "pixel" | "vertex" | "mesh"))
        && matches!(parts.next(), Some("dxil" | "views" | "interface" | "cbvs" | "srvs" | "tsrvs" | "tuavs"))
        && parts.next().is_none()
}

/// Audits `dir` for foreign shader-pack files (e.g. Victory/ReVictory or LarpCity packs
/// mixed into VODKA's `shader-replace/`).
pub fn audit_shader_replace(dir: &Path) -> ShaderPackAudit {
    let mut audit = ShaderPackAudit::default();
    let Ok(entries) = fs::read_dir(dir) else {
        return audit;
    };
    let files: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .collect();
    // Dev checkouts pointing directly at `shaders/replace` contain `.hlsl` sources.
    if files.iter().any(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("hlsl"))) {
        audit.is_source_tree = true;
        audit.vodka_files = files.len();
        return audit;
    }
    for path in files {
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let lower = name.to_ascii_lowercase();
        if SHIPPED_SHADERS.binary_search(&lower.as_str()).is_ok() {
            audit.vodka_files += 1;
        } else if lower == ".shader-pack-version" || release_shader_name(&lower) {
            if lower == ".shader-pack-version" {
                audit.has_victory_marker = true;
            }
            if lower.ends_with(".dxil") {
                audit.foreign_dxil += 1;
            }
            audit.foreign_files.push(path);
        }
    }
    audit.foreign_files.sort();
    audit
}

/// Prefer the changelog from a manually extracted portable ZIP. The GBT
/// marker may still refer to the previously installed runtime.
pub(crate) fn vodka_release(root: &Path) -> Option<String> {
    fn version(text: &str) -> Option<String> {
        let tag = text.trim_start_matches('\u{feff}').trim().trim_matches(['[', ']'])
            .trim_start_matches(['v', 'V']);
        let mut parts = tag.split('-').next()?.split('.');
        for _ in 0..3 {
            parts.next()?.parse::<u32>().ok()?;
        }
        parts.next().is_none().then(|| tag.to_owned())
    }
    fs::read_to_string(root.join("CHANGELOG.md")).ok().and_then(|text| {
        text.trim_start_matches('\u{feff}').lines().take(80)
            .filter_map(|line| line.strip_prefix("## "))
            .filter_map(|heading| heading.split_whitespace().next())
            .find_map(version)
    }).or_else(|| {
        version(&fs::read_to_string(root.join(".gbt-vodka-version")).ok()?)
    })
}

// #4902: pre-v0.9.0 replacements share an 8-bit tile column with the old
// translator. Refuse only known binaries, so custom wide-tile builds still
// work. Size is a cheap filter, never evidence without the full BLAKE3 digest.
// v0.8.1 writer, readers and both shadow variants, then two older writers.
const LEGACY_TILE_DXIL: &[(usize, &str)] = &[
    (300_020, "5fe06ae9c0a0377c5e9d692313bcf571d71ebe325af4b6150d550f23f230f17a"), // 1250dc0656b3c091
    (40_456, "b25889e0dae4ea5b09da4c32b3a8eb015fda98d7c4005afdcf25750d08d9c86c"), // 17829ac71aab4e8d
    (40_636, "03cea6971f8412b576b323b0c4b965f6e5ecf61cc73e3813fef27e65cd3347cb"), // 191ecaed66eea3b1
    (289_836, "1c8aa6fe2cd28629dc37f747275d893654261acb493363c663e113e4abee5158"), // 221925bf9ed4e06e
    (206_220, "0d4d4bde8430c2f8f64155a24fa78ed4834c77853af6610e9c63e4d4245cb4e5"), // 22f3f0f74693bff9
    (200_448, "0ad8cf4981adeb2674a77f2f0956c93a53972cc02dec5276d2b7fda75f855528"), // 534b3645dd344ab2
    (245_936, "90634740da783dd9c086d9894b7b5ed975f6578172e0dc5ee5c614bd60243a77"), // 693d1d787d4a22eb
    (333_200, "e76243686274626c9c66bffeced1221ae5a1a80c4d8e3bbbb16120370f513144"), // 7ec122fc9eedf367
    (219_156, "a41160ef01a098a5fdf4193136fae6da8cc9dbb6d5deb4193b6dd2ec2b52998b"), // 813783478ebb80e6
    (30_476, "2d5934c1f54dc3d05342cbff557f9ec00a45808862f93ce0261cec921cd179fa"), // a1b20bc47e3c9597
    (243_600, "0f3ee7c5a76226881e06a2c9b3eb5d86b2c3f08b6c66bade73cf3fa7c3ebf27a"), // a41f0b553a07e79d
    (42_268, "b2324d3152a35aec70ce801bae34ffdb52feb93ebbac4b4113fe7d5946c22787"), // afeea48bbb9913ad
    (12_556, "1aff90e87cb39848472d20bba7fd0a6dcb4b37c489a092626a3a2b4d4d9a614c"), // b8f3f7979d6bbc50
    (31_552, "f9490cf2c43ba8e80336bd4de589f1d0d294c3cae8d115efe54c9b52817815b6"), // e8c962358d862e3f
    (279_560, "d0b0f5d4e3003c24f989b831f47c7cf28bb7b8be35280ca871e4f6b3b1c343ab"), // fb515ca95d694c18
    (327_640, "3ff0d9f8a2da491ad60b28ee50d1464c89e0e95e8d1817621178370996a4f918"), // ffd9788ba9fec033
    (113_784, "c1c10edf3a19db0a4be9cf2f7dbe5873ebda73615196d6825b6da6119ecbef5d"), // nvidia-od/191ecaed66eea3b1
    (12_584, "3a6e1934f002089ab1c246c7460138757cd4c3989649a34a595bba84046d8eed"), // b8f3f7979d6bbc50 (larp-60fps)
    (12_540, "2327e32c3b4c18f732164daf305e0bdccce16985ef313505f31c81bcde8b61b5"), // heap-2097152/b8f3f7979d6bbc50 (LarpCity 1.3.1)
];

const SHADOW_OD: &str = "nvidia-od/191ecaed66eea3b1.compute.dxil";

fn legacy_lighting_files(dir: &Path, known: &[(usize, &str)]) -> Vec<String> {
    use std::io::Read;
    let Ok(entries) = fs::read_dir(dir) else { return Vec::new() };
    let mut names = entries.flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| {
            let lower = name.to_ascii_lowercase();
            lower.ends_with(".compute.dxil") && release_shader_name(&lower)
        })
        .chain(std::iter::once(SHADOW_OD.to_owned()))
        .filter(|name| {
            let path = dir.join(name);
            let Ok(meta) = path.metadata() else { return false };
            if !meta.is_file() || !known.iter().any(|&(size, _)| size as u64 == meta.len()) {
                return false;
            }
            let Ok(file) = fs::File::open(path) else { return false };
            let mut bytes = Vec::new();
            if file.take(meta.len() + 1).read_to_end(&mut bytes).is_err() {
                return false;
            }
            known.iter().any(|&(size, digest)| {
                bytes.len() == size && blake3::hash(&bytes).to_hex().as_str() == digest
            })
        })
        .collect::<Vec<_>>();
    names.sort_unstable();
    names
}

/// The launcher supports rollbacks, custom packs and several runtimes. A
/// missing file or a different custom build cannot prove a tile mismatch.
pub(crate) fn check_launch_shaders(root: &Path, dir: &Path) -> Result<()> {
    if vodka_release(root).as_deref() == Some("0.9.0") {
        let files = legacy_lighting_files(dir, LEGACY_TILE_DXIL);
        if !files.is_empty() {
            bail!(
                "VODKA v0.9.0 的光照使用 9 位分块，检测到旧版 8 位着色器，混用会导致阴影横纹或光照异常。请从同一版完整安装包恢复 vodka.exe 和 shader-replace 目录。位置 {}，文件 {}",
                dir.display(), files.join(", ")
            );
        }
    }
    Ok(())
}

// The v0.9.0 shader pack (wide lighting tiles PR #3916 + guarded ray-query replacements).
// Pin one digest over the sorted release manifest (name, NUL, binary SHA-256), including
// the guarded variant. The v0.9.0 manifest includes the nvidia-od variant.
const SHADER_PACK_SHA256: &str = "03e8773e743584e3a0e762ad6f9ba4a841188eb80fc4dfc84c0a62004b7a8744";

fn bundled_shader_fingerprint(dir: &Path, names: &[&str]) -> Result<String> {
    use sha2::{Digest, Sha256};
    use std::io::Read;

    let mut pack = Sha256::new();
    for &name in names {
        let file = fs::File::open(dir.join(name))?;
        let meta = file.metadata()?;
        let len = meta.len();
        anyhow::ensure!(meta.is_file() && (1..=16 * 1024 * 1024).contains(&len), "Invalid size for {name}");
        let mut digest = Sha256::new();
        let read = std::io::copy(&mut file.take(len + 1), &mut digest)?;
        anyhow::ensure!(read == len, "Incomplete read of {name}");
        pack.update(name.as_bytes());
        pack.update([0]);
        pack.update(digest.finalize());
    }
    Ok(format!("{:x}", pack.finalize()))
}

fn check_shader_replace(config: &Config, root: &Path) -> Check {
    let title = "Shader replacements";
    let Some(dir) = resolve_shader_replace_dir(config, root) else {
        return Check::new(
            "shaders",
            title,
            Status::Bad,
            "Missing shader-replace folder next to vodka.exe. Extract the full vodka-win64.zip archive (including shader-replace) into one folder.",
        );
    };
    let audit = audit_shader_replace(&dir);
    if !audit.foreign_files.is_empty() {
        let n = audit.foreign_files.len();
        let detail = if audit.has_victory_marker {
            format!(
                "Found {n} foreign file(s) in shader-replace (Victory / ReVictory shader pack detected via .shader-pack-version). Foreign shader packs use a different layout and cause missing pipelines / a black 3D world."
            )
        } else if audit.foreign_dxil > 0 {
            format!(
                "Found {n} unrecognized file(s) in shader-replace ({} foreign .dxil). Mixing shader packs from other forks (Victory, LarpCity, etc.) causes missing pipelines and a black 3D world.",
                audit.foreign_dxil
            )
        } else {
            format!(
                "Found {n} unrecognized extra file(s) in shader-replace. Clean them so only VODKA's shipped shaders remain."
            )
        };
        let status = if audit.has_victory_marker || audit.foreign_dxil > 0 {
            Status::Bad
        } else {
            Status::Warn
        };
        return Check::new("shaders", title, status, detail).fix("Remove foreign shaders", false, false);
    }
    if audit.vodka_files == 0 && !audit.is_source_tree {
        return Check::new(
            "shaders",
            title,
            Status::Bad,
            "The shader-replace folder has no VODKA shader files. Re-extract shader-replace from vodka-win64.zip.",
        );
    }
    if let Err(error) = check_launch_shaders(root, &dir) {
        return Check::new("shaders", title, Status::Bad, error.to_string());
    }
    if dir == root.join("shader-replace") && !audit.is_source_tree {
        let version = vodka_release(root);
        let names = match version.as_deref() {
            Some("0.7.0") => RELEASE_SHADERS,
            Some("0.9.0") => RELEASE_SHADERS_V090,
            // 0.9.1 and 0.9.2 ship the same 184-file pack. Without this arm a
            // stale check result could keep showing the v0.9.0 omissions after
            // an update; verify the actual current manifest instead.
            Some("0.9.1") | Some("0.9.2") | Some("1.0.2") => RELEASE_SHADERS_V092,
            _ => &[],
        };
        let missing: Vec<_> = names.iter().copied().filter(|name| !dir.join(name).is_file()).collect();
        if !missing.is_empty() {
            return Check::new(
                "shaders",
                title,
                Status::Warn,
                format!("当前版本的 shader-replace 缺少 {} 个文件，请从对应版本的 VODKA 完整包补齐。{}",
                    missing.len(), missing.join(", ")),
            );
        }
        if version.as_deref() == Some("0.9.0")
            && !bundled_shader_fingerprint(&dir, names).is_ok_and(|digest| digest == SHADER_PACK_SHA256)
        {
            return Check::new(
                "shaders", title, Status::Warn,
                "着色器内容与 VODKA v0.9.0 官方包不同。若未使用自定义着色器，请从同一版本的完整包恢复 shader-replace。",
            );
        }
    }
    Check::new(
        "shaders",
        title,
        Status::Ok,
        format!("Clean ({} VODKA shader files, no foreign shader packs).", audit.vodka_files),
    )
}

/// Programs that remap controllers (and can swap or double buttons) and
/// overlays that hook the game's presentation.
const REMAPPERS: &[(&str, &str)] = &[
    ("ds4windows.exe", "DS4Windows"),
    ("dsx.exe", "DSX"),
    ("rewasd.exe", "reWASD"),
    ("rewasdengine.exe", "reWASD"),
    ("x360ce.exe", "x360ce"),
    ("joytokey.exe", "JoyToKey"),
    ("antimicrox.exe", "AntiMicroX"),
];
const OVERLAYS: &[(&str, &str)] = &[("rtss.exe", "RivaTuner Statistics Server"), ("msiafterburner.exe", "MSI Afterburner")];

fn running(list: &[(&str, &'static str)], procs: &[String]) -> Vec<&'static str> {
    let mut found: Vec<&'static str> = list.iter().filter(|(exe, _)| procs.iter().any(|p| p == exe)).map(|(_, n)| *n).collect();
    found.dedup();
    found
}

fn check_controllers(procs: &[String]) -> Check {
    let title = "Controller remappers";
    let found = running(REMAPPERS, procs);
    if found.is_empty() {
        Check::new(
            "remappers",
            title,
            Status::Ok,
            "None running. If buttons still feel swapped, turn off Steam Input for VODKA (when added to Steam) and the controller's own remap app (e.g. SCUF).",
        )
    } else {
        Check::new(
            "remappers",
            title,
            Status::Warn,
            format!(
                "{} running: it can swap triggers and bumpers or send each button twice. Close it while playing (VODKA reads Xbox, PlayStation and most pads directly).",
                found.join(", ")
            ),
        )
    }
}

fn check_overlays(procs: &[String]) -> Option<Check> {
    let found = running(OVERLAYS, procs);
    (!found.is_empty()).then(|| {
        Check::new(
            "overlays",
            "Overlays",
            Status::Warn,
            format!("{} running: its overlay can crash Frame Generation or cost frames. Close it if you have problems.", found.join(", ")),
        )
    })
}

#[cfg(windows)]
fn free_gb(path: &Path) -> Option<f64> {
    let drive = path.components().next()?.as_os_str().to_string_lossy().into_owned();
    let text = run("powershell.exe", &["-NoProfile", "-NonInteractive", "-Command", &format!("(Get-PSDrive '{}').Free", drive.trim_end_matches(':'))])?;
    text.trim().parse::<f64>().ok().map(|b| b / (1u64 << 30) as f64)
}

#[cfg(not(windows))]
fn free_gb(_path: &Path) -> Option<f64> {
    None
}

fn check_memory(facts: &Facts, cache_dir: &Path) -> Check {
    let title = "Memory and disk";
    let mut notes = Vec::new();
    let mut status = Status::Ok;
    if facts.ram_gb > 0.0 {
        if facts.ram_gb < 15.0 {
            status = Status::Warn;
            notes.push(format!("{:.0} GB RAM: 16 GB or more is needed; keep the pagefile System Managed and close other apps.", facts.ram_gb));
        } else {
            notes.push(format!("{:.0} GB RAM.", facts.ram_gb));
        }
    }
    if let Some(free) = (!cache_dir.as_os_str().is_empty()).then(|| free_gb(cache_dir)).flatten() {
        if free < 20.0 {
            status = Status::Warn;
            notes.push(format!("Only {free:.0} GB free on the shader cache drive: keep at least 20 GB free."));
        } else {
            notes.push(format!("{free:.0} GB free on the shader cache drive."));
        }
    }
    Check::new("memory", title, status, notes.join(" "))
}

/// Every check, for the launcher's config and the settings it read.
pub fn run_checks(config: &Config, root: &Path, console: &str, texture: &str) -> Vec<Check> {
    let facts = facts();
    let procs = processes();
    let exe = &config.paths.larp_exe;
    let mut checks = vec![check_gpu(&facts)];
    checks.extend(check_driver(&facts));
    checks.extend(check_preset(&facts, console, texture));
    checks.push(check_pagefile(&facts));
    if let Some(reason) = crate::cpu::incompatibility(exe) {
        checks.push(Check::new("cpu", "CPU", Status::Bad, reason));
    } else {
        checks.extend(check_nvprofile(&facts, exe, root));
    }
    checks.extend(check_gpu_preference(&facts, exe));
    checks.extend(check_hags(&facts));
    checks.push(check_game_files(&config.paths.game_dir));
    if exe.file_name().is_some_and(|n| n.eq_ignore_ascii_case("vodka.exe")) {
        checks.push(check_shader_replace(config, root));
    }
    checks.push(check_controllers(&procs));
    checks.extend(check_overlays(&procs));
    checks.push(check_memory(&facts, &config.paths.cache_dir));
    checks
}

/// Applies the system fix of check `id` (the preset is the frontend's).
pub fn apply(id: &str, config: &Config, root: &Path) -> Result<String> {
    let exe = &config.paths.larp_exe;
    match id {
        "pagefile" => {
            let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
            elevated_powershell(&format!(
                "Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management' -Name PagingFiles -Type MultiString -Value '{drive}\\pagefile.sys 0 0'"
            ))?;
            Ok("Pagefile set to System Managed. Restart Windows to apply it.".into())
        }
        "hags" => {
            elevated_powershell(
                "Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers' -Name HwSchMode -Type DWord -Value 2",
            )?;
            Ok("Hardware-accelerated GPU scheduling turned on. Restart Windows to apply it.".into())
        }
        "nvprofile" => {
            if let Some(reason) = crate::cpu::incompatibility(exe) { bail!(reason); }
            if crate::process::run_nvprofile_elevated(exe, root) {
                Ok("NVIDIA shader cache profile applied.".into())
            } else {
                bail!("The NVIDIA profile was not applied (administrator approval canceled or failed).")
            }
        }
        "gpupref" => {
            let status = command("reg.exe")
                .args(["add", GPU_PREFS_KEY, "/v", &exe.to_string_lossy(), "/t", "REG_SZ", "/d", "GpuPreference=2;", "/f"])
                .status()?;
            if !status.success() {
                bail!("Windows refused the GPU preference.");
            }
            Ok("vodka.exe now runs on the High performance GPU.".into())
        }
        "shaders" => {
            let dir = resolve_shader_replace_dir(config, root)
                .context("Could not find the shader-replace folder to clean.")?;
            let audit = audit_shader_replace(&dir);
            let mut removed = 0usize;
            for file in &audit.foreign_files {
                fs::remove_file(file)
                    .with_context(|| format!("Removing foreign shader file {}", file.display()))?;
                removed += 1;
            }
            if removed == 0 {
                Ok("shader-replace is already clean.".into())
            } else {
                Ok(format!(
                    "Removed {removed} foreign file(s) from shader-replace. Run Prepare Shaders once if needed."
                ))
            }
        }
        other => bail!("Nothing to apply for {other}"),
    }
}

// ---------------------------------------------------------------------------
// Saves from LarpCity
// ---------------------------------------------------------------------------

use crate::save_import::{TITLE, story_slots};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSource {
    /// The `data` folder holding `7952987A\saves`.
    pub data_dir: PathBuf,
    pub label: String,
    pub chosen: bool,
    /// Story save slots (`SARC*`).
    pub slots: usize,
    /// Newest save, seconds since 1970.
    pub newest: u64,
}

/// LarpCity's data folders: `%LOCALAPPDATA%\larp\data`, the folders its
/// launchers keep beside `larp.exe` under `%LOCALAPPDATA%` (two levels), and
/// `extra` (a folder the user picked). VODKA's own `current` is left out.
pub fn find_saves(current: &Path, extra: Option<&Path>) -> Vec<SaveSource> {
    let mut candidates: Vec<(PathBuf, String)> = Vec::new();
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        candidates.push((local.join("larp").join("data"), "LarpCity (AppData)".into()));
        for entry in fs::read_dir(&local).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if !(name.contains("larp") || name.contains("americas") || name.contains("gta")) {
                continue;
            }
            for sub in fs::read_dir(entry.path()).into_iter().flatten().flatten() {
                candidates.push((sub.path().join("data"), entry.file_name().to_string_lossy().into_owned()));
                for deeper in fs::read_dir(sub.path()).into_iter().flatten().flatten() {
                    candidates.push((deeper.path().join("data"), entry.file_name().to_string_lossy().into_owned()));
                }
            }
        }
    }
    collect_sources(current, candidates, extra)
}

fn chosen_data_dirs(folder: &Path) -> impl Iterator<Item = PathBuf> {
    // Import expects the data root even when the picker starts inside the title.
    let title = if folder
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("saves"))
    {
        folder.parent()
    } else {
        Some(folder)
    };
    let data = title
        .filter(|dir| {
            dir.file_name()
                .is_some_and(|name| name.eq_ignore_ascii_case(TITLE))
        })
        .and_then(Path::parent);
    data.into_iter()
        .map(Path::to_owned)
        .chain([folder.to_owned(), folder.join("data")])
}

fn collect_sources(
    current: &Path,
    candidates: Vec<(PathBuf, String)>,
    extra: Option<&Path>,
) -> Vec<SaveSource> {
    // Different data roots can share a title directory through a junction.
    let mut seen = std::collections::HashSet::new();
    if let Ok(saves) = fs::canonicalize(current.join(TITLE).join("saves")) {
        seen.insert(saves);
    }
    let mut found: Vec<SaveSource> = Vec::new();
    // Deduplication keeps the first match, so give the explicit selection priority.
    let chosen = extra
        .into_iter()
        .flat_map(chosen_data_dirs)
        .map(|dir| (dir, "Chosen folder".to_owned(), true));
    let automatic = candidates
        .into_iter()
        .map(|(dir, label)| (dir, label, false));
    for (dir, label, chosen) in chosen.chain(automatic) {
        let saves = dir.join(TITLE).join("saves");
        if !saves.is_dir() {
            continue;
        }
        let Ok(canonical) = fs::canonicalize(&saves) else {
            continue;
        };
        if !seen.insert(canonical) {
            continue;
        }
        let (slots, newest) = story_slots(&saves);
        if slots > 0 {
            found.push(SaveSource {
                data_dir: dir,
                label,
                chosen,
                slots,
                newest,
            });
        }
    }
    found.sort_by(|a, b| b.newest.cmp(&a.newest));
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_portable_release_before_stale_marker_and_excludes_prereleases() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        assert_eq!(vodka_release(root), None);
        fs::write(root.join(".gbt-vodka-version"), "\u{feff}v0.7.0\r\n").unwrap();
        assert_eq!(vodka_release(root).as_deref(), Some("0.7.0"));
        let changelog = root.join("CHANGELOG.md");
        fs::write(&changelog, "# Changes\n## [v0.9.0] - lighting\n## 0.8.1\n").unwrap();
        assert_eq!(vodka_release(root).as_deref(), Some("0.9.0"));
        fs::write(&changelog, "## 0.9.0-rc1 - preview\n## 0.8.1\n").unwrap();
        assert_eq!(vodka_release(root).as_deref(), Some("0.9.0-rc1"));
    }

    #[test]
    fn detects_only_known_legacy_lighting_bytes_including_the_guarded_variant() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let dir = root.join("shader-replace");
        check_launch_shaders(root, &dir).unwrap();
        fs::write(root.join(".gbt-vodka-version"), "v0.9.0").unwrap();
        fs::create_dir_all(dir.join("nvidia-od")).unwrap();
        check_launch_shaders(root, &dir).unwrap();
        let name = "191ecaed66eea3b1.compute.dxil";
        let sample = vec![0x55; 40_636];
        fs::write(dir.join(name), &sample).unwrap();
        fs::write(dir.join(SHADOW_OD), &sample).unwrap();
        // A custom build with the same name and length must still be allowed.
        check_launch_shaders(root, &dir).unwrap();
        let digest = blake3::hash(&sample).to_hex();
        let known = [(sample.len(), digest.as_str())];
        assert_eq!(legacy_lighting_files(&dir, &known), [name, SHADOW_OD]);
        fs::write(dir.join(name), vec![0x44; sample.len()]).unwrap();
        assert_eq!(legacy_lighting_files(&dir, &known), [SHADOW_OD]);
        fs::write(dir.join(SHADOW_OD), b"new").unwrap();
        assert!(legacy_lighting_files(&dir, &known).is_empty());
    }

    #[test]
    fn v090_pack_includes_promoted_declarations_and_reports_exact_omissions() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let dir = root.join("shader-replace");
        fs::create_dir_all(dir.join("nvidia-od")).unwrap();
        fs::write(root.join("CHANGELOG.md"), "## 0.9.0 - release").unwrap();
        assert_eq!(RELEASE_SHADERS_V090.len(), 183);
        for &name in RELEASE_SHADERS_V090 {
            if name != SHADOW_OD {
                assert!(release_shader_name(name));
                assert!(SHIPPED_SHADERS.binary_search(&name).is_ok());
            }
            fs::write(dir.join(name), b"shader").unwrap();
        }
        assert!(audit_shader_replace(&dir).foreign_files.is_empty());
        let config = Config::default();
        // Complete names with modified bytes are only a warning.
        assert_eq!(check_shader_replace(&config, root).status, Status::Warn);
        check_launch_shaders(root, &dir).unwrap();
        let missing = "2dc364df5d3278b8.compute.tuavs";
        fs::remove_file(dir.join(missing)).unwrap();
        fs::remove_file(dir.join(SHADOW_OD)).unwrap();
        let check = check_shader_replace(&config, root);
        assert_eq!(check.status, Status::Warn);
        assert!(check.detail.contains(missing) && check.detail.contains(SHADOW_OD));
        assert!(check.fix.is_none());
        // An unknown newer release can have a different pack.
        fs::write(root.join("CHANGELOG.md"), "## 0.10.0 - release").unwrap();
        assert_eq!(check_shader_replace(&config, root).status, Status::Ok);
    }

    #[test]
    fn v092_pack_has_its_own_184_file_manifest_and_no_v090_omissions() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let dir = root.join("shader-replace");
        fs::write(root.join("CHANGELOG.md"), "## 0.9.2 - release").unwrap();
        assert_eq!(RELEASE_SHADERS_V092.len(), 184);
        for &name in RELEASE_SHADERS_V092 {
            let path = dir.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, b"shader").unwrap();
        }
        let config = Config::default();
        assert_eq!(check_shader_replace(&config, root).status, Status::Ok);
        let missing = "2dc364df5d3278b8.compute.tuavs";
        fs::remove_file(dir.join(missing)).unwrap();
        let check = check_shader_replace(&config, root);
        assert_eq!(check.status, Status::Warn);
        assert!(check.detail.contains(missing));
    }

    #[test]
    fn checks_only_matching_shader_manifest_and_preserves_unrelated_files() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let dir = root.join("shader-replace");
        fs::create_dir_all(&dir).unwrap();
        fs::write(root.join(".gbt-vodka-version"), "v0.7.0").unwrap();
        for name in RELEASE_SHADERS { fs::write(dir.join(name), b"shader").unwrap(); }
        fs::write(dir.join("user-notes.txt"), b"custom").unwrap();
        let config = Config::default();
        assert_eq!(check_shader_replace(&config, root).status, Status::Ok);
        fs::remove_file(dir.join(RELEASE_SHADERS[0])).unwrap();
        assert_eq!(check_shader_replace(&config, root).status, Status::Warn);
        fs::write(root.join(".gbt-vodka-version"), "v0.6.3").unwrap();
        assert_eq!(check_shader_replace(&config, root).status, Status::Ok);
        fs::write(root.join("CHANGELOG.md"), "# Changelog\n## 0.7.0 - portable release\n").unwrap();
        assert_eq!(check_shader_replace(&config, root).status, Status::Warn);
    }

    #[test]
    fn radeon_uses_experimental_profile_without_nvidia_driver_actions() {
        let facts = Facts { vendor: 0x1002, gpu: "AMD Radeon".into(), nvidia_driver: Some((1, 0)), ..Default::default() };
        assert_eq!(check_gpu(&facts).status, Status::Info);
        assert!(check_driver(&facts).is_none());
    }

    #[test]
    fn presets_follow_vram() {
        assert_eq!(recommended_preset(5.9), Some(("series-s", "2 levels down")));
        assert_eq!(recommended_preset(8.0), Some(("series-s", "default")));
        assert_eq!(recommended_preset(10.0), Some(("series-s", "default")));
        assert_eq!(recommended_preset(12.0), None);
        assert_eq!(recommended_preset(0.0), None);
    }

    #[test]
    fn pagefile_values_are_read() {
        assert_eq!(parse_pagefile(r"?:\pagefile.sys"), Pagefile::Managed);
        assert_eq!(parse_pagefile(r"C:\pagefile.sys 0 0"), Pagefile::Managed);
        assert_eq!(parse_pagefile(r"C:\pagefile.sys 16 4096"), Pagefile::Custom(4096));
        assert_eq!(parse_pagefile(r"C:\pagefile.sys 1024 2048\0D:\pagefile.sys 8192 32768"), Pagefile::Custom(32768));
        assert_eq!(parse_pagefile(""), Pagefile::None);
        // Issue #236: configured non-C: managed pagefile drive is respected instead of assuming C:.
        assert_eq!(managed_pagefile_drives(r"g:\pagefile.sys 0 0", None, "C:"), vec!["G:"]);
        assert_eq!(
            managed_pagefile_drives(r"C:\pagefile.sys 1024 2048\0G:\pagefile.sys 0 0", None, "C:"),
            vec!["G:"]
        );
        assert_eq!(
            managed_pagefile_drives(r"?:\pagefile.sys", Some(r"\??\G:\pagefile.sys"), "C:"),
            vec!["G:"]
        );
        assert_eq!(managed_pagefile_drives(r"?:\pagefile.sys", None, "C:"), vec!["C:"]);
    }

    #[test]
    fn reg_query_output_is_parsed() {
        let text = "\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\...\\GraphicsDrivers\r\n    HwSchMode    REG_DWORD    0x2\r\n\r\n";
        assert_eq!(parse_reg_value(text, "HwSchMode").as_deref(), Some("0x2"));
        assert_eq!(dword("0x2"), Some(2));
        let text = "    F:\\Games\\vodka.exe    REG_SZ    GpuPreference=2;\r\n";
        assert_eq!(parse_reg_value(text, "F:\\Games\\vodka.exe").as_deref(), Some("GpuPreference=2;"));
    }

    #[test]
    fn nvidia_versions_come_from_the_umd_version() {
        // 32.0.15.7216
        let umd = (32u64 << 48) | (15 << 16) | 7216;
        assert_eq!(nvidia_version(umd), (572, 16));
        // 32.0.16.2147 → 621.47
        assert_eq!(nvidia_version((32u64 << 48) | (16 << 16) | 2147), (621, 47));
    }

    #[test]
    fn chosen_save_folders_resolve_to_the_data_root() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("data");
        let title = data.join(TITLE);
        let saves = title.join("saves");
        let other = data.join("other");
        let slot = saves.join("profile/game/SARC0001");
        fs::create_dir_all(&slot).unwrap();
        fs::write(slot.join("save"), b"story").unwrap();
        fs::create_dir(&other).unwrap();
        // Supply all candidates here so tests never inspect real AppData.
        let find = |current: &Path, picked: &Path| collect_sources(current, vec![], Some(picked));
        for picked in [temp.path(), &data, &title, &saves] {
            let found = find(&other, picked);
            assert_eq!(found.len(), 1, "{picked:?}");
            assert_eq!(found[0].data_dir, data);
            assert_eq!(found[0].slots, 1);
            assert!(found[0].chosen);
            assert!(find(&data, picked).is_empty());
        }
        assert!(find(&other, &saves.join("profile")).is_empty());
        fs::remove_file(slot.join("save")).unwrap();
        assert!(find(&other, &saves).is_empty());
    }

    #[test]
    fn picker_prefers_a_duplicate_choice_and_never_marks_unrelated_sources() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("automatic");
        let current = root.path().join("current");
        for dir in [&data, &current] {
            let slot = dir.join(TITLE).join("saves/profile/game/SARC0001");
            fs::create_dir_all(&slot).unwrap();
            fs::write(slot.join("save"), b"story").unwrap();
        }
        let find = |picked: &Path| {
            collect_sources(
                &current,
                vec![(data.clone(), "automatic".into())],
                Some(picked),
            )
        };
        let saves = data.join(TITLE).join("saves");
        let duplicate = find(&saves);
        assert_eq!(duplicate.len(), 1);
        assert!(duplicate[0].chosen);
        assert_eq!(duplicate[0].label, "Chosen folder");
        for picked in [
            saves.join("profile"),
            current.join(TITLE).join("saves"),
            root.path().join("missing"),
        ] {
            let sources = find(&picked);
            assert_eq!(sources.len(), 1, "{picked:?}");
            assert_eq!(sources[0].data_dir, data);
            assert!(!sources[0].chosen, "{picked:?}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn picker_excludes_and_deduplicates_aliased_title_directories() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("data");
        let alias = temp.path().join("alias");
        let slot = data.join(TITLE).join("saves/profile/game/SARC0001");
        fs::create_dir_all(&slot).unwrap();
        fs::write(slot.join("save"), b"story").unwrap();
        fs::create_dir(&alias).unwrap();
        std::os::unix::fs::symlink(data.join(TITLE), alias.join(TITLE)).unwrap();

        assert!(collect_sources(&data, vec![], Some(&alias)).is_empty());
        let automatic = vec![(data, "automatic".into())];
        let found = collect_sources(&temp.path().join("current"), automatic, Some(&alias));
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].data_dir, alias);
        assert!(found[0].chosen);
    }

    use crate::save_import::save_layout;

    #[test]
    fn picker_dates_the_highest_readable_version_without_cleaning_up() {
        let root = tempfile::tempdir().unwrap();
        let a = root.path().join("A");
        let b = root.path().join("B");
        let saves = a.join(TITLE).join("saves");
        let slot = save_layout::container_dir(&saves.join("profile/title"), "SARC0001");
        let other = save_layout::container_dir(&b.join(TITLE).join("saves/profile/title"), "SARC0002");
        let write = |slot: &Path, version: &str, name: &str, blobs: &[&str], seconds: u64| {
            let path = slot.join(version);
            fs::create_dir_all(&path).unwrap();
            fs::write(path.join("0"), b"data").unwrap();
            let file = path.join("manifest");
            fs::write(&file, save_layout::manifest(name, "", blobs)).unwrap();
            let time = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(seconds);
            fs::File::options()
                .write(true)
                .open(file)
                .unwrap()
                .set_modified(time)
                .unwrap();
        };

        write(&slot, "v1", "SARC0001", &["story"], 100);
        write(&slot, "v2", "SARC0001", &["story", "second"], 300);
        write(&slot, "v3", "SARC0002", &["story"], 400);
        write(&slot, "v4", "SARC0001", &["story"], 500);
        fs::write(slot.join("v4/manifest"), b"torn").unwrap();
        write(&slot, "v05", "SARC0001", &["story"], 600);
        write(&slot, "v6.new", "SARC0001", &["story"], 700);
        write(&other, "v1", "SARC0002", &["story"], 200);

        let sources = || {
            collect_sources(
                root.path(),
                vec![(a.clone(), "A".into()), (b.clone(), "B".into())],
                None,
            )
            .into_iter()
            .map(|s| (s.label, s.newest))
            .collect::<Vec<_>>()
        };
        assert_eq!(sources(), [("B".into(), 200), ("A".into(), 100)]);
        fs::write(slot.join("v2/1"), b"second").unwrap();
        assert_eq!(sources(), [("A".into(), 300), ("B".into(), 200)]);
        write(&slot, "v10", "SARC0001", &["story"], 200);
        assert_eq!(story_slots(&saves), (1, 200));
        for version in ["v1", "v2", "v3", "v4", "v05", "v6.new", "v10"] {
            assert!(slot.join(version).join("0").is_file());
        }
    }

    #[test]
    fn picker_keeps_legacy_blobs_and_skips_empty_or_deleted_slots() {
        let root = tempfile::tempdir().unwrap();
        let game = root.path().join("profile/title");
        let legacy = game.join("SARC0001");
        fs::create_dir_all(&legacy).unwrap();
        fs::write(legacy.join(".display"), b"label").unwrap();
        fs::write(game.join("SARC0002"), b"not a directory").unwrap();
        fs::create_dir_all(game.join("SARC0003.gone")).unwrap();
        fs::write(game.join("SARC0003.gone/save"), b"deleted").unwrap();
        let torn = save_layout::container_dir(&game, "SARC0004").join("v1");
        fs::create_dir_all(&torn).unwrap();
        fs::write(torn.join("0"), b"no manifest").unwrap();
        assert_eq!(story_slots(root.path()), (0, 0));
        fs::write(legacy.join("old%20save"), b"story").unwrap();
        assert_eq!(story_slots(root.path()).0, 1);
    }


    #[test]
    fn saves_import_keeps_a_backup() {
        let temp = tempfile::tempdir().unwrap();
        let larp = temp.path().join("larp").join("data");
        let game = larp.join(TITLE).join("saves").join("0009000000000001").join("t");
        let slot = save_layout::container_dir(&game, "SARC0001").join("v1");
        fs::create_dir_all(&slot).unwrap();
        fs::write(slot.join("0"), b"save").unwrap();
        fs::write(slot.join("manifest"), save_layout::manifest("SARC0001", "", &["story"])).unwrap();
        let vodka = temp.path().join("vodka");
        let own = vodka.join(TITLE).join("saves").join("old");
        fs::create_dir_all(&own).unwrap();

        // Keep the test independent of any real saves under LOCALAPPDATA.
        let found = collect_sources(&vodka, vec![(larp.clone(), "fixture".into())], None);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].slots, 1);

        let message = crate::save_import::import_saves(&larp, &vodka).unwrap();
        assert!(message.contains("Imported 2"), "{message}");
        assert!(vodka.join(TITLE).join("saves").join("0009000000000001").is_dir());
        let backups = fs::read_dir(vodka.join(TITLE)).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with("saves-backup-")).count();
        assert_eq!(backups, 1);
    }

    #[test]
    fn shader_replace_audit_flags_and_removes_foreign_packs() {
        assert!(!SHIPPED_SHADERS.is_empty(), "build.rs should populate SHIPPED_SHADERS");
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().join("shader-replace");
        fs::create_dir_all(&dir).unwrap();
        let shipped = SHIPPED_SHADERS[0];
        fs::write(dir.join(shipped), b"vodka").unwrap();

        let mut cfg = Config::default();
        cfg.paths.shader_replace = dir.clone();
        let clean = check_shader_replace(&cfg, temp.path());
        assert_eq!(clean.status, Status::Ok);
        assert!(clean.fix.is_none());

        fs::write(dir.join(".shader-pack-version"), b"1").unwrap();
        fs::write(dir.join("a53a7977fe762268.compute.dxil"), b"foreign").unwrap();
        let dirty = check_shader_replace(&cfg, temp.path());
        assert_eq!(dirty.status, Status::Bad);
        assert_eq!(dirty.fix, Some("Remove foreign shaders"));
        assert!(dirty.detail.contains("Victory"), "{}", dirty.detail);

        let msg = apply("shaders", &cfg, temp.path()).unwrap();
        assert!(msg.contains("Removed 2"), "{msg}");
        assert!(dir.join(shipped).is_file(), "VODKA's shipped file must remain");
        assert!(!dir.join(".shader-pack-version").exists());
        assert!(!dir.join("a53a7977fe762268.compute.dxil").exists());

        let after = check_shader_replace(&cfg, temp.path());
        assert_eq!(after.status, Status::Ok);
    }
}
