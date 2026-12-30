// VODKA Continued, 2026-12-29. Use the release installer's rollback for Native-only repair.
// VODKA Continued, 2026-12-28. Share the Native program check between both desktop launch paths.
// VODKA Continued, 2026-12-28. Adapt Sinkleberg's launcher and tool fixes from #442 (10467411).
use std::{
    cmp::Ordering,
    collections::BTreeSet,
    fs::{self, File},
    io::{Read, Seek, SeekFrom, Write},
    path::{Component, Path, PathBuf},
    time::{Duration, Instant},
};

use anyhow::{Context, Result, anyhow, bail, ensure};
use reqwest::{
    Url,
    blocking::{Client, Response},
    redirect::Policy,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};
use tempfile::NamedTempFile;
use zip::ZipArchive;

use crate::config::Config;
use crate::transfer::download_error;

mod history;
mod install;
pub use history::{check_for_channel, previous_releases_for_channel};

/// Read the release stamp without executing the configured runtime.
pub(crate) fn installed_build_id(path: &Path) -> Option<String> {
    let file = File::open(path).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() > MAX_RELEASE_MEMBER {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(MAX_RELEASE_MEMBER + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 != meta.len() {
        return None;
    }
    let stamp = history::build_stamp(&bytes).ok()?;
    Some(std::str::from_utf8(stamp).ok()?.trim_end_matches(';').to_owned())
}

const RELEASE_HOST: &str = "git.gtahub.st";
const REFUSED_REDIRECT: &str = "Refusing unexpected or excessive release redirect";
// This fork's own releases. The original's would replace its fixes.
const RELEASE_API: &str = "https://git.gtahub.st/api/v1/repos/ClemEsBot1/vodka-continued/releases";
const RELEASE_PAGE: &str = "https://git.gtahub.st/ClemEsBot1/vodka-continued/releases";
/// Where attachments are served. Those uploaded before the repository was
/// renamed keep the path with its old name.
const MIRROR_FILES: [&str; 2] = [
    "https://lucia.st/git/ClemEsBot1/vodka-continued/",
    "https://lucia.st/git/ClemEsBot1/vodka/",
];
pub const ASSET_NAME: &str = "vodka-continued-win64.zip";
pub const CHECKSUMS_NAME: &str = "SHA256SUMS.txt";
// The imported GUI baseline is independent from the Chinese launcher package.
// Release checks always read the installed Continued line, including after switching.
pub const CURRENT_VERSION: &str = "1.1.4";

fn installed_version() -> Result<String> {
    let snapshot = crate::gbt_bridge::call("state", "", Path::new(""), "")?;
    Ok(crate::gbt_bridge::version(&snapshot))
}

// Only a selected, installed Continued runner can be an update target. Even
// when the Chinese shell was renamed, never journal it as upstream payload.
fn upstream_launcher(core: &Path, shell: &Path, snapshot: &serde_json::Value) -> Result<PathBuf> {
    let row = snapshot["tracks"].as_array()
        .and_then(|rows| rows.iter().find(|r| r["id"] == "vodka-continued" && r["installed"] == true))
        .context("请先在线路页安装 Vodka Continued")?;
    let root = Path::new(row["root"].as_str().context("缺少线路目录")?);
    ensure!(snapshot["track"] == "vodka-continued" && root.is_absolute() && core.is_absolute()
        && core.is_file() && core.file_name().is_some_and(|n| n.eq_ignore_ascii_case("vodka-continued.exe"))
        && core.canonicalize()? == root.join("vodka-continued.exe").canonicalize()?
        && core.parent().context("缺少线路目录")?.canonicalize()? == root.canonicalize()?,
        "当前线路已变更，请重新打开启动器");
    let upstream = root.canonicalize()?.join("vodka-continued-launcher.exe");
    ensure!(shell.canonicalize()?.parent() != upstream.parent(), "请将中文启动器放在线路文件夹外，再更新该线路");
    Ok(upstream)
}

const MAX_RELEASE_ZIP: u64 = 256 * 1024 * 1024;
const MAX_RELEASE_MEMBER: u64 = 128 * 1024 * 1024;
const CHANNEL_FILE: &str = "update-channel.json";

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UpdateChannel {
    Stable,
    Beta,
}

impl UpdateChannel {
    fn for_version(version: &str) -> Self {
        if version.contains('-') { Self::Beta } else { Self::Stable }
    }
}

pub fn get_update_channel(base: &Path) -> UpdateChannel {
    let path = base.join(CHANNEL_FILE);
    let default = UpdateChannel::for_version(CURRENT_VERSION);
    if !matches!(install::metadata(&path), Ok(Some(m)) if m.is_file() && m.len() <= 64) {
        return default;
    }
    File::open(path)
        .ok()
        .and_then(|file| serde_json::from_reader(file.take(64)).ok())
        .unwrap_or(default)
}

pub fn set_update_channel(base: &Path, channel: UpdateChannel) -> Result<UpdateChannel> {
    let path = base.join(CHANNEL_FILE);
    ensure!(install::metadata(&path)?.is_none_or(|m| m.is_file()), "Invalid update channel file");
    crate::settings::atomic_write(&path, &serde_json::to_vec(&channel)?)?;
    Ok(channel)
}

/// A check may return a different latest release by the time the user confirms.
/// The dialog pins the displayed choice. Only the server supplies download URLs.
#[derive(Deserialize)]
pub struct UpdateApproval {
    channel: UpdateChannel,
    version: String,
}

impl UpdateApproval {
    fn verify(&self, info: &UpdateInfo) -> Result<()> {
        ensure!(
            self.channel == info.channel && self.version == info.latest_version,
            "The update changed. Check for updates again."
        );
        Ok(())
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub channel: UpdateChannel,
    pub prerelease: bool,
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_name: String,
    pub release_url: String,
    pub notes: String,
    pub asset_url: Option<String>,
    pub asset_size: Option<u64>,
    pub checksums_url: Option<String>,
    /// Release metadata host, independent of the ZIP delivery endpoint.
    pub source: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub stage: String,
    pub message: String,
    pub bytes: u64,
    pub total: Option<u64>,
}

#[derive(Deserialize)]
struct ReleaseMetadata {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    name: Option<String>,
    body: Option<String>,
    #[serde(default)]
    html_url: String,
    #[serde(default)]
    assets: Vec<ReleaseAsset>,
}

#[derive(Deserialize)]
struct ReleaseAsset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    size: u64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct SemVer {
    major: u64,
    minor: u64,
    patch: u64,
    pre: String,
}

impl Ord for SemVer {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.major, self.minor, self.patch)
            .cmp(&(other.major, other.minor, other.patch))
            .then_with(|| match (self.pre.is_empty(), other.pre.is_empty()) {
                (true, true) => Ordering::Equal,
                (true, false) => Ordering::Greater,
                (false, true) => Ordering::Less,
                (false, false) => compare_prerelease(&self.pre, &other.pre),
            })
    }
}

/// Orders two non-empty pre-release strings by SemVer 2.0.0 rule 11.4:
/// dot-separated identifiers are compared left to right, numeric identifiers
/// compare by value (so `beta.2 < beta.10`), numeric identifiers sort below
/// alphanumeric ones, alphanumeric identifiers compare in ASCII order, and
/// when one list is a prefix of the other the shorter list sorts first
/// (`alpha < alpha.1`).
fn compare_prerelease(a: &str, b: &str) -> Ordering {
    let mut left = a.split('.');
    let mut right = b.split('.');
    loop {
        match (left.next(), right.next()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(x), Some(y)) => {
                let ord = compare_identifier(x, y);
                if ord != Ordering::Equal {
                    return ord;
                }
            }
        }
    }
}

fn compare_identifier(a: &str, b: &str) -> Ordering {
    let numeric = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
    match (numeric(a), numeric(b)) {
        (true, true) => {
            // Compare by value without parsing, so arbitrarily long numbers
            // cannot overflow. Leading zeros are not valid SemVer, but if a
            // tag has them they are ignored for the value and only break ties,
            // which keeps `Ord` consistent with the derived `Eq`.
            let x = a.trim_start_matches('0');
            let y = b.trim_start_matches('0');
            x.len()
                .cmp(&y.len())
                .then_with(|| x.cmp(y))
                .then_with(|| a.cmp(b))
        }
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        (false, false) => a.cmp(b),
    }
}

impl PartialOrd for SemVer {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn parse_semver(raw: &str) -> Option<SemVer> {
    let trimmed = raw.trim();
    let stripped = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    // Build metadata (`+...`) carries no precedence in SemVer, so drop it.
    let stripped = stripped.split_once('+').map_or(stripped, |(v, _)| v);
    let (core, pre) = match stripped.split_once('-') {
        Some((c, p)) => (c, p.to_owned()),
        None => (stripped, String::new()),
    };
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some(SemVer {
        major,
        minor,
        patch,
        pre,
    })
}

pub fn is_newer(current: &str, latest: &str) -> bool {
    compare_versions(current, latest) == Some(Ordering::Less)
}

pub(crate) fn compare_versions(current: &str, latest: &str) -> Option<Ordering> {
    Some(parse_semver(current)?.cmp(&parse_semver(latest)?))
}

fn parse_checksum(contents: &str, filename: &str) -> Option<String> {
    for line in contents.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let hash = parts.next()?;
        let name = parts.next().unwrap_or("").trim_start_matches('*');
        if hash.len() == 64
            && hash.bytes().all(|b| b.is_ascii_hexdigit())
            && (name.eq_ignore_ascii_case(filename)
                || Path::new(name)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.eq_ignore_ascii_case(filename)))
        {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

fn allowed_update_url(url: &str) -> bool {
    Url::parse(url).is_ok_and(|url| is_release_host(&url))
}

fn is_release_host(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.host_str() == Some(RELEASE_HOST)
}

// Forgejo redirects each asset to a numbered attachment on lucia.st (#2490).
// This host may serve the requested file, but cannot supply release metadata.
fn mirror_attachment(url: &Url) -> Option<(&str, &str)> {
    let path = MIRROR_FILES
        .iter()
        .find_map(|files| url.as_str().strip_prefix(files))?;
    let (tag, rest) = path.split_once('/')?;
    let (id, name) = rest.split_once('/')?;
    history::release_tag(tag)?;
    (!id.is_empty()
        && id.bytes().all(|b| b.is_ascii_digit())
        && matches!(name, CHECKSUMS_NAME | ASSET_NAME))
    .then_some((tag, name))
}

fn allowed_response_url(url: &Url) -> bool {
    is_release_host(url) || mirror_attachment(url).is_some()
}

fn allowed_redirect(previous: &[Url], next: &Url) -> bool {
    // GTA Hub serves metadata directly. Only the requested attachment may redirect.
    let ([original], Some((tag, name))) = (previous, mirror_attachment(next)) else {
        return false;
    };
    original.as_str() == format!("{}/download/{tag}/{name}", RELEASE_PAGE)
}

fn http_client(timeout: Duration) -> Result<Client> {
    crate::gbt_network::blocking(RELEASE_API)?
        .https_only(true)
        .referer(false)
        .redirect(Policy::custom(|attempt| {
            if allowed_redirect(attempt.previous(), attempt.url()) {
                attempt.follow()
            } else {
                attempt.error(REFUSED_REDIRECT)
            }
        }))
        .connect_timeout(Duration::from_secs(15))
        .timeout(timeout)
        .user_agent(format!("VODKA-Launcher/{CURRENT_VERSION}"))
        .build()
        .context("Creating HTTP client for updater")
}

/// The old launcher can still be running when the new one starts. Retry
/// cleanup on the next launch, without treating arbitrary .old files as ours.
pub fn cleanup_old_launcher() {
    if let Ok(exe) = std::env::current_exe() {
        cleanup_backup(&append_suffix(&exe, ".old"));
    }
}

fn cleanup_backup(path: &Path) {
    if let Ok(meta) = fs::symlink_metadata(path)
        && meta.is_file()
        && meta.len() <= MAX_RELEASE_MEMBER
        && let Ok(bytes) = fs::read(path)
        && history::launcher_backup(&bytes)
    {
        let _ = fs::remove_file(path);
    }
}

fn append_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut os = path.as_os_str().to_os_string();
    os.push(suffix);
    PathBuf::from(os)
}

fn emit_progress(app: &AppHandle, stage: &str, message: impl Into<String>, bytes: u64, total: Option<u64>) {
    let _ = app.emit(
        "update-progress",
        UpdateProgress {
            stage: stage.to_owned(),
            message: message.into(),
            bytes,
            total,
        },
    );
}

// Only for idempotent GETs before a response body or file transaction exists.
fn retry_interrupted_get<T, E: std::error::Error + 'static>(
    send: impl FnMut() -> Result<T, E>,
) -> Result<T, E> {
    retry_interrupted_get_with(send, std::thread::sleep)
}

