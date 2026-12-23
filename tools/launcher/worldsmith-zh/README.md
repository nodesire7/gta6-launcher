# 启动器自带的 WorldSmith 数据

`basketball.tsv` 是使用方提供的 101 个打篮球传送点（id 1–101，其中 46 与 101 坐标相同），由启动器自己保管，不写进 `worldsmith.dll`，也不修改 WorldSmith 上游源码。构建 helper 时作为 `WorldSmithBasketball` 资源嵌入，运行 `prepare` 或读取修改器状态时合并到：

`%LOCALAPPDATA%\worldsmith\places.tsv`

- 只维护带 `# GBT-BASKETBALL-BEGIN` / `# GBT-BASKETBALL-END` 标记的一段，重复运行不会重复追加。
- 已有 `places.tsv`（包括用户自己或以后上游写入的）会保留，只在末尾追加这段。如果原来的 `places.tsv` 不存在，启动器创建的文件只含篮球条目。
- 每条字段遵循 WorldSmith `places.rs` 的 8 列格式：`x, y, region, district, kind, flags, name, area`。kind 用内建的 `Sport and games`，因此“按种类 → 运动与游戏”和搜索「打篮球 / 篮球场」都能找到；地区是「篮球场」，子地区是「打篮球」，名称是「打篮球 N」，区域显示为「篮球场」。
- 修改器更新只替换 `worldsmith.dll`；这些数据位于启动器嵌入资源和用户数据目录，不在 DLL 里，所以不会被覆盖。清理 `%LOCALAPPDATA%\worldsmith` 会移除它，下次 prepare/trainer-status 会重新生成。

## 关于修改器菜单翻译

WorldSmith v2026.12.21 上游自带完整简体中文（1731 条 en 词条全部有 zh-CN 译文），译文在 `worldsmith.dll` 里，目前没有运行时外置翻译文件接口；`WORLDSMITH_TRANSLATIONS` 只影响编译。启动器不能只放一个文件就让上游 UI 改用它。此目录目前保管的是启动器新增篮球传送点的中文名称/搜索词（不随修改器更新丢失）；上游自带中文原样保留。若要覆盖整套内置中文，需要另行预编译或二进制补丁，不能靠这个数据文件实现。

`worldsmith by worldsmithh`（GPL-3.0-or-later）；本文件为启动器附加数据，不是上游 WorldSmith 发布的一部分。
