use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    time::SystemTime,
};

use anyhow::{Context, Result, ensure};
use serde::Serialize;

#[path = "../../../crates/larp-game/src/settings.rs"]
mod vodka;
#[path = "vodka_rdna_settings.rs"]
mod vodka_rdna;
#[path = "morebetter_settings.rs"]
mod morebetter;
#[path = "larpcity_settings.rs"]
mod larpcity;

pub use vodka::SETTINGS;

pub type Values = BTreeMap<String, String>;
pub const DEFAULT: &str = "default";

/// Track id whose runtime uses the larp-more-better settings schema.
pub const MORE_BETTER: &str = "morebetter";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Definition {
    key: &'static str,
    label: &'static str,
    description: &'static str,
    choices: Vec<&'static str>,
    default_detail: Option<&'static str>,
    advanced: bool,
    launch_only: bool,
}

#[derive(Clone, Copy)]
struct RawChoice {
    text: &'static str,
    value: f64,
}

struct RawSetting {
    key: &'static str,
    label: &'static str,
    description: &'static str,
    choices: Vec<RawChoice>,
    default_detail: Option<&'static str>,
    advanced: bool,
    launch_only: bool,
}

fn vodka_catalog() -> Vec<RawSetting> {
    use vodka::{Page, Target};
    let mut settings: Vec<RawSetting> = vodka::SETTINGS
        .iter()
        .filter(|def| !def.ini_only())
        .map(|def| RawSetting {
            key: def.key,
            label: def.label,
            description: def.about,
            choices: def
                .choices
                .iter()
                .map(|choice| RawChoice { text: choice.text, value: choice.value })
                .collect(),
            default_detail: def.target.layer_default(),
            advanced: def.page == Page::Untested,
            launch_only: matches!(def.target, Target::OutputSize { .. }),
        })
        .collect();
    settings.extend(host_panel_settings());
    settings
}

fn vodka_rdna_catalog() -> Vec<RawSetting> {
    use vodka_rdna::{Page, Target};
    let mut settings: Vec<RawSetting> = vodka_rdna::SETTINGS
        .iter()
        .filter(|def| !def.ini_only())
        .map(|def| RawSetting {
            key: def.key,
            label: def.label,
            description: def.about,
            choices: def
                .choices
                .iter()
                .map(|choice| RawChoice { text: choice.text, value: choice.value })
                .collect(),
            default_detail: def.target.layer_default(),
            advanced: def.page == Page::Untested,
            launch_only: matches!(def.target, Target::OutputSize { .. }),
        })
        .collect();
    settings.extend(host_panel_settings());
    settings
}

