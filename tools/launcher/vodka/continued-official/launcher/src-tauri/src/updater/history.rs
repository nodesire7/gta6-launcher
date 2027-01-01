//! Release selection is repeated at install time. The UI supplies a tag, never URLs.
use super::*;
use serde::de::DeserializeOwned;
use serde_json::value::RawValue;

// The first release under this name. Earlier ones look for updates at an address
// that is gone and hold programs with other names, so they have to be installed by hand.
const FIRST_RELEASE: &str = "1.0.0";
const TAG: &str = "vodka-continued-";

/// Says in the launcher's bytes which release it is, for [`verify_release`].
/// `scripts/build-release.ps1` checks that it is there.
static RELEASE_MARK: &str = "VODKA-CONTINUED-RELEASE:1.1.5;";

/// Release tags are stricter than the version strings used for comparisons.
/// Only canonical ASCII SemVer without build metadata may enter a URL.
pub(super) fn release_tag(tag: &str) -> Option<SemVer> {
    let number = tag.strip_prefix(TAG)?;
    let (core, pre) = number.split_once('-').map_or((number, None), |(c, p)| (c, Some(p)));
    let version = parse_semver(number)?;
    if core != format!("{}.{}.{}", version.major, version.minor, version.patch)
        || version < parse_semver(FIRST_RELEASE).unwrap()
    {
        return None;
    }
    if let Some(pre) = pre {
        for id in pre.split('.') {
            if id.is_empty()
                || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                || (id.len() > 1 && id.starts_with('0') && id.bytes().all(|b| b.is_ascii_digit()))
            {
                return None;
            }
        }
    }
    Some(version)
}

pub(super) fn stable(tag: &str) -> Option<SemVer> {
    release_tag(tag).filter(|v| v.pre.is_empty())
}

fn channel_version(tag: &str, channel: UpdateChannel) -> Option<SemVer> {
    match channel {
        UpdateChannel::Stable => stable(tag),
        UpdateChannel::Beta => release_tag(tag),
    }
}

/// The version shown in the picker can include a single leading v.
pub(super) fn tag_of(shown: &str) -> String {
    format!("{TAG}{}", shown.strip_prefix('v').unwrap_or(shown))
}

fn selectable(version: &SemVer, current: &SemVer, channel: UpdateChannel) -> bool {
    match channel {
        UpdateChannel::Stable => version.pre.is_empty() && version < current,
        UpdateChannel::Beta => version != current,
    }
}

fn selected_tag(shown: &str, current: &str, channel: UpdateChannel) -> Result<String> {
    let tag = tag_of(shown);
    let version = channel_version(&tag, channel).context("Invalid release for this update channel")?;
    let current = parse_semver(current).context("Invalid launcher version")?;
    ensure!(selectable(&version, &current, channel), "Choose another release on this channel");
    Ok(tag)
}

pub(super) fn response_text(response: Response, limit: u64, name: &str) -> Result<String> {
    ensure!(allowed_response_url(response.url()), "Unexpected release host");
    let mut bytes = Vec::new();
    response
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| download_error(name, &error))?;
    ensure!(
        bytes.len() as u64 <= limit,
        "Release response exceeds size limit"
    );
    String::from_utf8(bytes).context("Response body is not valid UTF-8")
}

fn fetch<T: DeserializeOwned>(suffix: &str) -> Result<T> {
    // Keep the full release mark in the launcher binary for offline verification.
    std::hint::black_box(RELEASE_MARK);
    let client = http_client(Duration::from_secs(20))?;
    let url = format!("{RELEASE_API}{suffix}");
    let name = "release metadata";
    let sent = retry_interrupted_get(|| client.get(&url).header("Accept", "application/json").send());
    let response = download_response(sent, name)?;
    serde_json::from_str(&response_text(response, 8 * 1024 * 1024, name)?)
        .with_context(|| format!("Parsing {RELEASE_HOST} release metadata"))
}

