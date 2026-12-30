use crate::config::{Config, GAME_EXE, Paths};
use std::{
    collections::HashSet,
    env,
    fs,
    path::{Path, PathBuf},
};
/// Use the Windows display language, which may differ from the regional format.
pub fn system_language() -> Option<String> {
    #[cfg(windows)]
    {
        use windows::Win32::Globalization::{GetUserDefaultUILanguage, LCIDToLocaleName};
        let mut name = [0u16; 85];
        // SAFETY: the default sort ID is zero. The binding supplies the buffer length.
        let n =
            unsafe { LCIDToLocaleName(u32::from(GetUserDefaultUILanguage()), Some(&mut name), 0) };
        if n > 1 {
            return String::from_utf16(&name[..n as usize - 1]).ok();
        }
    }
    None
}

pub fn initial(base: &Path) -> Config {
    let from_env = |key| {
        env::var_os(key)
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    };
    let cwd = env::current_dir().ok();
    let launcher = env::current_exe().ok();
    let beside = launcher.as_deref().and_then(Path::parent);
    let game_dir = from_env("LARP_GAME_DIR")
        .or_else(|| {
            [cwd.as_deref(), beside, beside.and_then(Path::parent)]
                .into_iter()
                .flatten()
                .find(|dir| dir.join(GAME_EXE).is_file())
                .map(Path::to_owned)
        })
        .unwrap_or_default();
    let larp_exe = [beside, cwd.as_deref(), Some(game_dir.as_path())]
        .into_iter()
        .flatten()
        .filter(|dir| !dir.as_os_str().is_empty())
        .flat_map(|dir| {
            [
                dir.join("vodka-continued.exe"),
                dir.join("bin").join("vodka-continued.exe"),
                dir.join("vodka.exe"),
                dir.join("larp.exe"),
                dir.join("bin").join("larp.exe"),
            ]
        })
        .find(|file| file.is_file())
        .unwrap_or_default();
    let bindings = from_env("LARP_MNK_BINDINGS").unwrap_or_else(|| {
        let file = game_dir.join("bindings.ini");
        if file.is_absolute() && file.is_file() {
            file
        } else {
            PathBuf::new()
        }
    });
    let data_dir = from_env("LARP_DATA_DIR")
        .or_else(|| existing_subdir(&game_dir, "data"))
        .or_else(|| beside.and_then(|dir| existing_subdir(dir, "data")))
        .unwrap_or_else(|| base.join("data"));
    // A portable install keeps its cache beside the launcher (#709).
    let cache_dir = from_env("LARP_CACHE_DIR")
        .or_else(|| beside.and_then(|dir| existing_subdir(dir, "cache")))
        .unwrap_or_else(|| base.join("cache"));
    Config {
        paths: Paths {
            game_dir,
            larp_exe,
            data_dir,
            bindings,
            cache_dir,
            shader_replace: from_env("LARP_SHADER_REPLACE").unwrap_or_default(),
            mods_dir: PathBuf::new(),
        },
        ..Config::default()
    }
}
/// `<dir>/<name>` when `dir` is absolute and already holds that folder:
/// the `data` and `cache` folders of a packaged or portable install.
pub(crate) fn existing_subdir(dir: &Path, name: &str) -> Option<PathBuf> {
    let sub = dir.join(name);
    (sub.is_absolute() && sub.is_dir()).then_some(sub)
}

/// On a drive letter that is neither a network share nor a removable drive.
pub(crate) fn fixed_drive(path: &Path) -> bool {
    use std::path::{Component, Prefix};
    use windows::{Win32::Storage::FileSystem::GetDriveTypeW, core::HSTRING};
    const DRIVE_FIXED: u32 = 3;
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return false;
    };
    let (Prefix::Disk(letter) | Prefix::VerbatimDisk(letter)) = prefix.kind() else {
        return false;
    };
    let root = HSTRING::from(format!("{}:\\", char::from(letter)));
    // SAFETY: a terminated root path.
    unsafe { GetDriveTypeW(&root) == DRIVE_FIXED }
}

pub(crate) fn save_candidates() -> Vec<(PathBuf, String)> {
    let local = env::var_os("LOCALAPPDATA").map(PathBuf::from);
    let roaming = env::var_os("APPDATA").map(PathBuf::from);
    appdata_save_candidates(
        local.as_deref().filter(|dir| fixed_drive(dir)),
        roaming.as_deref().filter(|dir| fixed_drive(dir)),
    )
}

