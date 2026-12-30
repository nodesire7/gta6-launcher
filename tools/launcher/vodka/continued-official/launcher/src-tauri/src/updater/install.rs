// VODKA Continued, 2026-12-29. Validate the full Native set for updates and isolated repairs.
//! Validate the whole package before moving any installed files. Keep backups
//! until the new launcher starts successfully, including a separate running exe.
use super::*;

pub(super) struct Package {
    entries: Vec<(PathBuf, Vec<u8>)>,
    launcher: Option<Vec<u8>>,
    vodka: bool,
}

impl Package {
    pub(super) fn launcher(&self) -> Option<&[u8]> {
        self.launcher.as_deref()
    }

    /// The official launcher is a payload file when the Chinese shell is
    /// running. Keep it in the same rollback journal as the engine, without
    /// moving it to a persistent .old file or replacing the running shell.
    pub(super) fn with_bundled_launcher(mut self) -> Result<Self> {
        let bytes = self.launcher.take().context("Missing bundled Continued launcher")?;
        self.entries.push(("vodka-continued-launcher.exe".into(), bytes));
        Ok(self)
    }

    /// The native renderer's files, by name.
    #[cfg(windows)]
    pub(super) fn into_native(self) -> Vec<(&'static str, Vec<u8>)> {
        let name = |rel: &Path| NATIVE_FILES.into_iter().find(|name| rel == Path::new("native").join(name));
        self.entries.into_iter().filter_map(|(rel, bytes)| Some((name(&rel)?, bytes))).collect()
    }
}

enum Contents<'a> {
    Release(Option<&'a str>),
    #[cfg_attr(not(windows), allow(dead_code))]
    Native,
}

pub(super) fn unpack(archive_file: File, version: Option<&str>) -> Result<Package> {
    read_package(archive_file, Contents::Release(version))
}

#[cfg(windows)]
pub(super) fn unpack_native(archive_file: File) -> Result<Package> {
    read_package(archive_file, Contents::Native)
}

fn read_package(archive_file: File, contents: Contents<'_>) -> Result<Package> {
    let mut archive = ZipArchive::new(archive_file).context("Opening downloaded ZIP archive")?;
    let mut entries: Vec<(PathBuf, Vec<u8>)> = Vec::new();
    let mut launcher_bytes: Option<Vec<u8>> = None;
    let mut installed_vodka_exe = false;

    let mut paths = std::collections::HashSet::new();
    let mut remaining = MAX_RELEASE_ZIP;
    for i in 0..archive.len() {
        let mut member = archive.by_index(i).context("Reading ZIP entry")?;
        if member.is_dir() {
            continue;
        }
        let name = member
            .name()
            .context("Reading the name of a ZIP entry")?
            .into_owned();
        let Some(rel) = allowed_release_entry(&name) else {
            continue;
        };
        if matches!(contents, Contents::Native) && !rel.starts_with("native") {
            continue;
        }
        ensure!(
            paths.insert(rel.to_string_lossy().to_ascii_lowercase()),
            "Duplicate release entry {}",
            rel.display()
        );
        ensure!(
            member.size() <= MAX_RELEASE_MEMBER.min(remaining),
            "Archive member {} exceeds size limit",
            rel.display()
        );
        let mut bytes = Vec::with_capacity(member.size().min(MAX_RELEASE_MEMBER) as usize);
        member
            .by_ref()
            .take(MAX_RELEASE_MEMBER.min(remaining) + 1)
            .read_to_end(&mut bytes)
            .with_context(|| format!("Extracting {}", rel.display()))?;
        ensure!(
            bytes.len() as u64 == member.size(),
            "Archive member {} exceeded size limit",
            rel.display()
        );
        remaining -= bytes.len() as u64;
        if rel.starts_with("native") {
            ensure!(!bytes.is_empty(), "Empty Native file: {}", rel.display());
        }
        if rel == Path::new("vodka-continued.exe")
            || rel == Path::new("larp.exe")
            || rel == Path::new("vodka-continued-launcher.exe")
        {
            ensure!(
                !bytes.is_empty(),
                "Empty executable in update: {}",
                rel.display()
            );
        }
        if rel == Path::new("vodka-continued-launcher.exe") {
            launcher_bytes = Some(bytes);
        } else {
            if rel == Path::new("vodka-continued.exe") {
                installed_vodka_exe = true;
            }
            entries.push((rel, bytes));
        }
    }

    // Releases before Native have no renderer to replace. Never mix two versions.
    if matches!(contents, Contents::Native) || entries.iter().any(|(p, _)| p.starts_with("native")) {
        for name in NATIVE_FILES {
            let path = Path::new("native").join(name);
            ensure!(
                entries.iter().any(|(p, _)| p == &path),
                "The release has no native/{name}"
            );
        }
    }
    let Contents::Release(version) = contents else {
        return Ok(Package {
            entries,
            launcher: None,
            vodka: false,
        });
    };
    ensure!(
        installed_vodka_exe
            || entries
                .iter()
                .any(|(path, _)| path == Path::new("larp.exe")),
        "Downloaded release archive is missing the core executable"
    );
    ensure!(
        !installed_vodka_exe || launcher_bytes.is_some(),
        "Downloaded VODKA release is missing vodka-continued-launcher.exe"
    );

    // Replace vodka-continued.exe first so if an external game process holds a lock we abort cleanly
    // before touching shader-replace/ or the launcher executable.
    let core = if installed_vodka_exe {
        "vodka-continued.exe"
    } else {
        "larp.exe"
    };
    entries.sort_by_key(|(rel, _)| rel != Path::new(core));

    if let Some(tag) = version {
        ensure!(
            installed_vodka_exe && !paths.contains("larp.exe"),
            "This release predates paired VODKA builds"
        );
        let launcher = launcher_bytes
            .as_deref()
            .context("Update requires a launcher")?;
        history::verify_pair(tag, &entries[0].1, launcher)?;
    }
    Ok(Package {
        entries,
        launcher: launcher_bytes,
        vodka: installed_vodka_exe,
    })
}

include!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../crates/larp-gpu/src/retired_shaders.rs"
));

fn linked(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    meta.is_symlink()
}