fn info(
    release: ReleaseMetadata,
    requested: Option<&str>,
    channel: UpdateChannel,
    current: &str,
) -> Result<(SemVer, UpdateInfo)> {
    let tag = release.tag_name.as_str();
    let parsed = channel_version(tag, channel).context("Invalid release for this update channel")?;
    ensure!(
        !release.draft && release.prerelease != parsed.pre.is_empty(),
        "Unexpected release status"
    );
    if let Some(expected) = requested {
        ensure!(
            tag == expected,
            "Requested {expected}, but {} returned {tag}",
            RELEASE_HOST
        );
    }
    let page = RELEASE_PAGE;
    let release_url = format!("{page}/tag/{tag}");
    ensure!(release.html_url == release_url, "Unexpected release page");
    let asset = |name: &str| -> Result<&ReleaseAsset> {
        let mut matches = release
            .assets
            .iter()
            .filter(|a| a.name.eq_ignore_ascii_case(name));
        let file = matches
            .next()
            .with_context(|| format!("{tag} is missing {name}"))?;
        ensure!(
            matches.next().is_none() && file.name == name,
            "Ambiguous release asset {name}"
        );
        ensure!(
            file.browser_download_url == format!("{page}/download/{tag}/{name}"),
            "Unexpected {name} URL for {tag}"
        );
        Ok(file)
    };
    let (zip, sums) = (asset(ASSET_NAME)?, asset(CHECKSUMS_NAME)?);
    ensure!(
        (1..=MAX_RELEASE_ZIP).contains(&zip.size) && (1..=65536).contains(&sums.size),
        "Invalid release asset size"
    );
    let version = tag[TAG.len()..].to_owned();
    let info = UpdateInfo {
        channel,
        prerelease: release.prerelease,
        current_version: current.to_owned(),
        update_available: is_newer(current, &version),
        latest_version: version,
        release_name: release
            .name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| tag.to_owned()),
        release_url,
        notes: release.body.unwrap_or_default(),
        asset_url: Some(zip.browser_download_url.clone()),
        asset_size: Some(zip.size),
        checksums_url: Some(sums.browser_download_url.clone()),
        source: RELEASE_HOST.to_owned(),
    };
    Ok((parsed, info))
}

pub(super) fn exact_release(tag: &str, channel: UpdateChannel, current: &str) -> Result<UpdateInfo> {
    ensure!(channel_version(tag, channel).is_some(), "Invalid release tag");
    let release = fetch(&format!("/tags/{tag}"))?;
    Ok(info(release, Some(tag), channel, current)?.1)
}

pub(super) fn selected_release(shown: &str, channel: UpdateChannel) -> Result<UpdateInfo> {
    let current = installed_version()?;
    let tag = selected_tag(shown, &current, channel)?;
    exact_release(&tag, channel, &current).with_context(|| format!("Could not verify {shown}"))
}

// A malformed record must not hide other valid releases on the same page.
// Decode the raw entries separately so duplicate fields still fail validation.
fn release_list(entries: Vec<Box<RawValue>>) -> Vec<ReleaseMetadata> {
    entries.into_iter().filter_map(|entry| serde_json::from_str(entry.get()).ok()).collect()
}

fn validated(
    releases: Vec<ReleaseMetadata>,
    channel: UpdateChannel,
    current: &str,
) -> std::collections::BTreeMap<SemVer, UpdateInfo> {
    let mut versions = std::collections::BTreeMap::new();
    for release in releases {
        if let Ok((version, info)) = info(release, None, channel, current) {
            versions.entry(version).or_insert(info);
        }
    }
    versions
}

fn latest_beta(releases: Vec<ReleaseMetadata>, current: &str) -> Result<UpdateInfo> {
    validated(releases, UpdateChannel::Beta, current)
        .into_values()
        .next_back()
        .context("No valid release found on the beta channel")
}

