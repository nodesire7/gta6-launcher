use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hardware {
    pub gpu: Option<String>,
    pub arch: String,
    pub vendor_id: Option<u32>,
    vram_bytes: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_height: Option<u32>,
    logical_cores: usize,
    os: String,
}

/// The display size that Ultrawide fills when Resolution is Auto. Without a
/// requested size the game reads the primary display itself, accepting the
/// range of `auto_res` in larp-ultrawide's options.rs.
pub(crate) fn ultrawide_display(ultrawide: bool, display: Option<(u32, u32)>) -> Option<(u32, u32)> {
    display.filter(|(width, height)| {
        ultrawide && (640..=7680).contains(width) && (360..=4320).contains(height)
    })
}

/// The output size of an Auto resolution, matching outputSize in controls.ts.
pub(crate) fn auto_output(console: &str, ultrawide: bool, display: Option<(u32, u32)>) -> String {
    match ultrawide_display(ultrawide, display) {
        Some((width, height)) => format!("{width}x{height}"),
        None => default_resolution(console, display).into(),
    }
}

// Keep the ordering policy in sync with outputSize in controls.ts.
pub(crate) fn default_resolution(console: &str, display: Option<(u32, u32)>) -> &'static str {
    let x = console == "series-x";
    let Some((width, height)) = display else {
        return if x { "3840x2160" } else { "1920x1080" };
    };
    let cap = if x { 3840 * 2400 } else { 2560 * 1440 };
    // New presets are manual-only until their Auto budgets are verified.
    const AUTO_SIZES: [&str; 11] = [
        "3840x2400", "3840x2160", "3440x1440", "2560x1600", "2560x1440", "1920x1200",
        "1920x1080", "1680x1050", "1664x936", "1280x800", "1280x720",
    ];
    crate::settings::SETTINGS
        .iter()
        .find(|def| def.key == "resolution")
        .unwrap()
        .choices
        .iter()
        .filter(|choice| AUTO_SIZES.contains(&choice.text))
        .filter_map(|choice| {
            let (w, h) = choice.text.split_once('x')?;
            let (w, h) = (w.parse::<u32>().ok()?, h.parse::<u32>().ok()?);
            let same_aspect = u64::from(w) * u64::from(height) == u64::from(h) * u64::from(width);
            (w <= width && h <= height && w * h <= cap).then_some(((same_aspect, w * h), choice.text))
        })
        .max_by_key(|&(rank, _)| rank)
        .map_or("1280x720", |(_, size)| size)
}

#[cfg(windows)]
pub(crate) fn primary_display() -> Option<(u32, u32)> {
    use windows::Win32::Graphics::Gdi::{DEVMODEW, ENUM_CURRENT_SETTINGS, EnumDisplaySettingsW};
    let mut mode = DEVMODEW {
        dmSize: std::mem::size_of::<DEVMODEW>() as u16,
        ..Default::default()
    };
    // SAFETY: the primary display writes its physical pixels to the sized structure.
    let ok = unsafe { EnumDisplaySettingsW(None, ENUM_CURRENT_SETTINGS, &mut mode) };
    (ok.as_bool() && mode.dmPelsWidth > 0 && mode.dmPelsHeight > 0)
        .then_some((mode.dmPelsWidth, mode.dmPelsHeight))
}

#[cfg(not(windows))]
pub(crate) fn primary_display() -> Option<(u32, u32)> {
    None
}

pub(crate) fn architecture(name: Option<&str>) -> String {
    adapter_family(name.unwrap_or_default()).into()
}

// Keep this classifier in sync with larp-gpu's overlay/advisor.rs.
fn adapter_family(adapter: &str) -> &'static str {
    let lower = adapter.trim_end_matches('\0').to_ascii_lowercase();
    // Workstation model numbers overlap multiple GeForce generations.
    if lower.contains("rtx") {
        for word in lower.split_ascii_whitespace() {
            match word {
                "blackwell" => return "blackwell",
                "ada" => return "ada",
                "quadro" => return "turing",
                _ => {}
            }
        }
    }
    if let Some((_, suffix)) = lower.split_once("rx") {
        let model = suffix.trim_start().as_bytes();
        if model.iter().take_while(|b| b.is_ascii_digit()).count() == 4 {
            return match model[0] {
                b'6' => "rdna2",
                b'7' => "rdna3",
                b'9' => "rdna4",
                _ => "unknown",
            };
        }
    }
    let name = lower.replace(' ', "");
    for (model, arch) in [
        ("titanrtx", "turing"),
        ("rtxa", "ampere"),
        ("rtx2050", "ampere"),
        ("rtx20", "turing"),
        ("gtx16", "turing"),
        ("rtx30", "ampere"),
        ("rtx40", "ada"),
        ("rtx50", "blackwell"),
        ("intel(r)arc", "arc"),
        ("intelarc", "arc"),
    ] {
        if name.contains(model) {
            return arch;
        }
    }
    "unknown"
}