/// Host-only picture settings live in larp-hle/settings/panels.rs, not in
/// larp-game/settings.rs. VODKA v0.8.1 exposes these three (overlay opacity,
/// F9 corner and F10 menu size); VODKA RDNA 1.4.2 has the same three.
fn host_panel_settings() -> Vec<RawSetting> {
    let pct = |values: &[(&'static str, f64)]| -> Vec<RawChoice> {
        values.iter()
            .map(|(text, value)| RawChoice { text: *text, value: *value })
            .collect()
    };
    vec![
        RawSetting {
            key: "panel_position",
            label: "Performance overlay position",
            description: "Choose which corner of the screen shows F9.",
            choices: vec![
                RawChoice { text: "top-left", value: 0.0 },
                RawChoice { text: "top-right", value: 1.0 },
                RawChoice { text: "bottom-left", value: 2.0 },
                RawChoice { text: "bottom-right", value: 3.0 },
            ],
            default_detail: Some("top-left"),
            advanced: false,
            launch_only: false,
        },
        RawSetting {
            key: "menu_scale",
            label: "Settings menu size",
            description: "Resize the F10 menu and its text. The menu stays centered.",
            choices: pct(&[
                ("75%", 0.75), ("80%", 0.80), ("85%", 0.85), ("90%", 0.90),
                ("95%", 0.95), ("100%", 1.0), ("105%", 1.05), ("110%", 1.10), ("115%", 1.15),
            ]),
            default_detail: Some("100%"),
            advanced: false,
            launch_only: false,
        },
        RawSetting {
            key: "overlay_opacity",
            label: "Overlay opacity",
            description: "Lower values show more of the game behind F9, F10 and notices. Text stays solid.",
            choices: pct(&[
                ("40%", 0.40), ("45%", 0.45), ("50%", 0.50), ("55%", 0.55),
                ("60%", 0.60), ("65%", 0.65), ("70%", 0.70), ("75%", 0.75),
                ("80%", 0.80), ("85%", 0.85), ("90%", 0.90), ("95%", 0.95), ("100%", 1.0),
            ]),
            default_detail: Some("80%"),
            advanced: false,
            launch_only: false,
        },
    ]
}

fn larpcity_catalog() -> Vec<RawSetting> {
    use larpcity::{Page, Target};
    larpcity::SETTINGS
        .iter()
        .map(|def| RawSetting {
            key: def.key,
            label: def.label,
            description: def.about,
            choices: def
                .choices
                .iter()
                .map(|choice| RawChoice { text: choice.text, value: choice.value })
                .collect(),
            default_detail: def.target.layer_default(),
            advanced: def.page == Page::Untested,
            launch_only: matches!(def.target, Target::OutputSize { .. }),
        })
        .collect()
}

fn morebetter_catalog() -> Vec<RawSetting> {
    use morebetter::{Page, Target};
    morebetter::SETTINGS
        .iter()
        .map(|def| RawSetting {
            key: def.key,
            label: def.label,
            description: def.about,
            choices: def
                .choices
                .iter()
                .map(|choice| RawChoice { text: choice.text, value: choice.value })
                .collect(),
            default_detail: def.target.layer_default(),
            advanced: def.page == Page::Untested,
            launch_only: matches!(def.target, Target::OutputSize { .. }),
        })
        .collect()
}

fn catalog(track: &str) -> Vec<RawSetting> {
    match track {
        "vodka-rdna" => vodka_rdna_catalog(),
        MORE_BETTER => morebetter_catalog(),
        "nvidia" => larpcity_catalog(),
        _ => vodka_catalog(),
    }
}

fn definitions_of(cat: &[RawSetting]) -> Vec<Definition> {
    cat.iter()
        .map(|def| Definition {
            key: def.key,
            label: def.label,
            description: def.description,
            choices: def.choices.iter().map(|choice| choice.text).collect(),
            default_detail: def.default_detail,
            advanced: def.advanced,
            launch_only: def.launch_only,
        })
        .collect()
}

pub fn definitions() -> Vec<Definition> {
    definitions_of(&vodka_catalog())
}

pub fn definitions_for(track: &str) -> Vec<Definition> {
    definitions_of(&catalog(track))
}

/// Output sizes offered by any supported track schema.
pub fn resolution_choices() -> Vec<&'static str> {
    let mut out = Vec::new();
    for track in ["vodka", "vodka-rdna", MORE_BETTER, "nvidia"] {
        for def in catalog(track).iter().filter(|def| def.key == "resolution") {
            for choice in &def.choices {
                if !out.contains(&choice.text) {
                    out.push(choice.text);
                }
            }
        }
    }
    out
}

fn entry(line: &str) -> Option<(&str, &str)> {
    let line = line.trim();
    if line.starts_with([';', '#', '[']) {
        return None;
    }
    let (key, value) = line.split_once('=')?;
    Some((key.trim(), value.split([';', '#']).next()?.trim()))
}

fn parse_value(def: &RawSetting, value: &str) -> Option<&'static str> {
    if value.eq_ignore_ascii_case(DEFAULT) {
        return Some(DEFAULT);
    }
    def.choices
        .iter()
        .find(|choice| choice.text.eq_ignore_ascii_case(value))
        .or_else(|| {
            let number = value.parse::<f64>().ok()?;
            def.choices
                .iter()
                .find(|choice| (choice.value - number).abs() < 1e-4)
        })
        .map(|choice| choice.text)
}

