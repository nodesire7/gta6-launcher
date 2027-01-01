// SPDX-License-Identifier: GPL-3.0-or-later
//! A sibling of native/ keeps the helper's installation root unchanged.
//! Never change official files or load a companion against a different release.
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
};

const COMPANION: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/native-zh-114.bin"));
const ZH: &str = "69c2199394c93a43e3926634a12eaef4178bc8e2f1af08033bf9979a0998349b";
const DLL: &str = "hustler_game.dll";
const OFFICIAL: &[(&str, &str)] = &[
    (
        "README.md",
        "2c3f7b3a5942fd7267017435e41358fb1b92cf1d222d7c63ca44bb7b89e4051e",
    ),
    (
        "NOTICE.md",
        "ef43ef1cdd512a6a20cf2aaa9e403c6e8f28994e9bb68ccb32600136ab9746fb",
    ),
    (
        "CREDITS.md",
        "3bbaea6a270b1663b74265a659ccd43af186c992ce97f37d208bb2e28424a33c",
    ),
    (
        "THIRD-PARTY-LICENSES.txt",
        "e65691bc3098d9e49814983f109a3378a93bddfac08eaac124c994fdd9033fdb",
    ),
    (
        "vodka-native.exe",
        "1ee8a6d973e85e7824fd0f7c061a4f3f074d5f36252818617b12d376b820edc4",
    ),
    (
        "hustler.exe",
        "e4c437b206f440bc3a16e929a1dc554ddb4a892cab4026d0f08fbb414cb3e93d",
    ),
    (
        "hustler_game.dll",
        "a10e36f01b9f8d08cc9fb18993264f961d0d6e384878b48398758a2678d1c408",
    ),
    (
        "shadermaker.exe",
        "4e4b7a5badfbcb9f778aeb62d6596d0e4dbc11af945effc81c087c221bf55e51",
    ),
    (
        "packtool.exe",
        "4de1b75010ed0edaa5d1029a9add9effe11b9d875357f59d010069caeaf92599",
    ),
];

const CORE_114: &str = "59fa0bfb3f60358a9092093cff8f998de7a8219fa8295036833a3883dd54cbbd";
const CORE_115: &str = "70414a14a0ca3fe88d0a6420f4a66acbef43332f0f5714fa4583eb1ff790c9ed";
const BUNDLED: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/native-zh-115.bin"));
const BUNDLED_SHA: &str = "9f7a278feed741bf8c2f948c8d0ed627bc0db8ea7aca6c8afec5bdbbda37f057";
const MAX_ZIP: u64 = 32 << 20;
const MAX_FILE: u64 = 64 << 20;
use anyhow::{Context, Result, ensure};
use std::{
    collections::BTreeMap,
    io::{Cursor, Read, Write},
};
#[path = "native_zh_download.rs"]
mod download;

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    schema: u32,
    version: String,
    core: String,
    localized: String,
    files: BTreeMap<String, String>,
}

fn regular(meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes() & 0x400 == 0
}

fn plain_dir(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.is_dir() && regular(&m))
}

fn plain_file(path: &Path, max: u64) -> Result<fs::File> {
    let meta = fs::symlink_metadata(path)?;
    ensure!(
        meta.is_file() && regular(&meta) && (1..=max).contains(&meta.len()),
        "文件不符合中文包要求"
    );
    Ok(fs::File::open(path)?)
}

fn digest(path: &Path) -> Result<String> {
    let mut sha = Sha256::new();
    std::io::copy(
        &mut plain_file(path, MAX_FILE)?.take(MAX_FILE + 1),
        &mut sha,
    )?;
    Ok(format!("{:x}", sha.finalize()))
}

