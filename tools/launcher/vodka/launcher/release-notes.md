**公开测试版 · VIctory Bogdy 改为直接安装/启动引擎（v2.28.6）**

不再"套娃"使用上游的 `VIctory-Bogdy-Launcher.exe`；本启动器直接下载、校验并启动引擎。

### 安装/更新

- 从 `git.victorybogdy.com` 的 `engine-catalog` 发行版读取引擎目录，选择最新引擎（当前 **v2.5.0**）。
- 下载该引擎的 4 个分卷（共 158,948,732 字节），逐个校验 SHA-256，合并后再校验整包 SHA-256，解压到 `Larp-Victory`。
- 版本号显示为引擎版本（如 `v2.5.0`），更新检查也基于引擎目录；旧版装的上游启动器会被识别为未安装，开始游戏或更新时自动替换为引擎。
- 存档与 F10 设置位于 `%LOCALAPPDATA%\VIctoryBogdy`，不在引擎目录中，替换引擎不会丢失。

### 启动

- 使用引擎自带的 `scripts\PLAY_AMD.ps1` 直接启动 `victory-amd.exe`（参数 `-GameDirectory` / `-Console` / `-NoConsole`，相当于官方 ZIP 的 `PLAY.cmd`），不再需要上游启动器。
- PowerShell 7：优先使用系统已安装的 `pwsh`；找不到时自动从上游同款发行版下载便携 PowerShell 7.7.1（4 分卷、整包 SHA-256 校验，装到 `%LOCALAPPDATA%\GBTGame\Launcher\pwsh`），之后复用。
- 停止按钮现在结束整个进程树（PowerShell → 引擎）。
- 设置页说明已更新：本启动器不再打开上游启动器；图形设置用游戏内 F10，性能面板 F9。

### 验证

- 真实执行一次安装：4 分卷 + 合并 ZIP 校验通过，状态显示 `v2.5.0`，安装后更新检查为空。
- 自动下载便携 PowerShell 7.7.1 成功；用它在真实引擎上运行 `PLAY_AMD.ps1`（游戏目录不存在时按预期拒绝，未启动游戏）。
- 启动计划检查：exe 为 pwsh，参数包含 `-File ...\scripts\PLAY_AMD.ps1`、`-Executable`、`-GameDirectory`、`-Console`、`-NoConsole`。
- 界面测试（VIctory 线路识别/设置提示、原生快捷键、手动放入运行库识别、直接启动计划）通过；TypeScript 检查通过，Rust 测试 136 项通过。