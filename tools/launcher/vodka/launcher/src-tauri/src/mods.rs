//! Manage the core's two native search locations and VISE's independent loader.
//! Only rename files discovered in a fresh scan. Never load a mod into the launcher.

use std::{
    collections::{HashMap, HashSet},
    env, fs,
    io::{self, Read},
    path::{Component, Path, PathBuf},
};

use anyhow::{Context, Result, bail, ensure};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::config::Config;

pub mod meritline;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModList {
    pub folders: Vec<ModFolder>,
    pub mods: Vec<ModEntry>,
    pub vise: Option<Vise>,
    pub no_mods: bool,
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModFolder {
    pub path: PathBuf,
    pub exists: bool,
    pub default: bool,
    pub from_env: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModEntry {
    pub name: String,
    pub path: PathBuf,
    pub folder: PathBuf,
    pub kind: String,
    pub enabled: bool,
    pub size: u64,
    pub conflict: bool,
    pub shadowed: bool,
    pub via_vice_hook: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Vise {
    pub dir: PathBuf,
    pub enabled: bool,
    pub can_toggle: bool,
    pub plugins_dir: PathBuf,
    pub scripts_dir: PathBuf,
    pub watch: bool,
    pub plugins: Vec<ViseItem>,
    pub scripts: Vec<ViseItem>,
}

#[derive(Debug, Serialize)]
pub struct ViseItem {
    pub name: String,
    pub enabled: bool,
    pub size: u64,
    pub conflict: bool,
    #[serde(skip)]
    path: PathBuf,
}

fn safe_name(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    !name.is_empty()
        && !name.ends_with(['.', ' '])
        && !name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        && !name.chars().any(char::is_control)
        && !matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        && !["COM", "LPT"].iter().any(|prefix| {
            stem.strip_prefix(prefix).is_some_and(|rest| {
                matches!(
                    rest,
                    "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            })
        })
}

#[cfg(windows)]
fn is_reparse_point(attributes: u32) -> bool {
    attributes & 0x400 != 0 // FILE_ATTRIBUTE_REPARSE_POINT, including junctions
}

// symlink_metadata also sees dangling links, which must never count as free names.
pub(crate) fn metadata(path: &Path) -> Result<Option<fs::Metadata>> {
    let meta = match fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e).with_context(|| format!("正在检查 {}", path.display())),
    };
    #[cfg(windows)]
    let linked = {
        use std::os::windows::fs::MetadataExt;
        is_reparse_point(meta.file_attributes())
    };
    #[cfg(not(windows))]
    let linked = meta.is_symlink();
    ensure!(
        !linked,
        "无法管理符号链接或目录联接：{}",
        path.display()
    );
    Ok(Some(meta))
}

/// Check each ancestor before descending. Missing directories are allowed only for
/// the fixed default folder and safe relative VISE folders, which Open can create.
fn check_dir(dir: &Path) -> Result<bool> {
    ensure!(
        dir.is_absolute() && dir.parent().is_some(),
        "请选择本地驱动器中的子目录"
    );
    #[cfg(windows)]
    ensure!(
        matches!(dir.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), std::path::Prefix::Disk(_))),
        "请选择本地驱动器路径"
    );
    for part in dir.components() {
        match part {
            Component::Prefix(_) | Component::RootDir => (),
            Component::Normal(name) if name.to_str().is_some_and(safe_name) => (),
            _ => bail!("目录路径无效：{}", dir.display()),
        }
    }
    let ancestors: Vec<_> = dir.ancestors().collect();
    for path in ancestors.into_iter().rev() {
        let Some(meta) = metadata(path)? else {
            return Ok(false);
        };
        ensure!(meta.is_dir(), "{} 不是目录", path.display());
    }
    Ok(true)
}

fn runner(config: &Config) -> Result<&Path> {
    let exe = &config.paths.larp_exe;
    let dir = exe.parent().context("请先选择 VODKA 线路并安装主程序")?;
    let supported_exe = exe.file_name().is_some_and(|s| s.eq_ignore_ascii_case("vodka.exe") || s.eq_ignore_ascii_case("vodka-continued.exe"));
    ensure!(
        check_dir(dir)?
            && supported_exe
            && metadata(exe)?.is_some_and(|m| m.is_file()),
        "找不到有效的 vodka.exe"
    );
    Ok(dir)
}

fn runtime_folder(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "d3d12"
            | "dlss"
            | "dlss-int8"
            | "fsr"
            | "mfg"
            | "streamline"
            | "xess"
            | "shader-replace"
            | "runtimes"
            | "runtime"
            | "system32"
            | "syswow64"
            | "winsxs"
    )
}

fn runtime_file(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name.ends_with(".exe")
        || matches!(
            name.as_str(),
            "sdl3.dll"
                | "vise_core.dll"
                | "xinput1_4.dll"
                | "d3d12core.dll"
                | "mfgunlocker.dll"
                | "kernel32.dll"
                | "ntdll.dll"
                | "user32.dll"
        )
        || ["nvngx_dlss", "libxess", "sl.", "amd_fidelityfx_"]
            .iter()
            .any(|prefix| name.starts_with(prefix) && name.ends_with(".dll"))
}

/// The core loads every DLL in the selected folder. Apply the same checks to
/// inherited environment values, selections and saved paths immediately before launch.
pub fn validate_extra_dir(config: &Config, path: &Path) -> Result<PathBuf> {
    ensure!(check_dir(path)?, "请选择现有的模组目录");
    let resolved = path.canonicalize()?;
    let paths = &config.paths;
    let runner_dir = paths.larp_exe.parent().filter(|p| p.is_absolute());
    let is_default = runner_dir.is_some_and(|dir| {
        let default = dir.join("mods");
        check_dir(&default).is_ok_and(|exists| exists)
            && default.canonicalize().is_ok_and(|p| p == resolved)
    });
    let inside =
        |p: &Path| p.is_absolute() && p.canonicalize().is_ok_and(|p| resolved.starts_with(p));
    for var in [
        "SystemRoot",
        "WINDIR",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "ProgramW6432",
        "ProgramData",
    ] {
        if let Some(root) = env::var_os(var) {
            ensure!(
                !inside(Path::new(&root)),
                "请在系统目录之外选择模组目录"
            );
        }
    }
    let reserved = resolved
        .ancestors()
        .filter_map(Path::file_name)
        .filter_map(|p| p.to_str())
        .any(|s| {
            runtime_folder(s)
                || matches!(
                    s.to_ascii_lowercase().as_str(),
                    "windows" | "program files" | "program files (x86)" | "programdata"
                )
        });
    ensure!(
        !reserved
            && ![&paths.data_dir, &paths.cache_dir, &paths.shader_replace]
                .iter()
                .any(|p| inside(p))
            && !config.launch.mfg_unlocker.parent().is_some_and(inside),
        "请选择专用模组目录，并避开运行库、存档、缓存和系统目录"
    );
    ensure!(
        (is_default || (!inside(&paths.game_dir) && !runner_dir.is_some_and(inside)))
            && !paths.game_dir.canonicalize().is_ok_and(|p| p == resolved),
        "额外模组目录应独立于运行器和游戏目录"
    );
    for entry in fs::read_dir(path)? {
        let entry = entry?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| anyhow::anyhow!("模组目录中存在无效文件名"))?;
        let (base, _) = loaded_name(&name);
        ensure!(
            !runtime_file(base),
            "目录中含有运行库或可执行文件（{name}），请选择专用模组目录"
        );
        if native_kind(base).is_some() {
            ensure!(
                safe_name(base) && metadata(&entry.path())?.is_some_and(|m| m.is_file()),
                "模组文件无效：{name}"
            );
        }
    }
    Ok(path.to_owned())
}

