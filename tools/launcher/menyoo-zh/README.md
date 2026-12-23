# 启动器自带的 Menyoo DX12 中文翻译

`zh-CN.json` 来自上游 `joeplenty/menyoo-dx12` v4.3.2（commit `1590bf0`）的 `config/languages/zh-CN.json`，包含 6043 条词条。此副本由启动器携带，作为独立翻译基线。

## 为什么要这样做

Menyoo 安装器升级时会保留用户现有的 `menyooStuff/languages/zh-CN.json`（避免覆盖用户编辑），但旧版中文文件只有 5239 条；v4.3.2 的 DLL 新界面（例如“体型与属性 → No Gym Workout Cooldown / Clear All Workout Cooldowns”）在旧中文里没有对应键，于是显示英文。只更新 DLL 不够。

## 运行逻辑

- helper 在 `prepare`、`trainer-status`、Menyoo 安装/更新后，遍历已安装线路的 `mods\menyooStuff\languages\zh-CN.json`。
- 用启动器自带的 v4.3.2 中文词条补齐旧文件中缺少的键；**已有键的值不覆盖**，保留用户自己改过的翻译。
- 文件不存在时写入完整的启动器中文文件。缺失 0 条时不写文件。
- 本文件嵌入 helper 资源，不依赖 `MenyooDX12.dll` 内部翻译，也不会因为「修改器更新保留旧语言文件」而漏词条。若以后 Menyoo 更新又加新词，需要更新启动器内置的 zh-CN 基线（或重新合入上游中文）。
- 中文翻译来源：Menyoo DX12 社区翻译（joeplenty/menyoo-dx12）；本目录仅为启动器资源副本，不是单独发布的修改器。许可证见上游仓库。

## 其他 names.json 目录（data-zh.json）

- 用 Google Translate 的英文→简体中文机器翻译，覆盖 `peds / vehicles / weapons / outfits / animations / wardrobe_items / missions / stats / body_morphs / tattoos / items / vehicle_mod_items` 中所有展示用的英文文本（38,081 条，去重），完整英文原文保存在每条的括号里：`中文（English）`。
- 这是启动器独立翻译层：`MenyooZh.EnsureDataTranslations` 会把中文（English）写回 `menyooStuff\names.json`，并标记 `GBT-DATA-ZH v1`。Menyoo 更新替换 names.json 后，下一次 prepare/trainer-status/安装会重新从内嵌 `MenyooDataZh` 资源应用。
- 翻译为机器翻译，专有品牌/车型可能音译不理想；由于每条都保留 English，原文仍可读、可搜索。原始文件备份为 `names.json.gbt-before-data-zh.bak`。
