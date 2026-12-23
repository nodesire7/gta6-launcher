**GTA6 中文启动器 v2.29.3 · WorldSmith 篮球场传送点（启动器独立数据）**

### 修改器：打篮球传送坐标

- 将提供的 100 个打篮球坐标（id 1–101，缺少 46）加入启动器自带的 WorldSmith 数据。
- 在 WorldSmith 传送 → 地点中搜索「打篮球」或「篮球场」，或从 **按地区 → 篮球场 → 打篮球**、**按种类 → 运动与游戏** 进入，均可看到「打篮球 1」…「打篮球 101」。
- 运行时写入 `%LOCALAPPDATA%\worldsmith\places.tsv`（WorldSmith 本来就从此读取地点）。只维护 `GBT-BASKETBALL` 标记块，重复执行不会重复追加；已有 `places.tsv` 会保留，仅在末尾追加。
- 点击 Play 的 `prepare` 或打开修改器状态页都会确保数据存在。修改器更新只替换 `worldsmith.dll`，这些地点不会随更新被覆盖。

### 边界说明

- WorldSmith v2026.12.21 上游已经自带完整简体中文；译文编译在 `worldsmith.dll` 内，没有运行时加载外部翻译文件的接口。本轮没有改上游 DLL，也没有伪造“外置翻译层”：启动器独立保管的是新增篮球传送点的中文名称/地区/搜索词及其数据，其他修改器菜单继续使用上游内置中文。
- 未改其他线路的安装、更新与启动逻辑；未改 VODKA 中文运行时。

### 验证

- helper 重新编译通过。
- 实际调用 `--gbt trainer-status vodka` 后 `places.tsv` 写入 100 行（8 列），ID 为 1–101 缺 46；第二次调用文件 SHA 不变。
- 新增文件：`tools/launcher/WorldSmithZh.cs`、`tools/launcher/worldsmith-zh/basketball.tsv`、同目录 README。
