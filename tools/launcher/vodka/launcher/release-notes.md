**GTA6 中文启动器 v2.29.8 · Menyoo World Landmarks 152 个地标全中文**

### 汉化范围

- 将 Menyoo v4.3.2 的 **152 个原有 World Landmarks** 全部翻译：地点名称、底部说明、分类文件夹。
  - 例：`Synthetics Lab` → `合成物实验室`；`Circles of Hell House` → `地狱圆环鬼屋`；`Cellerica Center (Meditation Room)` → `Cellerica 中心（冥想室）`，说明“Cellerica 赋能中心，带室内冥想室”。
  - 分类：`Gyms & Fitness` → 健身房与健身、`Landmarks & Secrets` → 地标与秘密 等 11 类。
- 词条由启动器独立保管：`tools/launcher/menyoo-zh/locations-zh.tsv`（152 条）和 `location-categories-zh.tsv`（11 条），作为 helper 资源嵌入；在 prepare / trainer-status / Menyoo 安装更新后自动应用到已装线路的 `menyooStuff\names.json`。
- Menyoo 升级替换 `names.json` 后，启动器会重新翻译；不需要改 Menyoo DLL。已有篮球 101 条（分类“篮球场 GBT”）继续保留。

### 说明

- 这次是地名/说明/分类数据，不是 UI 词典；之前 v2.29.6 已补齐 804 条 UI 词（`世界地标` 等菜单文字）。需重启游戏后生效。
- 其他非地标目录（角色/车辆/武器/服装等 names.json 中的其他大目录）不在本轮范围；截图中的 World Landmarks 已全部覆盖。
