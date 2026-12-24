use std::{env, fs, path::PathBuf};

fn emit_shipped_shaders() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let mut code = String::new();
    for (symbol, file) in [
        ("SHIPPED_SHADERS", "shipped-shaders.txt"),
        ("RELEASE_SHADERS", "release-shaders-0.7.0.txt"),
        ("RELEASE_SHADERS_V090", "release-shaders-0.9.0.txt"),
        ("RELEASE_SHADERS_V092", "release-shaders-0.9.2.txt"),
    ] {
        let list = manifest_dir.join("../..").join(file);
        println!("cargo:rerun-if-changed={}", list.display());
        let manifest = fs::read_to_string(list).unwrap();
        let mut names: Vec<_> = manifest.lines().filter(|name| !name.is_empty()).collect();
        names.sort_unstable();
        names.dedup();
        code.push_str(&format!("pub(crate) const {symbol}: &[&str] = &[\n"));
        for name in names { code.push_str(&format!("    {name:?},\n")); }
        code.push_str("];\n");
    }
    fs::write(out_dir.join("shipped_shaders.rs"), code).unwrap();
}

/// Loads every static import from System32 (`LOAD_LIBRARY_SEARCH_SYSTEM32`),
/// never from the launcher's folder, where game mods may have left their own
/// `winmm.dll` or `dxgi.dll`. Windows applies it before `main`, which limits
/// later loads itself (see src/platform/windows/dll_search.rs).
fn limit_imports_to_system32() {
    let target = |key: &str| env::var(key).unwrap_or_default();
    if target("CARGO_CFG_TARGET_OS") == "windows" && target("CARGO_CFG_TARGET_ENV") == "msvc" {
        println!("cargo:rustc-link-arg-bin=larp-launcher=/DEPENDENTLOADFLAG:0x800");
    }
}

fn main() {
    println!("cargo:rerun-if-changed=icons/icon.ico");
    // Release identity checked by scripts/build-release.ps1 (see apps/larp/build.rs).
    println!("cargo:rerun-if-env-changed=VODKA_BUILD_ID");
    let id = env::var("VODKA_BUILD_ID").ok().filter(|v| !v.is_empty());
    println!("cargo:rustc-env=VODKA_BUILD_ID={}", id.as_deref().unwrap_or("dev"));
    emit_shipped_shaders();
    limit_imports_to_system32();
    tauri_build::build();
}
