# GTA6 中文启动器（独立仓库）

本仓库只包含 **GTA6 中文启动器** 的源码、资源与发行版。
游戏运行时（Larp / Larp-AMD / DelusionFix / VODKA / More Better 等）由启动器从各自上游在线下载，不在本仓库中。

## 下载

- 最新版本：[Releases](../../releases/latest)，文件为 `GTA6-Launcher-vX.Y.Z.exe` 与 `SHA256SUMS.txt`。
- 启动器的「检查更新」与自动更新只检查本仓库的发布（`nodesire7/gta6-launcher`）。

## 功能概览

- 多线路：官方 NVIDIA / AMD / 低配显存 / VODKA / More Better（larp-more-better），各自独立安装与更新。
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
构建过程会从上游下载 GPL 源码与校验过的运行库（SDL、ViceHook、WorldSmith 热修数据等），请保持网络可用。