pub fn check_for_channel(channel: UpdateChannel) -> Result<UpdateInfo> {
    let current = installed_version()?;
    match channel {
        UpdateChannel::Stable => Ok(info(fetch("/latest")?, None, channel, &current)?.1),
        UpdateChannel::Beta => latest_beta(release_list(fetch("?limit=100")?), &current),
    }
}

fn eligible(releases: Vec<ReleaseMetadata>, current: &str, channel: UpdateChannel) -> Result<Vec<UpdateInfo>> {
    let running = parse_semver(current).context("Invalid launcher version")?;
    Ok(validated(releases, channel, current)
        .into_iter()
        .rev()
        .filter(|(version, _)| selectable(version, &running, channel))
        .map(|(_, info)| info)
        .collect())
}

pub fn previous_releases_for_channel(channel: UpdateChannel) -> Result<Vec<UpdateInfo>> {
    eligible(release_list(fetch("?limit=100")?), &installed_version()?, channel)
}

// The checksum authenticates the ZIP against the release metadata. Check the
// actual payload as well to catch mislabelled or mixed release artifacts.
pub(super) fn build_stamp(exe: &[u8]) -> Result<&[u8]> {
    ensure!(exe.starts_with(b"MZ"), "Not a VODKA executable");
    let mut stamp = None;
    for (offset, _) in exe.iter().enumerate().filter(|(_, b)| **b == b'V') {
        let Some(id) = exe[offset..]
            .strip_prefix(b"VODKA-BUILD-ID:")
            .and_then(|tail| tail.get(..28))
        else {
            continue;
        };
        if id[..12].iter().all(u8::is_ascii_hexdigit)
            && id[12] == b'-'
            && id[13..27].iter().all(u8::is_ascii_digit)
            && id[27] == b';'
        {
            ensure!(
                stamp.is_none_or(|prev| prev == id),
                "Conflicting VODKA build IDs"
            );
            stamp = Some(id);
        }
    }
    stamp.context("Missing VODKA build ID")
}

// A suffix alone does not prove this is a self-update artifact. The runner
// also carries a build ID, so require the launcher's config filename as well.
pub(super) fn launcher_backup(bytes: &[u8]) -> bool {
    const CONFIG: &[u8] = b"launcher-config.json";
    build_stamp(bytes).is_ok() && bytes.windows(CONFIG.len()).any(|word| word == CONFIG)
}

pub(super) fn verify_pair(tag: &str, core: &[u8], launcher: &[u8]) -> Result<()> {
    let version = release_tag(&tag_of(tag)).context("Invalid release tag")?;
    ensure!(
        build_stamp(core)? == build_stamp(launcher)?,
        "Launcher and runner builds do not match"
    );
    // Tauri writes both file and product versions in VS_FIXEDFILEINFO.
    // Include its resource key and padding to avoid matching a stray DWORD.
    let ms =
        u32::from(u16::try_from(version.major)?) << 16 | u32::from(u16::try_from(version.minor)?);
    let ls = u32::from(u16::try_from(version.patch)?) << 16;
    let fixed: Vec<u8> = [0xfeef04bd, 0x10000, ms, ls, ms, ls]
        .into_iter()
        .flat_map(u32::to_le_bytes)
        .collect();
    let key = b"V\0S\0_\0V\0E\0R\0S\0I\0O\0N\0_\0I\0N\0F\0O\0\0\0\0\0";
    ensure!(
        launcher.iter().enumerate().any(|(i, byte)| *byte == 0xbd
            && launcher[..i].ends_with(key)
            && launcher[i..].starts_with(&fixed)),
        "Downloaded launcher does not report version {tag}"
    );
    Ok(())
}

