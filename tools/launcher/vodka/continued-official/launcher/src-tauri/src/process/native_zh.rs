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

fn regular(meta: fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes() & 0x400 == 0 // FILE_ATTRIBUTE_REPARSE_POINT
}

fn matches(path: &Path, hash: &str) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    if !meta.is_file() || meta.len() > 64 * 1024 * 1024 || !regular(meta) {
        return false;
    }
    let Ok(mut file) = fs::File::open(path) else {
        return false;
    };
    let mut sha = Sha256::new();
    std::io::copy(&mut file, &mut sha).is_ok() && format!("{:x}", sha.finalize()) == hash
}

fn valid(dir: &Path, localized: bool) -> bool {
    if !fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir() && regular(m)) {
        return false;
    }
    if localized && !fs::read_dir(dir).is_ok_and(|e| e.count() == OFFICIAL.len()) {
        return false;
    }
    OFFICIAL.iter().all(|&(file, sha)| {
        matches(
            &dir.join(file),
            if localized && file == DLL { ZH } else { sha },
        )
    })
}

pub(super) fn helper(root: &Path) -> Option<PathBuf> {
    let original = root.join("native");
    if COMPANION.is_empty()
        || !matches(
            &root.join("vodka-continued.exe"),
            "59fa0bfb3f60358a9092093cff8f998de7a8219fa8295036833a3883dd54cbbd",
        )
        || !valid(&original, false)
    {
        return None;
    }
    let target = root.join(format!("native-zh-1.1.4-{}", &ZH[..12]));
    if !target.try_exists().ok()? {
        let stage = tempfile::Builder::new()
            .prefix(".gbt-native-")
            .tempdir_in(root)
            .ok()?;
        for &(file, _) in OFFICIAL {
            let dest = stage.path().join(file);
            if file == DLL {
                fs::write(dest, COMPANION).ok()?;
            } else {
                fs::copy(original.join(file), dest).ok()?;
            }
        }
        if !valid(stage.path(), true) {
            return None;
        }
        fs::rename(stage.path(), &target).ok()?;
    }
    valid(&target, true).then(|| target.join(super::EXE))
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
        assert!(valid(&root.join("native"), false));
    }
}
