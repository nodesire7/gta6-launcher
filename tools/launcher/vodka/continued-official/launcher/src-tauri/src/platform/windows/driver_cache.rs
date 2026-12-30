// VODKA Continued, 2026-12-28. Include hosted and standalone Native observations in the read-only estimate (skuzadev, f382d0b4).
//! How much NVIDIA's driver keeps of finished shaders for the game: an
//! estimate, and read only. Other programs' files are in the same folder,
//! under names that do not tell whose they are. The game lists the files it
//! had mapped (`crates/larp-gpu`'s `drivercache.rs`), which shows that it used
//! them, not that no one else does. So nothing here opens or deletes one.

use crate::pcsetup::{Check, Facts, Status};
use std::{
    collections::BTreeMap,
    fs,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};

/// The game's list, in the shader cache folder: a creation time and a name
/// each line.
const LIST: &str = "pipelines/driver-cache-files.txt";
const TITLE: &str = "NVIDIA shader cache for VODKA";

fn folder() -> Option<PathBuf> {
    let local = PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    local.is_absolute().then(|| local.join("NVIDIA").join("DXCache"))
}

/// The listed files still in `dir`, with their sizes. A file made since the
/// game listed its name can be another program's and is left out, as is any
/// line that is not a plain name.
fn listed(dir: &Path, list: &str) -> BTreeMap<PathBuf, u64> {
    list.lines()
        .filter_map(|line| {
            let (made, name) = line.split_once(' ')?;
            let stem = name.strip_suffix(".nvph")?;
            if stem.is_empty() || !stem.bytes().all(|b| b.is_ascii_alphanumeric()) {
                return None;
            }
            let path = dir.join(name.to_ascii_lowercase());
            let file = fs::symlink_metadata(&path).ok()?;
            (file.is_file() && file.file_attributes() & 0x400 == 0 && made.parse::<u64>().ok() == Some(file.creation_time()))
                .then(|| (path, file.len()))
        })
        .collect()
}

/// In GB, rounded up so that a small file is not shown as nothing.
fn gb(bytes: u64) -> String {
    format!("{:.1}", (bytes as f64 / (1u64 << 30) as f64 * 10.0).ceil() / 10.0)
}

pub(crate) fn check(facts: &Facts, cache_dir: &Path) -> Option<Check> {
    if facts.vendor != 0x10de {
        return None;
    }
    Some(row(folder().and_then(|dir| estimate(&dir, cache_dir, crate::native_log_folder().as_deref()))))
}

// Each renderer has its own list. The driver's folder is common to all
// three, so a file observed by two renderers still contributes only once.
fn estimate(dir: &Path, cache: &Path, standalone: Option<&Path>) -> Option<u64> {
    let hosted = cache.join("native").join("cache");
    let separate = standalone.map(|root| root.join("cache"));
    let mut files = BTreeMap::new();
    let mut observed = false;
    for root in [Some(cache), Some(&hosted), separate.as_deref()].into_iter().flatten() {
        let path = root.join(LIST);
        let Ok(meta) = fs::symlink_metadata(&path) else { continue };
        if !meta.is_file() || meta.file_attributes() & 0x400 != 0 {
            continue;
        }
        if let Ok(list) = fs::read(path) {
            observed = true;
            files.extend(listed(dir, &String::from_utf8_lossy(&list)));
        }
    }
    observed.then(|| files.values().copied().fold(0u64, u64::saturating_add))
}