pub(super) fn metadata(path: &Path) -> Result<Option<fs::Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(m) => {
            ensure!(
                !linked(&m),
                "Refusing to replace a linked path: {}",
                path.display()
            );
            Ok(Some(m))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

const MANIFEST: &str = ".vodka-release-manifest.json";
const MAX_MANIFEST_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
struct ReleaseManifest {
    version: u32,
    files: Vec<String>,
}

fn manifest_name(rel: &Path) -> String {
    rel.to_string_lossy().replace('\\', "/")
}

fn previous_files(root: &Path) -> Result<Vec<String>> {
    let path = root.join(MANIFEST);
    let Some(meta) = metadata(&path)? else {
        return Ok(Vec::new());
    };
    ensure!(meta.is_file(), "Invalid release manifest");
    if meta.len() <= MAX_MANIFEST_BYTES {
        let mut bytes = Vec::new();
        File::open(path)?
            .take(MAX_MANIFEST_BYTES + 1)
            .read_to_end(&mut bytes)?;
        if bytes.len() as u64 <= MAX_MANIFEST_BYTES
            && let Ok(manifest) = serde_json::from_slice::<ReleaseManifest>(&bytes)
            && manifest.version == 1
        {
            return Ok(manifest.files);
        }
    }
    // Legacy installs and unreadable formats only authorize known release names.
    Ok(Vec::new())
}

// Never follow a link through an obsolete folder, including a nested shader
// folder that the incoming package did not need to create or inspect.
fn parents_present(root: &Path, rel: &Path) -> Result<bool> {
    let mut dir = root.to_owned();
    for part in rel.parent().context("Missing release path")?.components() {
        dir.push(part);
        if !metadata(&dir)?.is_some_and(|meta| meta.is_dir()) {
            return Ok(false);
        }
    }
    Ok(true)
}

struct Change<'a> {
    dest: PathBuf,
    original: Option<PathBuf>,
    // Borrow the already unpacked package. None until persist_noclobber succeeds.
    published: Option<&'a [u8]>,
}

impl Change<'_> {
    fn undo(&self) -> Result<()> {
        let restore = || -> Result<()> {
            if let Some(original) = &self.original {
                move_to_vacant(original, &self.dest)?;
            }
            Ok(())
        };
        let Some(expected) = self.published else {
            return restore();
        };
        let Some(meta) = metadata(&self.dest)? else {
            return restore();
        };
        ensure!(
            meta.is_file(),
            "Installed file was replaced with a directory"
        );

        // Move first so a replacement arriving after the comparison cannot be
        // overwritten or removed. Only discard bytes this update installed.
        let parent = self.dest.parent().context("Missing update directory")?;
        let holding = tempfile::Builder::new()
            .prefix(".vodka-undo-")
            .tempdir_in(parent)?;
        let path = holding.path().join("installed");
        move_to_vacant(&self.dest, &path)?;
        let result = (|| -> Result<()> {
            ensure!(
                metadata(&path)?.is_some_and(|m| m.is_file() && m.len() == expected.len() as u64),
                "Installed file changed during update"
            );
            let mut file = File::open(&path)?;
            let mut buf = [0; 16384];
            for part in expected.chunks(buf.len()) {
                file.read_exact(&mut buf[..part.len()])?;
                ensure!(
                    &buf[..part.len()] == part,
                    "Installed file changed during update"
                );
            }
            ensure!(
                file.read(&mut buf)? == 0,
                "Installed file grew during update"
            );
            restore()
        })();
        if let Err(error) = result {
            if let Err(back) = move_to_vacant(&path, &self.dest) {
                let _ = holding.keep();
                bail!(
                    "{error:#}. Could not put back {} ({back:#})",
                    path.display()
                );
            }
            return Err(error);
        }
        Ok(())
    }
}

// A failed install or retired shader leaves a vacant path. Never overwrite
// a file another process has put there in the meantime.
#[cfg(windows)]
fn move_to_vacant(from: &Path, to: &Path) -> Result<()> {
    use windows::{Win32::Storage::FileSystem::MoveFileW, core::HSTRING};
    // SAFETY: both paths are owned, nul-terminated strings for the entire call.
    unsafe {
        MoveFileW(
            &HSTRING::from(from.as_os_str()),
            &HSTRING::from(to.as_os_str()),
        )
    }?;
    Ok(())
}

#[cfg(not(windows))]
fn move_to_vacant(from: &Path, to: &Path) -> Result<()> {
    fs::hard_link(from, to)?;
    fs::remove_file(from)?;
    Ok(())
}

struct Journal<'a> {
    backups: tempfile::TempDir,
    changed: Vec<Change<'a>>,
    created: Vec<PathBuf>,
    removed: Vec<PathBuf>,
    current: Option<&'a Path>,
}

fn stage(dest: &Path, bytes: &[u8]) -> Result<NamedTempFile> {
    let mut file = NamedTempFile::new_in(dest.parent().context("Missing update directory")?)
        .with_context(|| format!("Staging {}", dest.display()))?;
    file.write_all(bytes)
        .and_then(|()| file.flush())
        .and_then(|()| file.as_file().sync_all())
        .with_context(|| format!("Writing {}", dest.display()))?;
    Ok(file)
}

// A failed self-restore must survive the next launcher's .old cleanup.
// Keep the image on its own volume, even for a separate portable launcher.
fn retain_launcher(original: &Path, backups: &Path) -> Result<PathBuf> {
    let parent = original.parent().context("Missing launcher directory")?;
    let separate = if Some(parent) == backups.parent() {
        None
    } else {
        Some(
            tempfile::Builder::new()
                .prefix(".vodka-restore-")
                .tempdir_in(parent)?,
        )
    };
    let folder = separate.as_ref().map_or(backups, |dir| dir.path());
    let recovery = folder.join("launcher.old");
    if move_to_vacant(original, &recovery).is_err() {
        // A scanner can hold the .old image open without sharing deletes.
        // Keep a complete copy outside the launcher's normal cleanup path.
        let mut copy = NamedTempFile::new_in(folder)?;
        std::io::copy(&mut File::open(original)?, &mut copy)?;
        copy.as_file().sync_all()?;
        copy.persist_noclobber(&recovery)?;
    }
    if let Some(dir) = separate {
        let _ = dir.keep();
    }
    Ok(recovery)
}