fn interrupted_connection(mut cause: &(dyn std::error::Error + 'static)) -> bool {
    use std::io::ErrorKind::{BrokenPipe, ConnectionAborted, ConnectionReset, UnexpectedEof};
    loop {
        if let Some(io) = cause.downcast_ref::<std::io::Error>() {
            if matches!(io.kind(), BrokenPipe | ConnectionAborted | ConnectionReset | UnexpectedEof) {
                return true;
            }
            // hyper-rustls may wrap the TLS handshake EOF in io::Error::other.
            // io::Error::source() skips the inner error itself.
            if let Some(inner) = io.get_ref() {
                cause = inner;
                continue;
            }
        }
        let Some(next) = cause.source() else { return false };
        cause = next;
    }
}

fn retry_interrupted_get_with<T, E: std::error::Error + 'static>(
    mut send: impl FnMut() -> Result<T, E>,
    mut wait: impl FnMut(Duration),
) -> Result<T, E> {
    for delay in [250, 1000] {
        match send() {
            Err(error) if interrupted_connection(&error) => wait(Duration::from_millis(delay)),
            result => return result,
        }
    }
    send()
}

fn download_response(
    sent: std::result::Result<Response, reqwest::Error>,
    name: &str,
) -> Result<Response> {
    let response = sent
        .and_then(Response::error_for_status)
        .map_err(|error| {
            if error.is_redirect() {
                anyhow!("{REFUSED_REDIRECT}")
            } else {
                download_error(name, &error)
            }
        })?;
    // error_for_status accepts redirects without a usable Location header.
    let status = response.status();
    ensure!(
        status.is_success(),
        "Could not download {name}. HTTP error {}.",
        status.as_u16()
    );
    Ok(response)
}

fn download_verified_zip(
    app: &AppHandle,
    client: &Client,
    info: &UpdateInfo,
    dir: &Path,
) -> Result<NamedTempFile> {
    download_verified(client, info, dir, &|stage, message, bytes, total| emit_progress(app, stage, message, bytes, total))
}

fn download_verified(
    client: &Client,
    info: &UpdateInfo,
    dir: &Path,
    tell: &dyn Fn(&str, String, u64, Option<u64>),
) -> Result<NamedTempFile> {
    let asset_url = info
        .asset_url
        .as_deref()
        .context("Release is missing vodka-continued-win64.zip")?;
    ensure!(
        allowed_update_url(asset_url),
        "Refusing download from an unknown host"
    );

    let checksums_url = info
        .checksums_url
        .as_deref()
        .context("Release is missing SHA256SUMS.txt — cannot verify update integrity")?;
    ensure!(
        allowed_update_url(checksums_url),
        "Refusing checksums from an unknown host"
    );

    tell(
        "checking",
        format!("Fetching checksums for v{}…", info.latest_version),
        0,
        info.asset_size,
    );
    let sums_resp = download_response(
        retry_interrupted_get(|| client.get(checksums_url).send()),
        CHECKSUMS_NAME,
    )?;
    let sums_text = history::response_text(sums_resp, 64 * 1024, CHECKSUMS_NAME)?;
    let expected_hash = parse_checksum(&sums_text, ASSET_NAME)
        .with_context(|| format!("SHA256SUMS.txt did not contain a SHA-256 entry for {ASSET_NAME}"))?;

    tell(
        "downloading",
        format!("Downloading Vodka Continued v{}…", info.latest_version),
        0,
        info.asset_size,
    );
    let mut response = download_response(
        retry_interrupted_get(|| client.get(asset_url).send()),
        ASSET_NAME,
    )?;
    ensure!(
        allowed_response_url(response.url()),
        "Unexpected download host"
    );
    let total = response.content_length().or(info.asset_size);
    if let Some(len) = total {
        ensure!(len <= MAX_RELEASE_ZIP, "Update archive exceeds size limit");
    }

    let mut temp = NamedTempFile::new_in(dir)
        .or_else(|_| NamedTempFile::new())
        .context("Creating temporary download file")?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    let mut downloaded = 0u64;
    let mut last_emit = Instant::now();
    loop {
        let n = response
            .read(&mut buffer)
            .map_err(|error| download_error(ASSET_NAME, &error))?;
        if n == 0 {
            break;
        }
        downloaded += n as u64;
        ensure!(
            downloaded <= MAX_RELEASE_ZIP,
            "Update archive exceeded size limit"
        );
        hasher.update(&buffer[..n]);
        temp.write_all(&buffer[..n])
            .context("Writing update archive")?;
        if last_emit.elapsed() >= Duration::from_millis(100) {
            tell(
                "downloading",
                format!("Downloading Vodka Continued v{}…", info.latest_version),
                downloaded,
                total,
            );
            last_emit = Instant::now();
        }
    }
    if let Some(expected) = info.asset_size {
        ensure!(downloaded == expected, "Release size differs from the published metadata");
    }
    temp.flush().context("Flushing update archive")?;
    temp.as_file_mut().seek(SeekFrom::Start(0))?;

    tell(
        "verifying",
        "Verifying SHA-256 checksum…".to_owned(),
        downloaded,
        total,
    );
    verify_checksum(hasher, &expected_hash)?;
    Ok(temp)
}

fn verify_checksum(hasher: Sha256, expected_hash: &str) -> Result<()> {
    let actual_hash = format!("{:x}", hasher.finalize());
    ensure!(
        actual_hash.eq_ignore_ascii_case(expected_hash),
        "SHA-256 mismatch for {ASSET_NAME}: expected {expected_hash}, got {actual_hash}"
    );
    Ok(())
}

// Restrict shader-pack extraction to an explicit safe allowlist of current and
// planned plain-text declaration extensions (never a denylist that could miss
// shell-handled formats like .msc/.sct/.msix). shader_inventory also requires
// a nonempty, matching DXIL in the same ZIP.
fn update_shader_name(name: &str) -> bool {
    let Some(ext) = crate::pcsetup::shaders::shader_extension(name) else {
        return false;
    };
    !name.bytes().any(|b| b.is_ascii_uppercase())
        && matches!(
            ext,
            "dxil"
                | "views"
                | "interface"
                | "cbvs"
                | "srvs"
                | "tsrvs"
                | "tuavs"
                | "uavs"
                | "samplers"
                | "roots"
                | "bindings"
                | "meta"
                | "manifest"
                | "json"
                | "toml"
                | "txt"
                | "cfg"
        )
}

/// The native renderer's folder in a release (`scripts/build-release.ps1`): its
/// programs and what has to be said of them.
const NATIVE_FILES: [&str; 9] = [
    "vodka-native.exe", "hustler.exe", "hustler_game.dll", "shadermaker.exe", "packtool.exe",
    "README.md", "NOTICE.md", "CREDITS.md", "THIRD-PARTY-LICENSES.txt",
];

/// Relative path allowed to be extracted from a VODKA release archive.
/// Never touches `data/`, `cache/`, runtime DLL folders, `launcher-config.json`, or game files.
fn allowed_release_entry(raw: &str) -> Option<PathBuf> {
    let normalized = raw.replace('\\', "/");
    let trimmed = normalized.trim_start_matches("./");
    if trimmed.is_empty() || trimmed.ends_with('/') {
        return None;
    }
    let path = Path::new(trimmed);
    let mut clean = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            _ => return None,
        }
    }
    let mut iter = clean.components();
    let first = iter.next()?.as_os_str().to_str()?;
    let second = iter.next();
    match (first, second) {
        (
            "vodka-continued.exe" | "larp.exe" | "vodka-continued-launcher.exe" | "LICENSE" | "README.md"
            | "CHANGELOG.md",
            None,
        ) => Some(clean),
        ("linux", Some(file))
            if iter.next().is_none()
                && matches!(file.as_os_str().to_str()?, "setup.sh" | "run.sh" | "common.sh" | "README.md") =>
        {
            Some(clean)
        }
        ("scripts", Some(file)) if file.as_os_str() == "get-runtimes.ps1" && iter.next().is_none() => Some(clean),
        ("licenses", Some(file)) if iter.next().is_none() && matches!(
            file.as_os_str().to_str()?,
            "Outfit-OFL.txt" | "D3D12MA-LICENSE.txt" | "D3D12MA-NOTICES.txt"
                | "NIS-LICENSE.txt" | "VI-Ultrawide-CREDITS.txt"
        ) => Some(clean),
        ("native", Some(file)) if iter.next().is_none() && NATIVE_FILES.contains(&file.as_os_str().to_str()?) => Some(clean),
        ("shader-replace", Some(file)) => {
            let name = file.as_os_str().to_str()?;
            if name == "nvidia-od" {
                let nested = iter.next()?.as_os_str().to_str()?;
                if Path::new(crate::pcsetup::SHADOW_OD).file_name()? != nested {
                    return None;
                }
            } else if !update_shader_name(name) {
                return None;
            }
            iter.next().is_none().then_some(clean)
        }
        _ => None,
    }
}

// Inspect the incoming release, never the running launcher's list: rollback
// and forward updates legitimately have different shader sets. Do not let
// the extraction allowlist silently discard a new kind of declaration.
fn shader_inventory(file: File) -> Result<BTreeSet<PathBuf>> {
    let mut archive = ZipArchive::new(file)?;
    let mut names = BTreeSet::new();
    for i in 0..archive.len() {
        let member = archive.by_index_raw(i)?;
        let name = member.name()?.replace('\\', "/");
        let name = name.trim_start_matches("./");
        if member.is_dir() || !name.starts_with("shader-replace/") {
            continue;
        }
        let path = allowed_release_entry(name)
            .with_context(|| format!("Unsupported shader file {name}. Extract the complete release manually."))?;
        let rel = path.strip_prefix("shader-replace")?;
        ensure!(member.size() != 0 && name == name.to_ascii_lowercase(), "Invalid shader file {name}");
        names.insert(rel.to_owned());
    }
    ensure!(!names.is_empty(), "Release is missing shader-replace");
    for name in &names {
        let dxil = Path::new(name.file_name().context("Missing shader name")?).with_extension("dxil");
        ensure!(names.contains(&dxil), "Orphaned shader file {}", name.display());
    }
    Ok(names)
}