fn row(bytes: Option<u64>) -> Check {
    let new = |status, detail: String| Check::new("drivercache", TITLE, status, detail);
    match bytes {
        None => new(Status::Info, "No estimate yet.".into()),
        // Not the same as an empty cache: the list can be older than a driver
        // update, or a file's data can be out of reach.
        Some(0) => new(Status::Info, "No matching files observed.".into()),
        // NVIDIA's own steps (its support answer 5735). There is none for the
        // files of one game.
        Some(bytes) => new(
            Status::Info,
            format!(
                "About {} GB, estimated from the files the driver opened for VODKA. A very large cache makes starting the game slower. To clear the cache of all games, set Shader Cache Size to Off in the NVIDIA app under Graphics, restart Windows and follow NVIDIA's guide \"Deleting NVIDIA Shader Cache files\".",
                gb(bytes)
            ),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(dir: &Path, name: &str) -> String {
        format!("{} {name}\n", fs::metadata(dir.join(name)).unwrap().creation_time())
    }

    #[test]
    fn only_listed_files_are_counted() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().join("DXCache");
        fs::create_dir(&dir).unwrap();
        for name in ["0a1b.nvph", "0a1c.nvph", "0a1d.nvph", "list.txt"] {
            fs::write(dir.join(name), [0; 3000]).unwrap();
        }
        fs::write(temp.path().join("out.nvph"), "keep").unwrap();
        let mut list = line(&dir, "0a1b.nvph") + &line(&dir, "0a1b.nvph");
        // Made again since by whoever, not a cache file, outside, gone.
        list += "1 0a1d.nvph\n";
        list += &line(&dir, "list.txt");
        list += &format!("{} ../out.nvph\n", fs::metadata(temp.path().join("out.nvph")).unwrap().creation_time());
        list += "5 0a1e.nvph\n5\n\n .nvph\n";
        assert_eq!(listed(&dir, &list).into_iter().collect::<Vec<_>>(), [(dir.join("0a1b.nvph"), 3000)]);
    }

    #[test]
    fn combines_the_three_cache_lists_without_double_counting() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().join("DXCache");
        let cache = temp.path().join("cache");
        let separate = temp.path().join("standalone");
        let hosted = cache.join("native").join("cache");
        fs::create_dir(&dir).unwrap();
        let write = |root: &Path, list: String| {
            let path = root.join(LIST);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, list).unwrap();
        };
        for (name, size) in [("a.nvph", 10), ("b2.nvph", 20), ("c3.nvph", 40)] {
            fs::write(dir.join(name), vec![0; size]).unwrap();
        }
        let estimate_all = || estimate(&dir, &cache, Some(&separate));
        assert_eq!(estimate_all(), None);
        assert!(!cache.exists() && !separate.exists());
        write(&hosted, "0 a.nvph\n2 ../outside.nvph\n".into());
        assert_eq!(estimate_all(), Some(0));
        write(&hosted, line(&dir, "a.nvph") + &line(&dir, "b2.nvph"));
        assert_eq!(estimate_all(), Some(30));
        let mut damaged = line(&dir, "a.nvph").into_bytes();
        damaged.extend_from_slice(b"0 \xff.nvph\n");
        damaged.extend_from_slice(line(&dir, "b2.nvph").as_bytes());
        fs::write(hosted.join(LIST), damaged).unwrap();
        assert_eq!(estimate_all(), Some(30));
        write(&cache, line(&dir, "a.nvph").replace("a.nvph", "A.nvph"));
        write(&separate.join("cache"), line(&dir, "b2.nvph") + &line(&dir, "c3.nvph"));
        assert_eq!(estimate_all(), Some(70));
        assert_eq!(estimate(&dir, &cache, None), Some(30));
        fs::remove_file(dir.join("b2.nvph")).unwrap();
        assert_eq!(estimate_all(), Some(50));
    }

    #[test]
    fn the_row_is_an_estimate_with_nothing_to_apply() {
        for bytes in [None, Some(0), Some(1), Some(17 << 30)] {
            let row = row(bytes);
            assert_eq!((row.status, row.fix.is_none(), row.admin, row.reboot), (Status::Info, true, false, false));
        }
        assert_eq!(row(None).detail, "No estimate yet.");
        assert_eq!(row(Some(0)).detail, "No matching files observed.");
        assert!(row(Some(17 << 30)).detail.starts_with("About 17.0 GB, estimated"));
        assert!(row(Some(300 << 20)).detail.starts_with("About 0.3 GB, estimated"));
        let other = Facts { vendor: 0x1002, ..Facts::default() };
        assert!(check(&other, Path::new("")).is_none());
    }
}