impl<'a> Journal<'a> {
    fn new(root: &Path, current: Option<&'a Path>) -> Result<Self> {
        ensure!(
            metadata(root)?.is_some_and(|m| m.is_dir()),
            "Invalid install directory"
        );
        Ok(Self {
            backups: tempfile::Builder::new()
                .prefix(".vodka-restore-")
                .tempdir_in(root)?,
            changed: Vec::new(),
            created: Vec::new(),
            removed: Vec::new(),
            current,
        })
    }

    fn ensure_parent(&mut self, root: &Path, rel: &Path) -> Result<()> {
        let mut dir = root.to_owned();
        for part in rel.parent().context("Missing update path")?.components() {
            dir.push(part);
            if let Some(meta) = metadata(&dir)? {
                ensure!(meta.is_dir(), "Not a directory: {}", dir.display());
            } else {
                fs::create_dir(&dir)?;
                self.created.push(dir.clone());
            }
        }
        Ok(())
    }

    fn save(&mut self, dest: &Path, running: bool) -> Result<Option<PathBuf>> {
        let Some(meta) = metadata(dest)? else {
            ensure!(!running, "Running launcher has been moved");
            return Ok(None);
        };
        ensure!(meta.is_file(), "Not a regular file: {}", dest.display());
        if !running && let Some(current) = self.current {
            ensure!(
                !same_file::is_same_file(current, dest)
                    .with_context(|| format!("Checking {}", dest.display()))?,
                "Release file conflicts with the running launcher: {}",
                dest.display()
            );
        }
        // Windows can rename the running image on its own volume. The new
        // process cleans up this one backup after the old launcher exits.
        let backup = if running {
            let path = append_suffix(dest, ".old");
            ensure!(
                metadata(&path)?.is_none(),
                "A launcher backup already exists at {}. Close all VODKA windows, wait for the old launcher to exit, then reopen VODKA and retry.",
                path.display()
            );
            path
        } else {
            self.backups.path().join(self.changed.len().to_string())
        };
        move_to_vacant(dest, &backup).with_context(|| format!("Backing up {}", dest.display()))?;
        Ok(Some(backup))
    }

    fn replace(
        &mut self,
        dest: &Path,
        staging: NamedTempFile,
        bytes: &'a [u8],
        running: bool,
    ) -> Result<()> {
        let original = self.save(dest, running)?;
        let installed = staging.persist_noclobber(dest);
        self.changed.push(Change {
            dest: dest.to_owned(),
            original,
            published: installed.is_ok().then_some(bytes),
        });
        installed.map_err(|e| anyhow!("Installing {}: {}", dest.display(), e.error))?;
        Ok(())
    }

    fn retire(&mut self, dest: &Path) -> Result<()> {
        if let Some(original) = self.save(dest, false)? {
            self.changed.push(Change {
                dest: dest.to_owned(),
                original: Some(original),
                published: None,
            });
        }
        Ok(())
    }

    fn restore(self, cause: anyhow::Error) -> anyhow::Error {
        let mut failures = Vec::new();
        let root = self
            .backups
            .path()
            .parent()
            .expect("Backup under install root");
        for dir in self.removed {
            if let Err(error) = fs::create_dir(&dir)
                && !matches!(metadata(&dir), Ok(Some(m)) if m.is_dir())
            {
                failures.push(format!("{}: {error}", dir.display()));
            }
        }
        for change in self.changed.into_iter().rev() {
            let undo = || -> Result<()> {
                if let Ok(rel) = change.dest.strip_prefix(root) {
                    ensure!(parents_present(root, rel)?, "Missing restore directory");
                }
                change.undo()
            };
            if let Err(error) = undo() {
                let dest = &change.dest;
                let original = match &change.original {
                    Some(path) if *path == append_suffix(dest, ".old") => {
                        match retain_launcher(path, self.backups.path()) {
                            Ok(retained) => retained.display().to_string(),
                            Err(err) => format!(
                                "Could not protect {} from startup cleanup ({err:#}). Copy it before reopening {}",
                                path.display(),
                                dest.display()
                            ),
                        }
                    }
                    Some(path) => path.display().to_string(),
                    None => "new file".to_owned(),
                };
                failures.push(format!("{original} -> {}: {error:#}", dest.display()));
            }
        }
        for dir in self.created.into_iter().rev() {
            let _ = fs::remove_dir(dir); // never remove user content
        }
        if failures.is_empty() {
            return cause;
        }
        anyhow!(
            "{cause:#}. Could not restore all files: {}. Backups retained in {}",
            failures.join(", "),
            self.backups.keep().display()
        )
    }

    fn retire_obsolete_build_files(&mut self, root: &Path, package: &Package) -> Result<()> {
        // These names also cover installations predating the manifest. A
        // directory or a glob is never evidence that its contents shipped.
        let known = [
            "LICENSE",
            "README.md",
            "CHANGELOG.md",
            "linux/setup.sh",
            "linux/run.sh",
            "linux/common.sh",
            "linux/README.md",
            "licenses/Outfit-OFL.txt",
            "licenses/D3D12MA-LICENSE.txt",
            "licenses/D3D12MA-NOTICES.txt",
            "licenses/NIS-LICENSE.txt",
            "licenses/VI-Ultrawide-CREDITS.txt",
            "scripts/get-runtimes.ps1",
        ];
        let incoming: BTreeSet<_> = package
            .entries
            .iter()
            .map(|(path, _)| path.as_path())
            .collect();
        let mut candidates = previous_files(root)?;
        candidates.extend(known.map(str::to_owned));
        candidates.extend(NATIVE_FILES.map(|name| format!("native/{name}")));
        candidates.sort_unstable();
        candidates.dedup();
        for name in candidates {
            // The ZIP parser normalizes separators and dot components. A local
            // manifest must instead match the exact spelling we would write.
            let Some(rel) = allowed_release_entry(&name) else {
                continue;
            };
            if manifest_name(&rel) != name
                || rel == Path::new("vodka-continued-launcher.exe")
                || incoming.contains(rel.as_path())
                || !parents_present(root, &rel)?
            {
                continue;
            }
            let path = root.join(rel);
            if metadata(&path)?.is_some_and(|meta| meta.is_file()) {
                self.retire(&path)?;
            }
        }
        for name in ["native", "linux", "licenses", "scripts"] {
            let dir = root.join(name);
            if metadata(&dir)?.is_some_and(|meta| meta.is_dir()) {
                match fs::remove_dir(&dir) {
                    Ok(()) => self.removed.push(dir),
                    Err(e) if e.kind() == std::io::ErrorKind::DirectoryNotEmpty => {}
                    Err(e) => return Err(e).with_context(|| format!("Removing {}", dir.display())),
                }
            }
        }
        Ok(())
    }