fn resolve_extra(config: &Config, inherited: Option<PathBuf>) -> Result<Option<PathBuf>> {
    let selected = &config.paths.mods_dir;
    let dir = if selected.as_os_str().is_empty() {
        inherited.filter(|p| !p.as_os_str().is_empty())
    } else {
        Some(selected.clone())
    };
    dir.map(|dir| validate_extra_dir(config, &dir)).transpose()
}

pub fn extra_dir(config: &Config) -> Result<Option<PathBuf>> {
    resolve_extra(config, env::var_os("LARP_MODS_DIR").map(PathBuf::from))
}

fn loaded_name(name: &str) -> (&str, bool) {
    match name.rsplit_once('.') {
        Some((base, suffix))
            if suffix.eq_ignore_ascii_case("off") || suffix.eq_ignore_ascii_case("disabled") =>
        {
            (base, false)
        }
        _ => (name, true),
    }
}

fn ext_is(name: &str, ext: &str) -> bool {
    Path::new(name)
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case(ext))
}

fn native_kind(name: &str) -> Option<&'static str> {
    ["dll", "asi"].into_iter().find(|k| ext_is(name, k))
}

/// VISE accepts a .disabled subdirectory as well as locally parked .off files.
/// A single logical name with multiple copies has no unambiguous toggle.
fn scan(dir: &Path, vise_ext: Option<&str>) -> Result<Vec<ViseItem>> {
    let mut items = Vec::new();
    let mut counts = HashMap::new();
    for parked in [false, true] {
        if parked && vise_ext.is_none() {
            break;
        }
        let folder = if parked {
            dir.join(".disabled")
        } else {
            dir.to_owned()
        };
        if !check_dir(&folder)? {
            continue;
        }
        for entry in fs::read_dir(&folder)? {
            let entry = entry?;
            let Ok(file) = entry.file_name().into_string() else {
                continue;
            };
            let (name, active) = loaded_name(&file);
            let supported = match vise_ext {
                Some(ext) => ext_is(name, ext),
                None => native_kind(name).is_some(),
            };
            if (parked && !active) || !supported || !safe_name(name) {
                continue;
            }
            let path = entry.path();
            let meta =
                metadata(&path)?.context("模组文件已移动，请刷新列表")?;
            if !meta.is_file() {
                continue;
            }
            *counts.entry(name.to_lowercase()).or_insert(0_usize) += 1;
            items.push(ViseItem {
                name: name.into(),
                enabled: active && !parked,
                path,
                size: meta.len(),
                conflict: false,
            });
        }
    }
    for item in &mut items {
        item.conflict = counts[&item.name.to_lowercase()] > 1;
    }
    items.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(items)
}