fn parse_with(cat: &[RawSetting], text: &str) -> Values {
    let mut values = Values::new();
    for (key, value) in text
        .trim_start_matches('\u{feff}')
        .lines()
        .filter_map(entry)
    {
        if let Some(def) = cat
            .iter()
            .find(|def| !def.launch_only && def.key == key)
            && let Some(value) = parse_value(def, value)
        {
            if value == DEFAULT {
                values.remove(key);
            } else {
                values.insert(key.into(), value.into());
            }
        }
    }
    values
}

fn parse(text: &str) -> Values {
    parse_with(&vodka_catalog(), text)
}

pub fn read_optional(path: &Path) -> Result<String> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(text),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(error) => Err(error).with_context(|| format!("Reading {}", path.display())),
    }
}

pub fn atomic_write(path: &Path, data: &[u8]) -> Result<()> {
    use std::io::Write;
    let parent = path
        .parent()
        .context("Destination has no parent directory")?;
    fs::create_dir_all(parent).with_context(|| format!("Creating {}", parent.display()))?;
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    file.write_all(data)?;
    file.as_file().sync_all()?;
    file.persist(path)
        .with_context(|| format!("Replacing {}", path.display()))?;
    Ok(())
}

pub fn path(data_dir: &Path) -> std::path::PathBuf {
    data_dir.join("7952987A").join("settings.ini")
}

pub fn load(data_dir: &Path) -> Result<Values> {
    Ok(parse(&read_optional(&path(data_dir))?))
}

pub fn load_for(track: &str, data_dir: &Path) -> Result<Values> {
    Ok(parse_with(&catalog(track), &read_optional(&path(data_dir))?))
}

fn comment_only(line: &str) -> Option<String> {
    let (_, value) = line.split_once('=')?;
    let i = value.find([';', '#'])?;
    let leading = &line[..line.len() - line.trim_start().len()];
    Some(format!("{leading}{}", &value[i..]))
}

fn rewrite_with(cat: &[RawSetting], text: &str, changes: &Values) -> Result<String> {
    let defs: HashMap<_, _> = cat.iter().map(|def| (def.key, def)).collect();
    for (key, value) in changes {
        let def = defs
            .get(key.as_str())
            .with_context(|| format!("Unknown setting {key}"))?;
        ensure!(!def.launch_only, "{key} is a launch setting");
        ensure!(
            value == DEFAULT || def.choices.iter().any(|choice| choice.text == value),
            "Invalid value for {}",
            def.label
        );
    }

    let (bom, source) = text
        .strip_prefix('\u{feff}')
        .map_or(("", text), |source| ("\u{feff}", source));
    let newline = if source.contains("\r\n") || source.is_empty() {
        "\r\n"
    } else {
        "\n"
    };
    let lines: Vec<_> = source.lines().collect();
    let last: HashMap<_, _> = lines
        .iter()
        .enumerate()
        .filter_map(|(i, line)| entry(line).map(|(key, _)| (key, i)))
        .collect();
    let mut explicit_defaults = HashSet::new();
    for (key, value) in lines.iter().filter_map(|line| entry(line)) {
        if let Some(def) = defs.get(key)
            && let Some(value) = parse_value(def, value)
        {
            if value == DEFAULT {
                explicit_defaults.insert(key);
            } else {
                explicit_defaults.remove(key);
            }
        }
    }
    let mut written = HashSet::new();
    let mut out = Vec::with_capacity(lines.len() + changes.len());
    for (i, line) in lines.into_iter().enumerate() {
        let Some((key, value)) = entry(line) else {
            out.push(line.to_owned());
            continue;
        };
        let Some(def) = defs.get(key) else {
            out.push(line.to_owned());
            continue;
        };

        if let Some(new) = changes.get(key) {
            if new != DEFAULT && last.get(key) == Some(&i) {
                let (prefix, value) = line.split_once('=').unwrap();
                let after_indent = value.trim_start();
                let whitespace = &value[..value.len() - after_indent.len()];
                let suffix = after_indent.find([';', '#']).map_or("", |pos| {
                    let start = after_indent[..pos].trim_end().len();
                    &after_indent[start..]
                });
                let suffix = if suffix.starts_with([';', '#']) {
                    format!(" {suffix}")
                } else {
                    suffix.to_owned()
                };
                out.push(format!("{prefix}={whitespace}{new}{suffix}"));
                written.insert(key);
            } else if let Some(comment) = comment_only(line) {
                out.push(comment);
            }
        } else if def.launch_only
            || explicit_defaults.contains(key)
            || value.eq_ignore_ascii_case(DEFAULT)
        {
            if let Some(comment) = comment_only(line) {
                out.push(comment);
            }
        } else {
            out.push(line.to_owned());
        }
    }

    for (advanced, section) in [(false, "picture"), (true, "untested")] {
        let additions: Vec<_> = cat
            .iter()
            .filter_map(|def| {
                let value = changes.get(def.key)?;
                (def.advanced == advanced && value != DEFAULT && !written.contains(def.key))
                    .then(|| format!("{} = {value}", def.key))
            })
            .collect();
        if additions.is_empty() {
            continue;
        }
        let header = format!("[{section}]");
        if let Some(start) = out
            .iter()
            .rposition(|line| line.trim().eq_ignore_ascii_case(&header))
        {
            let end = out[start + 1..]
                .iter()
                .position(|line| line.trim_start().starts_with('['))
                .map_or(out.len(), |next| start + 1 + next);
            let after = (start + 1..end)
                .rev()
                .find(|i| entry(&out[*i]).is_some())
                .unwrap_or(start);
            out.splice(after + 1..after + 1, additions);
        } else {
            if out.last().is_some_and(|line| !line.is_empty()) {
                out.push(String::new());
            }
            out.push(header);
            out.extend(additions);
        }
    }

    if out.is_empty() {
        return Ok(bom.to_owned());
    }
    Ok(format!("{bom}{}{newline}", out.join(newline)))
}