// As in install::Journal, restoring must not clobber a file that arrived
// during restart. Use a rename on Windows, including on non-NTFS volumes.
fn restore_shader(saved: &Path, dest: &Path) -> Result<()> {
    #[cfg(windows)]
    {
        use windows::{Win32::Storage::FileSystem::MoveFileW, core::HSTRING};
        // SAFETY: both nul-terminated path strings live until the call returns.
        unsafe { MoveFileW(&HSTRING::from(saved.as_os_str()), &HSTRING::from(dest.as_os_str())) }?;
    }
    #[cfg(not(windows))]
    fs::hard_link(saved, dest)?;
    Ok(())
}

// The installation journal has already retired known release files. Move
// remaining pack-shaped files from other versions/forks out of the search
// path, including a no-longer-shipped -Od variant. Keep unknown user files
// recoverable. Failure here or in restart also rolls back the outer journal.
fn restart_with_clean_pack(
    root: &Path,
    incoming: &BTreeSet<PathBuf>,
    restart: impl FnOnce() -> Result<()>,
) -> Result<()> {
    let dir = root.join("shader-replace");
    let mut stale = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let rel = PathBuf::from(entry.file_name());
        let lower = rel.to_string_lossy().to_ascii_lowercase();
        if !incoming.contains(Path::new(&lower))
            && (crate::pcsetup::release_shader_name(&lower)
                || rel.to_str().is_some_and(update_shader_name)
                || lower == ".shader-pack-version")
            && entry.file_type()?.is_file()
        {
            stale.push(rel);
        }
    }
    let od = Path::new(crate::pcsetup::SHADOW_OD);
    if !incoming.contains(od) {
        let parent = dir.join("nvidia-od");
        if parent.try_exists()? {
            let meta = fs::symlink_metadata(&parent)?;
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                ensure!(meta.file_attributes() & 0x400 == 0, "Linked nvidia-od directory");
            }
            ensure!(meta.is_dir(), "Invalid nvidia-od directory");
            if dir.join(od).try_exists()? && fs::symlink_metadata(dir.join(od))?.is_file() {
                stale.push(od.to_owned());
            }
        }
    }
    if stale.is_empty() {
        return restart();
    }
    let backup = tempfile::Builder::new().prefix("vodka-previous-shaders-").tempdir_in(root)?;
    if stale.iter().any(|p| p == od) {
        fs::create_dir(backup.path().join("nvidia-od"))?;
    }
    let mut moved = Vec::new();
    let result = (|| {
        for rel in &stale {
            fs::rename(dir.join(rel), backup.path().join(rel))
                .with_context(|| format!("Moving stale shader {}", rel.display()))?;
            moved.push(rel);
        }
        restart()
    })();
    if let Err(error) = result {
        let mut failed = false;
        for rel in moved.into_iter().rev() {
            let saved = backup.path().join(rel);
            // Never overwrite an intervening file during recovery.
            if restore_shader(&saved, &dir.join(rel)).is_err() {
                failed = true;
            }
        }
        if failed {
            bail!("{error:#}. Previous shaders retained in {}", backup.keep().display());
        }
        return Err(error);
    }
    let _ = backup.keep();
    Ok(())
}

#[cfg(test)]
fn apply_archive(archive_file: File, install_dir: &Path) -> Result<(Option<Vec<u8>>, bool)> {
    let package = install::unpack(archive_file, None)?;
    install::apply(package, install_dir, None, |_| Ok(()))
}

// Claim either shutdown or the file transaction under one lock. A separate
// "busy" flag checked only by CloseRequested would race a finishing download.
// The UI thread never waits while the installer is modifying/restoring files.
#[derive(Default)]
struct CloseGate(std::sync::Mutex<bool>);

impl CloseGate {
    fn busy(&self) -> bool {
        matches!(self.0.try_lock(), Err(std::sync::TryLockError::WouldBlock))
    }

    fn begin_close(&self) -> bool {
        match self.0.try_lock() {
            Ok(mut closing) => {
                *closing = true;
                true
            }
            Err(std::sync::TryLockError::WouldBlock) => false,
            Err(std::sync::TryLockError::Poisoned(_)) => true,
        }
    }

    fn begin_install(&self) -> Result<std::sync::MutexGuard<'_, bool>> {
        let closing = self.0.try_lock().map_err(|_| anyhow!("Another update is in progress"))?;
        ensure!(!*closing, "VODKA is closing");
        Ok(closing)
    }
}

static CLOSE_GATE: CloseGate = CloseGate(std::sync::Mutex::new(false));

pub(crate) fn begin_file_transaction() -> Result<std::sync::MutexGuard<'static, bool>> {
    CLOSE_GATE.begin_install()
}

pub fn busy() -> bool {
    CLOSE_GATE.busy()
}

pub fn begin_close() -> bool {
    CLOSE_GATE.begin_close()
}

// Forward validation and portable relaunch adapted from pLexiiCoGrapher's #1394.
struct UpdateTarget<'a> {
    base: &'a Path,
    current: &'a Path,
    // A Chinese launcher lives outside the upstream installation and must
    // be restarted, never replaced, by an upstream transaction.
    shell: Option<&'a Path>,
    selected: &'a Path,
    rollback: bool,
}

impl UpdateTarget<'_> {
    fn root(&self) -> Result<PathBuf> {
        let dir = if self.rollback {
            install::rollback_root(self.base, self.current, self.selected)?
        } else {
            let exe = if self.selected.as_os_str().is_empty() {
                self.current
            } else {
                ensure!(
                    self.selected.file_name().is_some_and(|name| {
                        name.eq_ignore_ascii_case("vodka-continued.exe") || name.eq_ignore_ascii_case("larp.exe")
                    }),
                    "Select the VODKA executable (vodka-continued.exe)"
                );
                crate::config::validate_path("larpExe", self.selected)?;
                self.selected
            };
            exe.parent()
                .filter(|dir| dir.is_absolute() && dir.is_dir())
                .context("Could not determine VODKA install directory")?
                .to_owned()
        };
        Ok(dir.canonicalize()?)
    }

    fn apply(
        &self,
        original_root: &Path,
        package: install::Package,
        launch: impl FnOnce(&Path) -> Result<()>,
    ) -> Result<()> {
        // Recheck the runner and any saved rollback selection after download.
        // A junction may now resolve to a different, equally valid install.
        ensure!(
            self.root()? == original_root,
            "Could not determine VODKA install directory"
        );
        // A different user's portable launcher can share either directory.
        // Hold both locks through replacement, restart and any rollback.
        let restart = self.shell.unwrap_or(self.current);
        let _installation = crate::instance::lock_install_pair(original_root, restart)?;
        let package = if self.shell.is_some() {
            package.with_bundled_launcher()?
        } else {
            package
        };
        // Keep the callback inside the journal so a failed restart restores
        // both the core and its bundled launcher, even on a first install.
        install::apply(package, original_root, Some(restart), |_| launch(restart))?;
        Ok(())
    }
}

/// Resolve the selected tag again from GTA Hub before installing.
pub fn install_and_restart(
    app: &AppHandle,
    base: &Path,
    core_exe: &Path,
    version: Option<&str>,
    approval: UpdateApproval,
) -> Result<UpdateInfo> {
    let channel = get_update_channel(base);
    let info = match version {
        Some(shown) => history::selected_release(shown, channel)?,
        None => check_for_channel(channel)?,
    };
    if version.is_none() && !info.update_available {
        bail!("Vodka Continued v{} is already up to date", info.current_version);
    }
    approval.verify(&info)?;

    let current_exe = std::env::current_exe().context("Locating current launcher executable")?;
    let snapshot = crate::gbt_bridge::call("state", "", Path::new(""), "")?;
    let upstream = upstream_launcher(core_exe, &current_exe, &snapshot)?;
    let target = UpdateTarget {
        base,
        current: &upstream,
        shell: Some(&current_exe),
        selected: core_exe,
        rollback: version.is_some(),
    };
    let install_dir = target.root()?;

    let client = http_client(Duration::from_secs(300))?;
    let temp = download_verified_zip(app, &client, &info, &install_dir)?;
    let shaders = shader_inventory(temp.reopen()?)?;
    let archive = temp.reopen().context("Reopening downloaded update archive")?;
    let package = install::unpack(archive, Some(&info.latest_version))?;
    history::verify_release(&info.latest_version, package.launcher().context("Release is missing vodka-continued-launcher.exe")?)?;
    drop(temp);

    let transaction = begin_file_transaction()?;
    emit_progress(
        app,
        "installing",
        format!("Installing Vodka Continued v{}…", info.latest_version),
        0,
        None,
    );
    let snapshot = crate::gbt_bridge::call("state", "", Path::new(""), "")?;
    ensure!(
        upstream_launcher(core_exe, &current_exe, &snapshot)? == upstream
            && crate::gbt_bridge::version(&snapshot) == info.current_version,
        "下载期间线路目录或版本发生变化，请重新检查更新。"
    );
    let data = snapshot["save"].as_str().filter(|path| !path.is_empty()).map(Path::new);
    crate::save_import::before_update(base, &info.latest_version, data)
        .context("Backing up saves before installing the update")?;
    target.apply(&install_dir, package, |shell| {
        emit_progress(
            app,
            "restarting",
            format!("Installed v{} - restarting VODKA...", info.latest_version),
            0,
            None,
        );
        restart_with_clean_pack(&install_dir, &shaders, || crate::instance::restart(app, shell))
    })?;
    drop(transaction);
    app.exit(0);
    Ok(info)
}

pub(crate) fn native_binaries_present(folder: &Path) -> bool {
    NATIVE_FILES.into_iter()
        .filter(|name| name.ends_with(".exe") || name.ends_with(".dll"))
        .all(|name| folder.join(name).metadata().is_ok_and(|m| m.is_file() && m.len() > 0))
}

#[cfg(any(windows, test))]
fn can_fetch_native_version(version: &str) -> bool {
    history::release_tag(&history::tag_of(version)).is_some()
}

#[cfg(windows)]
pub(crate) fn can_fetch_native() -> bool {
    can_fetch_native_version(CURRENT_VERSION)
}

// Never infer a repair package from the version of the Chinese shell. An
// installation may have been upgraded, rolled back, or switched to a beta.
#[cfg(any(windows, test))]
fn native_target(root: &Path, shell: &Path, snapshot: &serde_json::Value) -> Result<(PathBuf, String)> {
    let core = root.join("vodka-continued.exe");
    let launcher = upstream_launcher(&core, shell, snapshot)?;
    let version = snapshot["tracks"].as_array()
        .and_then(|rows| rows.iter().find(|r| r["id"] == "vodka-continued"))
        .and_then(|row| row["version"].as_str())
        .context("无法确认当前 Vodka Continued 版本")?;
    let version = version.strip_prefix('v').unwrap_or(version);
    ensure!(can_fetch_native_version(version), "无效的 Vodka Continued 版本");
    Ok((launcher, version.to_owned()))
}

