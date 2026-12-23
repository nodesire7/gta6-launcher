# VODKA v0.9.0 独立中文覆盖表

启动器在首次启动时将内置的 `zh-CN.tsv` 写入 `%LOCALAPPDATA%\GBTGame\Launcher\vodka-zh\<版本>`，由独立的 `vodka-zh.exe` 通过 `LARP_ZH_OVERLAY` 读取。官方 `vodka.exe` 保持原样。其他线路使用各自的启动方式。

## 适配版本

- **v0.9.0** 支持随启动器内嵌的 `VodkaZhRuntime090` 或同版本本地缓存，无需另行联网。覆盖平滑帧间隔、纹理锐度、16x 各向异性过滤、全细节反射、色彩滤镜、八项 DLSS 5 调节、性能面板快捷键和飞机操控。
- **v0.8.1** 仍可使用原来的独立资源包。回退时会重新核对版本和文件。
- 启动前检查官方版本、文件长度和 SHA-256，再核对该版本对应的中文运行时。缺少匹配资源、校验失败或遇到未知版本时，启动器使用官方程序。目录内的旧中文程序不会代替新版。

## 词条格式

覆盖表共 643 行，其中 592 条精确匹配，51 条模板。F10 设置菜单、性能面板、提示和警告使用同一套词条。未匹配的内容保留英文。

- 精确匹配行使用 `英文原文<TAB>中文译文`。
- 模板行使用 `英文模板<TAB>中文模板<TAB>p`。英文中的 `{}` 表示变量，中文中的 `{0}`、`{1}` 等按编号引用。捕获的设置名称与单位会继续查询覆盖表。

## 构建

独立中文运行时基于 [VODKA v0.9.0](https://github.com/skuza-oss/vodka/tree/e71f45ab581e2a6e4562e3dd4413ee72a29add5b)，沿用 GPL-3.0-or-later。本目录的 [vodka-zh-0.9.0.patch](./vodka-zh-0.9.0.patch) 仅调整 `larp-overlay` 的文字测量、绘制、Windows 中文字体回退和对应测试。使用完整源码包 `vodka-zh-0.9.0-source.zip` 时可跳过克隆与应用补丁步骤。

Windows x64 编译环境需要 Git、Rustup、MSVC C++ 工具链和含 DXC 的 Windows SDK。从中文启动器仓库根目录运行下列 PowerShell 命令。上游源码与产物会放在仓库旁的独立目录。

```powershell
$launcher = (Get-Location).Path
$patch = Join-Path $launcher 'tools/launcher/vodka-zh/vodka-zh-0.9.0.patch'
$work = Join-Path (Split-Path $launcher -Parent) 'vodka-zh-0.9.0'
git -c core.autocrlf=false clone --depth 1 --branch v0.9.0 https://github.com/skuza-oss/vodka.git $work
if ($LASTEXITCODE -or (git -C $work rev-parse HEAD) -ne 'e71f45ab581e2a6e4562e3dd4413ee72a29add5b') { throw '上游版本不匹配' }
git -C $work apply --check $patch
if ($LASTEXITCODE) { throw '无法应用补丁' }
git -C $work apply $patch
if ($LASTEXITCODE) { throw '应用补丁失败' }
Set-Location -LiteralPath $work
rustup toolchain install 1.99.1-x86_64-pc-windows-msvc --profile minimal
$env:CARGO_TARGET_DIR = Join-Path $work 'target'
$env:RUSTFLAGS = '-C target-cpu=x86-64-v3'
$env:VODKA_BUILD_ID = 'e71f45ab581e-20261222201842'
cargo +1.99.1-x86_64-pc-windows-msvc build --release --locked -p larp --bin vodka
if ($LASTEXITCODE) { throw '运行时编译失败' }
cargo +1.99.1-x86_64-pc-windows-msvc test --locked -p larp-overlay
if ($LASTEXITCODE) { throw '覆盖层测试失败' }
$runtime = Join-Path $work 'vodka-zh-0.9.0.exe'
Copy-Item -LiteralPath target/release/vodka.exe -Destination $runtime
Get-Item -LiteralPath $runtime | Select-Object Length
Get-FileHash -LiteralPath $runtime -Algorithm SHA256
```

本次构建使用 release 配置和 fat LTO，未使用官方 PGO 训练数据。中文文件长度为 38,953,472 字节，SHA-256 为 `c2902671bd3a406c08f19d870eb2d3dcf7d7ace4a045abd266420527565b205f`。不同环境下文件哈希可能不同。打包前先核对构建来源和版本，必要时只更新 [VodkaZh.cs](../VodkaZh.cs) 和 [运行时测试](../vodka/launcher/tests/vodka_zh_runtime.py) 中 v0.9.0 的中文运行时长度和 SHA-256，保留官方文件校验值。

另开 PowerShell 窗口，在中文启动器仓库根目录构建并测试，避免沿用上游编译所用的环境变量。

```powershell
$runtime = (Resolve-Path '../vodka-zh-0.9.0/vodka-zh-0.9.0.exe').Path
pwsh -File tools/launcher/build.ps1 -VodkaZhRuntime090 $runtime
if ($LASTEXITCODE) { throw '启动器构建失败' }
python tools/launcher/vodka/launcher/tests/vodka_zh_runtime.py
```

测试默认从本机的 VODKA 主线目录读取官方文件，可用 `GBT_VODKA_OFFICIAL` 指向解压后的官方 `vodka.exe`。测试仅在临时目录中安装副本。省略构建参数 `-VodkaZhRuntime090` 时，启动器只在本地已有匹配中文副本的情况下启用 v0.9.0 汉化。
