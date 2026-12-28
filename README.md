# GTA6 中文启动器（独立仓库）

本分支为 **GTA6 中文启动器 v2.35.4**。启动器使用 Vodka Continued 1.1.1 的官方界面与后端，保留多线路管理、独立汉化和 GBTGame 工具。各线路的发行包从自己的上游下载。

[查看本次审查与验收记录](tools/launcher/vodka/GUI-REVIEW.md)

## 下载

- 稳定版本：[Releases](../../releases/latest)，文件为 `GTA6-Launcher-vX.Y.Z.exe` 与 `SHA256SUMS.txt`。
- 「线路 → 中文启动器 → 检查更新」使用本仓库的稳定发布。底部 Continued 版本菜单只更新当前线路。

## 显卡与线路推荐

| 显卡 | 首选 | 次选 |
| --- | --- | --- |
| NVIDIA | Vodka Continued | More Better |
| AMD | VIctory Bogdy | — |

已手动选择的线路保持置顶。首次使用时，启动器按推荐顺序选择已安装的线路。推荐线路都未安装时，继续使用已检测到的其他线路。没有可用线路时，默认显示首选线路，安装由你确认。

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

## VODKA 游戏内中文

[Vodka Continued 的独立中文包](tools/launcher/vodka-continued-zh/README.md)按官方程序 SHA-256 和构建号配对。自定义译文可放在 %LOCALAPPDATA%\GBTGame\Launcher\vodka-continued-zh\zh-CN.user.tsv。

v2.35.4 内置 Continued 1.1.1、1.1.2 和 1.1.3 的中文程序。检查版本、获取 SHA-256 校验文件或请求更新包时，若连接在收到响应前意外中断，启动器会按原代理设置最多重试两次。启动时只使用通过校验的本地文件。后续上游版本缺少对应中文包时，启动器在后台修复，在线路页显示进度。此时可先使用官方原版，中文包就绪后下次启动自动加载。同一版本的同一份官方程序不会并行重复下载中文包。

若中文包晚于上游发布或临时断网，保持启动器打开即可。首次失败后会在 1 分钟后重试，之后间隔为 5 分钟、15 分钟，再每 30 分钟重试。配套文件通过校验后停止。也可以在「线路」页点击「修复中文」立即重试，或保存新的代理设置触发检查。

从中文启动器运行 VODKA 即可加载独立词库。更新或回退时会匹配对应版本的中文程序，未翻译的新内容保留英文。已通过其他方式更新的玩家也可以在线路页点击「修复中文」。详见[自定义词库和自动构建说明](tools/launcher/vodka-zh/README.md)。

## 功能概览

- 采用 Vodka Continued 官方整页滚动界面，支持命名配置、显存估算和 VIrage 性能测试。
- 支持[八个线路入口](zh-cn/README.md#routes)。在「线路」页选择线路后，可直接打开对应的上游发行页。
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

若要内置 Continued 1.1.1 中文程序，将[与上游文件匹配的独立中文 EXE](../../releases/tag/vodka-continued-zh-1.1.1)通过 `-VodkaContinuedZhRuntime111 <文件路径>` 传给构建脚本。要内置 [Continued 1.1.2 中文程序](../../releases/tag/vodka-continued-zh-1.1.2)，请使用 `-VodkaContinuedZhRuntime112 <文件路径>`。[Continued 1.1.3 中文程序](../../releases/tag/vodka-continued-zh-1.1.3) 使用 `-VodkaContinuedZhRuntime113 <文件路径>`。三个参数可以同时传入，脚本会校验 SHA-256。

构建过程会从上游下载 GPL 源码与校验过的运行库（SDL、WorldSmith 热修数据等），请保持网络可用。
