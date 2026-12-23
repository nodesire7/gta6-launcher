**GTA6 中文启动器 v2.29.6 · Menyoo DX12 新界面中文补齐（F7 修改器）**

### 修复截图中的英文

截图是 F7 打开的 **Menyoo DX12**，不是 WorldSmith。原因已确认：Menyoo 安装/升级会保留旧的 `mods\menyooStuff\languages\zh-CN.json`，当前 v4.3.2 的 DLL 新界面已经出现，但旧中文文件只有 5239 条，v4.3.2 的 6043 条里缺少 804 条；所以 `No Gym Workout Cooldown`、`Clear All Workout Cooldowns`、`---Body Morphs & Fitness---` 等显示英文。

- 启动器新增 `tools/launcher/menyoo-zh/zh-CN.json`：来自 Menyoo DX12 v4.3.2（1590bf0）的完整中文词条，6043 条，作为启动器独立携带的翻译基线。
- helper 在 `prepare`、`trainer-status`、Menyoo 安装/更新后，遍历已安装线路的 `mods\menyooStuff\languages\zh-CN.json`，把旧文件缺少的键从启动器基线补进去；**已有键的值不覆盖**（保留旧翻译和用户编辑）。首次修改前留 `.gbt-before-merge.bak`。
- 这意味着启动器更新后新界面立刻有中文，不会因为没有新键而回退英文；更新 Menyoo 的 DLL 也不会把这份中文补丁拿走。
- 覆盖范围是 v4.3.2 新界面的全部 804 条缺失词条（包括截图里的健身、体型与属性页），不只是截图上的三条。

### 验证

- 用编译后的 `MenyooZh.Ensure` 对已安装旧 zh-CN 文件副本运行：5239 → 6043 条，+804，已有键值不变，重复执行 +0；备份文件生成；JSON 可解析。
- helper 重新编译并带 MenyooZhCN、WorldSmithZhOverlay、WorldSmithBasketball、VodkaZhRuntime090/091 资源。
- 保留 v2.29.4 的篮球 101 条（含 id46）与 v2.29.5 的 WorldSmith 12 条动态提示补丁；这些不是截图所指的 Menyoo，但无副作用，继续保留。
