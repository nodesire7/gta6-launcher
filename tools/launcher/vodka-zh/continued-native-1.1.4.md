# Vodka Continued 1.1.4 原生渲染器的游戏内中文

Native 的 F10 菜单和性能面板通过 `hustler_game.dll` 使用共享的 `larp-overlay` 绘制文字。这里在独立源码副本中应用与 Legacy 相同的[中文绘制补丁](../vodka-continued-zh/vodka-continued-zh-1.0.2.patch)。补丁文件名沿用首次适配版本。两种渲染器可以读取同一份[启动器词库](../vodka-continued-zh/zh-CN.tsv)，新词条保留原文。游戏本身的语言选项独立生效。

## 对应版本与校验

使用 [1.1.4 正式版](https://git.gtahub.st/ClemEsBot1/vodka-continued/releases/tag/vodka-continued-1.1.4)和[同一提交的完整源码](https://git.gtahub.st/ClemEsBot1/vodka-continued/archive/0209b943fd2b52faa66b208bb5c160a4d9d41fc4.zip)。上游构建编号为 `0209b943fd2b-20261229171539`。保留源码根目录的 `crates/` 和 `launcher/`，Native 依赖其中的共享组件和字体。

| 文件 | SHA-256 |
| --- | --- |
| 官方 `vodka-continued-win64.zip` | `53bab274f4f54d1a3e7fbef260e9fb7196be7a64b2b1ca7b32d7426ed1c6f892` |
| 官方 `native/hustler_game.dll`，12,205,568 字节 | `a10e36f01b9f8d08cc9fb18993264f961d0d6e384878b48398758a2678d1c408` |
| 中文绘制补丁 | `38bb8087a354ac2c1eb5923b33b83570cd05defa4ce35973c3da83e10c2d8578` |
| 本次中文 `hustler_game.dll`，12,275,200 字节 | `69c2199394c93a43e3926634a12eaef4178bc8e2f1af08033bf9979a0998349b` |

## 构建

在 Windows x64 上安装 Git、Visual Studio C++ x64 构建工具、Windows SDK 和 rustup。本次使用 Windows SDK 10.0.26100.0 的 x64 DXC。上游声明 Rust 1.98.1，本次用 Rust 1.99.1 MSVC 编译，沿用 `scripts/build-release.ps1` 的 Native 参数。请在本仓库根目录打开 PowerShell 7.4 或更高版本，确保 `dxc.exe` 在 PATH 中。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$zh = (Resolve-Path 'tools/launcher/vodka-continued-zh').Path
$commit = '0209b943fd2b52faa66b208bb5c160a4d9d41fc4'
$source = Join-Path $env:TEMP ('continued-' + [guid]::NewGuid().ToString('N'))
git clone -c core.autocrlf=false --no-checkout https://git.gtahub.st/ClemEsBot1/vodka-continued.git $source
git -C $source checkout --detach $commit
if ((git -C $source rev-parse HEAD) -ne $commit) { throw 'Unexpected source commit' }
$patch = Join-Path $zh 'vodka-continued-zh-1.0.2.patch'
if ((Get-FileHash $patch).Hash -ne '38bb8087a354ac2c1eb5923b33b83570cd05defa4ce35973c3da83e10c2d8578') { throw 'Unexpected patch' }
git -C $source apply --check $patch
git -C $source apply $patch

$toolchain = '1.99.1-x86_64-pc-windows-msvc'
rustup toolchain install $toolchain --profile minimal
Set-Location (Join-Path $source 'native')
$env:DXC = (Get-Command dxc.exe).Source
$env:CARGO_TARGET_DIR = Join-Path $source 'native\target'
$env:RUSTFLAGS = $null
$cargoHome = $env:CARGO_HOME ?? (Join-Path $env:USERPROFILE '.cargo')
$env:CARGO_ENCODED_RUSTFLAGS = @(
  "--remap-path-prefix=$env:USERPROFILE=home"
  "--remap-path-prefix=$cargoHome=cargo"
  "--remap-path-prefix=$source=vodka"
  "--remap-path-prefix=$env:CARGO_TARGET_DIR=target"
  '-Clink-arg=/PDBALTPATH:%_PDB%'
) -join [char]31
$env:CFLAGS_x86_64_pc_windows_msvc = "/d1trimfile:$source\"
$env:CXXFLAGS_x86_64_pc_windows_msvc = $env:CFLAGS_x86_64_pc_windows_msvc
cargo "+$toolchain" build --release --locked --target x86_64-pc-windows-msvc -p hustler-game --lib
$dll = Join-Path $env:CARGO_TARGET_DIR 'x86_64-pc-windows-msvc\release\hustler_game.dll'
Get-FileHash $dll -Algorithm SHA256
```

在依赖已缓存的环境可追加 `--offline`。链接器时间戳和工具链会影响哈希。上表记录的是本次实测文件。用 `dumpbin /exports` 和 `dumpbin /dependents` 对照官方 DLL。本次两者为 x64，均只导出序号 1 的 `hustler_start`，依赖的 32 个 DLL 名称相同。

## 测试与使用

在同一会话中运行下列测试。测试复用[构建脚本](../vodka-continued-zh/build-overlay.ps1)中 `Add-OverlayTests` 的词库用例。

```powershell
$env:LARP_ZH_OVERLAY = Join-Path $zh 'zh-CN.tsv'
cargo "+$toolchain" test --release --locked --target x86_64-pc-windows-msvc -p hustler-pc --lib -- panels::menu::view::tests::pointer_uses_the_same_geometry_as_the_rendered_tabs panels::tests::f9_uses_the_native_header_in_the_same_raster_and_keeps_the_menu_clear
$env:LARP_ZH_OVERLAY = $null
Set-Location $source
$tests = 'crates/larp-overlay/tests'
Copy-Item (Join-Path $zh 'zh-CN.tsv') "$tests/launcher-zh.tsv"
$code = Get-Content (Join-Path $zh 'build-overlay.ps1') -Raw -Encoding utf8
$start = $code.IndexOf('use larp_overlay::zh_overlay::localized;')
$end = $code.IndexOf("'@", $start)
Set-Content "$tests/launcher_dictionary.rs" $code.Substring($start, $end - $start) -Encoding utf8NoBOM
$env:CARGO_TARGET_DIR = Join-Path $source 'overlay-tests-target'
cargo "+$toolchain" test --locked --target x86_64-pc-windows-msvc -p larp-overlay
```

本次共享界面测试通过 74 项，词库匹配与中文测量、绘制、英文回退测试通过 2 项。Native 两项用例分别检查 F10 标签点击坐标与 F9 面板的绘制和避让。这些测试不启动游戏，实机显示仍需单独确认。

保留官方 `native/`。中文启动器要从独立的同级目录启动同版本工具副本，配套使用中文 DLL、`--hosted` 和指向合并词库的 `LARP_ZH_OVERLAY`。切换 DLL 后，Native 可能重新准备缓存。原版快捷方式继续使用官方组件。下一版须重新核对源码、工具和二进制文件的匹配关系。

## 许可与署名

上游 `native/Cargo.toml` 声明 `GPL-3.0-or-later`。感谢 CoinTosser、Hustler、VODKA、larp 和 Continued 贡献者。中文绘制补丁与词库由 A-FEI- / GBTGame 整合。分发修改版时请同时提供对应完整源码、补丁、词库和构建说明，保留源码内 `native/LICENSE`、`native/NOTICE.md`、`native/CREDITS.md` 和 `native/THIRD-PARTY-LICENSES.txt` 的许可与署名。