    fn retire_shaders(&mut self, root: &Path, package: &Package) -> Result<()> {
        let existing = root.join("shader-replace");
        let incoming: std::collections::HashSet<_> = package
            .entries
            .iter()
            .filter(|(path, _)| path.parent() == Some(Path::new("shader-replace")))
            .filter_map(|(path, _)| path.file_name()?.to_str().map(str::to_ascii_lowercase))
            .collect();
        if incoming.is_empty() || metadata(&existing)?.is_none() {
            return Ok(());
        }
        let mut obsolete = Vec::new();
        for file in fs::read_dir(&existing)? {
            let file = file?;
            let name = file.file_name().to_string_lossy().to_ascii_lowercase();
            if !incoming.contains(&name)
                && crate::pcsetup::release_shader_name(&name)
                && (crate::pcsetup::SHIPPED_SHADERS
                    .binary_search(&name.as_str())
                    .is_ok()
                    || name
                        .rsplit_once('.')
                        .is_some_and(|(stem, _)| RETIRED.contains(&stem)))
            {
                obsolete.push(file.path());
            }
        }
        for path in obsolete {
            self.retire(&path)?;
        }
        Ok(())
    }
}

// Older packages always install vodka-continued.exe. With a custom runner name they
// would leave the configured runtime unchanged and downgrade only the launcher.
// Read the saved path without Config::load, which may migrate and rewrite it.
pub(super) fn rollback_root(base: &Path, current: &Path, selected: &Path) -> Result<PathBuf> {
    let core = if selected.as_os_str().is_empty() {
        current.with_file_name("vodka-continued.exe")
    } else {
        selected.to_owned()
    };
    ensure!(
        core.file_name()
            .is_some_and(|n| n.eq_ignore_ascii_case("vodka-continued.exe")),
        "Select the VODKA executable (vodka-continued.exe)"
    );
    crate::config::validate_path("larpExe", &core)?;
    let file = base.join("launcher-config.json");
    let saved = if file.try_exists()? {
        let bytes = fs::read(&file)?;
        // Earlier launchers read the raw JSON. A BOM makes them fall back
        // to first-run paths, potentially selecting the wrong game saves.
        ensure!(
            !bytes.starts_with(b"\xef\xbb\xbf"),
            "Older launchers cannot read this configuration. Change and save a launcher setting, reopen VODKA, then retry the rollback."
        );
        let cfg: Config = serde_json::from_slice(&bytes)
            .with_context(|| format!("Reading {}", file.display()))?;
        cfg.paths.larp_exe
    } else {
        PathBuf::new()
    };
    // With no saved path only the adjacent runner is implied. In particular,
    // losing a previously verified external selection must cancel the install.
    let expected = if saved.as_os_str().is_empty() {
        current.with_file_name("vodka-continued.exe")
    } else {
        saved
    };
    ensure!(
        expected.is_absolute() && expected.canonicalize().ok() == Some(core.canonicalize()?),
        "The VODKA path changed. Reopen the launcher before rolling back."
    );
    Ok(core.parent().context("Missing VODKA directory")?.to_owned())
}

/// Repair only the verified native files. Share the link checks and undo log
/// with a full install without retiring anything from the rest of the release.
#[cfg(windows)]
pub(super) fn repair_native(root: &Path, current: &Path, files: &[(&str, Vec<u8>)]) -> Result<()> {
    let mut journal = Journal::new(root, Some(current))?;
    let result = (|| -> Result<()> {
        let mut staged = Vec::with_capacity(files.len());
        for (name, bytes) in files {
            ensure!(NATIVE_FILES.contains(name), "Unexpected native file");
            let rel = Path::new("native").join(name);
            journal.ensure_parent(root, &rel)?;
            let dest = root.join(&rel);
            staged.push((stage(&dest, bytes)?, rel, bytes));
        }
        for (file, rel, bytes) in staged {
            ensure!(parents_present(root, &rel)?, "Missing native folder");
            journal.replace(&root.join(rel), file, bytes, false)?;
        }
        Ok(())
    })();
    result.map_err(|error| journal.restore(error))
}

