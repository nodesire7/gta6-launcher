# GTA6 中文启动器（独立仓库）

本仓库只包含 **GTA6 中文启动器** 的源码、资源与发行版。
游戏运行时（Larp / Larp-AMD / Delusion / VODKA / More Better 等）由启动器从各自上游在线下载，不在本仓库中。

![Dawn 中文界面与显示设置](zh-cn/assets/launcher-dawn.png)

## 下载

- 最新版本：[Releases](../../releases/latest)，文件为 `GTA6-Launcher-vX.Y.Z.exe` 与 `SHA256SUMS.txt`。
- 启动器的「检查更新」与自动更新只检查本仓库的发布（`nodesire7/gta6-launcher`）。

## VODKA 游戏内中文

从中文启动器运行 VODKA 即可加载独立词库。更新或回退时会匹配对应版本的中文程序，未翻译的新内容保留英文。已通过其他方式更新的玩家也可以在线路页点击「恢复游戏内中文」。详见[自定义词库和自动构建说明](tools/launcher/vodka-zh/README.md)。

## 功能概览

- 采用 VODKA v0.9.0 的 Dawn 界面，支持命名配置、显存估算和 VIrage 性能测试。
- 支持[七条启动线路](zh-cn/README.md#routes)。在「线路」页选择线路后，可直接打开对应的上游发行页。
- 图形与引擎设置（含 VODKA、More Better 各自的设置表），**每条线路的设置独立保存**，切换线路时设置页随之切换。
- 运行库下载与 SHA-256 校验（DLSS / Frame Generation / DLSS 5 神经渲染 / Reflex 2 Frame Warp 等）。
- 联机（Menyoo 联机组件 / Steam 大厅 / GBT 联机）、模组、修改器（WorldSmith）、车库等。
- 存档备份/恢复、存档导入、快速开始快捷方式、中文说明与日志导出。

## 目录

- `tools/launcher/`：C# 启动器工具（`build.ps1` 会编译成 `obj/GbtTools.exe` 并内嵌进 Tauri 启动器）以及 Tauri 界面 `tools/launcher/vodka/launcher/`。
- `zh-cn/`：中文说明、截图、二维码资源。
- `LICENSE`：授权协议。

## 构建（Windows 10/11 x64）

依赖：.NET Framework 4.8（系统自带 `csc.exe`）、Node.js、Rust 1.99.1（`rustup toolchain install 1.99.1-x86_64-pc-windows-msvc`）、Python 3、Visual Studio C++ 编译工具（联机组件）。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\launcher\build.ps1
```

产物：`tools\launcher\bin\GTA6中文启动器.exe`。
要在离线时使用 VODKA v0.9.0 和 v0.9.1 游戏内中文，请按[中文运行时构建说明](tools/launcher/vodka-zh/README.md)准备文件，并将 `-VodkaZhRuntime090 <文件路径>` 和 `-VodkaZhRuntime091 <文件路径>` 传给构建脚本。

构建过程会从上游下载 GPL 源码与校验过的运行库（SDL、ViceHook、WorldSmith 热修数据等），请保持网络可用。