/// A package published under another version's tag would install, and then be
/// offered again at every start.
pub(super) fn verify_release(version: &str, launcher: &[u8]) -> Result<()> {
    let mark = format!("VODKA-CONTINUED-RELEASE:{version};");
    ensure!(
        launcher.windows(mark.len()).any(|bytes| bytes == mark.as_bytes()),
        "The download is not Vodka Continued v{version}"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use UpdateChannel::{Beta, Stable};

    fn fixture(tag: &str) -> ReleaseMetadata {
        ReleaseMetadata {
            tag_name: tag.into(),
            name: None,
            body: None,
            html_url: format!("{}/tag/{tag}", RELEASE_PAGE),
            draft: false,
            prerelease: tag.strip_prefix(TAG).is_some_and(|v| v.contains('-')),
            assets: [ASSET_NAME, CHECKSUMS_NAME]
                .map(|name| ReleaseAsset {
                    name: name.into(),
                    size: 42,
                    browser_download_url: format!("{}/download/{tag}/{name}", RELEASE_PAGE),
                })
                .into(),
        }
    }

    #[test]
    fn release_tags_require_canonical_semver_under_this_name() {
        for tag in [
            "", "latest", "1.0.0", "v1.0.0", "v0.9.2-vram.1.2.3", "native-renderer-test-1.2.3",
            "Vodka-continued-1.0.0", "vodka-continued-v1.2.3", "vodka-continued-0.9.9",
            "vodka-continued-1.0.0-rc.1", "vodka-continued-1.0", "vodka-continued-01.2.3",
            "vodka-continued-1.02.3", "vodka-continued-1.2.03", "vodka-continued-1.2.3.4",
            "vodka-continued-1.2.3 ", "vodka-continued-1.2.3/../", "vodka-continued-1.2.3+local",
            "vodka-continued-1.2.3-beta.01", "vodka-continued-1.2.3-beta..1",
            "vodka-continued-1.2.3-beta.", "vodka-continued-1.2.3-.beta", "vodka-continued-1.2.3-",
            "vodka-continued-1.2.3-beta.2+local", "vodka-continued-1.2.3-beta.2/../x",
            "vodka-continued-1.2.3-beta%2f", "vodka-continued-1.2.3-beta_1",
            "vodka-continued-1.2.3-béta", "vodka-continued-1.2.3-beta.2\n",
        ] {
            assert!(release_tag(tag).is_none(), "{tag}");
        }
        assert!(stable("vodka-continued-1.0.0").is_some());
        for number in ["1.2.3-beta.0", "1.2.3-0A.9", "1.2.3-rc-x.Y", "1.2.3-0.999999999999999999999"] {
            let tag = tag_of(number);
            assert!(release_tag(&tag).is_some(), "{tag}");
            assert!(stable(&tag).is_none(), "{tag}");
        }
    }

    #[test]
    fn explicit_selection_rechecks_channel_and_excludes_the_running_build() {
        let current = "1.1.4-beta.3";
        for channel in [Beta, Stable] {
            for text in [
                "v1.0.0/../x", "vv1.0.0", "v 1.0.0", "", "latest", "vodka-continued-1.1.3",
                "1.1.4-beta.03", "1.1.4-beta.3", "v1.1.4-beta.3", "0.9.0", "1.1.3+build",
            ] {
                assert!(selected_tag(text, current, channel).is_err(), "{text}");
            }
            for text in ["1.1.3", "v1.1.3"] {
                assert_eq!(selected_tag(text, current, channel).unwrap(), "vodka-continued-1.1.3");
            }
        }
        for shown in ["1.1.4-beta.2", "1.1.4-beta.10", "1.1.4", "1.2.0"] {
            assert!(selected_tag(shown, current, Stable).is_err());
            assert_eq!(selected_tag(shown, current, Beta).unwrap(), tag_of(shown));
        }
        assert!(selected_tag("1.1.4", "1.1.4", Stable).is_err());
        assert!(selected_tag("1.9.0", "1.10.0", Stable).is_ok());
    }

    #[test]
    fn stable_never_auto_downgrades_or_accepts_a_prerelease() {
        let found = |tag: &str| info(fixture(tag), None, Stable, CURRENT_VERSION).map(|(_, i)| i.update_available);
        let finished = CURRENT_VERSION.split('-').next().unwrap();
        assert_eq!(found(&format!("{TAG}{finished}")).unwrap(), CURRENT_VERSION.contains('-'));
        assert!(!found("vodka-continued-1.0.0").unwrap());
        assert!(found("vodka-continued-999.0.0-beta.1").is_err());
        assert!(found("vodka-continued-999.0.0").unwrap());
        assert!(found("v9.9.9").is_err());
        assert!(found("v0.9.2-vram.1.2.3").is_err());
        for flag in [true, false] {
            let mut release = fixture("vodka-continued-1.2.3");
            release.draft = flag;
            release.prerelease = !flag;
            assert!(info(release, None, Stable, CURRENT_VERSION).is_err());
        }
    }

    #[test]
    fn beta_check_uses_highest_valid_semver_including_final_releases() {
        let releases = || {
            let mut draft = fixture("vodka-continued-2.0.0");
            draft.draft = true;
            let mut incomplete = fixture("vodka-continued-1.9.1");
            drop(incomplete.assets.pop());
            let mut mislabeled = fixture("vodka-continued-1.9.0-beta.1");
            mislabeled.prerelease = false;
            vec![
                draft, incomplete, mislabeled, fixture("native-renderer-test-9.0.0"),
                fixture("vodka-continued-1.1.4-beta.2"), fixture("vodka-continued-1.1.4-beta.10"),
                fixture("vodka-continued-1.1.3"),
            ]
        };
        let latest = latest_beta(releases(), CURRENT_VERSION).unwrap();
        assert_eq!(latest.latest_version, "1.1.4-beta.10");
        assert_eq!(latest.update_available, is_newer(CURRENT_VERSION, "1.1.4-beta.10"));
        let serialized = serde_json::to_value(&latest).unwrap();
        assert_eq!(serialized["channel"], "beta");
        assert_eq!(serialized["prerelease"], true);
        assert_eq!(serialized["latestVersion"], latest.latest_version);
        let mut final_release = releases();
        final_release.push(fixture("vodka-continued-1.1.4"));
        let latest = latest_beta(final_release, CURRENT_VERSION).unwrap();
        assert_eq!(latest.latest_version, "1.1.4");
        assert!(!latest.prerelease);
        assert_eq!(latest.channel, Beta);
        assert!(latest_beta(vec![fixture("v0.9.2-vram.1.2.3")], CURRENT_VERSION).is_err());
        assert!(!latest_beta(vec![fixture("vodka-continued-1.0.0")], CURRENT_VERSION).unwrap().update_available);
    }

    #[test]
    fn both_channels_compare_the_installed_runner_instead_of_the_shell() {
        let release = || fixture("vodka-continued-1.1.4");
        for (installed, expected) in [("1.1.3", true), ("1.1.4-beta.3", true), ("1.1.4", false), ("1.1.5", false)] {
            let stable = info(release(), None, Stable, installed).unwrap().1;
            let beta = latest_beta(vec![release()], installed).unwrap();
            for candidate in [stable, beta] {
                assert_eq!(candidate.current_version, installed);
                assert_eq!(candidate.update_available, expected);
            }
        }
        let list = eligible(vec![release()], "1.1.5", Stable).unwrap();
        assert_eq!(list[0].current_version, "1.1.5");
        assert!(!list[0].update_available);
    }

    #[test]
    fn confirmation_pins_the_displayed_channel_and_version_before_download() {
        let approval: UpdateApproval = serde_json::from_str(
            r#"{"channel":"beta","version":"1.1.4"}"#,
        ).unwrap();
        let found = |version: &str, channel| info(fixture(&tag_of(version)), None, channel, CURRENT_VERSION).unwrap().1;
        approval.verify(&found("1.1.4", Beta)).unwrap();
        assert!(approval.verify(&found("1.1.5-beta.1", Beta)).is_err());
        assert!(approval.verify(&found("1.1.4", Stable)).is_err());
    }

    #[test]
    fn release_list_skips_invalid_and_ambiguous_records() {
        let records = serde_json::from_str(r#"[
            null,
            {"tag_name":"vodka-continued-1.2.0"},
            {"tag_name":"vodka-continued-1.1.9","draft":true,"draft":false,"prerelease":false},
            {"tag_name":"vodka-continued-1.1.4-beta.2","draft":false,"prerelease":true}
        ]"#).unwrap();
        let releases = release_list(records);
        assert_eq!(releases.len(), 1);
        assert_eq!(releases[0].tag_name, "vodka-continued-1.1.4-beta.2");
    }

    #[test]
    fn beta_picker_offers_newer_and_older_versions_without_duplicates() {
        let releases = || [
            "1.1.4-beta.2", "1.1.4-beta.10", "1.1.4-beta.3", "1.1.3",
            "1.1.4-beta.a", "1.1.4-beta", "1.1.4", "1.1.4-beta.10", "1.1.3",
        ].map(|v| fixture(&tag_of(v))).into();
        let versions = |channel| eligible(releases(), "1.1.4-beta.3", channel).unwrap()
            .into_iter().map(|i| i.latest_version).collect::<Vec<_>>();
        assert_eq!(versions(Stable), ["1.1.3"]);
        assert_eq!(versions(Beta), [
            "1.1.4", "1.1.4-beta.a", "1.1.4-beta.10", "1.1.4-beta.2", "1.1.4-beta", "1.1.3",
        ]);
    }

    #[test]
    fn a_package_under_another_versions_tag_is_refused() {
        // The mark is in the program itself, not only in this test.
        let own = fs::read(std::env::current_exe().unwrap()).unwrap();
        verify_release(CURRENT_VERSION, &own).unwrap();
        assert!(RELEASE_MARK.contains(CURRENT_VERSION));
        let launcher = b"MZ..VODKA-CONTINUED-RELEASE:1.2.1;..";
        verify_release("1.2.1", launcher).unwrap();
        let beta = b"MZ..VODKA-CONTINUED-RELEASE:1.2.1-beta.10;..";
        verify_release("1.2.1-beta.10", beta).unwrap();
        for other in ["1.2.1", "1.2.1-beta.1", "1.2.1-beta.2"] {
            assert!(verify_release(other, beta).is_err());
        }
        assert!(verify_release("1.2.1-beta.10", launcher).is_err());
        for other in ["1.2.2", "1.2.10", "1.2", "11.2.1", "2.1"] {
            assert!(verify_release(other, launcher).is_err(), "{other}");
        }
    }

    #[test]
    fn history_excludes_incomplete_drafts_and_duplicates_and_sorts_numerically() {
        let mut input: Vec<_> = [
            "vodka-continued-1.0.0", "vodka-continued-1.9.0", "vodka-continued-1.10.0", "vodka-continued-1.0.0",
            "v0.9.2-vram.1.2.3", "v0.9.2", "v0.4.15", "vodka-continued-0.5.0", "vodka-continued-2.0.0",
        ]
        .map(|tag| fixture(tag))
        .into();
        let names = |list| eligible(list, "2.0.0", Stable).unwrap().into_iter().map(|i| i.latest_version).collect::<Vec<_>>();
        assert_eq!(names(std::mem::take(&mut input)), ["1.10.0", "1.9.0", "1.0.0"]);
        let broken: [fn(&mut ReleaseMetadata); 4] = [
            |r| r.draft = true,
            |r| r.prerelease = true,
            |r| drop(r.assets.pop()),
            |r| drop(r.assets.remove(0)),
        ];
        for spoil in broken {
            let mut release = fixture("vodka-continued-1.0.0");
            spoil(&mut release);
            assert!(names(vec![release]).is_empty());
        }
    }

    #[test]
    fn exact_metadata_must_match_the_tag_flags_page_urls_names_and_sizes() {
        let broken: [fn(&mut ReleaseMetadata); 11] = [
            |r| r.draft = true,
            |r| r.prerelease = !r.prerelease,
            |r| r.html_url.push_str("?other"),
            |r| r.assets[0].browser_download_url.push_str("?other"),
            |r| r.assets[1].browser_download_url = "https://example.org/SHA256SUMS.txt".into(),
            |r| r.assets[0].name = ASSET_NAME.to_uppercase(),
            |r| r.assets.push(fixture(&r.tag_name).assets.remove(0)),
            |r| r.assets[0].size = 0,
            |r| r.assets[0].size = MAX_RELEASE_ZIP + 1,
            |r| r.assets[1].size = 0,
            |r| r.assets[1].size = 65537,
        ];
        for (tag, channel) in [
            ("vodka-continued-1.2.0", Stable),
            ("vodka-continued-1.2.0", Beta),
            ("vodka-continued-1.2.0-beta.2", Beta),
        ] {
            assert!(info(fixture(tag), Some(tag), channel, CURRENT_VERSION).is_ok());
            assert!(info(fixture(tag), Some("vodka-continued-1.2.0-beta.1"), channel, CURRENT_VERSION).is_err());
            for spoil in broken {
                let mut release = fixture(tag);
                spoil(&mut release);
                assert!(info(release, Some(tag), channel, CURRENT_VERSION).is_err());
            }
        }
    }

    #[test]
    fn launcher_must_match_tag_and_core_stamp() {
        let core = b"MZ...VODKA-BUILD-ID:123456789abc-20261212000000;";
        let mut exe = core.to_vec();
        for c in "VS_VERSION_INFO\0\0".encode_utf16() {
            exe.extend(c.to_le_bytes());
        }
        for word in [0xfeef04bdu32, 0x10000, 1 << 16 | 2, 3 << 16, 1 << 16 | 2, 3 << 16] {
            exe.extend(word.to_le_bytes());
        }
        verify_pair("v1.2.3", core, &exe).unwrap();
        verify_pair("1.2.3-beta.2", core, &exe).unwrap();
        assert!(verify_pair("1.2.4-beta.2", core, &exe).is_err());
        assert!(verify_pair("1.2.3-beta.02", core, &exe).is_err());
        // Another version in the launcher's own resource.
        let at = exe.len() - 4;
        exe[at] ^= 1;
        assert!(verify_pair("v1.2.3", core, &exe).is_err());
        exe[at] ^= 1;
        exe[20] = b'f';
        assert!(verify_pair("1.2.3-beta.2", core, &exe).is_err());
        assert!(verify_pair("v1.2.3", core, &exe).is_err());
        assert!(build_stamp(b"MZ...VODKA-BUILD-ID:dev;").is_err());
    }

    #[test]
    fn missing_or_null_title_and_notes_use_the_release_tag() {
        for nullable in [false, true] {
            let mut json = serde_json::json!({
                "tag_name":"vodka-continued-1.2.0", "draft":false, "prerelease":false,
                "html_url":"https://git.gtahub.st/ClemEsBot1/vodka-continued/releases/tag/vodka-continued-1.2.0"
            });
            if nullable {
                json["name"] = serde_json::Value::Null;
                json["body"] = serde_json::Value::Null;
            }
            let mut release: ReleaseMetadata = serde_json::from_value(json).unwrap();
            release.assets = fixture("vodka-continued-1.2.0").assets;
            let (_, result) = info(release, None, Stable, CURRENT_VERSION).unwrap();
            assert_eq!(result.release_name, "vodka-continued-1.2.0");
            assert_eq!(result.notes, "");
        }
    }

    #[test]
    #[ignore = "Live read-only request to GTA Hub"]
    fn gtahub_history_and_exact_tags_are_usable() {
        let history = previous_releases_for_channel(Stable).unwrap();
        // Empty until a second release with an updater is out.
        let Some(first) = history.first() else { return };
        let tag = tag_of(&format!("v{}", first.latest_version));
        let exact = exact_release(&tag, Stable, &first.current_version).unwrap();
        assert_eq!(first.asset_url, exact.asset_url);
        assert_eq!(first.checksums_url, exact.checksums_url);
        assert_eq!(first.asset_size, exact.asset_size);
    }
}