fn native_folders(
    config: &Config,
    extra: Result<Option<PathBuf>>,
    warnings: &mut Vec<String>,
) -> Vec<ModFolder> {
    let mut folders = Vec::new();
    match extra {
        Ok(Some(path)) => folders.push(ModFolder {
            path,
            exists: true,
            default: false,
            from_env: config.paths.mods_dir.as_os_str().is_empty(),
        }),
        Err(e) => warnings.push(format!("额外模组目录：{e:#}")),
        Ok(None) => (),
    }
    if !config.paths.larp_exe.as_os_str().is_empty() {
        let default = runner(config).and_then(|dir| {
            let path = dir.join("mods");
            let exists = check_dir(&path)?;
            Ok(ModFolder {
                path,
                exists,
                default: true,
                from_env: false,
            })
        });
        match default {
            Ok(folder) => {
                if folder.exists
                    && let Some(extra) = folders.first_mut()
                    && extra
                        .path
                        .canonicalize()
                        .is_ok_and(|p| folder.path.canonicalize().as_ref().ok() == Some(&p))
                {
                    extra.default = true;
                } else {
                    folders.push(folder);
                }
            }
            Err(e) => warnings.push(format!("默认模组目录：{e:#}")),
        }
    }
    folders
}

fn native_mods(folders: &[ModFolder], warnings: &mut Vec<String>) -> Vec<ModEntry> {
    let mut mods = Vec::new();
    let mut seen = HashSet::new();
    for folder in folders {
        let items = match scan(&folder.path, None) {
            Ok(items) => items,
            Err(e) => {
                warnings.push(format!("{}: {e:#}", folder.path.display()));
                continue;
            }
        };
        // As in apps/larp/src/mods.rs, a shadowed host cannot claim ASIs here.
        let host = !seen.contains("vicehook.dll")
            && items
                .iter()
                .any(|item| item.enabled && item.name.eq_ignore_ascii_case("vicehook.dll"));
        for item in items {
            let kind = native_kind(&item.name).expect("native scan filters file extensions");
            let shadowed = item.enabled && !seen.insert(item.name.to_ascii_lowercase());
            mods.push(ModEntry {
                name: item.name,
                path: item.path,
                folder: folder.path.clone(),
                kind: kind.into(),
                enabled: item.enabled,
                size: item.size,
                conflict: item.conflict,
                shadowed,
                via_vice_hook: host && kind == "asi" && item.enabled && !shadowed,
            });
        }
    }
    mods
}

const PROXY: &str = "xinput1_4.dll";
const PROXY_OFF: &str = "xinput1_4.dll.off";
const PROXY_DISABLED: &str = "xinput1_4.dll.disabled";

fn read_optional(path: &Path, limit: u64) -> Result<Option<Vec<u8>>> {
    let Some(meta) = metadata(path)? else {
        return Ok(None);
    };
    ensure!(
        meta.is_file() && meta.len() <= limit,
        "文件无效或超出大小限制：{}",
        path.display()
    );
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(limit + 1)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= limit, "文件超出大小限制：{}", path.display());
    Ok(Some(bytes))
}

fn verify_proxy(dir: &Path, path: &Path) -> Result<()> {
    // The Windows installer only tracks names, which outlive a replacement DLL.
    // Identify the actual adapter via its bootstrap export lookup and environment
    // flag (VISE adapters/xinput1_4/proxy.cpp), without executing it.
    let bytes = read_optional(path, 16 * 1024 * 1024)?.context("缺少 VISE 代理文件")?;
    let bootstrap = b"vise_core_bootstrap\0";
    let flag: Vec<u8> = "VISE_XINPUT_NO_BOOTSTRAP\0"
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect();
    ensure!(
        bytes.starts_with(b"MZ")
            && bytes.windows(bootstrap.len()).any(|s| s == bootstrap)
            && bytes.windows(flag.len()).any(|s| s == flag),
        "无法确认 {} 属于 VISE，已保留原文件",
        path.display()
    );
    for (file, schema) in [
        (".vise-install-manifest.json", "vise.installer_manifest.v1"),
        (".vise-manage-manifest.json", "vise.manage-manifest.v1"),
        (".vise-stage-manifest.json", "vise.stage-manifest.v1"),
    ] {
        let Some(json) = read_optional(&dir.join(file), 4 * 1024 * 1024)? else {
            continue;
        };
        let manifest: serde_json::Value =
            serde_json::from_slice(&json).with_context(|| format!("读取 {file} 失败"))?;
        ensure!(
            manifest["schema"] == schema,
            "{file} 的 VISE 清单格式无效"
        );
        if schema == "vise.installer_manifest.v1" {
            let tracked = manifest["installed_files"]
                .as_array()
                .context("缺少 VISE 安装文件列表")?;
            ensure!(
                tracked
                    .iter()
                    .any(|p| p.as_str().is_some_and(|p| p.eq_ignore_ascii_case(PROXY))),
                "该代理文件未在 VISE 安装清单中登记"
            );
            continue;
        }
        let files = manifest["files"]
            .as_array()
            .context("缺少 VISE 文件清单")?;
        let expected = files
            .iter()
            .find(|entry| {
                entry["path"]
                    .as_str()
                    .is_some_and(|p| p.eq_ignore_ascii_case(PROXY))
            })
            .and_then(|entry| entry["sha256"].as_str())
            .context("缺少 VISE 代理文件哈希")?;
        ensure!(
            expected.eq_ignore_ascii_case(&format!("{:x}", Sha256::digest(&bytes))),
            "VISE 代理文件与 {file} 的记录不一致"
        );
    }
    Ok(())
}

