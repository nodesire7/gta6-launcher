# GTA6 中文启动器（独立仓库）

本分支为 **GTA6 中文启动器 v2.37.2**。启动器使用 Vodka Continued 1.1.5 的官方界面与后端，保留多线路管理、独立汉化和 GBTGame 工具。各线路的发行包从自己的上游下载。

[查看本次审查与验收记录](tools/launcher/vodka/GUI-REVIEW.md)

v2.37.2 内置 Continued 1.1.5 的 Native 和 Legacy 第二版中文包，新增 472 条译文，涵盖首次启动、着色器进度、性能建议及手柄操作。开启游戏内中文后，从中文启动器进入游戏即可使用。可在「线路 → 游戏内中文」分别检查两种渲染器，或点击「修复中文」。[词库、自定义翻译和构建说明](tools/launcher/vodka-continued-zh/README.md)

## 下载

- 稳定版本：[Releases](../../releases/latest)，文件为 `GTA6-Launcher-vX.Y.Z.exe` 与 `SHA256SUMS.txt`。
- 「线路 → 中文启动器 → 检查更新」使用本仓库的稳定发布。底部 Continued 版本菜单只更新当前线路。

## 显卡与线路推荐

| 显卡 | 首选 | 次选 |
| --- | --- | --- |
| NVIDIA | Vodka Continued | More Better |
| AMD | VIctory Bogdy | — |

已手动选择的线路保持置顶。首次使用时，启动器按推荐顺序选择已安装的线路。推荐线路都未安装时，继续使用已检测到的其他线路。没有可用线路时，默认显示首选线路，安装由你确认。

## 独立线路

打开「线路 → 独立线路」，选定项目及版本后点击「独立安装」。安装完成后在同一页启动。底栏「开始游戏」继续使用当前常规线路。四条独立线路不参与常规线路的显卡推荐，也不自动导入其他引擎的存档、按键文件或模组。独立程序本身仍可能按各自规则迁移旧数据。