/// Older updaters skipped native/. Repair only this folder, on the same
/// selected installation and exact channel/version we started with.
#[cfg(windows)]
pub(crate) fn fetch_native(root: &Path, tell: &dyn Fn(u64, Option<u64>)) -> Result<()> {
    let shell = std::env::current_exe()?;
    let selected = || {
        let snapshot = crate::gbt_bridge::call("state", "", Path::new(""), "")?;
        native_target(root, &shell, &snapshot)
    };
    let target = selected()?;
    let version = &target.1;
    let info = history::exact_release(
        &history::tag_of(version),
        UpdateChannel::for_version(version),
        version,
    )?;
    let client = http_client(Duration::from_secs(300))?;
    let temp = download_verified(&client, &info, root, &|_, _, bytes, total| tell(bytes, total))?;
    let package = install::unpack_native(temp.reopen().context("Reopening the downloaded release")?)?;
    let _transaction = begin_file_transaction()?;
    ensure!(selected()? == target, "下载期间线路目录或版本发生变化，请重试。");
    // Not 'apply': that one would also retire files outside the native folder.
    install::repair_native(root, &shell, &package.into_native())
}

#[cfg(test)]
mod tests {
    fn transfer_fixture(
        scheme: &str,
        handle: impl FnOnce(&mut std::net::TcpStream) + Send + 'static,
    ) -> (String, std::thread::JoinHandle<()>) {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let url = format!(
            "{scheme}://{}/download?private=fixture",
            listener.local_addr().unwrap()
        );
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            assert_ne!(stream.read(&mut [0; 8192]).unwrap(), 0);
            handle(&mut stream);
            // Let the client receive the response even if part of its request is still unread.
            let _ = stream.shutdown(std::net::Shutdown::Write);
            let _ = std::io::copy(&mut stream, &mut std::io::sink());
        });
        (url, server)
    }

    #[test]
    fn plaintext_block_page_during_tls_is_reported_without_its_url() {
        let (url, server) = transfer_fixture("https", |stream| {
            stream
                .write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 7\r\n\r\nBlocked")
                .unwrap();
        });
        let client = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap();
        let error = client.get(url).send().unwrap_err();
        assert!(error.is_connect());
        assert_eq!(
            format!("{:#}", download_response(Err(error), CHECKSUMS_NAME).unwrap_err()),
            "Could not download SHA256SUMS.txt. Check whether your network filter or antivirus is blocking the secure connection."
        );
        server.join().unwrap();
    }

    #[test]
    fn download_response_reports_status_codes_including_unfollowed_redirects() {
        let client = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap();
        for (name, code) in [
            ("release metadata", 302),
            (CHECKSUMS_NAME, 403),
            (ASSET_NAME, 503),
        ] {
            let (url, server) = transfer_fixture("http", move |stream| {
                write!(
                    stream,
                    "HTTP/1.1 {code} Fixture\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                )
                .unwrap();
            });
            let error = download_response(client.get(url).send(), name).unwrap_err();
            assert_eq!(
                format!("{error:#}"),
                format!("Could not download {name}. HTTP error {code}.")
            );
            server.join().unwrap();
        }
    }

    #[test]
    fn blocking_body_read_timeout_has_a_localizable_reason() {
        let (finished, wait) = std::sync::mpsc::channel();
        let (url, server) = transfer_fixture("http", move |stream| {
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 1\r\n\r\n").unwrap();
            wait.recv_timeout(Duration::from_secs(5)).unwrap();
        });
        let client = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(2))
            .build()
            .unwrap();
        let mut response = download_response(client.get(url).send(), ASSET_NAME).unwrap();
        let error = response.read(&mut [0]).unwrap_err();
        drop(response);
        finished.send(()).unwrap();
        server.join().unwrap();
        assert_eq!(
            format!("{:#}", download_error(ASSET_NAME, &error)),
            format!("Could not download {ASSET_NAME}. Connection timed out.")
        );
    }

    #[test]
    fn channel_defaults_to_the_running_build_without_writing() {
        use UpdateChannel::{Beta, Stable};
        assert_eq!(UpdateChannel::for_version("1.1.3"), Stable);
        assert_eq!(UpdateChannel::for_version("1.1.4-beta.3"), Beta);
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join(CHANNEL_FILE);
        let default = UpdateChannel::for_version(CURRENT_VERSION);
        assert_eq!(get_update_channel(temp.path()), default);
        assert!(!path.exists());
        for corrupt in ["", "{", "null", "\"Beta\"", "\"nightly\"", "\"stable\" false"] {
            fs::write(&path, corrupt).unwrap();
            assert_eq!(get_update_channel(temp.path()), default);
            assert_eq!(fs::read_to_string(&path).unwrap(), corrupt);
        }
        fs::write(&path, format!("\"stable\"{}", " ".repeat(64))).unwrap();
        assert_eq!(get_update_channel(temp.path()), default);
        assert_eq!(set_update_channel(temp.path(), Stable).unwrap(), Stable);
        assert_eq!(get_update_channel(temp.path()), Stable);
        fs::remove_file(&path).unwrap();
        fs::create_dir(&path).unwrap();
        assert_eq!(get_update_channel(temp.path()), default);
        assert!(set_update_channel(temp.path(), Beta).is_err());
        assert!(path.is_dir());
    }

    #[test]
    fn channel_selection_round_trips_and_replaces_only_its_own_file() {
        use UpdateChannel::{Beta, Stable};
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let config = base.join("launcher-config.json");
        fs::write(&config, "untouched").unwrap();
        for (channel, json) in [(Stable, "\"stable\""), (Beta, "\"beta\""), (Stable, "\"stable\"")] {
            assert_eq!(set_update_channel(base, channel).unwrap(), channel);
            assert_eq!(fs::read_to_string(base.join(CHANNEL_FILE)).unwrap(), json);
            assert_eq!(get_update_channel(base), channel);
            assert_eq!(fs::read_to_string(&config).unwrap(), "untouched");
        }
        assert!(set_update_channel(&config, Beta).is_err());
        assert_eq!(fs::read_to_string(config).unwrap(), "untouched");
    }

    #[test]
    fn native_repair_follows_the_selected_installation_not_the_gui_baseline() {
        let dir = tempfile::tempdir().unwrap();
        let shell = dir.path().join("中文启动器.exe");
        fs::write(&shell, b"shell").unwrap();
        let root = dir.path().join("continued");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("vodka-continued.exe"), b"core").unwrap();
        let mut state = serde_json::json!({"track":"vodka-continued","tracks":[
            {"id":"vodka-continued","root":root,"installed":true,"version":"v1.1.3"}
        ]});
        let start = native_target(&root, &shell, &state).unwrap();
        assert_eq!(start.1, "1.1.3");
        state["tracks"][0]["version"] = "v1.1.4-beta.3".into();
        let beta = native_target(&root, &shell, &state).unwrap();
        assert_ne!(beta, start);
        assert_eq!(beta.1, "1.1.4-beta.3");
        state["track"] = "vodka".into();
        assert!(native_target(&root, &shell, &state).is_err());
        state["track"] = "vodka-continued".into();
        state["tracks"][0]["version"] = serde_json::Value::Null;
        assert!(native_target(&root, &shell, &state).is_err());
    }

    #[test]
    fn native_repair_accepts_the_exact_running_release_including_betas() {
        assert!(can_fetch_native_version("1.1.2"));
        assert!(can_fetch_native_version("1.1.2-native.3"));
        assert!(can_fetch_native_version("1.1.2-beta.3"));
        for bad in ["0.9.9", "1.1.2-beta.03", "1.1.2-beta..3", "1.1.2+local", "native-renderer-test-1"] {
            assert!(!can_fetch_native_version(bad), "{bad}");
        }
    }

    #[test]
    fn only_gtahub_can_supply_release_metadata_and_assets() {
        assert!(allowed_update_url(RELEASE_API));
        for origin in [
            "https://git.vodka.build", "https://download.vodka.build",
            "https://github.com", "https://api.github.com", "https://objects.githubusercontent.com",
            "https://git.gtahub.st:8443", "https://user@git.gtahub.st", "http://git.gtahub.st",
        ] {
            assert!(!allowed_update_url(origin));
            assert!(!allowed_redirect(&[url(RELEASE_API)], &url(origin)));
        }
        assert!(!allowed_redirect(&[url(RELEASE_API)], &url(RELEASE_PAGE)));
    }


    #[test]
    fn checksum_get_recovers_from_tls_handshake_eof() {
        use std::net::{Shutdown, TcpListener};
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("https://{}/SHA256SUMS.txt", listener.local_addr().unwrap());
        let client = Client::builder().no_proxy().https_only(true)
            .timeout(Duration::from_secs(5)).build().unwrap();
        let peer = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            // Read the ClientHello before closing so Windows sends FIN, not a reset.
            let mut header = [0; 5];
            socket.read_exact(&mut header).unwrap();
            assert_eq!(header[0], 22);
            let size = u16::from_be_bytes([header[3], header[4]]) as usize;
            socket.read_exact(&mut vec![0; size]).unwrap();
            socket.shutdown(Shutdown::Write).unwrap();
        });
        let mut attempts = 0;
        let result = retry_interrupted_get_with(
            || {
                attempts += 1;
                if attempts == 1 {
                    client.get(&url).send().map(|_| ())
                } else {
                    Ok(())
                }
            },
            |_| {},
        );
        peer.join().unwrap();
        result.context("Downloading SHA256SUMS.txt").unwrap();
        assert_eq!(attempts, 2);
    }

    #[test]
    fn only_broken_connections_retry_with_bounded_backoff() {
        use std::io::{Error, ErrorKind};
        for (kind, expected) in [
            (ErrorKind::ConnectionReset, 3),
            (ErrorKind::ConnectionAborted, 3),
            (ErrorKind::BrokenPipe, 3),
            (ErrorKind::TimedOut, 1),
            (ErrorKind::PermissionDenied, 1),
            (ErrorKind::ConnectionRefused, 1),
            (ErrorKind::UnexpectedEof, 3),
            (ErrorKind::InvalidData, 1),
        ] {
            let mut calls = 0;
            let mut waits = Vec::new();
            let result = retry_interrupted_get_with(
                || {
                    calls += 1;
                    Err::<(), _>(Error::from(kind))
                },
                |delay| waits.push(delay),
            );
            assert_eq!(result.unwrap_err().kind(), kind);
            assert_eq!(calls, expected);
            assert_eq!(waits, [Duration::from_millis(250), Duration::from_secs(1)][..expected - 1]);
        }
    }

    #[test]
    fn interrupted_get_stops_at_success_or_non_retryable_error() {
        use std::io::{Error, ErrorKind};
        for second in [Ok(42), Err(ErrorKind::InvalidData)] {
            let mut attempts = [Err(ErrorKind::ConnectionReset), second].into_iter();
            let result = retry_interrupted_get_with(
                || attempts.next().unwrap().map_err(Error::from),
                |_| {},
            );
            assert_eq!(result.map_err(|e| e.kind()), second);
            assert_eq!(attempts.len(), 0);
        }
        // HTTP errors arrive as responses. Status and body handling stay outside the retry.
        for status in [200, 403, 503] {
            let response = retry_interrupted_get_with(
                || Ok::<_, Error>(status),
                |_| panic!("unexpected backoff"),
            );
            assert_eq!(response.unwrap(), status);
        }
    }

    #[test]
    fn tls_eof_inside_io_other_recovers_on_last_attempt() {
        use std::io::{Error, ErrorKind};
        let mut attempts = 0;
        let result = retry_interrupted_get_with(
            || {
                attempts += 1;
                if attempts < 3 {
                    Err(Error::other(Error::new(ErrorKind::UnexpectedEof, "tls handshake eof")))
                } else {
                    Ok(42)
                }
            },
            |_| {},
        );
        assert_eq!(result.unwrap(), 42);
        assert_eq!(attempts, 3);
    }

    #[test]
    fn retry_finds_a_broken_connection_below_wrapping_errors() {
        // reqwest reports a reset as its own error with the io::Error further down the
        // source chain (reqwest -> hyper -> io), so only walking the chain finds it.
        #[derive(Debug)]
        struct Wrapped(Box<dyn std::error::Error + 'static>);
        impl std::fmt::Display for Wrapped {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("error sending request")
            }
        }
        impl std::error::Error for Wrapped {
            fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
                Some(self.0.as_ref())
            }
        }
        use std::io::{Error, ErrorKind};
        let nested = |kind| Wrapped(Box::new(Wrapped(Box::new(Error::from(kind)))));
        for (kind, expected) in [(ErrorKind::ConnectionReset, 3), (ErrorKind::UnexpectedEof, 3), (ErrorKind::TimedOut, 1)] {
            let mut calls = 0;
            let result = retry_interrupted_get_with(|| {
                calls += 1;
                Err::<(), _>(nested(kind))
            }, |_| {});
            assert!(result.is_err());
            assert_eq!(calls, expected, "{kind:?}");
        }
    }

    #[test]
    fn cleanup_leaves_unrelated_backups_and_runners_untouched() {
        let folder = tempfile::tempdir().unwrap();
        let old = folder.path().join("vodka-continued-launcher.exe.old");
        let runner = b"MZ...VODKA-BUILD-ID:123456789abc-20261212000000;";
        for data in [b"manual backup".as_slice(), runner.as_slice()] {
            fs::write(&old, data).unwrap();
            cleanup_backup(&old);
            assert_eq!(fs::read(&old).unwrap(), data);
        }
        fs::write(&old, [runner.as_slice(), b"launcher-config.json"].concat()).unwrap();
        cleanup_backup(&old);
        assert!(!old.exists());
    }

    #[test]
    fn closing_during_a_download_prevents_late_installation() {
        let gate = CloseGate::default();
        assert!(gate.begin_close());
        assert!(gate.begin_install().is_err());
    }

    #[test]
    fn non_latching_busy_check_leaves_updates_available_after_cancelled_close() {
        let gate = CloseGate::default();
        assert!(!gate.busy());
        // Simulates CloseRequested checking busy() before JS vetoes and flush fails:
        // subsequent file transactions (update/save import) must still succeed.
        let guard = gate.begin_install().unwrap();
        assert!(gate.busy());
        drop(guard);
        assert!(!gate.busy());
        assert!(gate.begin_close());
    }

    #[test]
    fn close_is_blocked_through_install_and_restore_but_released_on_error() {
        let gate = CloseGate::default();
        let failed = (|| -> Result<()> {
            let _guard = gate.begin_install()?;
            assert!(!gate.begin_close());
            assert!(gate.begin_install().is_err());
            assert!(!gate.begin_close());
            bail!("install failure")
        })();
        assert!(failed.is_err());
        assert!(gate.begin_close());
    }

    #[test]
    fn portable_zip_only_updates_known_linux_helpers() {
        for name in ["setup.sh", "run.sh", "common.sh", "README.md"] {
            assert!(super::allowed_release_entry(&format!("linux/{name}")).is_some());
        }
        for path in ["linux/build.sh", "linux/local.env", "linux/run.sh/extra", "linux/../run.sh"] {
            assert!(super::allowed_release_entry(path).is_none());
        }
    }

    #[test]
    fn release_allowlist_accepts_only_named_licenses_in_the_licenses_folder() {
        for name in ["Outfit-OFL.txt", "NIS-LICENSE.txt"] {
            assert!(allowed_release_entry(&format!("licenses/{name}")).is_some());
            assert!(allowed_release_entry(&format!("licenses/{name}.bak")).is_none());
            assert!(allowed_release_entry(&format!("licenses/extra/{name}")).is_none());
            assert!(allowed_release_entry(name).is_none());
        }
        assert!(allowed_release_entry("licenses/unknown.txt").is_none());
    }

    #[test]
    fn release_allowlist_excludes_win32_aliases() {
        for path in [
            "vodka-continued.exe.",
            "vodka-continued-launcher.exe ",
            "scripts/get-runtimes.ps1:stream",
            "scripts./get-runtimes.ps1",
            "scripts/get-runtimes.ps1.",
            "scripts/NUL",
            "licenses/CONOUT$",
            "scripts/COM1.txt",
            "scripts/.. /vodka-continued.exe",
            "shader-replace/0123456789abcdef.pixel.dxil ",
            "shader-replace/LPT9.dxil",
            "shader-replace/0123456789abcdef.pixel.dxil::$DATA",
            "shader-replace/nvidia-od./191ecaed66eea3b1.compute.dxil",
        ] {
            assert!(allowed_release_entry(path).is_none(), "{path:?}");
        }
        assert!(allowed_release_entry(r".\scripts\get-runtimes.ps1").is_some());
    }

    use super::*;
    use zip::write::SimpleFileOptions;

    fn update_package() -> install::Package {
        let mut zip = zip::ZipWriter::new(tempfile::tempfile().unwrap());
        for name in ["vodka-continued.exe", "vodka-continued-launcher.exe"] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(b"replacement").unwrap();
        }
        install::unpack(zip.finish().unwrap(), None).unwrap()
    }

    #[test]
    fn update_target_rejects_invalid_or_changed_runners_before_writes() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path();
        let current = base.join("launcher.exe");
        let runner = base.join("vodka-continued.exe");
        let other = base.join("other");
        fs::create_dir(&other).unwrap();
        fs::write(&current, b"launcher").unwrap();
        fs::write(&runner, b"original").unwrap();
        fs::write(other.join("game.exe"), b"unrelated").unwrap();
        let target = UpdateTarget { base, current: &current, shell: None, selected: &runner, rollback: false };
        for path in [
            other.clone(),
            other.join("game.exe"),
            other.join("larp.exe"),
            "vodka-continued.exe".into(),
        ] {
            assert!(UpdateTarget { selected: &path, ..target }.root().is_err());
        }
        let root = target.root().unwrap();
        assert_eq!(root, base.canonicalize().unwrap());
        // A valid runner in a different directory cannot authorize the original destination.
        let changed = other.join("vodka-continued.exe");
        fs::write(&changed, b"other").unwrap();
        let redirected = UpdateTarget { selected: &changed, ..target };
        assert!(redirected.apply(&root, update_package(), |_| panic!()).is_err());
        // Even an unchanged directory loses rollback authorization if the
        // saved external selection disappears while downloading.
        let config = base.join("launcher-config.json");
        let saved = serde_json::json!({"paths": {"larpExe": changed}});
        fs::write(&config, saved.to_string()).unwrap();
        let rollback = UpdateTarget { rollback: true, ..redirected };
        let external = rollback.root().unwrap();
        fs::remove_file(&config).unwrap();
        assert!(rollback.apply(&external, update_package(), |_| panic!()).is_err());
        assert_eq!(fs::read(&changed).unwrap(), b"other");
        assert_eq!(fs::read(&runner).unwrap(), b"original");
        fs::remove_file(&runner).unwrap();
        assert!(target.apply(&root, update_package(), |_| panic!()).is_err());
        assert!(!runner.exists());
        fs::create_dir(&runner).unwrap();
        assert!(target.root().is_err());
        assert_eq!(fs::read(&current).unwrap(), b"launcher");
        assert!(!base.join("vodka-continued-launcher.exe").exists());
    }

    #[test]
    fn shared_install_cannot_be_replaced_while_either_directory_is_in_use() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path();
        let current = base.join("launcher.exe");
        let runtime = base.join("runtime");
        fs::create_dir(&runtime).unwrap();
        let core = runtime.join("vodka-continued.exe");
        fs::write(&current, b"launcher").unwrap();
        fs::write(&core, b"core").unwrap();
        let target = UpdateTarget { base, current: &current, shell: None, selected: &core, rollback: false };
        let root = target.root().unwrap();
        for busy in [base, runtime.as_path()] {
            let _playing = crate::instance::lock_install(busy).unwrap();
            let error = target.apply(&root, update_package(), |_| panic!("restarted")).unwrap_err();
            assert!(error.to_string().contains("already in use"));
            assert_eq!(fs::read(&current).unwrap(), b"launcher");
            assert_eq!(fs::read(&core).unwrap(), b"core");
        }
        target.apply(&root, update_package(), |_| {
            assert!(crate::instance::lock_install(base).is_err());
            assert!(crate::instance::lock_install(&runtime).is_err());
            Ok(())
        }).unwrap();
        assert!(crate::instance::lock_install(&runtime).is_ok());
    }

    #[test]
    fn continued_update_preserves_chinese_launcher_and_rejects_other_tracks() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path();
        let shell = base.join("chinese.exe");
        let root = base.join("continued");
        fs::create_dir(&root).unwrap();
        let core = root.join("vodka-continued.exe");
        fs::write(&core, b"old").unwrap();
        fs::write(&shell, b"chinese").unwrap();
        let mut state = serde_json::json!({"track":"vodka-continued","tracks":[
            {"id":"vodka-continued","root":root,"installed":true}
        ]});
        assert!(upstream_launcher(Path::new(""), &shell, &state).is_err());
        assert!(upstream_launcher(&shell, &shell, &state).is_err());
        assert!(upstream_launcher(&core, &core, &state).is_err());
        let current = upstream_launcher(&core, &shell, &state).unwrap();
        let target = UpdateTarget { base, current: &current, shell: Some(&shell), selected: &core, rollback: false };
        let root = target.root().unwrap();
        let fail_restart = |exe: &Path| {
            assert_eq!(exe, shell);
            assert_eq!(fs::read(&current).unwrap(), b"replacement");
            assert_eq!(fs::read(&shell).unwrap(), b"chinese");
            bail!("synthetic restart failure")
        };
        assert!(target.apply(&root, update_package(), fail_restart).is_err());
        assert!(!current.exists());
        assert_eq!(fs::read(&core).unwrap(), b"old");
        fs::write(&current, b"upstream").unwrap();
        assert!(target.apply(&root, update_package(), fail_restart).is_err());
        assert_eq!(fs::read(&current).unwrap(), b"upstream");
        assert_eq!(fs::read(&core).unwrap(), b"old");
        for _ in 0..2 {
            target.apply(&root, update_package(), |exe| {
                assert_eq!(exe, shell);
                assert!(crate::instance::lock_install(base).is_err());
                Ok(())
            }).unwrap();
            assert_eq!(fs::read(&current).unwrap(), b"replacement");
            assert_eq!(fs::read(&shell).unwrap(), b"chinese");
            assert!(!append_suffix(&current, ".old").exists());
        }
        state["track"] = "vodka".into();
        assert!(upstream_launcher(&core, &shell, &state).is_err());
    }

    #[test]
    fn update_target_empty_selection_keeps_renamed_launcher_on_update_and_rollback() {
        for rollback in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let base = dir.path();
            let current = base.join("renamed.exe");
            fs::write(&current, b"launcher").unwrap();
            if rollback {
                fs::write(base.join("vodka-continued.exe"), b"original").unwrap();
            }
            let target = UpdateTarget { base, current: &current, shell: None, selected: Path::new(""), rollback };
            let root = target.root().unwrap();
            target.apply(&root, update_package(), |exe| {
                assert_eq!(exe, current);
                assert_eq!(fs::read(append_suffix(exe, ".old")).unwrap(), b"launcher");
                assert_eq!(fs::read(exe).unwrap(), b"replacement");
                Ok(())
            }).unwrap();
            assert_eq!(fs::read(base.join("vodka-continued.exe")).unwrap(), b"replacement");
            assert_eq!(fs::read(base.join("vodka-continued-launcher.exe")).unwrap(), b"replacement");
            assert!(!base.join("launcher-config.json").exists());
        }
    }

    #[test]
    fn update_target_portable_restart_leaves_legacy_config_to_bootstrap() {
        for saved in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let base = dir.path();
            let current = base.join("portable.exe");
            let config = base.join("launcher-config.json");
            let runner = base.join("separate/larp.exe");
            let core = runner.with_file_name("vodka-continued.exe");
            let launcher = runner.with_file_name("vodka-continued-launcher.exe");
            fs::create_dir(base.join("separate")).unwrap();
            fs::write(&runner, b"legacy").unwrap();
            fs::write(&current, b"portable").unwrap();
            fs::write(&launcher, b"old launcher").unwrap();
            let mut before = b"\xef\xbb\xbf".to_vec();
            serde_json::to_writer(&mut before, &serde_json::json!({
                "paths": {"larpExe": runner}, "futureSetting": true
            })).unwrap();
            if saved {
                fs::write(&config, &before).unwrap();
            }
            let unchanged = || {
                if saved {
                    assert_eq!(fs::read(&config).unwrap(), before);
                } else {
                    assert!(!config.try_exists().unwrap());
                }
            };
            let target = UpdateTarget { base, current: &current, shell: None, selected: &runner, rollback: false };
            let root = target.root().unwrap();
            let restart = |exe: &Path| {
                assert_eq!(exe, current);
                assert_eq!(fs::read(exe).unwrap(), b"replacement");
                assert_eq!(fs::read(&core).unwrap(), b"replacement");
                unchanged();
                bail!("synthetic launch failure")
            };
            let error = target.apply(&root, update_package(), restart).unwrap_err();
            assert_eq!(error.to_string(), "synthetic launch failure");
            unchanged();
            assert!(!core.exists());
            assert_eq!(fs::read(&runner).unwrap(), b"legacy");
            assert_eq!(fs::read(&current).unwrap(), b"portable");
            assert_eq!(fs::read(&launcher).unwrap(), b"old launcher");
            assert!(!append_suffix(&current, ".old").exists());
            target.apply(&root, update_package(), |exe| {
                assert_eq!(exe, current);
                Ok(())
            }).unwrap();
            unchanged();
        }
    }

    #[test]
    fn semver_ordering_handles_v_prefix_and_prereleases() {
        assert!(is_newer("0.1.1", "0.2.0"));
        assert!(is_newer("0.1.1", "v0.2.0"));
        assert!(is_newer("0.2.9", "0.2.10"));
        assert!(is_newer("0.2.0-beta.1", "0.2.0"));
        assert!(!is_newer("0.2.0", "0.2.0"));
        assert!(!is_newer("0.2.0", "0.1.9"));
        assert!(!is_newer("0.2.0", "0.2.0-rc.1"));
        assert!(!is_newer("0.2.0", "not-a-version"));
    }

    #[test]
    fn prerelease_numbers_compare_by_value() {
        assert!(is_newer("0.6.0-beta.2", "0.6.0-beta.10"));
        assert!(!is_newer("0.6.0-beta.10", "0.6.0-beta.2"));
        assert!(is_newer("0.6.0-rc.9", "0.6.0-rc.11"));
        assert!(is_newer("1.0.0-1", "1.0.0-2"));
        assert!(is_newer("1.0.0-9", "1.0.0-10"));
        assert!(!is_newer("0.6.0-beta.10", "0.6.0-beta.10"));
        // Longer than u64 can hold: still compared by value, no overflow.
        assert!(is_newer(
            "1.0.0-alpha.99999999999999999999998",
            "1.0.0-alpha.99999999999999999999999"
        ));
    }

    #[test]
    fn prerelease_ordering_follows_semver_spec_example() {
        // The precedence chain from SemVer 2.0.0, section 11.4.
        let chain = [
            "1.0.0-alpha",
            "1.0.0-alpha.1",
            "1.0.0-alpha.beta",
            "1.0.0-beta",
            "1.0.0-beta.2",
            "1.0.0-beta.11",
            "1.0.0-rc.1",
            "1.0.0",
        ];
        for (i, older) in chain.iter().enumerate() {
            for newer in &chain[i + 1..] {
                assert!(
                    is_newer(older, newer),
                    "{newer} should be newer than {older}"
                );
                assert!(
                    !is_newer(newer, older),
                    "{older} should not be newer than {newer}"
                );
            }
        }
    }

    #[test]
    fn build_metadata_is_ignored_for_ordering() {
        assert!(!is_newer("0.6.0", "0.6.0+build.5"));
        assert!(!is_newer("0.6.0+build.5", "0.6.0"));
        assert!(is_newer("0.6.0-beta.2+abc", "0.6.0-beta.10+abc"));
        assert!(is_newer("0.5.5+win64", "v0.6.0"));
    }

    #[test]
    fn parses_sha256sums_lines() {
        let hash = "6d8e088e9e26c112fccf49f4655b974637f537947412da59fe8942ec71a720ae";
        let text = format!("# release sums\n{hash}  vodka-continued-win64.zip\n");
        assert_eq!(parse_checksum(&text, ASSET_NAME).as_deref(), Some(hash));
        let star = format!("{} *dist/vodka-continued-win64.zip\n", hash.to_uppercase());
        assert_eq!(parse_checksum(&star, ASSET_NAME).as_deref(), Some(hash));
        assert_eq!(parse_checksum("badhash  vodka-continued-win64.zip", ASSET_NAME), None);
    }

    #[test]
    fn incomplete_release_does_not_touch_installed_files() {
        for (core, launcher) in [
            (None, Some("launcher")),
            (Some(""), Some("launcher")),
            (Some("new"), Some("")),
            (Some("new"), None),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let exe = dir.path().join("vodka-continued.exe");
            let readme = dir.path().join("README.md");
            fs::write(&exe, b"installed").unwrap();
            fs::write(&readme, b"original").unwrap();
            let zip = tempfile::tempfile().unwrap();
            let mut writer = zip::ZipWriter::new(zip);
            let options = SimpleFileOptions::default();
            writer.start_file("README.md", options).unwrap();
            writer.write_all(b"update").unwrap();
            if let Some(bytes) = launcher {
                writer.start_file("vodka-continued-launcher.exe", options).unwrap();
                writer.write_all(bytes.as_bytes()).unwrap();
            }
            if let Some(bytes) = core {
                writer.start_file("vodka-continued.exe", options).unwrap();
                writer.write_all(bytes.as_bytes()).unwrap();
            }
            assert!(apply_archive(writer.finish().unwrap(), dir.path()).is_err());
            assert_eq!(fs::read(&exe).unwrap(), b"installed");
            assert_eq!(fs::read(&readme).unwrap(), b"original");
        }
    }

    #[test]
    fn corrupt_late_zip_member_leaves_the_installed_release_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let core = dir.path().join("vodka-continued.exe");
        fs::write(&core, b"installed").unwrap();
        let mut writer = zip::ZipWriter::new(tempfile::tempfile().unwrap());
        let options =
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        for name in [
            "vodka-continued.exe",
            "vodka-continued-launcher.exe",
            "scripts/get-runtimes.ps1",
        ] {
            writer.start_file(name, options).unwrap();
            writer.write_all(b"complete").unwrap();
        }
        let mut zip = ZipArchive::new(writer.finish().unwrap()).unwrap();
        let offset = zip.by_index(2).unwrap().data_start().unwrap();
        let mut file = zip.into_inner();
        file.seek(SeekFrom::Start(offset)).unwrap();
        file.write_all(b"partial").unwrap();
        let err = apply_archive(file, dir.path()).unwrap_err();
        assert!(err.to_string().contains("get-runtimes.ps1"));
        assert_eq!(fs::read(core).unwrap(), b"installed");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn legacy_core_archive_still_installs() {
        let dir = tempfile::tempdir().unwrap();
        let mut writer = zip::ZipWriter::new(tempfile::tempfile().unwrap());
        writer.start_file("larp.exe", SimpleFileOptions::default()).unwrap();
        writer.write_all(b"legacy").unwrap();
        let (launcher, migrated) = apply_archive(writer.finish().unwrap(), dir.path()).unwrap();
        assert!(launcher.is_none() && !migrated);
        assert_eq!(fs::read(dir.path().join("larp.exe")).unwrap(), b"legacy");
    }

    #[test]
    fn incoming_inventory_rejects_orphaned_empty_and_unsupported_shader_members() {
        let inventory = |names: &[&str], bytes: &[u8]| {
            let mut zip = zip::ZipWriter::new(tempfile::tempfile().unwrap());
            for name in names {
                zip.start_file(format!("shader-replace/{name}"), SimpleFileOptions::default()).unwrap();
                zip.write_all(bytes).unwrap();
            }
            shader_inventory(zip.finish().unwrap())
        };
        let shader = "191ecaed66eea3b1.compute.dxil";
        let sidecar = "191ecaed66eea3b1.compute.views";
        let od = crate::pcsetup::SHADOW_OD;
        assert!(inventory(&[], b"").is_err());
        assert!(inventory(&[shader], b"").is_err());
        assert!(inventory(&[sidecar], b"view").is_err());
        assert!(inventory(&[od], b"guard").is_err());
        assert!(inventory(&[shader, "191ecaed66eea3b1.compute.new"], b"data").is_err());
        let future = "191ecaed66eea3b1.compute.samplers";
        assert!(inventory(&[future], b"data").is_err());
        assert!(inventory(&[shader, "191ecaed66eea3b1.pixel.meta"], b"data").is_err());
        assert_eq!(inventory(&[shader, future], b"data").unwrap().len(), 2);
        assert_eq!(inventory(&[od, sidecar, shader], b"data").unwrap().len(), 3);
    }

    #[test]
    fn future_sidecars_keep_the_strict_audit_and_reject_unsafe_names() {
        assert!(!crate::pcsetup::release_shader_name("0123456789abcdef.compute.meta"));
        for ext in [
            "bak", "tmp", "old", "new", "exe", "dll", "bat", "cmd", "lnk", "vbs", "scr",
            "com", "msi", "pif", "reg", "sh", "py", "js", "ps1", "hlsl", "dxil.bak",
            "a", "abcdefghijklm", "meta2", "Meta", "meta ", "meta::$DATA", "méta",
        ] {
            let path = format!("shader-replace/0123456789abcdef.compute.{ext}");
            assert!(allowed_release_entry(&path).is_none(), "{path}");
        }
        for name in [
            "0123456789ABCDEF.compute.meta", "0123456789abcdef.unknown.meta",
            "custom.compute.meta", "../0123456789abcdef.compute.meta",
            "nvidia-od/0123456789abcdef.compute.meta",
        ] {
            assert!(allowed_release_entry(&format!("shader-replace/{name}")).is_none(), "{name}");
        }
    }

    #[test]
    fn future_sidecars_install_roll_back_and_retire_with_the_incoming_pack() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let current = root.join("vodka-continued-launcher.exe");
        fs::write(&current, b"launcher").unwrap();
        let shader = "shader-replace/0123456789abcdef.compute.dxil";
        let sidecar = "shader-replace/0123456789abcdef.compute.meta";
        let apply = |include: bool, fail: bool| {
            let mut zip = zip::ZipWriter::new(tempfile::tempfile().unwrap());
            for name in ["vodka-continued-launcher.exe", "vodka-continued.exe", shader]
                .into_iter()
                .chain(include.then_some(sidecar))
            {
                zip.start_file(name, SimpleFileOptions::default()).unwrap();
                zip.write_all(name.as_bytes()).unwrap();
            }
            let file = zip.finish().unwrap();
            let inventory = shader_inventory(file.try_clone().unwrap()).unwrap();
            let package = install::unpack(file, None).unwrap();
            install::apply(package, root, Some(&current), |_| {
                restart_with_clean_pack(root, &inventory, || {
                    assert_eq!(root.join(sidecar).exists(), include);
                    ensure!(!fail, "restart failed");
                    Ok(())
                })
            })
        };
        assert!(apply(true, true).unwrap_err().to_string().contains("restart failed"));
        assert!(!root.join(sidecar).exists());
        apply(true, false).unwrap();
        assert_eq!(fs::read(root.join(sidecar)).unwrap(), sidecar.as_bytes());
        fs::remove_file(append_suffix(&current, ".old")).unwrap();
        assert!(apply(false, true).unwrap_err().to_string().contains("restart failed"));
        assert_eq!(fs::read(root.join(sidecar)).unwrap(), sidecar.as_bytes());
        apply(false, false).unwrap();
        assert!(!root.join(sidecar).exists());
        assert!(root.join(shader).is_file());
    }

    #[test]
    fn restart_failure_restores_mixed_pack_then_retry_quarantines_only_stale_members() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let dir = root.join("shader-replace");
        fs::create_dir_all(dir.join("nvidia-od")).unwrap();
        let stale = [
            "0123456789abcdef.pixel.dxil",
            "0123456789abcdef.pixel.views",
            "2dc364df5d3278b8.compute.srvs",
            crate::pcsetup::SHADOW_OD,
            ".shader-pack-version",
        ];
        let current = root.join("vodka-continued-launcher.exe");
        let new = "2dc364df5d3278b8.compute.dxil";
        for name in stale.into_iter().chain([new, "custom.dxil", "notes.txt"]) {
            fs::write(dir.join(name), name).unwrap();
        }
        fs::write(&current, b"original launcher").unwrap();
        fs::write(root.join("vodka-continued.exe"), b"original core").unwrap();
        let attempt = |fail: bool| {
            let mut zip = zip::ZipWriter::new(tempfile::tempfile().unwrap());
            for name in ["vodka-continued-launcher.exe", "vodka-continued.exe", &format!("shader-replace/{new}")] {
                zip.start_file(name, SimpleFileOptions::default()).unwrap();
                zip.write_all(b"new").unwrap();
            }
            let file = zip.finish().unwrap();
            let inventory = shader_inventory(file.try_clone().unwrap()).unwrap();
            let package = install::unpack(file, None).unwrap();
            install::apply(package, root, Some(&current), |_| {
                restart_with_clean_pack(root, &inventory, || {
                    assert_eq!(fs::read(dir.join(new))?, b"new");
                    assert!(stale.iter().all(|name| !dir.join(name).exists()));
                    ensure!(!fail, "restart failed");
                    Ok(())
                })
            })
        };
        assert!(attempt(true).unwrap_err().to_string().contains("restart failed"));
        for name in stale.into_iter().chain([new]) {
            assert_eq!(fs::read(dir.join(name)).unwrap(), name.as_bytes());
        }
        assert_eq!(fs::read(root.join("vodka-continued.exe")).unwrap(), b"original core");
        attempt(false).unwrap();
        assert!(stale.iter().all(|name| !dir.join(name).exists()));
        for name in ["custom.dxil", "notes.txt"] {
            assert_eq!(fs::read(dir.join(name)).unwrap(), name.as_bytes());
        }
        let backup = fs::read_dir(root).unwrap().flatten().find(|e| {
            e.file_name().to_string_lossy().starts_with("vodka-previous-shaders-")
        }).unwrap();
        assert_eq!(fs::read(backup.path().join(stale[0])).unwrap(), stale[0].as_bytes());
    }

    #[test]
    fn promoted_sidecars_install_restore_on_failure_and_retire_on_downgrade() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let stem = "shader-replace/2dc364df5d3278b8.compute";
        let sidecars = ["cbvs", "srvs", "tsrvs", "tuavs"].map(|ext| format!("{stem}.{ext}"));
        let package = |promoted: bool| {
            let mut zip = zip::ZipWriter::new(tempfile::tempfile().unwrap());
            let mut add = |name: &str| {
                zip.start_file(name, SimpleFileOptions::default()).unwrap();
                zip.write_all(name.as_bytes()).unwrap();
            };
            add("vodka-continued.exe");
            add("vodka-continued-launcher.exe");
            add(&format!("{stem}.dxil"));
            if promoted {
                for name in &sidecars {
                    assert!(allowed_release_entry(name).is_some());
                    assert!(allowed_release_entry(&format!("{name}.bak")).is_none());
                    add(name);
                }
            }
            install::unpack(zip.finish().unwrap(), None).unwrap()
        };
        install::apply(package(true), root, None, |_| Ok(())).unwrap();
        for name in &sidecars {
            assert_eq!(fs::read(root.join(name)).unwrap(), name.as_bytes());
        }
        let current = root.join("vodka-continued-launcher.exe");
        fs::write(&current, b"running launcher").unwrap();
        let failed = install::apply(package(false), root, Some(&current), |_| {
            assert!(sidecars.iter().all(|name| !root.join(name).exists()));
            anyhow::bail!("restart failed")
        });
        assert!(failed.unwrap_err().to_string().contains("restart failed"));
        for name in &sidecars {
            assert_eq!(fs::read(root.join(name)).unwrap(), name.as_bytes());
        }
        install::apply(package(false), root, None, |_| Ok(())).unwrap();
        assert!(sidecars.iter().all(|name| !root.join(name).exists()));
        assert!(root.join(format!("{stem}.dxil")).is_file());
    }

    fn native_release(names: &[&str], empty: Option<&str>) -> File {
        let mut zip = zip::ZipWriter::new(tempfile::tempfile().unwrap());
        for name in [
            "vodka-continued.exe", "vodka-continued-launcher.exe", "native/data/save",
            "shader-replace/0123456789abcdef.pixel.dxil",
        ] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(b"updated").unwrap();
        }
        for &name in names {
            zip.start_file(format!("native/{name}"), SimpleFileOptions::default()).unwrap();
            if Some(name) != empty {
                zip.write_all(name.as_bytes()).unwrap();
            }
        }
        zip.finish().unwrap()
    }

    #[test]
    fn ordinary_updates_require_the_full_native_folder_if_present() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let core = root.join("vodka-continued.exe");
        let folder = root.join("native");
        fs::create_dir_all(folder.join("data")).unwrap();
        fs::write(folder.join("data/save"), b"player").unwrap();
        fs::write(folder.join(NATIVE_FILES[0]), b"old").unwrap();
        fs::write(&core, b"installed").unwrap();
        for name in NATIVE_FILES {
            let mut partial = NATIVE_FILES.to_vec();
            partial.retain(|&file| file != name);
            for archive in [native_release(&partial, None), native_release(&NATIVE_FILES, Some(name))] {
                assert!(apply_archive(archive, root).is_err(), "{name}");
                assert_eq!(fs::read(&core).unwrap(), b"installed");
                assert_eq!(fs::read(folder.join(NATIVE_FILES[0])).unwrap(), b"old");
            }
        }
        let mut duplicate = NATIVE_FILES.to_vec();
        duplicate.push("./vodka-native.exe");
        assert!(apply_archive(native_release(&duplicate, None), root).is_err());
        assert_eq!(fs::read(&core).unwrap(), b"installed");
        apply_archive(native_release(&[], None), root).unwrap();
        assert_eq!(fs::read(&core).unwrap(), b"updated");
        // A release without Native takes the renderer of another version away, and nothing of the player's.
        assert!(!folder.join(NATIVE_FILES[0]).exists());
        assert_eq!(fs::read(folder.join("data/save")).unwrap(), b"player");
        apply_archive(native_release(&NATIVE_FILES, None), root).unwrap();
        for name in NATIVE_FILES {
            assert_eq!(fs::read(folder.join(name)).unwrap(), name.as_bytes());
        }
        assert_eq!(fs::read(folder.join("data/save")).unwrap(), b"player");
    }

    #[cfg(windows)]
    #[test]
    fn native_repair_rolls_back_a_late_failure_and_can_retry() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let folder = root.join("native");
        let last = folder.join(NATIVE_FILES.last().unwrap());
        fs::create_dir_all(&last).unwrap();
        fs::create_dir(folder.join("data")).unwrap();
        fs::write(folder.join("data/save"), b"player").unwrap();
        fs::write(root.join("vodka-continued.exe"), b"installed").unwrap();
        fs::write(folder.join(NATIVE_FILES[0]), b"old").unwrap();
        let repair = || {
            let package = install::unpack_native(native_release(&NATIVE_FILES, None)).unwrap();
            install::apply(package, root, None, |_| unreachable!())
        };
        assert!(apply_archive(native_release(&NATIVE_FILES, None), root).is_err());
        assert_eq!(fs::read(root.join("vodka-continued.exe")).unwrap(), b"installed");
        assert!(!root.join("shader-replace").exists());
        assert!(repair().is_err());
        assert_eq!(fs::read(folder.join(NATIVE_FILES[0])).unwrap(), b"old");
        assert!(!folder.join(NATIVE_FILES[1]).exists());
        assert!(last.is_dir());
        fs::remove_dir(&last).unwrap();
        assert_eq!(repair().unwrap(), (None, false));
        for name in NATIVE_FILES {
            assert_eq!(fs::read(folder.join(name)).unwrap(), name.as_bytes());
        }
        assert_eq!(fs::read(folder.join("data/save")).unwrap(), b"player");
        assert_eq!(fs::read(root.join("vodka-continued.exe")).unwrap(), b"installed");
        assert!(!root.join("vodka-continued-launcher.exe").exists());
        assert!(!root.join("shader-replace").exists());
    }

    #[cfg(windows)]
    #[test]
    fn the_native_folder_updates_and_comes_whole_or_not_at_all() {
        assert!(install::unpack_native(native_release(&[], None)).is_err());
        let mut duplicate = NATIVE_FILES.to_vec();
        duplicate.push("./vodka-native.exe");
        assert!(install::unpack_native(native_release(&duplicate, None)).is_err());
        for name in NATIVE_FILES {
            let mut partial = NATIVE_FILES.to_vec();
            partial.retain(|&file| file != name);
            let missing = install::unpack_native(native_release(&partial, None)).err().unwrap();
            assert!(missing.to_string().contains(name));
            assert!(install::unpack_native(native_release(&NATIVE_FILES, Some(name))).is_err());
            assert_eq!(allowed_release_entry(&format!("native/{name}")), Some(Path::new("native").join(name)));
        }
        for other in ["native/larp.exe", "native/data/x", "native/hustler.exe/x", "native/../hustler.exe", "native", "native/render.pack"] {
            assert_eq!(allowed_release_entry(other), None, "{other}");
        }
        // What the release build packs is what is unpacked.
        let script = include_str!("../../../scripts/build-release.ps1");
        for name in NATIVE_FILES {
            assert!(script.contains(&format!("'{name}'")) || script.contains(&format!("'native/{name}'")), "{name}");
        }
    }

    #[test]
    fn archive_extraction_updates_release_files_and_preserves_user_data() {
        let dir = tempfile::tempdir().unwrap();
        let shaders = dir.path().join("shader-replace");
        fs::create_dir(&shaders).unwrap();
        let retired = ["adc5c689b0552cc2.mesh.dxil", "adc5c689b0552cc2.mesh.views", "adc5c689b0552cc2.mesh.interface"];
        let custom = ["notes.txt", "custom.dxil", "0123456789abcdef.pixel.dxil.bak", "not-a-valid-hash.pixel.dxil"];
        for name in retired.into_iter().chain(custom) {
            fs::write(shaders.join(name), b"old").unwrap();
        }
        let data_dir = dir.path().join("data");
        fs::create_dir_all(&data_dir).unwrap();
        let save_file = data_dir.join("settings.ini");
        fs::write(&save_file, b"heat_haze=off\n").unwrap();

        let zip_path = dir.path().join("release.zip");
        {
            let f = File::create(&zip_path).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = SimpleFileOptions::default();
            zw.start_file("vodka-continued.exe", opts).unwrap();
            zw.write_all(b"NEW-VODKA-CORE").unwrap();
            zw.start_file("vodka-continued-launcher.exe", opts).unwrap();
            zw.write_all(b"NEW-LAUNCHER").unwrap();
            zw.start_file("shader-replace/0123456789abcdef.pixel.dxil", opts)
                .unwrap();
            zw.write_all(b"SHADER").unwrap();
            // Disallowed entries (traversal and user data) must be ignored.
            zw.start_file("../escape.txt", opts).unwrap();
            zw.write_all(b"NOPE").unwrap();
            zw.start_file("data/settings.ini", opts).unwrap();
            zw.write_all(b"OVERWRITE").unwrap();
            zw.finish().unwrap();
        }

        let (launcher, installed_vodka) =
            apply_archive(File::open(&zip_path).unwrap(), dir.path()).unwrap();
        assert!(installed_vodka);
        assert_eq!(launcher.as_deref(), Some(b"NEW-LAUNCHER".as_slice()));
        assert_eq!(fs::read(dir.path().join("vodka-continued.exe")).unwrap(), b"NEW-VODKA-CORE");
        assert_eq!(
            fs::read(dir.path().join("shader-replace/0123456789abcdef.pixel.dxil")).unwrap(),
            b"SHADER"
        );
        // User data untouched!
        for name in custom {
            assert_eq!(fs::read(shaders.join(name)).unwrap(), b"old", "{name}");
        }
        for name in retired {
            assert!(!shaders.join(name).exists(), "{name}");
        }
        assert_eq!(fs::read(&save_file).unwrap(), b"heat_haze=off\n");
        assert!(!dir.path().parent().unwrap().join("escape.txt").exists());
    }

    fn url(value: &str) -> Url {
        Url::parse(value).unwrap()
    }

    #[test]
    fn forgejo_redirects_only_to_the_requested_release_attachment() {
        for (tag, id, name) in [
            ("vodka-continued-1.2.1", "16108", CHECKSUMS_NAME),
            ("vodka-continued-1.2.1", "16105", ASSET_NAME),
            ("vodka-continued-1.2.0", "14986", CHECKSUMS_NAME),
            ("vodka-continued-1.2.1-beta.10", "100", CHECKSUMS_NAME),
            ("vodka-continued-1.2.1-beta.10", "101", ASSET_NAME),
        ] {
            let original = url(&format!(
                "https://git.gtahub.st/ClemEsBot1/vodka-continued/releases/download/{tag}/{name}"
            ));
            assert!(allowed_update_url(original.as_str()));
            for repo in ["vodka-continued", "vodka"] {
                let attachment = url(&format!("https://lucia.st/git/ClemEsBot1/{repo}/{tag}/{id}/{name}"));
                assert!(!allowed_update_url(attachment.as_str()));
                assert!(allowed_redirect(&[original.clone()], &attachment));
                assert!(allowed_response_url(&attachment));
            }
        }
    }

    #[test]
    fn mirror_redirects_require_exact_release_tags() {
        for tag in ["vodka-continued-1.2.10", "vodka-continued-10.0.0", "vodka-continued-1.2.1-beta"] {
            let original = url(&format!("{RELEASE_PAGE}/download/{tag}/{ASSET_NAME}"));
            let next = url(&format!("{}{tag}/1/{ASSET_NAME}", MIRROR_FILES[0]));
            assert!(allowed_redirect(&[original], &next));
        }
        for tag in [
            "vodka-continued-1.2", "vodka-continued-1.2.1.0", "vodka-continued-1.2.01", "vodka-continued-1.2.+1",
            "vodka-continued-1.2.1-beta.01", "vodka-continued-1.2.1+meta", "vodka-continued-v1.2.1", "Vodka-continued-1.2.1",
            "vodka-continued-", "vodka-continued", "v1.2.1", "1.2.1", "v0.9.2-vram.1.2.1",
            "vodka-continued-0.9.9", "vodka-continued-1.2.1-beta..2", "native-renderer-test-1.2.1",
        ] {
            let next = url(&format!("{}{tag}/1/{ASSET_NAME}", MIRROR_FILES[0]));
            assert!(!allowed_response_url(&next), "{tag}");
        }
    }

    #[test]
    fn the_original_project_cannot_supply_updates() {
        let tag = "vodka-continued-1.2.1";
        let ours = url(&format!("{RELEASE_PAGE}/download/{tag}/{ASSET_NAME}"));
        let theirs = url(&format!("https://lucia.st/git/skuza/vodka/{tag}/1/{ASSET_NAME}"));
        assert!(!allowed_redirect(&[ours], &theirs));
        assert!(!allowed_response_url(&theirs));
    }

    #[test]
    fn mirror_redirect_cannot_switch_host_release_or_file() {
        let previous = [url(
            "https://git.gtahub.st/ClemEsBot1/vodka-continued/releases/download/vodka-continued-1.2.1/SHA256SUMS.txt",
        )];
        for target in [
            "http://lucia.st/git/ClemEsBot1/vodka/vodka-continued-1.2.1/16108/SHA256SUMS.txt",
            "https://lucia.st.evil.example/git/ClemEsBot1/vodka/vodka-continued-1.2.1/16108/SHA256SUMS.txt",
            "https://lucia.st@evil.example/git/ClemEsBot1/vodka/vodka-continued-1.2.1/16108/SHA256SUMS.txt",
            "https://user:pass@lucia.st/git/ClemEsBot1/vodka/vodka-continued-1.2.1/16108/SHA256SUMS.txt",
            "https://lucia.st:8443/git/ClemEsBot1/vodka/vodka-continued-1.2.1/16108/SHA256SUMS.txt",
            "https://lucia.st/git/other/vodka/vodka-continued-1.2.1/16108/SHA256SUMS.txt",
            "https://lucia.st/git/ClemEsBot1/vodka-other/vodka-continued-1.2.1/16108/SHA256SUMS.txt",
            "https://lucia.st/git/other/vodka-continued/vodka-continued-1.2.1/16108/SHA256SUMS.txt",
            "https://lucia.st/git/ClemEsBot1/vodka/vodka-continued-1.2.1/bad/SHA256SUMS.txt",
            "https://lucia.st/git/ClemEsBot1/vodka/vodka-continued-1.2.1//SHA256SUMS.txt",
            "https://lucia.st/git/ClemEsBot1/vodka/vodka-continued-1.2.1/16108/SHA256SUMS.txt/extra",
            "https://lucia.st/git/ClemEsBot1/vodka/vodka-continued-1.2.1/16108/SHA256SUMS.txt?other",
        ] {
            let next = url(target);
            assert!(!allowed_redirect(&previous, &next), "{target}");
            assert!(!allowed_response_url(&next), "{target}");
        }
        for target in [
            "https://lucia.st/git/ClemEsBot1/vodka/vodka-continued-1.2.0/14986/SHA256SUMS.txt",
            "https://lucia.st/git/ClemEsBot1/vodka/vodka-continued-1.2.1/16105/vodka-continued-win64.zip",
            "https://github.com/ClemEsBot1/vodka-fix/releases/download/vodka-continued-1.2.1/SHA256SUMS.txt",
        ] {
            assert!(!allowed_redirect(&previous, &url(target)), "{target}");
        }
    }

    #[test]
    fn mirror_attachment_is_terminal_and_cannot_serve_metadata_or_github() {
        let attachment = url("https://lucia.st/git/ClemEsBot1/vodka/vodka-continued-1.2.1/16108/SHA256SUMS.txt");
        for original in [
            "https://git.gtahub.st/api/v1/repos/ClemEsBot1/vodka/releases/latest",
            "https://github.com/ClemEsBot1/vodka-fix/releases/download/vodka-continued-1.2.1/SHA256SUMS.txt",
        ] {
            assert!(!allowed_redirect(&[url(original)], &attachment));
        }
        let mirror =
            url("https://git.gtahub.st/ClemEsBot1/vodka/releases/download/vodka-continued-1.2.1/SHA256SUMS.txt");
        assert!(!allowed_redirect(&[mirror.clone(), attachment], &mirror));
    }

    /// Network: `cargo test -- --ignored mirror_release_is_usable`.
    #[test]
    #[ignore]
    fn mirror_release_is_usable() {
        let info = check_for_channel(UpdateChannel::Stable).expect("mirror answers");
        assert_eq!(info.source, "git.gtahub.st");
        assert!(info.asset_url.as_deref().is_some_and(allowed_update_url));
        assert!(info.checksums_url.as_deref().is_some_and(allowed_update_url));
        println!("mirror latest v{} {:?}", info.latest_version, info.asset_url);

        let client = http_client(Duration::from_secs(20)).unwrap();
        let sums = client.get(info.checksums_url.unwrap()).send().unwrap();
        assert!(sums.status().is_success());
        let text = history::response_text(sums, 64 * 1024, CHECKSUMS_NAME).unwrap();
        assert!(parse_checksum(&text, ASSET_NAME).is_some());
        let zip = client.head(info.asset_url.unwrap()).send().unwrap();
        assert!(zip.status().is_success());
        assert!(allowed_response_url(zip.url()));
    }
}
