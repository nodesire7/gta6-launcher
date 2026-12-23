# 启动器自带的 WorldSmith 数据

`basketball.tsv` 是使用方提供的 101 个打篮球传送点（id 1–101，其中 46 与 101 坐标相同），由启动器自己保管，不写进 `worldsmith.dll`，也不修改 WorldSmith 上游源码。构建 helper 时作为 `WorldSmithBasketball` 资源嵌入，运行 `prepare` 或读取修改器状态时合并到：

`%LOCALAPPDATA%\worldsmith\places.tsv`

- 只维护带 `# GBT-BASKETBALL-BEGIN` / `# GBT-BASKETBALL-END` 标记的一段，重复运行不会重复追加。
- 已有 `places.tsv`（包括用户自己或以后上游写入的）会保留，只在末尾追加这段。如果原来的 `places.tsv` 不存在，启动器创建的文件只含篮球条目。
- 每条字段遵循 WorldSmith `places.rs` 的 8 列格式：`x, y, region, district, kind, flags, name, area`。kind 用内建的 `Sport and games`，因此“按种类 → 运动与游戏”和搜索「打篮球 / 篮球场」都能找到；地区是「篮球场」，子地区是「打篮球」，名称是「打篮球 N」，区域显示为「篮球场」。
- 修改器更新只替换 `worldsmith.dll`；这些数据位于启动器嵌入资源和用户数据目录，不在 DLL 里，所以不会被覆盖。清理 `%LOCALAPPDATA%\worldsmith` 会移除它，下次 prepare/trainer-status 会重新生成。

## 同一份坐标也用于 Menyoo DX12（F7）

`basketball.tsv` 第 4 列是从 GTAVIMap 的篮球架数据（经 NotHGM/save-garage `ui/map/places.json`，2026-12-06 快照）按最近坐标匹配得到的 Z；前 3 列仍是使用方提供的 id/x/y。Menyoo 的 `names.json` 的 `locations[]` 需要 z，所以启动器用该 TSV 生成 101 条地点：category=`篮球场 GBT`、name=`打篮球 N`、desc=`打篮球传送点 N（GBT 启动器内置）`，追加到已安装线路的 `mods\menyooStuff\names.json`，并给 notes 加 ASCII 标记 `GBT-BASKETBALL-LOCATIONS v1 (101)`。

- Menyoo 的 `传送 → World Landmarks → 篮球场 GBT` 或 `全部` 中可以看到并直接传送到这些地点（Cellerica 等原始地标仍保留）。
- Menyoo 升级覆盖 `names.json` 后，启动器会在 prepare/trainer-status/安装后重新从内嵌 TSV 加回，不受更新覆盖。
- 原始 152 个地标不会删除；只追加自己的分类。若未来 TSV 改变会按新版本标记重做。

## 关于修改器菜单翻译

WorldSmith v2026.12.21 自带 `zh-CN.toml` 主要词条，但它把 `needs()` 的动态原因传给 `tr(w)`，而这些字符串不在上游 zh-CN（也不在 en.toml）里，所以新搜索页会看到英文的“needs a car near you”等原因。上游没有运行时外置翻译文件接口；`WORLDSMITH_TRANSLATIONS` 只影响编译。

启动器用 `zh-CN.tsv` 独立维护这 12 条中文，和修改器更新隔离：

- `prepare` / `trainer-status` / 安装修改器后，helper 会遍历已安装线路的 WorldSmith DLL（含 Menyoo 暂停时重命名的 DLL）。
- 用等字节长度替换：中文 UTF-8 补 ASCII 空格到原英文的字节数，原地写进 DLL；不会改指针长度或 PE 结构。短于原长度的限制若未来不满足，会跳过该条，不破坏 DLL。
- 已打过的不重复打；修改器升级覆盖 DLL 后，下一次启动/状态检查会从启动器资源重新应用。
- 这是对上游 v2026.12.21 缺失的 12 条动态原因的定点补丁，不是完整运行时翻译框架。上游更新改变这些英文原文时，未匹配到的会跳过（保持原文），不会误写。

`worldsmith by worldsmithh`（GPL-3.0-or-later）；本文件为启动器附加数据，不是上游 WorldSmith 发布的一部分。
