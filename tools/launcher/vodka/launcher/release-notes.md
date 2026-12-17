**公开测试版 · 新增 AMD 推荐线路 VIctory Bogdy（v2.28.4）**

### 新线路

- 新增 **VIctory Bogdy（AMD）** 线路，上游：<https://git.victorybogdy.com/victory-bogdy/victory-bogdy>，安装到游戏目录下的 `Larp-Victory`。
- **AMD 显卡现在默认推荐该线路**（原 `larp-amd` 线路仍保留在列表里，但不再推荐；它的 GitHub 仓库已不可用）。
- 启动器负责下载/更新上游的 `VIctory-Bogdy-Launcher.exe`（读取该站 `launcher-v*` 发行版，安装/更新时会选最新的启动器发行包）；在「开始游戏」页点「开始游戏」会启动这个 VIctory Bogdy 启动器。
- 引擎版本（V2.4.0 / V2.5.0）、PowerShell 7、着色器准备和图形设置都由 VIctory Bogdy 自己的启动器与游戏内 F9/F10 管理；本启动器的设置页对该线路显示相应说明，不写入它的设置。
- 该线路的「准备着色器」按钮已禁用，Play 页的快速图形设置卡片对该线路隐藏。

### 验证

- 用启动器工具对真实站点执行安装：成功下载并安装 `VIctory-Bogdy-Launcher.exe`（标记 `launcher-v2.0.0`），线路状态显示已安装、版本 `launcher-v2.0.0`；安装后再查更新为空。
- 启动计划（prepare）返回 `Larp-Victory\VIctory-Bogdy-Launcher.exe`，无额外参数。
- 界面测试：线路列表出现 VIctory Bogdy 且识别已安装；切换后设置页显示说明、快速图形卡片隐藏。
- TypeScript 检查、Rust 测试 136 项通过。

### 说明

- 这是“启动上游启动器”的接入方式：真正的游戏启动在 VIctory Bogdy 启动器内完成（它会自行下载引擎、PowerShell 7、准备着色器）。如果后续要把引擎启动完全并入本启动器，需要再移植它的引擎安装/准备与启动逻辑。