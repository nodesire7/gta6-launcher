//! Manual backups retain the original launcher layout for compatibility.
//! Automatic undo copies are renames on the save volume. The live directory
//! is never emptied in place, even if preparing the new copy fails.

use super::*;
use serde::{Deserialize, Serialize};

const AUTO: &str = "auto-before-restore-";
const RECORD: &str = ".gbt-save-backup.json";

#[derive(Deserialize, Serialize, PartialEq, Eq)]
struct Record {
    files: u64,
    bytes: u64,
    slots: usize,
}

fn valid_name(name: &str) -> bool {
    let stamp = name.strip_prefix(AUTO).unwrap_or(name);
    let mut parts = stamp.split('-');
    let numeric = |text: &str| text.parse::<u64>().is_ok_and(|n| n.to_string() == text);
    parts.next().is_some_and(numeric) && parts.next().is_none_or(numeric) && parts.next().is_none()
}

fn exists_as_dir(path: &Path) -> Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            ensure!(meta.is_dir() && !linked(&meta), "请使用普通存档目录，不能使用链接或文件。{}", path.display());
            Ok(true)
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.into()),
    }
}

fn folders(base: &Path, data: &Path) -> Result<(PathBuf, PathBuf)> {
    ensure!(plain_dir(data), "共享存档目录不存在或为链接");
    let data = data.canonicalize()?;
    let root = base.canonicalize()?.join("save-backups");
    exists_as_dir(&root)?;
    ensure!(!root.starts_with(&data) && !data.starts_with(&root), "备份目录和共享存档目录不能重叠");
    let title = data.join(TITLE);
    exists_as_dir(&title)?;
    Ok((root, title))
}

fn fresh_name(parent: &Path, prefix: &str) -> Result<String> {
    let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH)?;
    let name = format!("{prefix}{}-{}", now.as_secs(), now.subsec_nanos());
    ensure!(!parent.join(&name).try_exists()?, "备份已存在，请重试");
    Ok(name)
}

fn manual_source(backup: &Path) -> Option<PathBuf> {
    let title = backup.join(TITLE);
    let saves = title.join("saves");
    (plain_dir(backup) && plain_dir(&title) && plain_dir(&saves)).then_some(saves)
}

pub(crate) fn list(base: &Path, data: Option<&Path>) -> Result<Vec<String>> {
    let root = base.join("save-backups");
    let mut names = Vec::new();
    if exists_as_dir(&root)? {
        for entry in fs::read_dir(&root)? {
            let entry = entry?;
            if let Some(name) = entry.file_name().to_str()
                && valid_name(name)
                && let Some(saves) = manual_source(&entry.path())
                && story_slots(&saves).0 > 0
            {
                names.push(name.to_owned());
            }
        }
    }
    if let Some(data) = data && plain_dir(data) && plain_dir(&data.join(TITLE)) {
        for entry in fs::read_dir(data.join(TITLE))? {
            let entry = entry?;
            if let Some(name) = entry.file_name().to_str()
                && name.starts_with(AUTO) && valid_name(name)
                && story_slots(&entry.path()).0 > 0
            {
                names.push(name.to_owned());
            }
        }
    }
    names.sort();
    names.dedup();
    Ok(names)
}

fn stage_saves(source: &Path, staged: &Path) -> Result<Record> {
    ensure!(plain_dir(source), "未找到可用存档。{}", source.display());
    let (files, bytes) = copy_tree(source, staged).context("复制存档失败")?;
    validate_staged_saves(staged)?;
    let slots = story_slots(staged).0;
    ensure!(bytes > 0 && slots > 0, "没有找到有效的剧情存档，已中止操作");
    Ok(Record { files, bytes, slots })
}

pub(crate) fn snapshot(base: &Path, data: &Path) -> Result<String> {
    let (root, title) = folders(base, data)?;
    fs::create_dir_all(&root)?;
    let staging = tempfile::tempdir_in(&root)?;
    let staged_title = staging.path().join(TITLE);
    fs::create_dir(&staged_title)?;
    let record = stage_saves(&title.join("saves"), &staged_title.join("saves"))?;
    fs::write(staging.path().join(RECORD), serde_json::to_vec(&record)?)?;
    let name = fresh_name(&root, "")?;
    let target = root.join(&name);
    fs::rename(staging.path(), &target).context("发布存档备份失败")?;
    Ok(format!("{}|{}", base.join("save-backups").join(name).display(), record.bytes))
}

