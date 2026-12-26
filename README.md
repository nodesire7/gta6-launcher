# GTA6 中文启动器（独立仓库）

本分支为 **GTA6 中文启动器 v2.35.0**。启动器使用 Vodka Continued 1.1.1 的官方界面与后端，保留多线路管理、独立汉化和 GBTGame 工具。各线路的发行包从自己的上游下载。

[查看本次审查与验收记录](tools/launcher/vodka/GUI-REVIEW.md)

## 下载

- 稳定版本：[Releases](../../releases/latest)，文件为 `GTA6-Launcher-vX.Y.Z.exe` 与 `SHA256SUMS.txt`。
- 「线路 → 中文启动器 → 检查更新」使用本仓库的稳定发布。底部 Continued 版本菜单只更新当前线路。

## 线路统一代理

打开「线路 → 线路统一代理」。默认跟随 Windows，也可以选直连或填写自定义代理。支持 HTTP、SOCKS4、SOCKS4A、SOCKS5 和 SOCKS5H。可填写 http://127.0.0.1:7890 或 socks5h://127.0.0.1:1080。socks:// 按 SOCKS5H 处理，由代理解析域名。

「测试连接」只测试草稿。保存后，所有线路及启动器的新请求共用此设置，包括组件、中文包、扩展和 VIrage 下载。自定义代理和直连会跳过 GitHub 镜像。凭据由 Windows DPAPI 按当前用户加密，界面重新打开时只显示地址。访问浏览器外链和游戏联网沿用各自的设置。

## VODKA 游戏内中文

[Vodka Continued 的独立中文包](tools/launcher/vodka-continued-zh/README.md)按官方程序 SHA-256 和构建号配对。自定义译文可放在 %LOCALAPPDATA%\GBTGame\Launcher\vodka-continued-zh\zh-CN.user.tsv。缺包时启动器会尝试恢复，仍不可用时提示并启动当前版本原版。


从中文启动器运行 VODKA 即可加载独立词库。更新或回退时会匹配对应版本的中文程序，未翻译的新内容保留英文。已通过其他方式更新的玩家也可以在线路页点击「恢复游戏内中文」。详见[自定义词库和自动构建说明](tools/launcher/vodka-zh/README.md)。

## 功能概览

- 采用 Vodka Continued 官方整页滚动界面，支持命名配置、显存估算和 VIrage 性能测试。
- 支持[八个线路入口](zh-cn/README.md#routes)。在「线路」页选择线路后，可直接打开对应的上游发行页。
- 图形与引擎设置（含 VODKA、More Better 各自的设置表），**每条线路的设置独立保存**，切换线路时设置页随之切换。
- 运行库下载与 SHA-256 校验（DLSS / Frame Generation / DLSS 5 神经渲染 / Reflex 2 Frame Warp 等）。
- 「扩展」按当前线路显示 Menyoo、WorldSmith、车库、Kerosene、VISE、Modmee、GTA6Master、ViceHook、Leonida、NativeQuit 和 x3GPS 的可用状态。旧版 Steam 大厅和 GBT 联机页暂未迁移。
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

构建过程会从上游下载 GPL 源码与校验过的运行库（SDL、WorldSmith 热修数据等），请保持网络可用。