fn rewrite(text: &str, changes: &Values) -> Result<String> {
    rewrite_with(&vodka_catalog(), text, changes)
}

pub fn save(data_dir: &Path, changes: &Values) -> Result<Values> {
    save_for("vodka", data_dir, changes)
}

pub fn save_for(track: &str, data_dir: &Path, changes: &Values) -> Result<Values> {
    let cat = catalog(track);
    let path = path(data_dir);
    let before = read_optional(&path)?;
    let after = rewrite_with(&cat, &before, changes)?;
    if before != after || !path.exists() {
        atomic_write(&path, after.as_bytes())?;
    }
    Ok(parse_with(&cat, &after))
}

/* ------------------------------------------------------------------------
 * Per-track settings files
 *
 * The runtime always reads `<data_dir>/7952987A/settings.ini`. To keep each
 * track's settings independent while sharing one save directory, the
 * launcher keeps a copy per track under its own data folder and swaps the
 * live file when tracks are switched or launched.
 * --------------------------------------------------------------------- */

pub fn store_path(base: &Path, track: &str) -> PathBuf {
    let safe: String = track
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    base.join("track-settings").join(format!("{safe}.ini"))
}

fn copy_if_present(from: &Path, to: &Path) -> Result<()> {
    if from.is_file() {
        let bytes = fs::read(from).with_context(|| format!("Reading {}", from.display()))?;
        atomic_write(to, &bytes)?;
    }
    Ok(())
}

fn modified(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).and_then(|meta| meta.modified()).ok()
}

/// Save the live settings file (edited by the game's F10 menu) into the
/// track's own settings store.
pub fn capture(base: &Path, data_dir: &Path, track: &str) -> Result<()> {
    copy_if_present(&path(data_dir), &store_path(base, track))
}

/// Put the track's stored settings into the live file. A missing store is
/// seeded from the current live file.
pub fn activate(base: &Path, data_dir: &Path, track: &str) -> Result<()> {
    let store = store_path(base, track);
    if store.is_file() {
        copy_if_present(&store, &path(data_dir))
    } else {
        copy_if_present(&path(data_dir), &store)
    }
}