pub(super) fn apply(
    package: Package,
    root: &Path,
    current: Option<&Path>,
    launch: impl FnOnce(&Path) -> Result<()>,
) -> Result<(Option<Vec<u8>>, bool)> {
    let manifest = serde_json::to_vec(&ReleaseManifest {
        version: 1,
        files: package
            .entries
            .iter()
            .map(|(rel, _)| manifest_name(rel))
            .collect(),
    })?;
    ensure!(
        manifest.len() as u64 <= MAX_MANIFEST_BYTES,
        "Release manifest too large"
    );
    let mut journal = Journal::new(root, current)?;
    let result = (|| -> Result<()> {
        // Finish every fallible write (including a separate launcher volume)
        // before moving any original. Only the renames need rolling back.
        let mut staged = Vec::with_capacity(package.entries.len());
        for (rel, bytes) in &package.entries {
            journal.ensure_parent(root, rel)?;
            let dest = root.join(rel);
            staged.push((stage(&dest, bytes)?, dest, bytes));
        }
        let manifest_path = root.join(MANIFEST);
        let staged_manifest = stage(&manifest_path, &manifest)?;
        let canonical = root.join("vodka-continued-launcher.exe");
        let mut launchers = Vec::new();
        let mut target = current;
        if let (Some(current), Some(bytes)) = (current, &package.launcher) {
            if canonical != current
                && fs::canonicalize(&canonical).ok() != Some(fs::canonicalize(current)?)
            {
                launchers.push((stage(&canonical, bytes)?, canonical.as_path(), bytes, false));
            }
            launchers.push((stage(current, bytes)?, current, bytes, true));
            target = Some(&canonical);
        }

        for (file, dest, bytes) in staged {
            journal.replace(&dest, file, bytes, false)?;
        }
        journal.retire_obsolete_build_files(root, &package)?;
        journal.retire_shaders(root, &package)?;
        journal.replace(&manifest_path, staged_manifest, &manifest, false)?;
        for (file, dest, bytes, running) in launchers {
            journal.replace(dest, file, bytes, running)?;
        }
        if let Some(target) = target {
            launch(target)?;
        }
        Ok(())
    })();
    if let Err(error) = result {
        return Err(journal.restore(error));
    }
    Ok((package.launcher, package.vodka))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn package() -> Package {
        Package {
            entries: vec![
                ("vodka-continued.exe".into(), b"new core".to_vec()),
                ("scripts/get-runtimes.ps1".into(), b"new script".to_vec()),
                (
                    "shader-replace/0123456789abcdef.pixel.dxil".into(),
                    b"new shader".to_vec(),
                ),
            ],
            launcher: Some(b"new launcher".to_vec()),
            vodka: true,
        }
    }

    fn fixture(root: &Path, name: &str) -> PathBuf {
        let path = root.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, name).unwrap();
        path
    }

    #[test]
    fn clean_install_records_only_package_entries_and_retires_manifest_only_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let sidecar = "shader-replace/0123456789abcdef.pixel.meta";
        let mut first = package();
        first
            .entries
            .push((sidecar.into(), b"declaration".to_vec()));
        apply(first, root, None, |_| panic!()).unwrap();
        assert_eq!(
            previous_files(root).unwrap(),
            [
                "vodka-continued.exe",
                "scripts/get-runtimes.ps1",
                "shader-replace/0123456789abcdef.pixel.dxil",
                sidecar,
            ]
        );
        let custom = fixture(root, "shader-replace/0123456789abcdef.pixel.cfg");
        apply(package(), root, None, |_| panic!()).unwrap();
        assert!(!root.join(sidecar).exists());
        assert!(custom.is_file());
        assert!(
            !previous_files(root)
                .unwrap()
                .iter()
                .any(|path| path == sidecar)
        );
    }

    #[test]
    fn legacy_install_prunes_only_shipped_files_and_empty_release_directories() {
        for mixed in [true, false] {
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path();
            let old = [
                "native/vodka-native.exe",
                "native/NOTICE.md",
                "linux/setup.sh",
                "linux/run.sh",
                "linux/common.sh",
                "linux/README.md",
                "licenses/NIS-LICENSE.txt",
                "scripts/get-runtimes.ps1",
                "CHANGELOG.md",
            ];
            for name in old {
                fixture(root, name);
            }
            let custom = [
                "native/addon.dll",
                "linux/state/x",
                "licenses/custom.txt",
                "scripts/local.ps1",
            ];
            if mixed {
                for name in custom {
                    fixture(root, name);
                }
            }
            let mut next = package();
            next.entries.retain(|(rel, _)| !rel.starts_with("scripts"));
            apply(next, root, None, |_| panic!()).unwrap();
            for name in old {
                assert!(!root.join(name).exists(), "{name}");
            }
            for folder in ["native", "linux", "licenses", "scripts"] {
                assert_eq!(root.join(folder).exists(), mixed);
            }
            if mixed {
                for name in custom {
                    assert_eq!(fs::read(root.join(name)).unwrap(), name.as_bytes());
                }
            }
        }
    }

    #[test]
    fn manifest_cannot_expand_the_allowlist_or_normalize_aliases() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let protected = [
            "data/file",
            "saves/slot",
            "cache/entry",
            "mods/user.dll",
            "game/assets.rpf",
            "launcher-config.json",
            "update-channel.json",
            "dlss/runtime.dll",
            "fsr/runtime.dll",
            "xess/runtime.dll",
            "mfg/runtime.dll",
            "streamline/runtime.dll",
            "vodka-continued-launcher.exe",
            "native/user.txt",
        ];
        for name in protected {
            fixture(root, name);
        }
        fixture(root, "larp.exe");
        let mut paths = protected.to_vec();
        paths.extend([
            "./larp.exe",
            ".\\larp.exe",
            "larp.exe.",
            "larp.exe ",
            "LARP.EXE",
            "larp.exe:stream",
            "native/../larp.exe",
            "../larp.exe",
            "/larp.exe",
            "native/COM1.txt",
            "licenses/CONOUT$",
            "linux/NUL",
            "scripts/LPT9",
        ]);
        for body in [
            r#"{"version":1,"files":["larp.exe"]"#.to_owned(),
            r#"{"version":2,"files":["larp.exe"]}"#.to_owned(),
            serde_json::json!({"version":1, "files":paths}).to_string(),
        ] {
            fs::write(root.join(MANIFEST), body).unwrap();
            apply(package(), root, None, |_| panic!()).unwrap();
            for name in protected.into_iter().chain(["larp.exe"]) {
                assert_eq!(fs::read(root.join(name)).unwrap(), name.as_bytes());
            }
        }
        fs::write(root.join(MANIFEST), r#"{"version":1,"files":["larp.exe"]}"#).unwrap();
        apply(package(), root, None, |_| panic!()).unwrap();
        assert!(!root.join("larp.exe").exists());
    }

    #[test]
    fn obsolete_file_cannot_alias_the_running_launcher() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let current = fixture(root, "portable.exe");
        let alias = root.join("larp.exe");
        fs::hard_link(&current, &alias).unwrap();
        fs::write(root.join(MANIFEST), r#"{"version":1,"files":["larp.exe"]}"#).unwrap();
        let err = apply(package(), root, Some(&current), |_| panic!()).unwrap_err();
        assert!(err.to_string().contains("running launcher"));
        assert!(same_file::is_same_file(current, alias).unwrap());
        assert!(!root.join("vodka-continued.exe").exists());
    }

    // Junctions exercise the Windows reparse check without requiring elevation.
    #[cfg(windows)]
    fn junction(path: &Path, target: &Path) {
        let result = crate::platform::command("cmd.exe")
            .current_dir(path.parent().unwrap())
            .args(["/d", "/c", "mklink", "/J"])
            .arg(path.file_name().unwrap())
            .arg(target)
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
    }

    #[cfg(windows)]
    #[test]
    fn channel_preference_never_follows_or_replaces_a_junction() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let path = dir.path().join(CHANNEL_FILE);
        junction(&path, outside.path());
        assert_eq!(
            get_update_channel(dir.path()),
            UpdateChannel::for_version(CURRENT_VERSION)
        );
        assert!(set_update_channel(dir.path(), UpdateChannel::Stable).is_err());
        assert!(linked(&fs::symlink_metadata(path).unwrap()));
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
    }

    #[cfg(windows)]
    #[test]
    fn native_repair_refuses_links_and_restores_earlier_files() {
        let outside = tempfile::tempdir().unwrap();
        let sentinel = fixture(outside.path(), "README.md");
        let files = [
            ("README.md", b"new".to_vec()),
            ("NOTICE.md", b"notice".to_vec()),
        ];
        for link in ["native", "native/NOTICE.md"] {
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path();
            let path = root.join(link);
            if link != "native" {
                fixture(root, "native/README.md");
            }
            junction(&path, outside.path());
            let current = fixture(root, "portable.exe");
            let error = repair_native(root, &current, &files).unwrap_err();
            assert!(error.to_string().contains("linked path"));
            assert_eq!(fs::read(&sentinel).unwrap(), b"README.md");
            assert!(!outside.path().join("NOTICE.md").exists());
            assert!(linked(&fs::symlink_metadata(&path).unwrap()));
            if link != "native" {
                assert_eq!(
                    fs::read(root.join("native/README.md")).unwrap(),
                    b"native/README.md"
                );
            }
        }
        let dir = tempfile::tempdir().unwrap();
        let manifest = fixture(dir.path(), MANIFEST);
        let current = fixture(dir.path(), "native/packtool.exe");
        let conflict = [("packtool.exe", b"tool".to_vec())];
        let error = repair_native(dir.path(), &current, &conflict).unwrap_err();
        assert!(error.to_string().contains("running launcher"));
        assert_eq!(fs::read(&current).unwrap(), b"native/packtool.exe");
        repair_native(dir.path(), &current, &files).unwrap();
        assert_eq!(fs::read(manifest).unwrap(), MANIFEST.as_bytes());
        assert_eq!(
            fs::read(dir.path().join("native/README.md")).unwrap(),
            b"new"
        );
    }

    #[test]
    fn cleanup_rejects_linked_manifest_file_and_nested_parents() {
        let other = tempfile::tempdir().unwrap();
        let nested = Path::new(crate::pcsetup::SHADOW_OD).file_name().unwrap();
        let external = other.path().join(nested);
        fs::write(&external, b"unrelated").unwrap();
        for name in [
            MANIFEST,
            "CHANGELOG.md",
            "native",
            "shader-replace/nvidia-od",
        ] {
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path();
            let path = root.join(name);
            if name != MANIFEST {
                let old = format!("shader-replace/{}", crate::pcsetup::SHADOW_OD);
                fs::write(
                    root.join(MANIFEST),
                    serde_json::json!({"version":1, "files":[old]}).to_string(),
                )
                .unwrap();
            }
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            #[cfg(windows)]
            junction(&path, other.path());
            #[cfg(unix)]
            std::os::unix::fs::symlink(
                if name == MANIFEST || name == "CHANGELOG.md" {
                    external.as_path()
                } else {
                    other.path()
                },
                &path,
            )
            .unwrap();
            let err = apply(package(), root, None, |_| panic!()).unwrap_err();
            assert!(err.to_string().contains("linked path"));
            assert_eq!(fs::read(&external).unwrap(), b"unrelated");
            assert!(linked(&fs::symlink_metadata(&path).unwrap()));
            assert!(!root.join("vodka-continued.exe").exists());
        }
    }

    #[test]
    fn rollback_targets_the_configured_core_without_migrating_settings() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path();
        let current = base.join("vodka-continued-launcher.exe");
        let sibling = base.join("vodka-continued.exe");
        let chosen = base.join("separate/vodka-continued.exe");
        let other = base.join("game.exe");
        fs::create_dir(base.join("separate")).unwrap();
        for path in [&sibling, &chosen, &other] {
            fs::write(path, b"fixture").unwrap();
        }
        assert_eq!(rollback_root(base, &current, Path::new("")).unwrap(), base);
        assert!(rollback_root(base, &current, &other).is_err());
        assert!(rollback_root(base, &current, Path::new("vodka-continued.exe")).is_err());
        let file = base.join("launcher-config.json");
        let mut before = b"\xef\xbb\xbf".to_vec();
        serde_json::to_writer(
            &mut before,
            &serde_json::json!({
                "paths":{"larpExe": chosen}, "futureSetting": true
            }),
        )
        .unwrap();
        fs::write(&file, &before).unwrap();
        let err = rollback_root(base, &current, &chosen).unwrap_err();
        assert!(err.to_string().contains("reopen VODKA"));
        assert_eq!(fs::read(&file).unwrap(), before);
        let before = &before[3..];
        fs::write(&file, before).unwrap();
        assert_eq!(
            rollback_root(base, &current, &chosen).unwrap(),
            base.join("separate")
        );
        assert!(rollback_root(base, &current, &sibling).is_err());
        assert!(rollback_root(base, &current, Path::new("")).is_err());
        assert_eq!(fs::read(&file).unwrap(), before);
        // A second validation runs after download. A deleted config or an
        // empty selection cannot authorize writes beside the previous path.
        fs::remove_file(&file).unwrap();
        for blank in [None, Some(r#"{"paths":{"larpExe":""}}"#), Some("{}")] {
            if let Some(json) = blank {
                fs::write(&file, json).unwrap();
            }
            assert!(rollback_root(base, &current, &chosen).is_err());
            assert_eq!(rollback_root(base, &current, &sibling).unwrap(), base);
            assert_eq!(rollback_root(base, &current, Path::new("")).unwrap(), base);
        }
    }

    #[test]
    fn legacy_runner_cannot_be_a_rollback() {
        let mut writer = zip::ZipWriter::new(tempfile::tempfile().unwrap());
        writer
            .start_file("larp.exe", zip::write::SimpleFileOptions::default())
            .unwrap();
        writer.write_all(b"legacy").unwrap();
        assert!(unpack(writer.finish().unwrap(), Some("v0.5.0")).is_err());
    }

    #[cfg(windows)]
    fn deny_rename(path: &Path) -> File {
        use std::os::windows::fs::OpenOptionsExt;
        File::options().read(true).share_mode(1).open(path).unwrap()
    }

    #[cfg(windows)]
    #[test]
    fn stage_before_replacing_and_retry_after_real_windows_sharing_violations() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let current = root.join("portable.exe");
        let canonical = root.join("vodka-continued-launcher.exe");
        let core = root.join("vodka-continued.exe");
        let shaders = root.join("shader-replace");
        fs::write(&current, b"portable").unwrap();
        fs::write(&canonical, b"installed").unwrap();
        fs::write(&core, b"original").unwrap();
        let locked = deny_rename(&core);
        let attempt = || apply(package(), root, Some(&current), |_| panic!("stale launch"));

        // A late staging error must be reported before even attempting to move the core.
        fs::write(&shaders, b"obstruction").unwrap();
        let error = attempt().unwrap_err();
        assert!(error.to_string().contains("Not a directory"));
        assert_eq!(fs::read(&shaders).unwrap(), b"obstruction");
        fs::remove_file(&shaders).unwrap();
        assert!(
            attempt()
                .unwrap_err()
                .to_string()
                .contains("vodka-continued.exe")
        );
        assert_eq!(fs::read(&core).unwrap(), b"original");
        drop(locked);

        let locked = deny_rename(&canonical);
        for _ in 0..2 {
            let err = attempt().unwrap_err();
            assert!(err.to_string().contains("vodka-continued-launcher.exe"));
            assert_eq!(fs::read(&core).unwrap(), b"original");
            assert_eq!(fs::read(&canonical).unwrap(), b"installed");
            assert_eq!(fs::read(&current).unwrap(), b"portable");
            assert_eq!(fs::read_dir(root).unwrap().count(), 3);
        }
        drop(locked);
        apply(package(), root, Some(&current), |target| {
            assert_eq!(target, canonical);
            assert_eq!(fs::read(target)?, b"new launcher");
            assert_eq!(fs::read(&current)?, b"new launcher");
            Ok(())
        })
        .unwrap();
        assert_eq!(fs::read(core).unwrap(), b"new core");
    }

    #[test]
    fn missing_staged_file_after_backup_restores_the_original() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("vodka-continued.exe");
        fs::write(&dest, b"original").unwrap();
        let mut journal = Journal::new(dir.path(), None).unwrap();
        let staged = stage(&dest, b"new").unwrap();
        fs::rename(staged.path(), dir.path().join("moved")).unwrap();
        let err = journal.replace(&dest, staged, b"new", false).unwrap_err();
        assert!(!dest.exists());
        assert!(journal.restore(err).to_string().contains("Installing"));
        assert_eq!(fs::read(dest).unwrap(), b"original");
    }

    #[test]
    fn rollback_keeps_a_recreated_retired_file_and_the_original() {
        let root = tempfile::tempdir().unwrap();
        let dest = root.path().join("shader.dxil");
        fs::write(&dest, b"original").unwrap();
        let mut journal = Journal::new(root.path(), None).unwrap();
        let backup = journal.backups.path().join("0");
        journal.retire(&dest).unwrap();
        fs::write(&dest, b"another process").unwrap();
        let error = journal.restore(anyhow!("failed update")).to_string();
        assert_eq!(fs::read(dest).unwrap(), b"another process");
        assert_eq!(fs::read(&backup).unwrap(), b"original");
        assert!(error.contains(&backup.display().to_string()));
    }

    #[test]
    fn failed_launch_preserves_files_replaced_by_another_process() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let current = root.join("vodka-continued-launcher.exe");
        let script = root.join("scripts/get-runtimes.ps1");
        let shader = root.join("shader-replace/0123456789abcdef.pixel.dxil");
        fs::write(&current, b"original launcher").unwrap();
        fs::create_dir_all(script.parent().unwrap()).unwrap();
        fs::write(&script, b"original script").unwrap();
        let error = apply(package(), root, Some(&current), |_| {
            fs::remove_file(&script)?;
            fs::write(&script, b"another script")?;
            fs::write(&shader, b"another shader")?;
            bail!("launch failed")
        })
        .unwrap_err();
        assert_eq!(fs::read(&script).unwrap(), b"another script");
        assert_eq!(fs::read(&shader).unwrap(), b"another shader");
        assert_eq!(fs::read(&current).unwrap(), b"original launcher");
        let recovery = fs::read_dir(root)
            .unwrap()
            .flatten()
            .find(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".vodka-restore-")
            })
            .unwrap();
        assert!(
            error
                .to_string()
                .contains(&recovery.path().display().to_string())
        );
        assert!(
            fs::read_dir(recovery.path())
                .unwrap()
                .flatten()
                .any(|entry| fs::read(entry.path()).unwrap() == b"original script")
        );
    }

    #[test]
    fn rollback_accepts_an_already_removed_new_file() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let current = root.join("vodka-continued-launcher.exe");
        fs::write(&current, b"old").unwrap();
        let err = apply(package(), root, Some(&current), |_| {
            fs::remove_file(root.join("vodka-continued.exe"))?;
            bail!("launch failed")
        })
        .unwrap_err();
        assert_eq!(err.to_string(), "launch failed");
        assert_eq!(fs::read(current).unwrap(), b"old");
        assert_eq!(fs::read_dir(root).unwrap().count(), 1);
    }

    #[cfg(windows)]
    #[test]
    fn blocked_restore_keeps_originals_even_after_launcher_cleanup() {
        for separate in [false, true] {
            check_blocked_restore(separate, false);
            check_blocked_restore(separate, true);
        }
    }

    #[cfg(windows)]
    fn check_blocked_restore(separate: bool, lock_original: bool) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let core = root.join("vodka-continued.exe");
        let portable = tempfile::tempdir().unwrap();
        let launcher_dir = if separate { portable.path() } else { root };
        let current = launcher_dir.join("vodka-continued-launcher.exe");
        let previous = b"MZ...VODKA-BUILD-ID:123456789abc-20261212000000;launcher-config.json";
        fs::write(&current, previous).unwrap();
        fs::write(&core, b"original").unwrap();
        let mut locks = None;
        let error = apply(package(), root, Some(&current), |_| {
            let locked = if lock_original {
                append_suffix(&current, ".old")
            } else {
                current.clone()
            };
            locks = Some((deny_rename(&core), deny_rename(&locked)));
            bail!("launch failed")
        })
        .unwrap_err()
        .to_string();
        drop(locks);
        cleanup_backup(&append_suffix(&current, ".old"));
        assert!(error.contains("launch failed") && error.contains("Could not restore"));
        assert!(!root.join("scripts").exists());
        assert!(!root.join("shader-replace").exists());
        let mut originals = Vec::new();
        for entry in fs::read_dir(root)
            .unwrap()
            .chain(fs::read_dir(portable.path()).unwrap())
            .flatten()
        {
            if entry.path().is_dir() {
                for backup in fs::read_dir(entry.path()).unwrap().flatten() {
                    assert!(error.contains(&backup.path().display().to_string()));
                    originals.push(fs::read(backup.path()).unwrap());
                }
            }
        }
        assert!(originals.contains(&b"original".to_vec()));
        assert!(originals.contains(&previous.to_vec()));
    }

    #[test]
    fn failed_self_replace_or_start_restores_files_and_pruned_shaders() {
        for blocked in [true, false] {
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path();
            let current = root.join("renamed.exe");
            let old = append_suffix(&current, ".old");
            let original = [
                "vodka-continued.exe",
                "renamed.exe",
                "vodka-continued-launcher.exe",
                "native/vodka-native.exe",
                "linux/common.sh",
                "licenses/NIS-LICENSE.txt",
                "shader-replace/0123456789abcdef.pixel.meta",
                "shader-replace/adc5c689b0552cc2.mesh.dxil",
                "mods/sample.dll",
                "cache/file",
                "data/settings.ini",
            ];
            for name in original {
                let path = root.join(name);
                fs::create_dir_all(path.parent().unwrap()).unwrap();
                fs::write(path, name).unwrap();
            }
            if blocked {
                fs::write(&old, b"previous").unwrap();
            }
            let manifest =
                br#"{"version":1,"files":["shader-replace/0123456789abcdef.pixel.meta"]}"#;
            fs::write(root.join(MANIFEST), manifest).unwrap();
            let mut called = false;
            let error = apply(package(), root, Some(&current), |target| {
                called = true;
                assert_eq!(fs::read(target).unwrap(), b"new launcher");
                assert_eq!(fs::read(&current).unwrap(), b"new launcher");
                assert!(!root.join("native").exists());
                assert!(!root.join("linux").exists());
                assert!(!root.join("licenses").exists());
                assert!(
                    !root
                        .join("shader-replace/0123456789abcdef.pixel.meta")
                        .exists()
                );
                assert_ne!(fs::read(root.join(MANIFEST)).unwrap(), manifest);
                bail!("synthetic launch failure")
            });
            assert!(error.is_err());
            assert_eq!(called, !blocked);
            assert_eq!(old.exists(), blocked);
            assert_eq!(fs::read(root.join(MANIFEST)).unwrap(), manifest);
            if blocked {
                assert_eq!(fs::read(&old).unwrap(), b"previous");
                assert!(error.unwrap_err().to_string().contains("reopen VODKA"));
            }
            for name in original {
                assert_eq!(fs::read(root.join(name)).unwrap(), name.as_bytes());
            }
            assert!(!root.join("scripts").exists());
            assert!(
                !root
                    .join("shader-replace/0123456789abcdef.pixel.dxil")
                    .exists()
            );
        }
    }

    #[test]
    fn successful_install_preserves_unrelated_shader_and_user_state() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let current = root.join("vodka-continued-launcher.exe");
        fs::write(&current, b"old launcher").unwrap();
        let custom = [
            "shader-replace/1111222233334444.pixel.dxil",
            "data/settings.ini",
            "larp.exe",
            "mods/vise.dll",
            "cache/test",
            "launcher-config.json",
            "saves/slot",
        ];
        for name in custom {
            let path = root.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, name).unwrap();
        }
        apply(package(), root, Some(&current), |path| {
            assert_eq!(path, current);
            Ok(())
        })
        .unwrap();
        assert_eq!(fs::read(&current).unwrap(), b"new launcher");
        assert_eq!(
            fs::read(append_suffix(&current, ".old")).unwrap(),
            b"old launcher"
        );
        for name in custom {
            assert_eq!(fs::read(root.join(name)).unwrap(), name.as_bytes());
        }
    }

    #[test]
    #[ignore = "Pass an official release ZIP and its tag via VODKA_TEST_RELEASE_ZIP and VODKA_TEST_RELEASE_TAG"]
    fn verify_downloaded_history_fixture() {
        let file = File::open(std::env::var_os("VODKA_TEST_RELEASE_ZIP").unwrap()).unwrap();
        let tag = std::env::var("VODKA_TEST_RELEASE_TAG").unwrap();
        let shaders = shader_inventory(file.try_clone().unwrap()).unwrap();
        let package = unpack(file, Some(&tag)).unwrap();
        assert!(package.vodka && package.launcher.is_some());
        let version = tag.strip_prefix('v').unwrap_or(&tag);
        history::verify_release(version, package.launcher().unwrap()).unwrap();
        let expected: Vec<_> = package
            .entries
            .iter()
            .map(|(rel, _)| manifest_name(rel))
            .collect();
        assert!(
            package
                .entries
                .iter()
                .any(|(rel, _)| rel.starts_with("shader-replace"))
        );

        // Exercise the actual replacement journal with release-sized files.
        // Keep the fixture hermetic: validate the launch target, never run it.
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let current = root.join("vodka-continued-launcher.exe");
        let core = root.join("vodka-continued.exe");
        fs::write(&current, b"previous launcher").unwrap();
        fs::write(&core, b"previous runtime").unwrap();
        let config = root.join("launcher-config.json");
        fs::write(&config, b"preserve me").unwrap();
        apply(package, root, Some(&current), |target| {
            ensure!(target == current, "Wrong restart path");
            restart_with_clean_pack(root, &shaders, || {
                let launcher = fs::read(target)?;
                history::verify_release(version, &launcher)?;
                history::verify_pair(&tag, &fs::read(&core)?, &launcher)
            })
        })
        .unwrap();
        assert_eq!(previous_files(root).unwrap(), expected);
        assert_eq!(fs::read(&config).unwrap(), b"preserve me");
        assert_eq!(
            fs::read(append_suffix(&current, ".old")).unwrap(),
            b"previous launcher"
        );
    }
}
