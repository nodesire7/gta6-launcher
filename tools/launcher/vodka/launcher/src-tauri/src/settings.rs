use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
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
    // Use the engine's exact alias and default handling for VODKA settings.
    source: Option<&'static vodka::Setting>,
    key: &'static str,
    label: &'static str,
    description: &'static str,
    choices: Vec<RawChoice>,
    default_detail: Option<&'static str>,
    advanced: bool,
    launch_only: bool,
}

fn vodka_catalog() -> Vec<RawSetting> {
    use vodka::Page;
    let mut settings: Vec<RawSetting> = vodka::SETTINGS
        .iter()
        .filter(|def| !def.ini_only())
        .map(|def| RawSetting {
            source: Some(def),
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
            launch_only: def.at_launch(),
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
            source: None,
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
/// larp-game/settings.rs. VODKA v0.9.0 exposes these three (overlay opacity,
/// F9 corner and F10 menu size); VODKA RDNA 1.4.2 has the same three.
fn host_panel_settings() -> Vec<RawSetting> {
    let pct = |values: &[(&'static str, f64)]| -> Vec<RawChoice> {
        values.iter()
            .map(|(text, value)| RawChoice { text: *text, value: *value })
            .collect()
    };
    vec![
        RawSetting {
            source: None,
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
            source: None,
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
            source: None,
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
            source: None,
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
            source: None,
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

// Older AMD and low-VRAM tracks share the v0.8.1 catalog. Do not
// advertise new fields, or seed another track with VODKA-only overrides.
const VODKA_V090_KEYS: &[&str] = &[
    "frame_pacing", "texture_sharpness", "anisotropic_filtering", "full_reflections",
    "color_filter", "panel_key", "neural_rendering_passes", "neural_rendering_style",
    "neural_rendering_strength", "neural_rendering_detail", "neural_rendering_local_tone",
    "neural_rendering_skin_detail", "neural_rendering_auto_mask", "neural_rendering_preset",
];

fn legacy_catalog() -> Vec<RawSetting> {
    let mut cat = vodka_catalog();
    cat.retain(|def| !VODKA_V090_KEYS.contains(&def.key));
    if let Some(resolution) = cat.iter_mut().find(|def| def.key == "resolution") {
        resolution.choices.retain(|choice| matches!(
            choice.text,
            "3840x2400" | "3840x2160" | "3440x1440" | "2560x1600" | "2560x1440"
                | "1920x1200" | "1920x1080" | "1680x1050" | "1664x936" | "1280x800" | "1280x720"
        ));
    }
    cat
}

fn catalog(track: &str) -> Vec<RawSetting> {
    match track {
        "vodka-rdna" => vodka_rdna_catalog(),
        MORE_BETTER => morebetter_catalog(),
        "nvidia" => larpcity_catalog(),
        "vodka" | "vodka-continued" => vodka_catalog(),
        _ => legacy_catalog(),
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

/// A shared resolution preference must not force an unsupported size on another runtime.
pub fn resolution_supported_for(track: &str, resolution: &str) -> bool {
    resolution == DEFAULT || catalog(track).iter().any(|def| {
        def.key == "resolution" && def.choices.iter().any(|choice| choice.text == resolution)
    })
}

/// Output sizes offered by any supported track schema.
pub fn resolution_choices() -> Vec<&'static str> {
    let mut out = Vec::new();
    for track in ["vodka", "vodka-rdna", "vodka-continued", MORE_BETTER, "nvidia"] {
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
    if let Some(source) = def.source {
        if source.is_default_value(value) {
            return Some(DEFAULT);
        }
        return source.choice_index(value).map(|index| source.choices[index].text);
    }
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

pub(crate) fn parse(text: &str) -> Values {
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
    persist_staged(stage_write(path, data)?, path, || Ok(()))
}

// Adapted from readmet3xt-lab/Beer-by-Foxhound 7cfbd14 (GPL-3.0-or-later).
// A scanner can briefly hold the destination open after a read. Keep the
// synced file and recheck any concurrent edits before each replacement.
pub(crate) fn persist_staged(
    file: tempfile::NamedTempFile,
    path: &Path,
    mut check: impl FnMut() -> Result<()>,
) -> Result<()> {
    retry_persist(
        file,
        path,
        |_| check(),
        |file| file.persist(path),
        std::thread::sleep,
    )
}

fn retry_persist(
    mut file: tempfile::NamedTempFile,
    path: &Path,
    mut check: impl FnMut(&mut tempfile::NamedTempFile) -> Result<()>,
    mut persist: impl FnMut(tempfile::NamedTempFile) -> Result<fs::File, tempfile::PersistError>,
    mut sleep: impl FnMut(std::time::Duration),
) -> Result<()> {
    let mut retries = 20;
    loop {
        check(&mut file)?;
        match persist(file) {
            Ok(_) => return Ok(()),
            Err(e) if e.error.kind() == std::io::ErrorKind::PermissionDenied && retries > 0 => {
                file = e.file;
                retries -= 1;
                sleep(std::time::Duration::from_millis(25));
            }
            Err(e) => return Err(e.error).with_context(|| format!("Replacing {}", path.display())),
        }
    }
}

pub fn stage_write(path: &Path, data: &[u8]) -> Result<tempfile::NamedTempFile> {
    use std::io::Write;
    let parent = path
        .parent()
        .context("Destination has no parent directory")?;
    fs::create_dir_all(parent).with_context(|| format!("Creating {}", parent.display()))?;
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    file.write_all(data)?;
    file.as_file().sync_all()?;
    Ok(file)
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

    let source = text.trim_start_matches('\u{feff}');
    let bom = &text[..text.len() - source.len()];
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
            || parse_value(def, value) == Some(DEFAULT)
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

pub(crate) fn profile_choices(key: &str) -> Option<(bool, Vec<&'static str>)> {
    definitions().into_iter().find(|def| def.key == key).map(|def| (def.launch_only, def.choices))
}

pub(crate) fn profile_changes(values: &Values) -> Values {
    let mut changes: Values = vodka_catalog().iter()
        .filter(|def| !def.launch_only)
        .map(|def| (def.key.to_owned(), DEFAULT.to_owned()))
        .collect();
    changes.extend(values.clone());
    changes
}

pub(crate) fn rewrite(text: &str, changes: &Values) -> Result<String> {
    rewrite_with(&vodka_catalog(), text, changes)
}

pub fn save(data_dir: &Path, changes: &Values) -> Result<Values> {
    save_for("vodka", data_dir, changes)
}

pub fn save_for(track: &str, data_dir: &Path, changes: &Values) -> Result<Values> {
    let cat = catalog(track);
    let path = path(data_dir);
    let after = save_with(&path, &cat, changes, None, |file| file.persist(&path))?;
    Ok(parse_with(&cat, &after))
}

fn save_with(
    path: &Path,
    cat: &[RawSetting],
    changes: &Values,
    source: Option<&str>,
    persist: impl FnMut(tempfile::NamedTempFile) -> Result<fs::File, tempfile::PersistError>,
) -> Result<String> {
    let mut before = read_optional(path)?;
    let mut after = rewrite_with(cat, source.unwrap_or(&before), changes)?;
    if before != after || !path.try_exists()? {
        let mut merges = 0;
        retry_persist(
            stage_write(path, after.as_bytes())?,
            path,
            |staged| loop {
                // F10 writes outside the launcher's lock. Recheck after each
                // sync and sharing violation, including a sync after a merge.
                let latest = read_optional(path)?;
                if latest == before {
                    return Ok(());
                }
                ensure!(merges < 4, "Settings keep changing. Please retry the save.");
                merges += 1;
                before = latest;
                after = rewrite_with(cat, &before, changes)?;
                *staged = stage_write(path, after.as_bytes())?;
            },
            persist,
            std::thread::sleep,
        )?;
    }
    Ok(after)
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

// F10 writes directly to the live file. Track which store owns it for
// each open data folder so refreshing an inactive track cannot read a
// different runtime's settings. Startup re-establishes this in reconcile().
static LIVE_STORES: LazyLock<Mutex<HashMap<PathBuf, PathBuf>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn mark_active(live: PathBuf, store: PathBuf) {
    LIVE_STORES.lock().unwrap().insert(live, store);
}

pub(crate) fn use_live(live: &Path, store: &Path) -> bool {
    if !store.is_file() {
        return true;
    }
    LIVE_STORES.lock().unwrap().get(live).is_some_and(|owner| owner == store)
        && modified(live).is_some_and(|time| Some(time) >= modified(store))
}

/// Save the live settings file (edited by the game's F10 menu) into the
/// track's own settings store.
pub fn capture(base: &Path, data_dir: &Path, track: &str) -> Result<()> {
    copy_if_present(&path(data_dir), &store_path(base, track))
}

/// The shared file may belong to VODKA on the first switch. Keep its
/// original in the VODKA store and remove only the new unsupported keys
/// from the destination copy. Other extensions and comments stay intact.
fn seed_store(base: &Path, data_dir: &Path, track: &str) -> Result<()> {
    let live = path(data_dir);
    let store = store_path(base, track);
    if track == "vodka" || !live.is_file() {
        return copy_if_present(&live, &store);
    }
    let original = read_optional(&live)?;
    let has_new_keys = original.trim_start_matches('\u{feff}').lines()
        .filter_map(entry).any(|(key, _)| VODKA_V090_KEYS.contains(&key));
    if !has_new_keys {
        return atomic_write(&store, original.as_bytes());
    }
    let main = store_path(base, "vodka");
    if !main.try_exists()? {
        atomic_write(&main, original.as_bytes())?;
    }
    let mut new_settings = vodka_catalog();
    new_settings.retain(|def| VODKA_V090_KEYS.contains(&def.key));
    let clear = new_settings.iter().map(|def| (def.key.into(), DEFAULT.into())).collect();
    let clean = save_with(&live, &new_settings, &clear, None, |file| file.persist(&live))?;
    atomic_write(&store, clean.as_bytes())
}

/// Put the track's stored settings into the live file. A missing store is
/// seeded from the current live file.
pub fn activate(base: &Path, data_dir: &Path, track: &str) -> Result<()> {
    let store = store_path(base, track);
    let live = path(data_dir);
    if store.is_file() {
        copy_if_present(&store, &live)?;
    } else {
        seed_store(base, data_dir, track)?;
    }
    mark_active(live, store);
    Ok(())
}

/// Make live and stored settings agree: the newer file wins (F10 edits are
/// kept, otherwise the store is authoritative).
pub fn reconcile(base: &Path, data_dir: &Path, track: &str) -> Result<()> {
    let store = store_path(base, track);
    let live = path(data_dir);
    if !store.is_file() {
        return activate(base, data_dir, track);
    }
    if modified(&live) > modified(&store) {
        copy_if_present(&live, &store)?;
    } else {
        copy_if_present(&store, &live)?;
    }
    mark_active(live, store);
    Ok(())
}

/// Settings shown for `track`: its own store, seeded from the live file on
/// first use.
pub fn load_tracked(base: &Path, data_dir: &Path, track: &str) -> Result<Values> {
    let store = store_path(base, track);
    let live = path(data_dir);
    let text = read_optional(if use_live(&live, &store) { &live } else { &store })?;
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
    let live = path(data_dir);
    let cat = catalog(track);
    if !store.is_file() {
        // Validate before touching the live file on the first save.
        rewrite_with(&cat, "", changes)?;
        seed_store(base, data_dir, track)?;
    }
    let source = if use_live(&live, &store) { None } else { Some(read_optional(&store)?) };
    let after = save_with(&live, &cat, changes, source.as_deref(), |file| file.persist(&live))?;
    atomic_write(&store, after.as_bytes())?;
    mark_active(live, store);
    Ok(parse_with(&cat, &after))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_and_rewrites_bom_prefixed_first_ini_key() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let original = "\u{feff}\u{feff}frame_rate = 30\n";
        atomic_write(&path(dir), original.as_bytes()).unwrap();
        assert_eq!(load(dir).unwrap()["frame_rate"], "30");
        let values = save(dir, &Values::from([("frame_rate".into(), "40".into())])).unwrap();
        assert_eq!(values["frame_rate"], "40");
        assert_eq!(fs::read_to_string(path(dir)).unwrap(), original.replace("30", "40"));
    }

    #[test]
    fn persist_retries_only_permission_denied_and_keeps_the_staged_file() {
        use std::io::ErrorKind;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.ini");
        for (kind, failures, retries) in [
            (ErrorKind::PermissionDenied, 20, 20),
            (ErrorKind::PermissionDenied, 21, 20),
            (ErrorKind::InvalidInput, 1, 0),
        ] {
            let (mut checks, mut attempts, mut waits) = (0, 0, 0);
            let result = retry_persist(
                stage_write(&path, b"saved").unwrap(),
                &path,
                |_| {
                    checks += 1;
                    Ok(())
                },
                |file| {
                    attempts += 1;
                    if attempts <= failures {
                        Err(tempfile::PersistError { file, error: kind.into() })
                    } else {
                        file.persist(&path)
                    }
                },
                |delay| {
                    assert_eq!(delay, std::time::Duration::from_millis(25));
                    waits += 1;
                },
            );
            assert_eq!((checks, attempts, waits), (retries + 1, retries + 1, retries));
            if failures == retries {
                result.unwrap();
                assert_eq!(fs::read(&path).unwrap(), b"saved");
            } else {
                assert_eq!(result.unwrap_err().downcast::<std::io::Error>().unwrap().kind(), kind);
            }
        }
    }

    #[test]
    fn concurrent_edit_stops_a_pending_persist_retry() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("bindings.ini");
        fs::write(&path, b"original").unwrap();
        let result = retry_persist(
            stage_write(&path, b"staged").unwrap(),
            &path,
            |_| {
                ensure!(fs::read(&path)? == b"original", "bindings-changed");
                Ok(())
            },
            |file| Err(tempfile::PersistError { file, error: std::io::ErrorKind::PermissionDenied.into() }),
            |_| fs::write(&path, b"edited").unwrap(),
        );
        assert_eq!(result.unwrap_err().to_string(), "bindings-changed");
        assert_eq!(fs::read(&path).unwrap(), b"edited");
    }

    #[test]
    fn save_merges_an_f10_edit_during_a_replacement_retry() {
        let dir = tempfile::tempdir().unwrap();
        let path = path(dir.path());
        atomic_write(&path, b"frame_rate = 30\nmotion_blur = on\n").unwrap();
        let changes = Values::from([("frame_rate".into(), "40".into())]);
        let mut attempts = 0;
        let saved = save_with(&path, &vodka_catalog(), &changes, None, |file| {
            attempts += 1;
            if attempts == 1 {
                fs::write(&path, "frame_rate = 30\nmotion_blur = off ; F10\n").unwrap();
                return Err(tempfile::PersistError {
                    file,
                    error: std::io::ErrorKind::PermissionDenied.into(),
                });
            }
            file.persist(&path)
        })
        .unwrap();
        let saved = parse(&saved);
        assert_eq!(attempts, 2);
        assert_eq!(saved["frame_rate"], "40");
        assert_eq!(saved["motion_blur"], "off");
        assert_eq!(saved, load(dir.path()).unwrap());
        assert_eq!(
            fs::read_to_string(path).unwrap(),
            "frame_rate = 40\nmotion_blur = off ; F10\n"
        );
    }

    #[test]
    fn panel_key_shares_the_runtime_choices_and_reserves_f10() {
        let def = definitions().into_iter().find(|d| d.key == "panel_key").unwrap();
        assert_eq!(def.default_detail, Some("f9"));
        assert!(!def.launch_only && !def.advanced);
        assert_eq!(def.choices.len(), 20);
        for choice in def.choices {
            let changes = Values::from([("panel_key".into(), choice.into())]);
            let saved = rewrite("", &changes).unwrap();
            assert!(saved.contains("[picture]"));
            assert_eq!(parse(&saved), changes);
        }
        assert_eq!(parse("panel_key = PgUp")["panel_key"], "pageup");
        assert_eq!(parse("panel_key = Disabled")["panel_key"], "off");
        for invalid in ["f10", "F10", "121"] {
            assert!(parse(&format!("panel_key = {invalid}")).is_empty());
            assert!(rewrite("", &Values::from([("panel_key".into(), invalid.into())])).is_err());
        }
    }

    #[test]
    fn neural_tuning_choices_round_trip_without_changing_other_preferences() {
        let defs = definitions();
        let controls: Vec<_> = defs.iter().filter(|d| d.key.starts_with("neural_rendering_")).collect();
        assert_eq!(controls.len(), 9);
        let existing = "[picture]\nframe_rate = 120\n; keep\n";
        for def in controls {
            assert!(!def.advanced && !def.launch_only);
            let edit = |value: &str| Values::from([(def.key.into(), value.into())]);
            for choice in &def.choices {
                let saved = rewrite(existing, &edit(choice)).unwrap();
                assert_eq!(parse(&saved)[def.key], *choice);
                let reset = rewrite(&saved, &edit(DEFAULT)).unwrap();
                assert!(!parse(&reset).contains_key(def.key));
                assert!(reset.contains("frame_rate = 120") && reset.contains("; keep"));
            }
            assert!(rewrite(existing, &edit("invalid")).is_err());
        }
    }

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
    fn screen_effects_round_trip_through_settings_ini() {
        let temp = tempfile::tempdir().unwrap();
        let edits = Values::from([
            ("depth_of_field".into(), "off".into()),
            ("color_filter".into(), "75%".into()),
            ("vignette".into(), "off".into()),
            ("aim_vignette".into(), "off".into()),
            ("dark_edges".into(), "off".into()),
            ("heat_haze".into(), "off".into()),
        ]);
        let loaded = save(temp.path(), &edits).unwrap();
        assert_eq!(loaded, edits);
        let filter = definitions()
            .into_iter()
            .find(|d| d.key == "color_filter")
            .unwrap();
        assert_eq!(filter.default_detail, Some("0%"));
        assert!(
            rewrite("", &Values::from([("color_filter".into(), "80%".into())])).is_err()
        );
        assert!(
            rewrite("", &Values::from([("resolution".into(), "1920x1080".into())])).is_err()
        );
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
    fn active_f10_changes_survive_refresh_and_an_unrelated_launcher_edit() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().join("base");
        let data = dir.path().join("data");
        let edit = |key: &str, value: &str| Values::from([(key.into(), value.into())]);
        save_tracked(&base, &data, "nvidia", &edit("frame_rate", "30")).unwrap();
        save_tracked(&base, &data, "vodka", &edit("frame_rate", "60")).unwrap();
        atomic_write(&path(&data), b"frame_rate = 120\nframe_pacing = off ; F10\n").unwrap();
        assert_eq!(load_tracked(&base, &data, "vodka").unwrap()["frame_pacing"], "off");
        assert_eq!(load_tracked(&base, &data, "nvidia").unwrap()["frame_rate"], "30");
        let values = save_tracked(&base, &data, "vodka", &edit("panel_key", "f8")).unwrap();
        assert_eq!(values["frame_rate"], "120");
        assert_eq!(values["frame_pacing"], "off");
        let saved = fs::read_to_string(store_path(&base, "vodka")).unwrap();
        assert!(saved.contains("frame_pacing = off ; F10"));
        assert!(saved.contains("panel_key = f8"));
    }

    #[test]
    fn vodka_v090_controls_are_isolated_on_first_switch_and_return() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path().join("base");
        let data = temp.path().join("data");
        let defs = definitions_for("vodka");
        let mut edits = Values::new();
        for &key in VODKA_V090_KEYS {
            let def = defs.iter().find(|def| def.key == key).unwrap();
            assert!(!def.advanced && !def.launch_only);
            edits.insert(key.into(), def.choices[0].into());
        }
        assert_eq!(edits.len(), 14);
        assert!(resolution_supported_for("vodka", "5120x2160"));
        assert!(!resolution_supported_for("amd", "5120x2160"));
        assert!(resolution_supported_for("lowvram", "1920x1080"));
        atomic_write(&path(&data), b"; header\nframe_rate = 60\nunknown_option = 7\n").unwrap();
        save_tracked(&base, &data, "vodka", &edits).unwrap();
        let original = fs::read(&path(&data)).unwrap();
        for track in ["vodka-rdna", "amd", "lowvram", "nvidia", MORE_BETTER, "victory"] {
            let cat = catalog(track);
            assert!(!cat.iter().any(|def| VODKA_V090_KEYS.contains(&def.key)), "{track}");
            activate(&base, &data, track).unwrap();
            let text = fs::read_to_string(path(&data)).unwrap();
            assert!(text.contains("; header") && text.contains("unknown_option = 7"));
            assert!(text.contains("frame_rate = 60"));
            assert!(!text.lines().filter_map(entry).any(|(key, _)| VODKA_V090_KEYS.contains(&key)));
            assert!(save_tracked(&base, &data, track, &edits).is_err());
            assert_eq!(fs::read_to_string(path(&data)).unwrap(), text);
            activate(&base, &data, "vodka").unwrap();
            assert_eq!(fs::read(path(&data)).unwrap(), original);
        }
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
