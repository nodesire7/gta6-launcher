**GTA6 中文启动器 v2.30.0 · Menyoo names.json 其余目录整批中英双语**

### 新增：其余修改器内容全部汉化，保留英文

用启动器独立翻译表覆盖 `names.json` 其余目录，共 **38,081 条去重文本**，显示为 **中文（English）**，英文原文保留在括号内、也保留搜索命中：

- `peds` 人物模型 2,714
- `vehicles` 载具 327
- `weapons` 武器 151
- `outfits` 套装 357
- `animations` 动作 141
- `wardrobe_items` 衣柜/服装部件 10,263
- `missions` 任务 145（名称 + 章节 + 说明）
- `stats` 属性 379
- `body_morphs` 体型 27（名称 + 部位）
- `tattoos` 纹身 1,458（名称 + 区域）
- `items` 物品 241（名称 + 说明 + 分类）
- `vehicle_mod_items` 改车零件 27,400

例如：`Afro Hairstyle` → `非洲发型（Afro Hairstyle）`；`Bravado '19 Buffalo` → `布拉瓦多 '19 水牛城（Bravado '19 Buffalo）`；`Accuracy` → `准确度（Accuracy）`。

- 翻译表由 Google Translate 英→简中批量生成并逐条核对无空值；属于机器翻译，品牌/车型音译可能不理想，所以每条都保留英文原文，菜单、搜索仍可按英文找。
- 数据由启动器资源 `menyoo-zh/data-zh.json` 保管；`MenyooZh.EnsureDataTranslations` 在 prepare、trainer-status、Menyoo 安装更新后写回 `menyooStuff\names.json`，标记 `GBT-DATA-ZH v1`。修改器更新覆盖 names.json 后会自动重新应用；不改 DLL。
- 原文件备份 `names.json.gbt-before-data-zh.bak`。之前完成的 152 个中文地标、100 个篮球传送点（`篮球场 GBT`，精确 z=10.54..38.58）和 6043 条 UI 中文都保留。

### 验证

- 翻译表：38,081 条，无空值；146 条纯型号/代号与英文相同（如 `AdB M350`、`CR5013`）按原文保留。
- helper 编译、tsc/Vite、cargo build 通过；本机 VODKA/MoreBetter 的 names.json 已应用并核对计数。