fn sha(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn is_hash(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

fn read_entry(zip: &mut zip::ZipArchive<Cursor<&[u8]>>, name: &str, limit: u64) -> Result<Vec<u8>> {
    let entry = zip.by_name(name)?;
    let size = entry.size();
    ensure!(
        entry.is_file() && (1..=limit).contains(&size),
        "中文包文件大小异常"
    );
    let mut bytes = Vec::new();
    entry.take(limit + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 == size, "中文包不完整");
    Ok(bytes)
}

impl Manifest {
    fn old() -> Self {
        Self {
            schema: 1,
            version: "1.1.4".into(),
            core: CORE_114.into(),
            localized: ZH.into(),
            files: OFFICIAL
                .iter()
                .map(|&(n, h)| (n.into(), h.into()))
                .collect(),
        }
    }

    // Use only the fixed allowlist below as file names. The archive is never extracted wholesale.
    fn unpack(bytes: &[u8], version: &str, core: &str) -> Result<(Self, Vec<u8>)> {
        ensure!(bytes.len() as u64 <= MAX_ZIP, "Native 中文包过大");
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes))?;
        ensure!(zip.len() == 2, "Native 中文包包含额外文件");
        let m: Self = serde_json::from_slice(&read_entry(&mut zip, "manifest.json", 16384)?)?;
        ensure!(
            m.schema == 1
                && m.version == version
                && m.core == core
                && is_hash(core)
                && m.files.len() == OFFICIAL.len()
                && OFFICIAL
                    .iter()
                    .all(|&(n, _)| m.files.get(n).is_some_and(|s| is_hash(s)))
                && m.localized != m.files[DLL],
            "Native 中文包与当前版本不符"
        );
        let dll = read_entry(&mut zip, DLL, MAX_FILE)?;
        ensure!(
            sha(&dll) == m.localized
                && dll.starts_with(b"MZ")
                && dll.windows(15).any(|w| w == b"LARP_ZH_OVERLAY"),
            "Native 中文组件校验失败"
        );
        Ok((m, dll))
    }

    fn valid(&self, dir: &Path, localized: bool) -> bool {
        plain_dir(dir)
            && (!localized || fs::read_dir(dir).is_ok_and(|e| e.count() == OFFICIAL.len()))
            && OFFICIAL.iter().all(|&(name, _)| {
                let hash = if localized && name == DLL {
                    &self.localized
                } else {
                    &self.files[name]
                };
                digest(&dir.join(name)).is_ok_and(|value| value == *hash)
            })
    }

    fn install(&self, root: &Path, dll: &[u8], write: bool, repair: bool) -> Result<PathBuf> {
        let original = root.join("native");
        ensure!(
            self.valid(&original, false),
            "Native 官方文件不匹配，请先修复当前版本的运行库"
        );
        let target = root.join(format!(
            "native-zh-{}-{}",
            self.version,
            &self.localized[..12]
        ));
        if !self.valid(&target, true) {
            ensure!(write, "Native 中文组件待准备");
            if target.try_exists()? {
                ensure!(
                    repair && plain_dir(&target),
                    "Native 中文目录校验失败，请在线路页修复中文"
                );
            }
            let stage = tempfile::Builder::new()
                .prefix(".gbt-native-")
                .tempdir_in(root)?;
            for &(name, _) in OFFICIAL {
                let dest = stage.path().join(name);
                if name == DLL {
                    fs::write(dest, dll)?;
                } else {
                    fs::copy(original.join(name), dest)?;
                }
            }
            ensure!(
                self.valid(stage.path(), true)
                    && digest(&root.join("vodka-continued.exe"))? == self.core,
                "准备中文包期间官方版本已变更"
            );
            if target.try_exists()? && !self.valid(&target, true) && repair && plain_dir(&target) {
                // Keep an invalid existing directory for recovery. Never follow junctions.
                let saved = tempfile::Builder::new()
                    .prefix(".gbt-native-backup-")
                    .tempdir_in(root)?;
                fs::rename(&target, saved.path().join("previous"))?;
                let _backup = saved.keep();
            }
            if let Err(e) = fs::rename(stage.path(), &target) {
                if !self.valid(&target, true) {
                    return Err(e.into());
                }
            }
        }
        Ok(target.join(super::EXE))
    }
}

fn cache_dir() -> Result<PathBuf> {
    Ok(
        PathBuf::from(std::env::var_os("LOCALAPPDATA").context("缺少本机应用数据目录")?)
            .join("GBTGame/Launcher/vodka-continued-zh/native"),
    )
}