#[cfg(windows)]
pub fn detect() -> Hardware {
    use windows::{
        Wdk::System::SystemServices::RtlGetVersion,
        Win32::{
            Graphics::Dxgi::{
                CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE,
                DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE, IDXGIAdapter1, IDXGIFactory1, IDXGIFactory6,
            },
            System::SystemInformation::OSVERSIONINFOW,
        },
        core::Interface,
    };

    let mut version = OSVERSIONINFOW {
        dwOSVersionInfoSize: std::mem::size_of::<OSVERSIONINFOW>() as u32,
        ..Default::default()
    };
    // DXGI fills the adapter descriptor and ntdll fills the sized version structure.
    let adapter = unsafe {
        CreateDXGIFactory1::<IDXGIFactory1>()
            .ok()
            .and_then(|factory| {
                let preferred = factory.cast::<IDXGIFactory6>().ok();
                (0..)
                    .map_while(|index| {
                        preferred
                            .as_ref()
                            .map_or_else(
                                || factory.EnumAdapters1(index),
                                |factory| {
                                    factory.EnumAdapterByGpuPreference::<IDXGIAdapter1>(
                                        index,
                                        DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE,
                                    )
                                },
                            )
                            .ok()
                    })
                    .filter_map(|adapter| adapter.GetDesc1().ok())
                    .find(|desc| desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0
                        && (desc.DedicatedVideoMemory > 0 || matches!(desc.VendorId, 0x10de | 0x1002 | 0x8086)))
            })
    };
    let os = if unsafe { RtlGetVersion(&mut version) }.is_ok() {
        let name = if version.dwBuildNumber >= 22000 {
            "Windows 11"
        } else {
            "Windows"
        };
        format!(
            "{name} · {}.{}.{}",
            version.dwMajorVersion, version.dwMinorVersion, version.dwBuildNumber
        )
    } else {
        "Windows".into()
    };
    let (display_width, display_height) = primary_display().unzip();
    let gpu = adapter.as_ref().map(|desc| {
        String::from_utf16_lossy(&desc.Description)
            .trim_end_matches('\0')
            .to_owned()
    });
    let arch = architecture(gpu.as_deref());
    Hardware {
        gpu,
        arch,
        vendor_id: adapter.as_ref().map(|desc| desc.VendorId),
        vram_bytes: adapter.map(|desc| desc.DedicatedVideoMemory),
        display_width,
        display_height,
        logical_cores: std::thread::available_parallelism().map_or(1, usize::from),
        os,
    }
}

#[cfg(not(windows))]
pub fn detect() -> Hardware {
    Hardware {
        gpu: None,
        arch: "unknown".into(),
        vendor_id: None,
        vram_bytes: None,
        display_width: None,
        display_height: None,
        logical_cores: std::thread::available_parallelism().map_or(1, usize::from),
        os: std::env::consts::OS.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adapter_names_identify_only_known_families() {
        for (name, arch) in [
            ("GeForce RTX 2080 Ti", "turing"),
            ("card0 NVIDIA GeForce RTX 3070 Laptop GPU", "ampere"),
            ("NVIDIA GeForce RTX 4090", "ada"),
            ("NVIDIA GeForce RTX 5090", "blackwell"),
            ("AMD Radeon RX 6800 XT", "rdna2"),
            ("AMD Radeon RX 7900 XTX", "rdna3"),
            ("AMD Radeon RX 9070 XT", "rdna4"),
            ("AMD Radeon RX 640", "unknown"),
            ("Intel(R) Arc(TM) A770 Graphics", "arc"),
            ("NVIDIA Titan RTX", "turing"),
        ] {
            assert_eq!(architecture(Some(name)), arch, "{name}");
        }
        assert_eq!(architecture(None), "unknown");
    }

    #[test]
    fn auto_resolution_respects_display_aspect_and_console_budget() {
        for (display, s, x) in [
            (None, "1920x1080", "3840x2160"),
            (Some((3840, 2400)), "1920x1200", "3840x2400"),
            (Some((3840, 2160)), "2560x1440", "3840x2160"),
            (Some((3440, 1440)), "2560x1440", "3440x1440"),
            (Some((2880, 1800)), "1920x1200", "2560x1600"),
            (Some((5120, 2160)), "2560x1440", "3840x2160"),
            (Some((5120, 1440)), "2560x1440", "3440x1440"),
            (Some((3840, 1600)), "2560x1440", "3440x1440"),
            (Some((3840, 1080)), "1920x1080", "1920x1080"),
            (Some((2880, 1920)), "2560x1440", "2560x1600"),
            (Some((2560, 1080)), "1920x1080", "1920x1080"),
            (Some((2160, 1440)), "1920x1200", "1920x1200"),
            (Some((1600, 1200)), "1280x800", "1280x800"),
            (Some((1600, 900)), "1280x720", "1280x720"),
            (Some((1440, 1080)), "1280x800", "1280x800"),
            (Some((1440, 900)), "1280x800", "1280x800"),
            (Some((1280, 960)), "1280x800", "1280x800"),
            (Some((1366, 768)), "1280x720", "1280x720"),
            (Some((1024, 600)), "1280x720", "1280x720"),
        ] {
            assert_eq!(default_resolution("series-s", display), s);
            assert_eq!(default_resolution("series-x", display), x);
            assert_eq!(auto_output("series-s", false, display), s);
            assert_eq!(auto_output("series-x", false, display), x);
        }
    }

    #[test]
    fn auto_ultrawide_output_is_the_display_size() {
        for console in ["series-s", "series-x"] {
            for (w, h) in [
                (3840, 1600),
                (5120, 2160),
                (5120, 1440),
                (3440, 1440),
                (2560, 1080),
                (1920, 1080),
            ] {
                assert_eq!(auto_output(console, true, Some((w, h))), format!("{w}x{h}"));
            }
            // Out-of-range or unavailable displays use the standard choice.
            for display in [
                None,
                Some((7681, 2160)),
                Some((5120, 4321)),
                Some((639, 360)),
                Some((640, 359)),
            ] {
                assert_eq!(auto_output(console, true, display), default_resolution(console, display));
            }
        }
        for (display, s, x) in [
            ((3840, 1600), "2560x1440", "3440x1440"),
            ((5120, 2160), "2560x1440", "3840x2160"),
            ((2560, 1080), "1920x1080", "1920x1080"),
        ] {
            assert_eq!(auto_output("series-s", false, Some(display)), s);
            assert_eq!(auto_output("series-x", false, Some(display)), x);
        }
    }
}