fn proxy(dir: &Path) -> Result<PathBuf> {
    let mut found = None;
    for name in [PROXY, PROXY_OFF, PROXY_DISABLED] {
        let path = dir.join(name);
        if metadata(&path)?.is_some() {
            ensure!(
                found.is_none(),
                "检测到多份 xinput1_4 代理文件，请先处理冲突"
            );
            found = Some(path);
        }
    }
    let path = found.context("缺少 VISE 代理文件")?;
    verify_proxy(dir, &path)?;
    Ok(path)
}

fn vise_root(config: &Config) -> Result<Option<&Path>> {
    let dir = runner(config)?;
    Ok(metadata(&dir.join("vise_core.dll"))?
        .filter(|m| m.is_file())
        .map(|_| dir))
}

struct ViseConfig {
    plugins: PathBuf,
    scripts: PathBuf,
    watch: bool,
}

fn relative_dir(root: &Path, value: &str) -> Result<PathBuf> {
    ensure!(
        !value.starts_with(['/', '\\']),
        "VISE 目录须使用相对路径"
    );
    let mut path = root.to_owned();
    for part in value
        .split(['/', '\\'])
        .filter(|s| !s.is_empty() && *s != ".")
    {
        ensure!(
            safe_name(part) && !runtime_folder(part) && !part.eq_ignore_ascii_case(".disabled"),
            "VISE 目录无效：{value}"
        );
        path.push(part);
    }
    ensure!(path != root, "请选择 VISE 的子目录");
    check_dir(&path)?;
    Ok(path)
}

// Mirror the relevant core_config.cpp keys, BOM, case and inline comment rules.
// An unsafe override must never silently redirect a toggle to the default folder.
fn vise_config(dir: &Path) -> Result<ViseConfig> {
    let bytes = read_optional(&dir.join("vise.ini"), 256 * 1024)?.unwrap_or_default();
    let ini = std::str::from_utf8(&bytes).context("vise.ini 需要使用 UTF-8 编码")?;
    ensure!(!ini.contains('\0'), "vise.ini 含有无效的空字符");
    let (mut plugins, mut scripts, mut watch) = ("plugins", "scripts", true);
    for raw in ini.trim_start_matches('\u{feff}').lines() {
        let line = raw
            .split([';', '#'])
            .next()
            .unwrap_or_default()
            .trim_ascii();
        if line.is_empty() || line.starts_with('[') {
            continue;
        }
        let (key, value) = line
            .split_once('=')
            .context("vise.ini 中的设置需要使用「键 = 值」格式")?;
        let value = value.trim_ascii();
        match key.trim_ascii().to_ascii_lowercase().as_str() {
            "plugins_dir" => plugins = value,
            "scripts_dir" => scripts = value,
            "enable_luau_watch" => {
                watch = match value.to_ascii_lowercase().as_str() {
                    "true" | "1" => true,
                    "false" | "0" => false,
                    _ => bail!("vise.ini 中的 enable_luau_watch 设置无效"),
                }
            }
            _ => (),
        }
    }
    Ok(ViseConfig {
        plugins: relative_dir(dir, plugins)?,
        scripts: relative_dir(dir, scripts)?,
        watch,
    })
}

fn vise(config: &Config, warnings: &mut Vec<String>) -> Result<Option<Vise>> {
    let Some(dir) = vise_root(config)? else {
        return Ok(None);
    };
    let settings = vise_config(dir)?;
    let (enabled, can_toggle) = match proxy(dir) {
        Ok(path) => (path == dir.join(PROXY), true),
        Err(e) => {
            warnings.push(format!("VISE: {e:#}"));
            (false, false)
        }
    };
    let mut read = |folder: &Path, ext| match scan(folder, Some(ext)) {
        Ok(mut items) => {
            items.sort_by_key(|item| item.name.to_ascii_lowercase());
            items
        }
        Err(e) => {
            warnings.push(format!("{}: {e:#}", folder.display()));
            Vec::new()
        }
    };
    Ok(Some(Vise {
        dir: dir.to_owned(),
        enabled,
        can_toggle,
        watch: settings.watch,
        plugins: read(&settings.plugins, "asi"),
        scripts: read(&settings.scripts, "luau"),
        plugins_dir: settings.plugins,
        scripts_dir: settings.scripts,
    }))
}

