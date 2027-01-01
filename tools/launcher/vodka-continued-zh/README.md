# Vodka Continued 独立中文运行时

选择 Vodka Continued 线路后，启动器会检查游戏内中文是否就绪。启动器保留上游的 `vodka-continued.exe`，把校验通过的中文程序放在同目录的 `vodka-continued-zh.exe`。Legacy 和 Native 通过同一份词库复用已有翻译，遇到新词条时保留原文。

## 词库与本地修改

内置词库 [zh-CN.tsv](zh-CN.tsv) 共 3,434 条，含 347 条可带参数的模板。启动器通过 `LARP_ZH_OVERLAY` 指向合并后的 UTF-8 词库。Continued 的 [文字绘制补丁](vodka-continued-zh-1.0.2.patch) 在测量、换行、截断和绘制前应用翻译，并使用 Windows 中文字体补充缺失字形。

自定义翻译请写到 `%LOCALAPPDATA%\GBTGame\Launcher\vodka-continued-zh\zh-CN.user.tsv`。每行填写原文和译文，中间用一个制表符隔开，文件使用 UTF-8，最大 2 MB。同名词条优先使用本地译文。启动器在修复或启动时重新生成旁边的 `zh-CN.tsv`，请保留单独的 `.user.tsv` 文件。

## Continued 1.1.5 的提示与中文包修订

v2.37.2 为首次启动、着色器检查和准备、显存提醒、画面设置及手柄操作补齐了提示。[提示补丁](continued-prompts.patch) 让性能栏保留译文后方的读数和建议，F10 面板逐项翻译后再合并。Native 的启动失败对话框也使用共享词库，诊断日志保留原文。

两个构建工作流手动运行时可填写完整上游标签和可选修订号（例如 `r2`）。修订只加在发布标签末尾，文件名依旧按版本和官方核心摘要识别。启动器把修订包与旧缓存分开校验。既有发布保留，定时构建新版时修订号留空。

## Native 渲染器

Continued 1.1.4 起默认使用 Native。它通过 `hustler_game.dll` 绘制 F10 菜单和性能面板。Legacy 用的 `vodka-continued-zh.exe` 只覆盖 Legacy。两种渲染器复用上面的词库，旧词条继续显示中文，新词条保留原文。游戏本身的语言选项单独生效。

[Native 自动构建](../../../.github/workflows/vodka-continued-native-zh.yml) 每小时第 12 和 42 分钟单独检查正式版，也支持手动输入完整标签。即使已有 Legacy 中文包，仍会为缺少 Native 中文包的最新正式版执行独立构建。工作流只在默认分支 `main` 运行。构建与发布权限分离，中文包以预发布形式上传，保留启动器的 Latest 位置。

