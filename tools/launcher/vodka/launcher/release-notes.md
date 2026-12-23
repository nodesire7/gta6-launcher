**GTA6 中文启动器 v2.29.7 · 打篮球传送点加入 Menyoo DX12（F7）**

### 之前的错误

前几轮把篮球传送点加进了 F8 的 WorldSmith 的 `places.tsv`，但截图里的修改器是 F7 的 Menyoo DX12。Menyoo 的「传送 → World Landmarks」读的是 `menyooStuff\names.json` 的 `locations[]`，所以之前的坐标不会出现在截图菜单里。现在已在 Menyoo 里加入。

### 新增 Menyoo 打篮球传送点

- 101 条（id 1–101，46 已补）写入已安装线路的 `mods\menyooStuff\names.json` 的 `locations[]`。
- 使用你给的 x/y；z 从公开 GTAVIMap 篮球架数据（NotHGM/save-garage `ui/map/places.json`，2026-12-06 快照）按最近坐标匹配得到；已逐条确认匹配距离 ≤2m。
- 进入 **F7 修改器 → 传送 → World Landmarks → 篮球场 GBT**（也可在「全部 / All」中搜索或滚动看到）：
  - 分类：`篮球场 GBT`
  - 名称：`打篮球 1` … `打篮球 101`
  - 描述：`打篮球传送点 N（GBT 启动器内置）`
- 原有的 152 个 World Landmarks 不删除，只追加新分类。`names.json` 被 Menyoo 更新覆盖后，启动器会在 prepare / trainer-status / 安装后从内嵌 TSV 自动重新加回；启动器资源独立，不会被修改器更新覆盖。旧版 WorldSmith 篮球点继续保留，无冲突。

### 附带

- v2.29.6 的 Menyoo 中文补齐仍生效：需重启游戏后语言 JSON 生效；截图显示的 World Landmarks 标题等会显示中文（地名本身是专有名词，暂不在翻译 JSON 内）。

### 验证

- helper 编译、tsc/Vite、cargo build 通过；版本 2.29.7。