pub fn list(config: &Config) -> ModList {
    let mut warnings = Vec::new();
    let folders = native_folders(config, extra_dir(config), &mut warnings);
    let mods = native_mods(&folders, &mut warnings);
    let vise = if runner(config).is_ok() {
        vise(config, &mut warnings).unwrap_or_else(|e| {
            warnings.push(format!("VISE: {e:#}"));
            None
        })
    } else {
        None
    };
    ModList {
        folders,
        mods,
        vise,
        warnings,
        no_mods: env::var("LARP_NO_MODS").is_ok_and(|s| s.trim() == "1"),
    }
}

fn create_dir(dir: &Path) -> Result<()> {
    if check_dir(dir)? {
        return Ok(());
    }
    // A nested directory from vise.ini must not cause unbounded recursion.
    let ancestors: Vec<_> = dir.ancestors().collect();
    for path in ancestors.into_iter().rev() {
        if metadata(path)?.is_none() {
            fs::create_dir(path).with_context(|| format!("创建目录 {} 失败", path.display()))?;
        }
    }
    ensure!(
        check_dir(dir)?,
        "目录已移动，请刷新后重试"
    );
    Ok(())
}

pub fn open_target(config: &Config, kind: &str) -> Result<PathBuf> {
    let dir = match kind {
        "default" => runner(config)?.join("mods"),
        "extra" => return extra_dir(config)?.context("尚未选择额外模组目录"),
        "plugins" | "scripts" => {
            let settings = vise_config(vise_root(config)?.context("尚未安装 VISE")?)?;
            if kind == "plugins" {
                settings.plugins
            } else {
                settings.scripts
            }
        }
        _ => bail!("未知的模组目录"),
    };
    create_dir(&dir)?;
    Ok(dir)
}

// std::fs::rename can overwrite a destination created between the check and the
// move. Use the OS's no-replace operation even under the launcher's command lock.
#[cfg(windows)]
fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn MoveFileExW(from: *const u16, to: *const u16, flags: u32) -> i32;
    }
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (from, to) = (wide(from), wide(to));
    // SAFETY: both buffers are live and NUL-terminated. Zero flags disallow
    // replacement and cross-volume copies.
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    unsafe extern "C" {
        fn renameat2(
            old_fd: i32,
            old: *const std::ffi::c_char,
            new_fd: i32,
            new: *const std::ffi::c_char,
            flags: u32,
        ) -> i32;
    }
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    // SAFETY: live C strings, AT_FDCWD and RENAME_NOREPLACE.
    if unsafe { renameat2(-100, from.as_ptr(), -100, to.as_ptr(), 1) } != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(any(windows, target_os = "linux")))]
fn rename_new(_: &Path, _: &Path) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}

fn move_file(from: &Path, to: &Path) -> Result<()> {
    for path in [from, to] {
        ensure!(
            check_dir(path.parent().context("缺少上级目录")?)?,
            "目录已移动，请刷新后重试"
        );
    }
    ensure!(
        metadata(from)?.is_some_and(|m| m.is_file()),
        "文件已移动，请刷新后重试"
    );
    ensure!(metadata(to)?.is_none(), "{} 已存在", to.display());
    rename_new(from, to).with_context(|| {
        format!(
            "无法将 {} 移至 {}，请关闭游戏并刷新",
            from.display(),
            to.display()
        )
    })
}

pub fn set_enabled(config: &Config, path: &Path, enabled: bool) -> Result<PathBuf> {
    let folders = native_folders(config, extra_dir(config), &mut Vec::new());
    let folder = folders
        .iter()
        .find(|f| Some(f.path.as_path()) == path.parent())
        .context("文件不在当前模组目录内")?;
    let item = scan(&folder.path, None)?
        .into_iter()
        .find(|i| i.path == path)
        .context("当前列表中已无此模组，请刷新后重试")?;
    ensure!(
        !item.conflict,
        "同一目录中存在多份同名模组"
    );
    ensure!(
        item.enabled != enabled,
        "模组状态已改变，请刷新后重试"
    );
    let target = if enabled {
        folder.path.join(item.name)
    } else {
        folder.path.join(format!("{}.disabled", item.name))
    };
    move_file(&item.path, &target)?;
    Ok(target)
}

pub fn set_vise_enabled(config: &Config, enabled: bool) -> Result<()> {
    let dir = vise_root(config)?.context("尚未安装 VISE")?;
    let source = proxy(dir)?;
    let target = dir.join(if enabled { PROXY } else { PROXY_OFF });
    ensure!(
        (source == dir.join(PROXY)) != enabled,
        "VISE 状态已改变，请刷新后重试"
    );
    move_file(&source, &target)
}