pub(crate) fn appdata_save_candidates(
    local_appdata: Option<&Path>,
    roaming_appdata: Option<&Path>,
) -> Vec<(PathBuf, String)> {
    let mut candidates = Vec::new();
    let mut seen = HashSet::new();
    let mut add = |dir: PathBuf, label: &str| {
        if !dir.is_dir() {
            return;
        }
        if let Ok(identity) = same_file::Handle::from_path(&dir)
            && seen.insert(identity)
        {
            candidates.push((dir, label.to_owned()));
        }
    };
    if let Some(roaming) = roaming_appdata {
        add(
            roaming.join("app.skuza.vodka").join("data"),
            "Legacy Launcher (AppData)",
        );
    }
    if let Some(local) = local_appdata {
        add(
            local.join("VodkaContinued").join("Native").join("data"),
            "Native Renderer (AppData)",
        );
        add(local.join("larp").join("data"), "LarpCity (AppData)");
        for entry in appdata_subdirs(local) {
            let label = entry.file_name();
            let label = label.to_string_lossy();
            let name = label.to_ascii_lowercase();
            if !["vodka", "larp", "americas", "gta"]
                .iter()
                .any(|part| name.contains(part))
            {
                continue;
            }
            let entry = entry.path();
            add(entry.join("data"), &label);
            for sub in appdata_subdirs(&entry) {
                let sub = sub.path();
                add(sub.join("data"), &label);
                for deeper in appdata_subdirs(&sub) {
                    add(deeper.path().join("data"), &label);
                }
            }
        }
    }
    candidates
}

fn appdata_subdirs(dir: &Path) -> impl Iterator<Item = fs::DirEntry> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| {
            entry
                .file_type()
                .is_ok_and(|kind| kind.is_dir() || kind.is_symlink())
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovers_known_appdata_roots_once_with_their_specific_labels() {
        let temp = tempfile::tempdir().unwrap();
        let local = temp.path().join("Local");
        let roaming = temp.path().join("Roaming");
        let native = local.join("VodkaContinued/Native/data");
        let legacy = roaming.join("app.skuza.vodka/data");
        let larp = local.join("larp/data");
        for dir in [&native, &legacy, &larp] {
            fs::create_dir_all(dir).unwrap();
        }

        let found = appdata_save_candidates(Some(&local), Some(&roaming));
        assert_eq!(found.len(), 3);
        assert!(found.contains(&(native, "Native Renderer (AppData)".into())));
        assert!(found.contains(&(larp, "LarpCity (AppData)".into())));
        let only_roaming = vec![(legacy, "Legacy Launcher (AppData)".into())];
        assert!(found.contains(&only_roaming[0]));
        assert_eq!(appdata_save_candidates(None, Some(&roaming)), only_roaming);
        assert_eq!(
            appdata_save_candidates(Some(&roaming), Some(&roaming)),
            only_roaming
        );
        assert_eq!(appdata_save_candidates(Some(&local), None).len(), 2);
        assert!(appdata_save_candidates(None, None).is_empty());
    }

    #[test]
    fn searches_matching_local_directories_to_three_levels() {
        let temp = tempfile::tempdir().unwrap();
        let local = temp.path();
        let matches = [
            ("VoDkA-test/data", "VoDkA-test"),
            ("VoDkA-test/one/data", "VoDkA-test"),
            ("VoDkA-test/one/two/data", "VoDkA-test"),
            ("Americas-old/one/data", "Americas-old"),
            ("GTA-old/one/two/data", "GTA-old"),
            ("larp-test/data", "larp-test"),
        ];
        for path in matches.map(|(path, _)| path).into_iter().chain([
            "VoDkA-test/one/two/three/data",
            "unrelated/larp-test/data",
        ]) {
            fs::create_dir_all(local.join(path)).unwrap();
        }
        fs::create_dir(local.join("vodka-file")).unwrap();
        fs::write(local.join("vodka-file/data"), b"not a directory").unwrap();

        let found = appdata_save_candidates(Some(local), None);
        assert_eq!(found.len(), matches.len());
        for (path, label) in matches {
            assert!(found.contains(&(local.join(path), label.into())), "{path}");
        }
    }
}

pub(crate) fn base_dir(
    launcher: &Path,
    fallback: impl FnOnce() -> anyhow::Result<PathBuf>,
) -> anyhow::Result<PathBuf> {
    let install = launcher.parent().ok_or_else(|| anyhow::anyhow!("启动器目录缺失"))?;
    // The Chinese launcher must never open a developer's global profile or
    // another install's JSON in place. Respect explicit portable mode.
    let base = if crate::portable_directory(install) {
        install.to_owned()
    } else {
        fallback()?
    };
    Ok(crate::gbt_bridge::config_dir(&base, install))
}

pub(crate) fn shader_dir(root: &Path) -> Option<PathBuf> {
    let packaged = root.join("shader-replace");
    if packaged.is_dir() {
        return Some(packaged);
    }
    // Only a build from a checkout uses its sources. A release has no such folder
    // on the player's PC and must not hold the path of the PC it was built on.
    (env!("VODKA_BUILD_ID") == "dev")
        .then(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../../shaders/replace"))
        .filter(|p| p.is_dir())
}

pub(crate) use crate::config::validate_path as check_path;

pub(crate) use crate::config::migrate_core_exe as migrate_core;