/// Make live and stored settings agree: the newer file wins (F10 edits are
/// kept, otherwise the store is authoritative).
pub fn reconcile(base: &Path, data_dir: &Path, track: &str) -> Result<()> {
    let store = store_path(base, track);
    let live = path(data_dir);
    if !store.is_file() {
        return copy_if_present(&live, &store);
    }
    if !live.is_file() {
        return copy_if_present(&store, &live);
    }
    match (modified(&live), modified(&store)) {
        (Some(live_time), Some(store_time)) if live_time > store_time => {
            copy_if_present(&live, &store)
        }
        _ => copy_if_present(&store, &live),
    }
}

/// Settings shown for `track`: its own store, seeded from the live file on
/// first use.
pub fn load_tracked(base: &Path, data_dir: &Path, track: &str) -> Result<Values> {
    let store = store_path(base, track);
    let text = if store.is_file() {
        read_optional(&store)?
    } else {
        read_optional(&path(data_dir))?
    };
    Ok(parse_with(&catalog(track), &text))
}

/// Save changes into both the track store and the live settings file.
pub fn save_tracked(
    base: &Path,
    data_dir: &Path,
    track: &str,
    changes: &Values,
) -> Result<Values> {
    let store = store_path(base, track);
    let before = if store.is_file() {
        read_optional(&store)?
    } else {
        read_optional(&path(data_dir))?
    };
    let cat = catalog(track);
    let after = rewrite_with(&cat, &before, changes)?;
    atomic_write(&store, after.as_bytes())?;
    atomic_write(&path(data_dir), after.as_bytes())?;
    Ok(parse_with(&cat, &after))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_person_fov_has_a_distinct_default_and_preserves_camera_mode() {
        let key = "first_person_fov";
        let def = definitions().into_iter().find(|d| d.key == key).unwrap();
        assert_eq!(def.choices, (70..=120).map(|v| v.to_string()).collect::<Vec<_>>());
        let change = |value: &str| Values::from([(key.into(), value.into())]);
        let text = "[picture]\nfirst_person = off\n";
        for value in ["70", "91", "120"] {
            let saved = rewrite(text, &change(value)).unwrap();
            assert_eq!(parse(&saved)[key], value);
            assert_eq!(parse(&saved)["first_person"], "off");
            assert!(!parse(&rewrite(&saved, &change("default")).unwrap()).contains_key(key));
        }
        for invalid in ["69", "121", "90.5", "NaN"] {
            assert!(rewrite(text, &change(invalid)).is_err());
        }
    }

    #[test]
    fn frame_warp_and_neural_scale_round_trip_in_picture_settings() {
        let warp = "frame_warp";
        let scale = "neural_rendering_scale";
        let def = definitions().into_iter().find(|d| d.key == warp).unwrap();
        assert_eq!(def.default_detail, Some("off"));
        assert_eq!(def.choices, ["off", "on"]);
        assert_eq!(parse("neural_rendering_scale = 0.25")[scale], "25%");
        let changes = Values::from([(warp.into(), "on".into()), (scale.into(), "25%".into())]);
        let text = rewrite("", &changes).unwrap();
        assert!(text.starts_with("[picture]"));
        assert_eq!(parse(&text), changes);
        let text = text.replace("frame_warp = on", "frame_warp = on ; local experiment");
        let reset = Values::from([(warp.into(), "off".into()), (scale.into(), DEFAULT.into())]);
        let saved = rewrite(&text, &reset).unwrap();
        assert!(saved.contains("frame_warp = off ; local experiment"));
        assert_eq!(parse(&saved), Values::from([(warp.into(), "off".into())]));
        for (key, invalid) in [(warp, "boost"), (scale, "20%")] {
            assert!(rewrite("", &Values::from([(key.into(), invalid.into())])).is_err());
        }
    }

    #[test]
    fn upscaler_mode_native_loads_by_text_and_number() {
        for line in ["upscaler_mode = native\r\n", "upscaler_mode = 1.0\r\n"] {
            let temp = tempfile::tempdir().unwrap();
            let text = format!("[picture]\r\n{line}");
            atomic_write(&path(temp.path()), text.as_bytes()).unwrap();
            assert_eq!(load(temp.path()).unwrap()["upscaler_mode"], "native", "{line}");
        }
    }

    #[test]
    fn round_trip_preserves_comments_sections_and_f10_edits() {
        let temp = tempfile::tempdir().unwrap();
        let original = concat!(
            "\u{feff}; header\r\n[picture]\r\n",
            "frame_rate = 40 ; cap\r\n",
            "frame_rate = 60 # active\r\n",
            "resolution = 1280x720 ; launch only\r\n",
            "taa = default ; existing note\r\n",
            "upscaler_mode = 0.5\r\n",
            "newer_key = setting\r\n",
            "[untested]\r\n",
            "water_quality = high\r\n",
        );
        atomic_write(&path(temp.path()), original.as_bytes()).unwrap();
        assert_eq!(load(temp.path()).unwrap()["upscaler_mode"], "performance");
        let edits = Values::from([
            ("frame_rate".into(), "30".into()),
            ("motion_blur".into(), "off".into()),
            ("vehicle_hd_count".into(), "4".into()),
        ]);
        let loaded = save(temp.path(), &edits).unwrap();
        let updated = fs::read_to_string(path(temp.path())).unwrap();
        assert!(updated.starts_with("\u{feff}; header\r\n[picture]"));
        for comment in ["; cap", "# active", "; launch only", "; existing note"] {
            assert!(updated.contains(comment));
        }
        assert!(updated.contains("newer_key = setting"));
        assert_eq!(loaded["vehicle_hd_count"], "4");
        assert_eq!(loaded["frame_rate"], "30");
        assert_eq!(loaded, load(temp.path()).unwrap());
        assert!(!updated.contains("resolution ="));
        assert!(!updated.contains(" = default"));
        assert_eq!(rewrite(&updated, &edits).unwrap(), updated);
    }

    #[test]
    fn removing_a_default_override_does_not_reactivate_a_duplicate() {
        let text = "taa = 1\ntaa = default\n";
        let cleaned = rewrite(text, &Values::new()).unwrap();
        assert!(parse(&cleaned).is_empty());
    }

    #[test]
    fn screen_effect_toggles_round_trip_through_settings_ini() {
        let temp = tempfile::tempdir().unwrap();
        let edits = Values::from([
            ("depth_of_field".into(), "off".into()),
            ("vignette".into(), "off".into()),
            ("aim_vignette".into(), "off".into()),
            ("dark_edges".into(), "off".into()),
            ("heat_haze".into(), "off".into()),
        ]);
        let loaded = save(temp.path(), &edits).unwrap();
        for key in ["depth_of_field", "vignette", "aim_vignette", "dark_edges", "heat_haze"] {
            assert_eq!(loaded.get(key).map(String::as_str), Some("off"), "{key}");
        }
        assert!(rewrite("", &Values::from([("resolution".into(), "1920x1080".into())])).is_err());
    }

    #[test]
    fn larpcity_schema_has_its_own_fields() {
        let defs = definitions_for("nvidia");
        let keys: HashSet<_> = defs.iter().map(|def| def.key).collect();
        for key in ["antilag2", "weather_fix", "draw_scale", "hdr", "ray_reconstruction", "fov_third_on_foot"] {
            assert!(keys.contains(key), "missing {key}");
        }
        assert!(!keys.contains("frame_warp"));
        let text = "[picture]\r\nweather_fix = on\r\nantilag2 = on\r\n";
        let values = parse_with(&larpcity_catalog(), text);
        assert_eq!(values.get("weather_fix").map(String::as_str), Some("on"));
        assert_eq!(values.get("antilag2").map(String::as_str), Some("on"));
        assert!(rewrite_with(&larpcity_catalog(), "", &Values::from([("neural_rendering".into(), "on".into())])).is_err());
    }

    #[test]
    fn morebetter_schema_has_its_own_fields() {
        let defs = definitions_for(MORE_BETTER);
        let keys: HashSet<_> = defs.iter().map(|def| def.key).collect();
        for key in ["rr_mode", "rr_preset", "hdr_tonemap", "hud_scale", "exposure"] {
            assert!(keys.contains(key), "missing {key}");
        }
        assert!(!keys.contains("neural_rendering"));
        let text = "[picture]\r\nrr_mode = quality\r\nhud_scale = 125%\r\n";
        let values = parse_with(&morebetter_catalog(), text);
        assert_eq!(values.get("rr_mode").map(String::as_str), Some("quality"));
        let changes = Values::from([("hud_scale".into(), "100%".into())]);
        let saved = rewrite_with(&morebetter_catalog(), text, &changes).unwrap();
        assert!(saved.contains("hud_scale = 100%"));
        assert!(rewrite_with(&morebetter_catalog(), "", &Values::from([("neural_rendering".into(), "on".into())])).is_err());
    }

    #[test]
    fn track_stores_stay_independent_and_swap_the_live_file() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path().join("base");
        let data = temp.path().join("data");
        fs::create_dir_all(data.join("7952987A")).unwrap();
        atomic_write(&path(&data), b"[picture]\r\nframe_rate = 30\r\n").unwrap();
        let first = Values::from([("frame_rate".into(), "60".into())]);
        save_tracked(&base, &data, "vodka", &first).unwrap();
        let second = Values::from([("frame_rate".into(), "40".into())]);
        save_tracked(&base, &data, "nvidia", &second).unwrap();
        // The live copy now belongs to the nvidia track.
        assert_eq!(load(&data).unwrap()["frame_rate"], "40");
        // Switching back restores the VODKA file without touching nvidia.
        activate(&base, &data, "vodka").unwrap();
        assert_eq!(load(&data).unwrap()["frame_rate"], "60");
        // F10-style edit in the live file is captured into the active store.
        atomic_write(&path(&data), b"[picture]\r\nframe_rate = 60\r\nmotion_blur = off\r\n").unwrap();
        capture(&base, &data, "vodka").unwrap();
        activate(&base, &data, "nvidia").unwrap();
        assert_eq!(load(&data).unwrap()["frame_rate"], "40");
        activate(&base, &data, "vodka").unwrap();
        assert_eq!(load(&data).unwrap()["motion_blur"], "off");
        // First load of a track with no store is seeded from the live file.
        assert_eq!(load_tracked(&base, &data, "amd").unwrap()["motion_blur"], "off");
    }

    #[test]
    fn vodka_rdna_uses_its_own_settings_schema() {
        let defs = definitions_for("vodka-rdna");
        assert!(defs.iter().any(|def| def.key == "fsr_version"));
        assert!(defs.iter().any(|def| def.key == "frame_rate"));
        let out = rewrite_with(
            &vodka_rdna_catalog(),
            "",
            &Values::from([("frame_rate".into(), "45".into())]),
        )
        .unwrap();
        assert_eq!(parse_with(&vodka_rdna_catalog(), &out)["frame_rate"], "45");
        // The VODKA v0.8.1 schema has no fsr_version setting; do not write it there.
        assert!(rewrite_with(
            &vodka_catalog(),
            "",
            &Values::from([("fsr_version".into(), "4".into())]),
        )
        .is_err());
    }

    #[test]
    fn vodka_v081_catalog_exposes_the_new_settings_and_choices() {
        let defs = definitions_for("vodka");
        for key in [
            "hdr_peak_brightness",
            "hdr_black_level",
            "hdr_brightness",
            "hdr_paper_white",
            "perf_alerts",
            "left_stick_sensitivity",
            "left_stick_curve",
            "right_stick_sensitivity",
            "right_stick_curve",
            "panel_position",
            "menu_scale",
            "overlay_opacity",
        ] {
            assert!(defs.iter().any(|def| def.key == key), "missing VODKA v0.8.1 setting {key}");
        }
        let sharpener = defs.iter().find(|def| def.key == "upscaler_sharpener").unwrap();
        assert!(sharpener.choices.iter().any(|choice| *choice == "nis"));
    }
}
