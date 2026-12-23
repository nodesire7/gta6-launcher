**GTA6 中文启动器 v2.29.5 · WorldSmith 搜索页英文原因由启动器补中文**

### 修复：新修改器里部分提示仍是英文

定位到 WorldSmith v2026.12.21 的 12 条动态禁用原因：代码把这些字符串传给 `tr(w)`，但它们不在上游 `translations/zh-CN.toml`（也不在 `en.toml`）里，所以新搜索页会显示英文：

`needs a car near you`、`needs a damaged car near you`、`needs a flipped car near you`、`needs you in a car`、`needs a wanted level`、`needs you hurt`、`needs a mission GPS route`、`needs a waypoint`、`needs you in another character`、`needs your clothes off first`、`needs bodyguards with you`、`needs a mission countdown`。

- 启动器新增独立词库 `tools/launcher/worldsmith-zh/zh-CN.tsv`（12 条，英文原文 → 中文）。
- `prepare`、`trainer-status`、安装修改器后，helper 会对已安装线路的 WorldSmith DLL 做**等字节长度原位替换**（中文补空格到原与英文相同 UTF-8 字节数），不改指针长度、PE 结构，不替换世界史密斯 DLL。
- 已补过的跳过；修改器更新只换 DLL 时，下一次启动/状态检查会自动从启动器资源重新打上。这是启动器独立翻译，不依赖上游以后是否补词条。
- 本地 v2026.12.17 的 11 条（12.17 无 mission countdown）和 v2026.12.21 的全部 12 条都匹配；如果未来上游英文原文变化，未匹配的条目会保持原文，不会误写。
- id 46 篮球场已在 v2.29.4 补齐，共 101 条。

### 验证

- 在 v2026.12.21 正式 DLL 副本上验证 12 条全部替换、再次执行无变化（幂等）。
- 实际 helper `--gbt trainer-status vodka` 会同时确保 places.tsv、补 11 条（本机当前 12.17）。
- 版本戳、helper 编译、cargo build 通过；保持内嵌 VodkaZhRuntime090/091 中文运行时。