pub(crate) fn restore(base: &Path, data: &Path, name: &str) -> Result<()> {
    ensure!(valid_name(name), "备份名称无效");
    let (root, title) = folders(base, data)?;
    let backup = root.join(name);
    let local = title.join(name);
    let (source, expected) = if name.starts_with(AUTO) && exists_as_dir(&local)? {
        (local, None)
    } else {
        let source = manual_source(&backup).context("找不到可用的存档备份")?;
        // The old launcher backed up the full data folder without a record.
        // Only the save subtree is eligible to be restored.
        let file = backup.join(RECORD);
        let expected = match fs::symlink_metadata(&file) {
            Ok(meta) => {
                ensure!(meta.is_file() && !linked(&meta) && meta.len() <= 4096, "存档备份记录无效");
                Some(serde_json::from_slice::<Record>(&fs::read(file)?)?)
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(error) => return Err(error.into()),
        };
        (source, expected)
    };
    fs::create_dir_all(&title)?;
    let staging = tempfile::tempdir_in(&title)?;
    let staged = staging.path().join("saves");
    let actual = stage_saves(&source, &staged)?;
    ensure!(expected.is_none_or(|record| record == actual), "备份内容不完整，当前存档未改动");

    let active = title.join("saves");
    let safety = if exists_as_dir(&active)? {
        let path = title.join(fresh_name(&title, AUTO)?);
        fs::rename(&active, &path).context("无法保存恢复前的存档，请先关闭正在使用存档的程序")?;
        Some(path)
    } else {
        None
    };
    install_or_restore(&staged, &active, safety.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SLOT: &str = "7952987A/saves/profile/game/SARC0001/save";

    fn write_slot(data: &Path, bytes: &[u8]) {
        fs::create_dir_all(data.join(SLOT).parent().unwrap()).unwrap();
        fs::write(data.join(SLOT), bytes).unwrap();
    }

    fn manual(base: &Path, data: &Path) -> String {
        let result = snapshot(base, data).unwrap();
        let (path, bytes) = result.split_once('|').unwrap();
        assert!(bytes.parse::<u64>().unwrap() > 0);
        Path::new(path).file_name().unwrap().to_str().unwrap().to_owned()
    }

    #[test]
    fn restore_is_reversible_and_excludes_settings_and_unrelated_files() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let data = base.join("shared");
        write_slot(&data, b"first");
        let name = manual(base, &data);
        assert_eq!(list(base, Some(&data)).unwrap(), [name.as_str()]);
        write_slot(&data, b"second");
        fs::write(data.join("other.txt"), b"keep").unwrap();
        fs::write(data.join(TITLE).join("settings.ini"), b"keep").unwrap();
        restore(base, &data, &name).unwrap();
        assert_eq!(fs::read(data.join(SLOT)).unwrap(), b"first");
        let undo = list(base, Some(&data)).unwrap().into_iter().find(|id| id.starts_with(AUTO)).unwrap();
        restore(base, &data, &undo).unwrap();
        assert_eq!(fs::read(data.join(SLOT)).unwrap(), b"second");
        assert_eq!(fs::read(data.join("other.txt")).unwrap(), b"keep");
        assert_eq!(fs::read(data.join(TITLE).join("settings.ini")).unwrap(), b"keep");
    }

    #[test]
    fn rejects_empty_nested_tampered_and_unrelated_backups_before_swapping() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let data = base.join("shared");
        fs::create_dir_all(data.join(TITLE).join("saves")).unwrap();
        assert!(snapshot(base, &data).is_err());
        assert!(snapshot(base, base).is_err());
        write_slot(&data, b"first");
        let name = manual(base, &data);
        let backup = base.join("save-backups").join(&name);
        assert!(snapshot(base, &backup).is_err());
        write_slot(&backup, b"truncated");
        write_slot(&data, b"active");
        for bad in ["", ".", "..", "C:foo", "../123", "temp", "auto-before-restore-", "1-2-3", &name] {
            assert!(restore(base, &data, bad).is_err(), "{bad}");
        }
        let empty = base.join("save-backups/123");
        fs::create_dir_all(empty.join(TITLE).join("saves")).unwrap();
        assert!(restore(base, &data, "123").is_err());
        assert_eq!(fs::read(data.join(SLOT)).unwrap(), b"active");
        assert_eq!(fs::read_dir(data.join(TITLE)).unwrap().count(), 1);
    }

    #[test]
    fn accepts_legacy_layout_without_restoring_the_whole_directory() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let data = base.join("shared");
        fs::create_dir(&data).unwrap();
        let legacy = base.join("save-backups/1700000000-1");
        write_slot(&legacy, b"old");
        fs::write(legacy.join("unrelated.txt"), b"ignored").unwrap();
        restore(base, &data, "1700000000-1").unwrap();
        assert_eq!(fs::read(data.join(SLOT)).unwrap(), b"old");
        assert!(!data.join("unrelated.txt").exists());
    }
}