本地构建以 [1.1.5](https://git.gtahub.st/ClemEsBot1/vodka-continued/releases/tag/vodka-continued-1.1.5) 为例。使用与下文相同的 Windows 构建环境，指定 `-Native` 并准备两个空目录。

```powershell
pwsh -NoProfile -File tools/launcher/vodka-continued-zh/build-overlay.ps1 -Native -Tag vodka-continued-1.1.5 -WorkDir .\native-work -OutDir .\native-pack
```

脚本核对官方标签、两个 EXE 构建编号、Windows 包摘要和源码提交，运行中文词库、文字绘制与 Native 面板测试。在原生工作区编译同一次发布的中文 DLL。发布标签为 `vodka-continued-native-zh-<版本>`，附件名含官方 `vodka-continued.exe` 的 SHA-256。

- 程序 ZIP 只包含 `hustler_game.dll` 和 `manifest.json`。清单中的 `version`、`core`、`localized` 和 `files` 分别对应上游版本、官方核心摘要、中文 DLL 摘要和原版 `native/` 下九个文件的摘要。
- 配套的 `-source.zip` 含完整补丁后源码、共享词库、测试、构建脚本和 `BUILD.txt`。手动构建时请保留根目录的共享组件，勿重复应用补丁。
- 启动器单独放置中文副本。不要把 DLL 覆盖到官方 `native/`，也不要用旧版中文 DLL 搭配新版引擎。

## Legacy 匹配官方版本

| 上游正式版 | 官方构建编号 | 官方 `vodka-continued.exe` 字节数 | 官方程序 SHA-256 |
| --- | --- | ---: | --- |
| [1.1.2](https://git.gtahub.st/ClemEsBot1/vodka-continued/releases/tag/vodka-continued-1.1.2) | `8d539d402e1c-20261227032149` | 41,742,336 | `1cea9e15cf47e930297e5386fab7e66aac7677a175269cd1683990597d12654f` |
| [1.1.1](https://git.gtahub.st/ClemEsBot1/vodka-continued/releases/tag/vodka-continued-1.1.1) | `aeb1a96139ed-20261226011308` | 40,763,392 | `6f61e79bbba9353613f206ed05c78e200d4d56f3ad1a351ea3d859d420bea131` |
| [1.0.2](https://git.gtahub.st/ClemEsBot1/vodka-continued/releases/tag/vodka-continued-1.0.2) | `b585238aa3ea-20261224215714` | 40,568,320 | `275ab512ab7f507ea26ed8a25ec9fa61727b102b6615cd6d3289751a6b6f2453` |

安装时会核对上游 Windows ZIP 的大小、`SHA256SUMS.txt`、官方启动器版本和两个官方 EXE 的构建编号。中文包单独按以下规则匹配。

1. 读取本地官方程序的版本、SHA-256 和构建提交前 12 位。
2. 在 `nodesire7/gta6-launcher` 的 `vodka-continued-zh-<版本>` 发行页寻找文件 `vodka-continued-zh-<版本>-<官方程序 SHA-256>.exe`。例如 [1.0.2 中文包](https://github.com/nodesire7/gta6-launcher/releases/tag/vodka-continued-zh-1.0.2) 固定校验中文程序大小 40,242,176 字节和 SHA-256 `4f4aac0649e8908873f73f694ccebc1471cdc87522cddef4b3c6af8188a21ca7`。
3. 校验中文程序的 SHA-256、长度和构建提交。缓存位于 `%LOCALAPPDATA%\GBTGame\Launcher\vodka-continued-zh\<版本>\`。后续启动会检查缓存和校验记录，遇到不匹配的旧版文件时拒绝使用。

## 本地构建 Legacy 1.1.1

在独立 Windows x64 构建环境中准备 PowerShell 7.4 或更高版本、Git、Rustup、Visual Studio C++ 工具和带 DXC 的 Windows SDK。构建过程会编译上游代码，使用无需发布凭据的环境。以下命令从仓库根目录运行，两个目标目录需要为空或尚未创建。

```powershell
rustup toolchain install 1.99.1-x86_64-pc-windows-msvc --profile minimal
pwsh -NoProfile -File tools/launcher/vodka-continued-zh/build-overlay.ps1 -Tag vodka-continued-1.1.1 -WorkDir .\work -OutDir .\pack
```

[构建脚本](build-overlay.ps1) 获取正式标签与官方 Windows 包，验证版本和构建提交后应用中文补丁。它还按上游固定的 SHA-256 获取 FidelityFX SDK 文件，保留 FSR 3.1 插帧修复。已有完整 SDK 时可通过 `LARP_FFX_DIR` 指定包含 `Kits` 的目录。库测试、词库测试、中文渲染测试和正式构建通过后，`pack` 中会生成配套 EXE 和对应的 `-source.zip`。源码包包含补丁、词库、SDK 输入和构建说明。

如已编译启动器助手，执行以下离线检查可以验证中文程序选择、用户译文、损坏缓存和官方文件完整性。检查过程只操作临时目录，不会启动游戏。

```powershell
$asset = (Get-ChildItem -LiteralPath .\pack -Filter '*.exe').FullName
powershell.exe -NoProfile -File tools/launcher/vodka/launcher/tests/vodka-continued-zh.ps1 -Helper .\tools\launcher\obj\GbtTools.exe -OfficialZip .\work\vodka-continued-win64.zip -Localized $asset
```

## Legacy 自动发布

[Continued 工作流](../../../.github/workflows/vodka-continued-zh.yml) 必须位于 GitHub 默认分支，且当前只允许 `nodesire7/gta6-launcher` 的 `main` 分支运行。保持 `main` 为默认分支，并启用 GitHub Actions。若修改默认分支，需同步调整工作流的分支条件。

工作流计划在每小时第 8 和 38 分钟检查最新正式版，跳过草稿、预发布和已存在的中文发行标签。实际执行时间可能延后。在 Actions 页面手动运行时可填完整标签，例如 `vodka-continued-1.1.2`。构建任务只有读取权限，发布任务需要 `contents: write`。中文包以预发布形式上传，设置 `--latest=false`，保留启动器正式版的 Latest 位置。