| 项目与核验版本 | 安装目录 | 首次使用 |
| --- | --- | --- |
| [EngineHook 3.3](https://git.gtahub.st/SavageCore/EngineHook/releases/tag/3.3) 和 [3.3.1-zh](https://git.gtahub.st/Canglangzi/EngineHook_V2/releases/tag/v3.3.1-zh) | `EngineHook` 下的 `nvidia`、`amd`、`standard` 和 `zh` | 先确认磁盘空间，再打开 EngineHook 手动准备。选择不同版本时请分别确认缓存位置。 |
| [Darner v2026.12.30.01](https://git.gtahub.st/TrustNo1/Darner/releases/tag/v2026.12.30.01) | `Darner` | 选择游戏目录后启动，在独立控制台确认运行库。 |
| [Tequila v1.0.0](https://github.com/recompdev/tequila/releases/tag/v1.0.0) | `Tequila` | 在 Runtimes 安装运行库，在 Play 打开 Native PC renderer。默认使用 Classic。 |
| [Suspect Native v3.2.0](https://github.com/DKSus17/Suspect/releases/tag/v3.2.0) | `Suspect-Native` | 官方启动器与 Native 引擎包一同下载。在 Library → Versions 选择 SUSPECT NATIVE 安装，保留同目录引擎包。 |

EngineHook 为各变体分别管理 `data/cache`、`data/saves` 和 `data/mods`。首次完整转换约需 **190 GB**，可能超过 45 分钟。已有进度可在原变体继续。移动过缓存的用户请在 EngineHook 内核对实际位置。3.3 支持 VISE、ASI、DLL，请核对插件版本。NVIDIA 版为实验版。中文核心包需另行准备可选的画质和帧生成组件。仅有源码的版本不会作为可安装更新推荐。

「检查新版」会核对上游正式包。安装和打开使用已收录的文件及 SHA-256 校验值。上游自行更新后如果摘要发生变化，可点击「安装目录」检查文件。启动器会保留已有目录，等待对应版本适配。Tequila 和 Suspect 支持从同一版本的 GTA HUB 镜像补取文件。

## VIctory Bogdy

[官方发行页](https://victorybogdy.xyz/git/victory-bogdy/victory-bogdy/releases/tag/v3.4.1)提供引擎及分卷，[Radicle 源码说明](https://radicle.network/nodes/oak.radicle.garden/rad%3AzAcnoYcDAjaT2pVwiEwrtdHZ2DRk)列出校验值。当前已适配 AMD 引擎 3.4.1 及上游启动器 2.11.0 对应的安装要求。首次运行可能需要约 12 GB 和 25 分钟准备，升级时保留旧目录为同级 `Larp-Victory.previous-…`。新版使用自己的存档和缓存，请先检查迁移结果和键位，再处理旧目录或安装模组。

分卷下载会复用已验证的文件。网络缓慢时可将四个官方原名分卷 `.zip.001` 至 `.zip.004` 放入 `%LOCALAPPDATA%\GBTGame\Launcher\runtime-cache\victory`，再从线路页安装或更新。仍需联网读取目录和校验清单。切勿自行解压覆盖现有运行环境。

## 线路统一代理

在「线路 → 线路统一代理」选择连接方式。中文启动器检查版本、获取发布信息与 SHA-256、下载更新包和各线路的更新共用此设置。运行库、中文包、修改器、其他扩展及 VIrage 也会使用已保存的代理。

| 连接方式 | 行为 |
| --- | --- |
| 系统代理（默认） | 遵循 Windows 代理和例外规则。 |
| FastGithub（内置） | 仅为 GitHub 及附件域名的 HTTPS 443 请求优选 IP。其他站点遵循系统代理。无需安装证书或更改系统配置。 |
| 自动选择 | 优先使用系统代理。若 Windows 对 GitHub 直连，则启用内置 FastGithub，并对支持镜像的下载测速择优。 |
| 直接连接 | 跳过系统代理、内置加速和镜像。 |
| 自定义 HTTP / SOCKS | 所有站点使用指定地址。支持 HTTP、SOCKS4、SOCKS4A、SOCKS5 和 SOCKS5H。 |

自定义代理示例为 `http://127.0.0.1:7890` 和 `socks5h://127.0.0.1:1080`。用 `socks://` 或 `socks5h://` 让代理解析域名。认证信息由 Windows DPAPI 按当前用户加密，界面只回显地址。切换并保存其他连接方式会移除已保存的自定义地址与凭据。

「测试连接」只测试草稿。保存后新请求使用新配置，进行中的下载沿用原配置。检查失败会提示重试。浏览器外链和游戏联网沿用各自的设置。

## Continued 1.1.5

- 在「设置 → 图形 → 渲染器」选择 Native 或 Legacy。已使用 Legacy 的玩家可保留当前选择。Native 首次使用或组件变化时可能重新准备着色器，启动前会备份存档。路径追踪需用 Legacy。
- 「多人游戏」提供 FasterMP 的安装和启用选项。需要玩家主动操作。版本菜单提供稳定版和测试版渠道，首次安装使用稳定版。1.1.4 起安装及修复会包含配套的 Native 工具。
- 「系统 → 运行库」可直接打开「线路统一代理」。运行库下载沿用系统、自定义、FastGitHub 或直连设置。已知大小且支持分段的 16 MiB 以上文件最多使用三路连接。单次任务中断流可继续，临时网络错误最多重试两次。不支持分段时回退为整包下载。手动批量安装时单项失败会继续处理其余组件，最后汇总。
- 有固定 SHA-256 的官方压缩包经校验后保存在 `%LOCALAPPDATA%\GBTGame\Launcher\runtime-cache`，复用时再次校验。首次安装和后续修复共享 Direct3D 12 SDK 缓存。缓存占用磁盘空间，可在退出启动器后清理。取消或退出后不保留未下载完的分段。

## VODKA 游戏内中文

[Vodka Continued 的独立中文包](tools/launcher/vodka-continued-zh/README.md)按官方程序 SHA-256 和构建号配对。自定义译文可放在 %LOCALAPPDATA%\GBTGame\Launcher\vodka-continued-zh\zh-CN.user.tsv。

v2.37.2 内置 Continued 1.1.1 至 1.1.5 的 Legacy 中文程序及 1.1.4、1.1.5 的 Native 中文组件。请从中文启动器的「开始游戏」启动。原版启动器及原版 native 目录保留，直接运行原版程序不会加载独立中文包。

Native 和 Legacy 共用同一份独立词库，在「线路 → 游戏内中文」分别检查准备状态。新正式版的中文组件由两个独立的 GitHub Actions 工作流构建，启动器在后台按官方核心摘要匹配下载并缓存。Native 还会验证官方目录的九个文件，仅在独立目录加载中文组件。中文包暂未发布或校验失败时，界面会提示对应渲染器的状态，允许先用原版启动。可点击「修复中文」重试。未收录的词条保留原文。

检查版本、获取 SHA-256 校验文件或请求更新包时，若连接在收到响应前意外中断，启动器会按原代理设置最多重试两次。启动时只使用通过校验的本地文件。后续上游版本缺少对应中文包时，启动器在后台修复，在线路页显示进度。此时可先使用官方原版，中文包就绪后下次启动自动加载。同一版本的同一份官方程序不会并行重复下载中文包。

若中文包晚于上游发布或临时断网，保持启动器打开即可。首次失败后会在 1 分钟后重试，之后间隔为 5 分钟、15 分钟，再每 30 分钟重试。配套文件通过校验后停止。也可以在「线路」页点击「修复中文」立即重试，或保存新的代理设置触发检查。

从中文启动器运行 VODKA 即可加载独立词库。更新或回退时会匹配对应版本的中文程序，未翻译的新内容保留英文。已通过其他方式更新的玩家也可以在线路页点击「修复中文」。详见[自定义词库和自动构建说明](tools/launcher/vodka-zh/README.md)。

## 功能概览

- 采用 Vodka Continued 官方整页滚动界面，支持命名配置、显存估算和 VIrage 性能测试。
- 支持[八条常规线路](zh-cn/README.md#routes)和[四条独立线路](#独立线路)。在「线路」页选择线路后，可直接打开对应的上游发行页。
- 图形与引擎设置（含 VODKA、More Better 各自的设置表），**每条线路的设置独立保存**，切换线路时设置页随之切换。
- 运行库下载与 SHA-256 校验（DLSS / Frame Generation / DLSS 5 神经渲染 / Reflex 2 Frame Warp 等）。
- 「修改器 → 游戏修改器」列出 Menyoo DX12、WorldSmith、Kerosene 和 GTA6Master-Vodka。各项会显示当前线路的支持情况。联机组件和数据修复放在「配套工具」，VISE、ViceHook 等放在「脚本加载器与其他扩展」。旧版 Steam 大厅和 GBT 联机页暂未迁移。
- 存档备份/恢复、存档导入、快速开始快捷方式、中文说明与日志导出。

## 目录

- `tools/launcher/`：C# 启动器工具（`build.ps1` 会编译成 `obj/GbtTools.exe` 并内嵌进 Tauri 启动器）以及 Tauri 界面 `tools/launcher/vodka/continued-official/launcher/`。
- `zh-cn/`：中文说明、截图、二维码资源。
- `LICENSE`：授权协议。

## 构建（Windows 10/11 x64）

依赖：.NET Framework 4.8（系统自带 `csc.exe`）、Node.js、pnpm、Rust 1.99.1（`rustup toolchain install 1.99.1-x86_64-pc-windows-msvc`）、Python 3 和 PyInstaller、Visual Studio C++ 编译工具及 Windows SDK。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\launcher\build.ps1
```

产物：`tools\launcher\bin\GTA6中文启动器.exe`。
要在离线时使用 VODKA v0.9.0 和 v0.9.1 游戏内中文，请按[中文运行时构建说明](tools/launcher/vodka-zh/README.md)准备文件，并将 `-VodkaZhRuntime090 <文件路径>` 和 `-VodkaZhRuntime091 <文件路径>` 传给构建脚本。

若要内置 Continued 1.1.1 中文程序，将[与上游文件匹配的独立中文 EXE](../../releases/tag/vodka-continued-zh-1.1.1)通过 `-VodkaContinuedZhRuntime111 <文件路径>` 传给构建脚本。要内置 [Continued 1.1.2 中文程序](../../releases/tag/vodka-continued-zh-1.1.2)，请使用 `-VodkaContinuedZhRuntime112 <文件路径>`。[Continued 1.1.3 中文程序](../../releases/tag/vodka-continued-zh-1.1.3) 使用 `-VodkaContinuedZhRuntime113 <文件路径>`。[Continued 1.1.4 中文程序](../../releases/tag/vodka-continued-zh-1.1.4) 使用 `-VodkaContinuedZhRuntime114 <文件路径>`，另可传入 `-VodkaContinuedNativeZh114 <文件路径>` 内置[独立 Native 中文组件](tools/launcher/vodka-zh/continued-native-1.1.4.md)。1.1.5 的两个独立参数分别为 `-VodkaContinuedZhRuntime115` 与 `-VodkaContinuedNativeZh115`，对应 [Legacy 中文 EXE](https://github.com/nodesire7/gta6-launcher/releases/tag/vodka-continued-zh-1.1.5-r2) 与 [Native 中文 ZIP](https://github.com/nodesire7/gta6-launcher/releases/tag/vodka-continued-native-zh-1.1.5-r2)。这些参数可以同时传入，脚本会校验 SHA-256。

构建过程会从上游下载 GPL 源码与校验过的运行库（SDL、WorldSmith 热修数据等），请保持网络可用。