pub fn set_vise_item_enabled(config: &Config, kind: &str, name: &str, enabled: bool) -> Result<()> {
    let settings = vise_config(vise_root(config)?.context("尚未安装 VISE")?)?;
    let (folder, ext) = match kind {
        "plugin" => (settings.plugins, "asi"),
        "script" => (settings.scripts, "luau"),
        _ => bail!("未知的 VISE 项目类型"),
    };
    ensure!(
        safe_name(name) && ext_is(name, ext),
        "VISE 项目名称无效（{kind}）"
    );
    let item = scan(&folder, Some(ext))?
        .into_iter()
        .find(|i| i.name == name)
        .context("当前列表中已无此 VISE 项目，请刷新后重试")?;
    ensure!(!item.conflict, "存在多份同名 VISE 项目");
    ensure!(
        item.enabled != enabled,
        "VISE 项目状态已改变，请刷新后重试"
    );
    let target = if enabled {
        folder.join(name)
    } else {
        let disabled = folder.join(".disabled");
        create_dir(&disabled)?;
        disabled.join(name)
    };
    move_file(&item.path, &target)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture {
        _temp: tempfile::TempDir,
        root: PathBuf,
        config: Config,
    }

    impl Fixture {
        fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let root = temp.path().join("runner");
            let mut config = Config::default();
            config.paths.larp_exe = root.join("vodka.exe");
            config.paths.mods_dir = temp.path().join("user mods");
            config.paths.game_dir = temp.path().join("game");
            for dir in [&root, &config.paths.mods_dir, &config.paths.game_dir] {
                fs::create_dir(dir).unwrap();
            }
            fs::write(&config.paths.larp_exe, []).unwrap();
            Self {
                _temp: temp,
                root,
                config,
            }
        }

        fn install_vise(&self) {
            fs::write(self.root.join("vise_core.dll"), []).unwrap();
            let mut proxy = b"MZ...vise_core_bootstrap\0".to_vec();
            proxy.extend(
                "VISE_XINPUT_NO_BOOTSTRAP\0"
                    .encode_utf16()
                    .flat_map(u16::to_le_bytes),
            );
            fs::write(self.root.join(PROXY), proxy).unwrap();
        }
    }

    #[test]
    fn search_order_shadows_only_active_files_and_routes_asi_to_local_host() -> Result<()> {
        let f = Fixture::new();
        let c = &f.config;
        let extra = open_target(c, "extra")?;
        let default = open_target(c, "default")?;
        for file in [
            "first.ASI",
            "ViceHook.dll",
            "other.dll.disabled",
            "readme.txt",
        ] {
            fs::write(extra.join(file), b"test")?;
        }
        for file in ["FIRST.asi", "other.dll", "vicehook.DLL", "second.asi"] {
            fs::write(default.join(file), [])?;
        }
        let state = list(c);
        assert!(state.warnings.is_empty(), "{:?}", state.warnings);
        assert_eq!(state.folders[0].path, extra);
        assert_eq!(state.folders[1].path, default);
        assert_eq!(state.mods.len(), 7);
        let get = |name| state.mods.iter().find(|m| m.name == name).unwrap();
        assert!(get("first.ASI").via_vice_hook);
        assert!(get("FIRST.asi").shadowed);
        assert!(get("vicehook.DLL").shadowed);
        assert!(!get("second.asi").via_vice_hook);
        assert!(
            !state
                .mods
                .iter()
                .any(|m| m.name == "other.dll" && m.shadowed)
        );
        let json = serde_json::to_value(state)?;
        assert!(json["noMods"].is_boolean() && json["folders"][0]["fromEnv"].is_boolean());
        assert!(json["mods"][0]["viaViceHook"].is_boolean());
        Ok(())
    }

    #[test]
    fn environment_fallback_selection_precedence_and_default_deduplication() -> Result<()> {
        let mut f = Fixture::new();
        let c = &mut f.config;
        let default = open_target(c, "default")?;
        assert_eq!(
            resolve_extra(c, Some(f.root.clone()))?,
            Some(c.paths.mods_dir.clone())
        );
        c.paths.mods_dir.clear();
        assert_eq!(resolve_extra(c, None)?, None);
        assert!(resolve_extra(c, Some(f.root)).is_err());
        let dirs = native_folders(c, resolve_extra(c, Some(default)), &mut Vec::new());
        assert_eq!(dirs.len(), 1);
        assert!(dirs[0].from_env && dirs[0].default);
        Ok(())
    }

    #[test]
    fn extra_folder_revalidated_on_launch_and_toggle() -> Result<()> {
        let mut f = Fixture::new();
        let c = &mut f.config;
        let extra = c.paths.mods_dir.clone();
        let file = extra.join("user.dll");
        fs::write(&file, b"keep")?;
        assert_eq!(extra_dir(c)?, Some(extra.clone()));
        for marker in [
            "another.exe",
            "SDL3.dll",
            "nvngx_dlss.dll",
            "xinput1_4.dll.off",
        ] {
            let dir = extra.join(marker.replace('.', "_"));
            fs::create_dir(&dir)?;
            fs::write(dir.join(marker), [])?;
            assert!(validate_extra_dir(c, &dir).is_err());
        }
        c.paths.data_dir = extra.join("data");
        for dir in [
            f.root.clone(),
            c.paths.game_dir.clone(),
            c.paths.game_dir.join("bin"),
            f.root.join("plugins"),
            extra.join("D3D12"),
            extra.join("Windows").join("System32"),
            extra.join("streamline"),
            c.paths.data_dir.clone(),
        ] {
            fs::create_dir_all(&dir)?;
            assert!(validate_extra_dir(c, &dir).is_err(), "{}", dir.display());
        }
        for path in [
            extra.join("missing"),
            extra.join(".."),
            file.clone(),
            PathBuf::from("relative"),
        ] {
            assert!(validate_extra_dir(c, &path).is_err());
        }
        fs::write(extra.join("new.exe"), [])?;
        assert!(extra_dir(c).is_err());
        assert!(open_target(c, "extra").is_err());
        assert!(set_enabled(c, &file, false).is_err());
        assert!(!list(c).warnings.is_empty());
        assert_eq!(fs::read(file)?, b"keep");
        Ok(())
    }

    #[test]
    fn native_roundtrip_refuses_stale_paths_and_never_overwrites() -> Result<()> {
        let f = Fixture::new();
        let c = &f.config;
        let default = f.root.join("mods");
        assert!(!list(c).folders[1].exists && !default.exists());
        assert_eq!(open_target(c, "default")?, default);
        let live = default.join("Example.ASI");
        let parked = default.join("Example.ASI.disabled");
        fs::write(&live, b"one")?;
        assert!(set_enabled(c, &live, true).is_err());
        assert_eq!(set_enabled(c, &live, false)?, parked);
        assert!(set_enabled(c, &live, false).is_err());
        assert_eq!(set_enabled(c, &parked, true)?, live);
        fs::write(&parked, b"two")?;
        assert!(list(c).mods.iter().all(|m| m.conflict));
        assert!(set_enabled(c, &parked, true).is_err());
        assert!(set_enabled(c, &live, false).is_err());
        assert!(rename_new(&live, &parked).is_err());
        assert_eq!(fs::read(&live)?, b"one");
        assert_eq!(fs::read(&parked)?, b"two");
        fs::write(f.root.join("outside.dll"), b"outside")?;
        assert!(set_enabled(c, &default.join("../outside.dll"), false).is_err());
        assert!(set_enabled(c, &f.root.join("outside.dll"), false).is_err());
        assert!(open_target(c, "../").is_err());
        Ok(())
    }

    #[test]
    fn vise_custom_directories_off_suffix_and_disabled_folder() -> Result<()> {
        let f = Fixture::new();
        f.install_vise();
        let c = &f.config;
        let ini = "\u{feff}[VISE]\r\nPLUGINS_DIR = user\\addons ; other\r\nscripts_dir=user/code # other\nenable_luau_watch=FALSE\n[luau]\nmax_scripts=20\n";
        fs::write(f.root.join("vise.ini"), ini)?;
        let plugins = open_target(c, "plugins")?;
        let scripts = open_target(c, "scripts")?;
        assert_eq!(plugins, f.root.join("user/addons"));
        assert_eq!(scripts, f.root.join("user/code"));
        fs::write(plugins.join("vise-mnk.asi.off"), b"plugin")?;
        fs::write(scripts.join("example.luau.off"), b"script")?;
        fs::create_dir(scripts.join("lib"))?;
        fs::write(scripts.join("lib/ignored.luau"), [])?;
        let state = list(c).vise.unwrap();
        assert!(!state.watch && state.can_toggle && state.enabled);
        assert_eq!(state.scripts.len(), 1);
        assert!(!state.plugins[0].enabled && !state.scripts[0].enabled);
        for (kind, dir, name) in [
            ("plugin", plugins, "vise-mnk.asi"),
            ("script", scripts, "example.luau"),
        ] {
            set_vise_item_enabled(c, kind, name, true)?;
            assert!(dir.join(name).is_file());
            assert!(set_vise_item_enabled(c, kind, name, true).is_err());
            set_vise_item_enabled(c, kind, name, false)?;
            assert!(dir.join(".disabled").join(name).is_file());
            set_vise_item_enabled(c, kind, name, true)?;
        }
        assert_eq!(fs::read_to_string(f.root.join("vise.ini"))?, ini);
        Ok(())
    }

    #[test]
    fn vise_refuses_collisions_unsafe_names_and_unsafe_ini() -> Result<()> {
        let f = Fixture::new();
        f.install_vise();
        let c = &f.config;
        let plugins = open_target(c, "plugins")?;
        fs::create_dir(plugins.join(".disabled"))?;
        fs::write(plugins.join("example.asi.off"), b"one")?;
        fs::write(plugins.join(".disabled/example.asi"), b"two")?;
        assert!(
            list(c)
                .vise
                .unwrap()
                .plugins
                .iter()
                .all(|item| item.conflict)
        );
        for name in [
            "example.asi",
            "..\\bad.asi",
            "../bad.asi",
            "C:bad.asi",
            "x:stream.asi",
            "CON.asi",
            "x.luau",
        ] {
            assert!(set_vise_item_enabled(c, "plugin", name, true).is_err());
        }
        for value in [
            "../escape",
            "folder\\..\\escape",
            "D:\\other",
            "\\\\server\\share",
            "data:stream",
            "D3D12",
            ".",
            "bad. ",
            "",
        ] {
            fs::write(f.root.join("vise.ini"), format!("plugins_dir={value}"))?;
            assert!(open_target(c, "plugins").is_err(), "accepted {value}");
            assert!(list(c).vise.is_none());
        }
        assert_eq!(fs::read(plugins.join("example.asi.off"))?, b"one");
        assert_eq!(fs::read(plugins.join(".disabled/example.asi"))?, b"two");
        Ok(())
    }

    #[test]
    fn vise_checks_proxy_itself_even_after_listing() -> Result<()> {
        let f = Fixture::new();
        f.install_vise();
        let c = &f.config;
        let live = f.root.join(PROXY);
        let parked = f.root.join(PROXY_OFF);
        let original = fs::read(&live)?;
        fs::write(
            f.root.join(".vise-install-manifest.json"),
            serde_json::to_vec(
                &serde_json::json!({"schema": "vise.installer_manifest.v1", "installed_files": [PROXY, "vise_core.dll"]}),
            )?,
        )?;
        set_vise_enabled(c, false)?;
        assert_eq!(fs::read(&parked)?, original);
        assert!(set_vise_enabled(c, false).is_err());
        set_vise_enabled(c, true)?;
        assert!(list(c).vise.unwrap().can_toggle);
        fs::write(&live, b"MZ foreign xinput1_4")?;
        assert!(set_vise_enabled(c, false).is_err());
        assert!(!list(c).vise.unwrap().can_toggle);
        assert_eq!(fs::read(&live)?, b"MZ foreign xinput1_4");
        fs::write(&live, &original)?;
        fs::write(&parked, b"other")?;
        assert!(set_vise_enabled(c, true).is_err());
        assert!(set_vise_enabled(c, false).is_err());
        assert_eq!(fs::read(&live)?, original);
        assert_eq!(fs::read(&parked)?, b"other");
        Ok(())
    }

    #[test]
    fn native_and_vise_parked_suffixes_are_recoverable() -> Result<()> {
        let f = Fixture::new();
        f.install_vise();
        let c = &f.config;
        let parked = c.paths.mods_dir.join("local.dll.OFF");
        fs::write(&parked, b"local")?;
        let live = set_enabled(c, &parked, true)?;
        assert_eq!(live, c.paths.mods_dir.join("local.dll"));
        assert_eq!(fs::read(live)?, b"local");
        let scripts = open_target(c, "scripts")?;
        fs::write(scripts.join("startup.luau.disabled"), b"script")?;
        set_vise_item_enabled(c, "script", "startup.luau", true)?;
        assert_eq!(fs::read(scripts.join("startup.luau"))?, b"script");
        rename_new(&f.root.join(PROXY), &f.root.join(PROXY_DISABLED))?;
        let state = list(c).vise.unwrap();
        assert!(state.watch && state.can_toggle && !state.enabled);
        set_vise_enabled(c, true)?;
        assert!(f.root.join(PROXY).is_file());
        Ok(())
    }

    #[test]
    fn proxy_manifest_must_match_the_current_file() -> Result<()> {
        let f = Fixture::new();
        f.install_vise();
        let live = f.root.join(PROXY);
        let digest = format!("{:x}", Sha256::digest(fs::read(&live)?));
        let manifest = serde_json::json!({"schema": "vise.manage-manifest.v1", "files": [{"path": PROXY, "sha256": digest}]});
        fs::write(
            f.root.join(".vise-manage-manifest.json"),
            serde_json::to_vec(&manifest)?,
        )?;
        assert!(list(&f.config).vise.unwrap().can_toggle);
        let mut bytes = fs::read(&live)?;
        bytes.push(1);
        fs::write(&live, bytes)?;
        assert!(set_vise_enabled(&f.config, false).is_err());
        assert!(live.exists());
        Ok(())
    }

    #[cfg(windows)]
    #[test]
    fn rejects_reparse_points_for_both_files_and_directories() {
        for attrs in [0x10, 0x20, 0x21, 0x12] {
            assert!(!is_reparse_point(attrs));
            assert!(is_reparse_point(attrs | 0x400));
        }
    }

    #[cfg(unix)]
    #[test]
    fn linked_folders_and_files_are_never_followed() -> Result<()> {
        use std::os::unix::fs::symlink;
        let f = Fixture::new();
        f.install_vise();
        let c = &f.config;
        let outside = &c.paths.game_dir;
        let file = outside.join("foreign.asi");
        fs::write(&file, b"keep")?;
        symlink(outside, f.root.join("mods"))?;
        assert!(open_target(c, "default").is_err());
        assert!(set_enabled(c, &f.root.join("mods/foreign.asi"), false).is_err());
        symlink(&file, c.paths.mods_dir.join("alias.asi"))?;
        assert!(extra_dir(c).is_err());
        let plugins = open_target(c, "plugins")?;
        symlink(outside, plugins.join(".disabled"))?;
        assert!(set_vise_item_enabled(c, "plugin", "foreign.asi", true).is_err());
        symlink(outside, f.root.join("linked"))?;
        fs::write(f.root.join("vise.ini"), "scripts_dir=linked/nested")?;
        assert!(open_target(c, "scripts").is_err());
        assert!(!outside.join("nested").exists());
        assert_eq!(fs::read(&file)?, b"keep");
        Ok(())
    }
}
