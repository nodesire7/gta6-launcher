// VODKA Continued, 2026-12-29. Include Native's texture cache override in VRAM estimates.
//! Launcher diagnostics use the runtime advisor's integer MiB model.
use crate::{Config, hardware::Hardware, settings::Values};
use serde::Serialize;

const VRAM_MODEL: &str = include_str!("../../src/vram-model.json");
#[path = "../../../crates/larp-gpu/src/vram.rs"]
pub(crate) mod vram;

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Segment {
    pub id: &'static str,
    #[serde(rename = "labelKey")]
    label_key: &'static str,
    gb: f32,
    kind: &'static str,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Reason {
    key: &'static str,
    params: Vec<String>,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct TrimAction {
    pub key: &'static str,
    pub value: &'static str,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct ConfigFit {
    pub verdict: &'static str,
    pub estimated_gb: f32,
    pub budget_gb: f32,
    pub total_vram_gb: f32,
    pub arch: String,
    pub segments: Vec<Segment>,
    pub flagged_controls: Vec<&'static str>,
    pub reasons: Vec<Reason>,
    pub trim_actions: Vec<TrimAction>,
}

fn gb(mib: i64) -> f32 {
    mib as f32 / 1024.0
}

fn texture_override(raw: &str) -> Option<u64> {
    raw.trim().parse::<u64>().ok().map(|mb| mb.min(crate::config::MAX_BUDGET_MB))
}

pub(crate) fn inherited_texture_limit() -> Option<u64> {
    texture_override(&std::env::var("LARP_KEPT_TEXTURES_MB").ok()?)
}

fn texture_limit(opt: &crate::config::LaunchOptions, inherited: Option<u64>) -> Option<u64> {
    let entry = crate::config::custom_env(&opt.custom_env).ok()
        .and_then(|vars| vars.into_iter().find(|(key, _)| key == "LARP_KEPT_TEXTURES_MB"));
    // Even a malformed explicit value replaces the inherited variable in the game.
    entry.map_or(inherited, |(_, value)| texture_override(&value)).or(opt.kept_mips_mb)
}

fn measure(hw: &Hardware, config: &Config, values: &Values, observed: i64, inherited: Option<u64>) -> ConfigFit {
    let opt = &config.launch;
    let output = match opt.resolution.as_str() {
        "default" => crate::hardware::auto_output(
            &opt.console,
            opt.ultrawide,
            crate::hardware::ultrawide_size(&config.paths.larp_exe),
            hw.display_width.zip(hw.display_height),
        ),
        other => other.into(),
    };
    let mut s = vram::Settings::from_choices(&opt.console, &output, |key| {
        values.get(key).cloned().unwrap_or_else(|| "default".into())
    });
    s.dlss_preset.clone_from(&opt.dlss_preset);
    s.rr_preset.clone_from(&opt.rr_preset);
    s.dlss_int8.clone_from(&opt.dlss_int8);
    s.stream_budget = opt.stream_budget.unwrap_or_default();
    s.card_budget = opt.card_budget.unwrap_or_default();
    s.kept_mips_mb = opt.kept_mips_mb.unwrap_or_default();
    if opt.renderer == "native" {
        if let Some(saved) = values.get("vram_limit").and_then(|v| v.parse::<u64>().ok()).filter(|v| (512..=131072).contains(v)) {
            s.card_budget = opt.card_budget.map_or(saved, |mb| saved.min(mb));
        }
    }
    let total = (hw.vram_bytes.unwrap_or_default() as f64 / 1048576.0).round() as i64;
    let model = vram::model();
    let budget = model.budget(total, observed, s.card_budget);
    let nvidia = hw.vendor_id == Some(0x10de)
        || matches!(hw.arch.as_str(), "turing" | "ampere" | "ada" | "blackwell");
    let amd = hw.vendor_id == Some(0x1002) || hw.arch.starts_with("rdna");
    let adapter = vram::Adapter {
        dedicated_bytes: hw.vram_bytes.unwrap_or_default() as u64,
        nvidia,
        amd,
        nvidia_wine: nvidia && cfg!(target_os = "linux"),
    };
    let c = if opt.renderer == "native" {
        // files::trim reserves 1 GiB, allows 1 GiB if the budget is unknown, and defaults to 128 MiB.
        let room = if budget > 0 { (budget - 1024).max(0) } else { 1024 };
        let requested = texture_limit(opt, inherited).map(|mb| mb.min(room as u64));
        model.costs_with_kept(&s, budget, adapter, requested, 128.min(room))
    } else {
        model.costs(&s, budget, adapter)
    };
    let x = opt.console == "series-x";
    let dlss = nvidia && matches!(s.upscaler.as_str(), "dlss" | "default");
    let mut segments = Vec::new();
    let mut add = |id, label_key, cost, kind| {
        if cost > 0 {
            segments.push(Segment {
                id,
                label_key,
                gb: gb(cost),
                kind,
            });
        }
    };
    add(
        "console",
        if x { "Series X" } else { "Series S" },
        c.base,
        "base",
    );
    add("proDetail", "PS5 Pro detail", c.pro, "base");
    add("resolution", "Resolution", c.output, "base");
    add("upscaler_mode", "Upscaler mode", c.internal, "feature");
    add(
        "ray_reconstruction",
        "Ray Reconstruction",
        c.rr,
        "experimental",
    );
    add(
        "neural_rendering",
        "Neural rendering",
        c.neural,
        "experimental",
    );
    add("frame_generation", "Frame generation", c.fg, "feature");
    add("frame_warp", "Reflex 2 Frame Warp", c.warp, "experimental");
    let memory = model.verdict(c.total(), budget, false);
    let mut flagged_controls = Vec::new();
    let mut reasons = Vec::new();
    if memory != "fits" {
        flagged_controls.extend(
            segments
                .iter()
                .map(|s| s.id)
                .filter(|&id| id != "console" || x),
        );
        if s.texture_detail != "2 levels down" {
            flagged_controls.push("texture_detail");
        }
        reasons.push(Reason {
            key: if memory == "over" {
                "Likely too much for this GPU. Expect stutter or softer textures."
            } else {
                "Fits. Distant textures may soften in busy areas."
            },
            params: vec![],
        });
    }
    // RR uses its own model. A forced INT8 model takes precedence over the SR preset.
    let (control, preset) = match opt.dlss_int8.as_str() {
        "m-int8" | "m-perf" => ("dlssInt8", "M"),
        "l-int8" | "l-perf" => ("dlssInt8", "L"),
        _ => ("dlssPreset", opt.dlss_preset.as_str()),
    };
    let compute = budget > 0
        && dlss
        && c.rr == 0
        && matches!(hw.arch.as_str(), "turing" | "ampere")
        && matches!(preset, "M" | "L");
    if compute {
        flagged_controls.push(control);
        reasons.push(Reason {
            key: "DLSS preset {0} is demanding on this GPU. Try preset K.",
            params: vec![preset.into()],
        });
    }
    ConfigFit {
        verdict: model.verdict(c.total(), budget, compute),
        estimated_gb: gb(c.total()),
        budget_gb: gb(budget),
        total_vram_gb: gb(total),
        arch: hw.arch.clone(),
        segments,
        flagged_controls,
        reasons,
        trim_actions: Vec::new(),
    }
}

pub(crate) fn evaluate_config_fit(hw: &Hardware, config: &Config, settings: &Values) -> ConfigFit {
    let observed = config
        .paths
        .data_dir
        .is_absolute()
        .then(|| crate::settings::load_vram_observed(&config.paths.data_dir))
        .flatten()
        .filter(|o| {
            Some(o.gpu.as_str()) == hw.gpu.as_deref()
                && Some(o.driver_version.as_str()) == hw.driver_version.as_deref()
                && o.native == (config.launch.renderer == "native")
        })
        .map_or(0, |o| i64::from(o.median_budget_mb));
    evaluate_with_limit(hw, config, settings, observed, inherited_texture_limit())
}

fn evaluate_with_limit(hw: &Hardware, config: &Config, settings: &Values, observed: i64, inherited: Option<u64>) -> ConfigFit {
    let mut values = settings.clone();
    #[cfg(target_os = "linux")]
    values.extend(config.linux.pins.clone());
    let mut fit = measure(hw, config, &values, observed, inherited);
    if fit.verdict == "fits" {
        return fit;
    }
    let mut next = config.clone();
    let mut actions = Vec::new();
    let mut updated = None;
    for (key, value) in [
        ("neural_rendering", "off"),
        ("ray_reconstruction", "off"),
        ("frame_warp", "off"),
        ("dlssInt8", "off"),
        ("dlssPreset", "default"),
        ("texture_detail", "1 level down"),
        ("texture_detail", "2 levels down"),
        ("frame_generation", "off"),
        ("upscaler_mode", "performance"),
        ("console", "series-s"),
    ] {
        let current = updated.as_ref().unwrap_or(&fit);
        if current.verdict == "fits" {
            break;
        }
        #[cfg(target_os = "linux")]
        if config.linux.pins.contains_key(key) {
            continue;
        }
        // Stop reducing memory as soon as we're below budget. Only a remaining
        // compute advisory can still require clearing a preset (including after RR).
        if current.verdict != "over" && !matches!(key, "dlssInt8" | "dlssPreset") {
            continue;
        }
        if !current.flagged_controls.contains(&key) {
            continue;
        }
        if key == "texture_detail" && values.get(key).is_some_and(|v| v == value) {
            continue;
        }
        match key {
            "console" => next.launch.console = value.into(),
            "dlssInt8" => next.launch.dlss_int8 = value.into(),
            "dlssPreset" => next.launch.dlss_preset = value.into(),
            _ => {
                values.insert(key.into(), value.into());
            }
        }
        let candidate = measure(hw, &next, &values, observed, inherited);
        if candidate.estimated_gb >= current.estimated_gb
            && !matches!(key, "dlssInt8" | "dlssPreset")
        {
            if key == "console" {
                next.launch.console.clone_from(&config.launch.console);
            } else if let Some(original) = settings.get(key) {
                values.insert(key.into(), original.clone());
            } else {
                values.remove(key);
            }
            continue;
        }
        actions.push(TrimAction { key, value });
        updated = Some(candidate);
    }
    fit.trim_actions = actions;
    fit
}

#[cfg(test)]
mod tests {
    use super::*;

    fn evaluate(hw: &Hardware, config: &Config, settings: &Values, observed: i64) -> ConfigFit {
        evaluate_with_limit(hw, config, settings, observed, None)
    }
    use crate::{hardware::architecture, settings};

    fn adapter(name: &str, memory: f64) -> Hardware {
        Hardware {
            arch: architecture(Some(name)),
            gpu: Some(name.into()),
            vendor_id: None,
            vram_bytes: (memory > 0.0).then_some((memory * 1_073_741_824.0) as usize),
            display_width: None,
            display_height: None,
            resizable_bar: None,
            logical_cores: 8,
            os: String::new(),
            driver: None,
            driver_version: None,
            additional_adapters: vec![],
            memory_modules: vec![],
        }
    }

    #[test]
    fn native_budget_resolves_inherited_and_explicit_texture_limits() {
        let mut launch = crate::config::LaunchOptions::default();
        launch.kept_mips_mb = Some(512);
        assert_eq!(texture_limit(&launch, None), Some(512));
        assert_eq!(texture_limit(&launch, texture_override(" 256 ")), Some(256));
        assert_eq!(texture_limit(&launch, Some(0)), Some(0));
        launch.custom_env = "LARP_KEPT_TEXTURES_MB=128".into();
        assert_eq!(texture_limit(&launch, Some(256)), Some(128));
        launch.custom_env = "LARP_KEPT_TEXTURES_MB=bad".into();
        assert_eq!(texture_limit(&launch, Some(256)), Some(512));
        assert_eq!(texture_override("18446744073709551615"), Some(u64::MAX >> 20));
    }

    #[test]
    fn native_budget_respects_the_saved_limit_and_texture_cache() {
        let hw = adapter("GeForce RTX 3080", 10.0);
        let mut config = Config::default();
        config.launch.renderer = "native".into();
        let values = settings::parse("vram_limit = 4GB\nvram_limit = invalid\n");
        assert_eq!(values["vram_limit"], "4096");
        assert!(!settings::in_profiles("vram_limit"));
        let fit = evaluate(&hw, &config, &values, 8500);
        assert_eq!(fit.budget_gb, 4.0);
        config.launch.kept_mips_mb = Some(128);
        assert_eq!(fit, evaluate(&hw, &config, &values, 8500));
        config.launch.kept_mips_mb = Some(512);
        assert_eq!(evaluate(&hw, &config, &values, 8500).estimated_gb, fit.estimated_gb + gb(326));
        let inherited = evaluate_with_limit(&hw, &config, &values, 8500, Some(256));
        assert_eq!(inherited.estimated_gb, fit.estimated_gb + gb(109));
        for (raw, delta) in [("256", 109), ("0", -109), ("bad", 326), ("18446744073709551616", 326)] {
            config.launch.custom_env = format!("LARP_X=1; larp_kept_textures_mb = {raw}");
            assert_eq!(evaluate(&hw, &config, &values, 8500).estimated_gb, fit.estimated_gb + gb(delta));
        }
        config.launch.custom_env.clear();
        config.launch.kept_mips_mb = Some(1);
        assert_eq!(evaluate(&hw, &config, &values, 8500).estimated_gb, fit.estimated_gb - gb(108));
        config.launch.kept_mips_mb = Some(3072);
        let max = evaluate(&hw, &config, &values, 8500);
        config.launch.kept_mips_mb = Some(u64::MAX >> 20);
        assert_eq!(evaluate(&hw, &config, &values, 8500), max);
        config.launch.kept_mips_mb = None;
        config.launch.card_budget = Some(6144);
        assert_eq!(evaluate(&hw, &config, &values, 8500).budget_gb, 4.0);
        config.launch.card_budget = Some(3072);
        assert_eq!(evaluate(&hw, &config, &values, 8500).budget_gb, 3.0);
        config.launch.card_budget = None;
        let cleared = settings::parse("vram_limit = 4096\nvram_limit = off\n");
        assert!(!cleared.contains_key("vram_limit"));
        assert_eq!(evaluate(&hw, &config, &cleared, 8192).budget_gb, 8.0);
        config.launch.renderer = "normal".into();
        assert_eq!(evaluate(&hw, &config, &values, 8192).budget_gb, 8.0);
    }

    #[test]
    fn auto_budget_matches_explicit_primary_display_size() {
        let mut hw = adapter("GeForce RTX 3080", 10.0);
        hw.display_width = Some(1920);
        hw.display_height = Some(1080);
        let mut config = Config::default();
        config.launch.console = "series-x".into();
        let auto = evaluate_config_fit(&hw, &config, &Values::new());
        config.launch.resolution = "1920x1080".into();
        assert_eq!(auto, evaluate_config_fit(&hw, &config, &Values::new()));
    }

    #[test]
    fn auto_ultrawide_budgets_the_size_in_its_options_file() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("ultrawide");
        std::fs::create_dir(&folder).unwrap();
        let mut hw = adapter("GeForce RTX 3080", 10.0);
        (hw.display_width, hw.display_height) = (Some(3840), Some(2160));
        let mut config = Config::default();
        config.paths.larp_exe = dir.path().join("vodka-continued.exe");
        config.launch.console = "series-x".into();
        for (text, ultrawide, output) in [
            ("res_x = 2176\nres_y = 1224\n", true, "2176x1224"),
            ("res_x = 2176\nres_y =\n", true, "3840x2160"),
            ("res_x = 2176\nres_y = 1224\n", false, "3840x2160"),
        ] {
            std::fs::write(folder.join("uw-options.ini"), text).unwrap();
            config.launch.ultrawide = ultrawide;
            config.launch.resolution = "default".into();
            let auto = evaluate_config_fit(&hw, &config, &Values::new());
            config.launch.resolution = output.into();
            assert_eq!(auto, evaluate_config_fit(&hw, &config, &Values::new()), "{text}");
        }
    }

    #[test]
    fn auto_ultrawide_budgets_the_native_display_size() {
        let mut hw = adapter("GeForce RTX 3080", 10.0);
        let mut config = Config::default();
        config.launch.console = "series-x".into();
        for (width, height, clamped) in [(3840, 1600, "3440x1440"), (5120, 2160, "3840x2160")] {
            (hw.display_width, hw.display_height) = (Some(width), Some(height));
            for (ultrawide, output) in [(true, format!("{width}x{height}")), (false, clamped.into())] {
                config.launch.ultrawide = ultrawide;
                config.launch.resolution = "default".into();
                let auto = evaluate_config_fit(&hw, &config, &Values::new());
                config.launch.resolution = output;
                assert_eq!(auto, evaluate_config_fit(&hw, &config, &Values::new()));
            }
        }
    }

    #[test]
    fn shared_launcher_cases() {
        let cases: Vec<serde_json::Value> =
            serde_json::from_str(include_str!("../../tests/budget-cases.json")).unwrap();
        for case in cases {
            let name = case["name"].as_str().unwrap();
            let hw = adapter(case["gpu"].as_str().unwrap(), case["gb"].as_f64().unwrap());
            let mut config = Config::default();
            // The shared cases start from Series S, as the launcher's own tests do.
            let mut launch = serde_json::json!({ "console": "series-s" });
            for (key, value) in case["launch"].as_object().unwrap() {
                launch[key.as_str()] = value.clone();
            }
            config.launch = serde_json::from_value(launch).unwrap();
            #[cfg(target_os = "linux")]
            config.linux.pins.clear();
            let settings = serde_json::from_value(case["settings"].clone()).unwrap();
            let observed = case["observed"].as_i64().unwrap_or_default();
            let fit = evaluate(&hw, &config, &settings, observed);
            assert_eq!(fit, evaluate(&hw, &config, &settings, observed));
            assert_eq!(fit.arch, case["arch"], "{name}");
            assert_eq!(fit.verdict, case["verdict"], "{name}");
            assert_eq!(fit.reasons.is_empty(), fit.verdict == "fits", "{name}");
            let estimate = if cfg!(target_os = "linux") && case["wineEstimate"].is_number() {
                &case["wineEstimate"]
            } else {
                &case["estimate"]
            };
            assert_eq!(fit.estimated_gb, gb(estimate.as_i64().unwrap()), "{name}");
            assert_eq!(
                fit.budget_gb,
                gb(case["budget"].as_i64().unwrap()),
                "{name}"
            );
            assert_eq!(
                serde_json::json!(fit.flagged_controls),
                case["flagged"],
                "{name}"
            );
            let keys: Vec<_> = fit.trim_actions.iter().map(|a| a.key).collect();
            assert_eq!(serde_json::json!(keys), case["trim"], "{name}");
            assert!(fit.reasons.len() <= 3);
        }
    }

    #[test]
    fn trim_order_round_trips_through_the_real_settings_writer() {
        let hw = adapter("GeForce RTX 3070", 8.0);
        let mut config = Config::default();
        config.launch.console = "series-x".into();
        config.launch.dlss_int8 = "m-perf".into();
        config.launch.dlss_preset = "M".into();
        #[cfg(target_os = "linux")]
        config.linux.pins.clear();
        let data = tempfile::tempdir().unwrap();
        let values = Values::from([
            ("ray_reconstruction".into(), "on".into()),
            ("neural_rendering".into(), "on".into()),
            ("frame_warp".into(), "on".into()),
            ("frame_generation".into(), "4x".into()),
            ("upscaler_mode".into(), "native".into()),
            ("frame_rate".into(), "60".into()),
        ]);
        let original = settings::save(data.path(), &values).unwrap();
        let fit = evaluate_config_fit(&hw, &config, &original);
        let keys: Vec<_> = fit.trim_actions.iter().map(|a| a.key).collect();
        assert_eq!(
            keys,
            [
                #[cfg(not(target_os = "linux"))]
                "neural_rendering",
                "ray_reconstruction",
                "frame_warp",
                "dlssInt8",
                "dlssPreset",
                "texture_detail",
                "texture_detail",
                "frame_generation",
                "upscaler_mode",
            ]
        );
        let mut changes = Values::new();
        for action in fit.trim_actions {
            match action.key {
                "console" => config.launch.console = action.value.into(),
                "dlssInt8" => config.launch.dlss_int8 = action.value.into(),
                "dlssPreset" => config.launch.dlss_preset = action.value.into(),
                key => {
                    changes.insert(key.into(), action.value.into());
                }
            }
        }
        let saved = settings::save(data.path(), &changes).unwrap();
        assert_eq!(saved.get("frame_rate"), original.get("frame_rate"));
        for (key, value) in &changes {
            assert_eq!(saved.get(key), Some(value), "{key}");
        }
        let after = evaluate_config_fit(&hw, &config, &saved);
        assert_eq!(config.launch.dlss_int8, "off");
        assert_eq!(config.launch.dlss_preset, "default");
        assert_eq!(config.launch.console, "series-x");
        assert_eq!(after.verdict, "tight");
        assert!(after.trim_actions.is_empty());
    }
}