fn receipt_name(core: &str) -> String {
    if core == CORE_115 {
        format!("{core}.r2.verified")
    } else {
        format!("{core}.verified")
    }
}

// A receipt comes from the launcher profile, never the upstream installation.
// Its key is the measured core digest, so a rollback cannot select a newer DLL.
fn cached(dir: &Path, core: &str) -> Result<(Manifest, Vec<u8>)> {
    let mut receipt = String::new();
    plain_file(&dir.join(receipt_name(core)), 128)?
        .take(129)
        .read_to_string(&mut receipt)?;
    let (version, hash) = receipt
        .trim()
        .split_once(' ')
        .context("无效的 Native 中文包记录")?;
    ensure!(
        download::stable(version) && is_hash(hash),
        "无效的 Native 中文包标识"
    );
    let mut data = Vec::new();
    plain_file(&dir.join(format!("{hash}.zip")), MAX_ZIP)?
        .take(MAX_ZIP + 1)
        .read_to_end(&mut data)?;
    ensure!(sha(&data) == hash, "缓存的 Native 中文包损坏");
    Manifest::unpack(&data, version, core)
}

fn store(dir: &Path, core: &str, version: &str, bytes: &[u8]) -> Result<()> {
    let hash = sha(bytes);
    fs::create_dir_all(dir)?;
    ensure!(plain_dir(dir), "缓存目录无效");
    for (name, data) in [
        (format!("{hash}.zip"), bytes),
        (
            receipt_name(core),
            format!("{version} {hash}").as_bytes(),
        ),
    ] {
        let mut stage = tempfile::NamedTempFile::new_in(dir)?;
        stage.write_all(data)?;
        stage.persist(dir.join(name))?;
    }
    Ok(())
}

fn resolve(root: &Path, write: bool, online: Option<&str>) -> Result<PathBuf> {
    let core = digest(&root.join("vodka-continued.exe"))?;
    let (info, dll) = if core == CORE_114 && !COMPANION.is_empty() {
        ensure!(sha(COMPANION) == ZH, "内置 Native 1.1.4 中文组件损坏");
        (Manifest::old(), COMPANION.to_vec())
    } else if core == CORE_115 && !BUNDLED.is_empty() {
        ensure!(sha(BUNDLED) == BUNDLED_SHA, "内置 Native 1.1.5 中文包损坏");
        Manifest::unpack(BUNDLED, "1.1.5", &core)?
    } else {
        let dir = cache_dir()?;
        match cached(&dir, &core) {
            Ok(value) => value,
            Err(error) => {
                let Some(version) = online else {
                    return Err(error);
                };
                let bytes = download::fetch(version, &core)?;
                let parsed = Manifest::unpack(&bytes, version, &core)?;
                ensure!(
                    parsed.0.valid(&root.join("native"), false)
                        && digest(&root.join("vodka-continued.exe"))? == core,
                    "官方 Native 文件已变更，本次未应用中文包"
                );
                store(&dir, &core, version, &bytes)?;
                parsed
            }
        }
    };
    if let Some(version) = online {
        ensure!(info.version == version, "Native 版本与当前安装不匹配");
    }
    info.install(root, &dll, write, online.is_some())
}

pub(super) fn helper(root: &Path) -> Option<PathBuf> {
    resolve(root, true, None).ok()
}
pub(crate) fn ready(root: &Path) -> bool {
    resolve(root, false, None).is_ok()
}
pub(crate) fn prepare(root: &Path, version: &str) -> Result<()> {
    resolve(root, true, Some(version)).map(|_| ())
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn absent_or_unknown_installation_stays_original() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join("vodka-continued.exe"), "newer build").unwrap();
        assert!(helper(tmp.path()).is_none());
        assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);
        if !COMPANION.is_empty() {
            assert_eq!(format!("{:x}", Sha256::digest(COMPANION)), ZH);
            assert!(COMPANION.windows(15).any(|b| b == b"LARP_ZH_OVERLAY"));
        }
    }

    #[test]
    fn official_fixture_creates_a_separate_helper_and_rejects_tampering() {
        let Some(zip) = std::env::var_os("GBT_TEST_CONTINUED_114") else {
            return;
        };
        let mut archive = zip::ZipArchive::new(fs::File::open(zip).unwrap()).unwrap();
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir(root.join("native")).unwrap();
        for path in OFFICIAL
            .iter()
            .map(|(n, _)| format!("native/{n}"))
            .chain(["vodka-continued.exe".to_string()])
        {
            std::io::copy(
                &mut archive.by_name(&path).unwrap(),
                &mut fs::File::create(root.join(path)).unwrap(),
            )
            .unwrap();
        }
        let exe = helper(root).unwrap();
        assert_ne!(exe, root.join("native").join(super::super::EXE));
        assert_eq!(helper(root).unwrap(), exe);
        let copy = exe.parent().unwrap().join(DLL);
        fs::write(&copy, b"changed").unwrap();
        assert!(helper(root).is_none());
        assert_eq!(fs::read(copy).unwrap(), b"changed");
        assert!(Manifest::old().valid(&root.join("native"), false));
    }

    #[test]
    fn native_115_cache_is_bound_to_the_exact_official_files() {
        let Some(zip) = std::env::var_os("GBT_TEST_CONTINUED_115") else {
            return;
        };
        let mut archive = zip::ZipArchive::new(fs::File::open(zip).unwrap()).unwrap();
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir(root.join("native")).unwrap();
        for path in OFFICIAL
            .iter()
            .map(|(n, _)| format!("native/{n}"))
            .chain(["vodka-continued.exe".to_owned()])
        {
            std::io::copy(
                &mut archive.by_name(&path).unwrap(),
                &mut fs::File::create(root.join(&path)).unwrap(),
            )
            .unwrap();
        }
        assert!(!ready(root));
        assert!(Manifest::unpack(BUNDLED, "1.1.4", CORE_115).is_err());
        assert!(Manifest::unpack(BUNDLED, "1.1.5", CORE_114).is_err());
        prepare(root, "1.1.5").unwrap();
        assert!(ready(root));
        let helper_path = helper(root).unwrap();
        assert_ne!(helper_path, root.join("native/vodka-native.exe"));
        let dir = root.join("profile");
        store(&dir, CORE_115, "1.1.5", BUNDLED).unwrap();
        let revised = dir.join(receipt_name(CORE_115));
        let original = dir.join(format!("{CORE_115}.verified"));
        fs::rename(&revised, &original).unwrap();
        assert!(cached(&dir, CORE_115).is_err());
        fs::rename(original, revised).unwrap();
        let (manifest, _) = cached(&dir, CORE_115).unwrap();
        assert!(manifest.valid(&root.join("native"), false));
        assert!(manifest.valid(helper_path.parent().unwrap(), true));
        assert!(cached(&dir, CORE_114).is_err());
        fs::write(dir.join(format!("{BUNDLED_SHA}.zip")), b"broken").unwrap();
        assert!(cached(&dir, CORE_115).is_err());
        fs::write(helper_path.parent().unwrap().join(DLL), b"broken").unwrap();
        assert!(helper(root).is_none());
        prepare(root, "1.1.5").unwrap();
        assert!(ready(root));
        fs::write(root.join("native/shadermaker.exe"), b"other release").unwrap();
        assert!(helper(root).is_none());
        assert!(prepare(root, "1.1.5").is_err());
    }

    #[test]
    #[ignore = "fetches a published GitHub Native companion"]
    fn official_native_download_matches_manifest() {
        let data = download::fetch("1.1.5", CORE_115).unwrap();
        assert_eq!(sha(&data), BUNDLED_SHA);
        let (m, _) = Manifest::unpack(&data, "1.1.5", CORE_115).unwrap();
        assert_eq!(
            m.files[DLL],
            "a5c9a5d6da0eadd4b92d70322bee0d1a4b3fcc80017f3abb8e4d6309771febd2"
        );
    }
}
