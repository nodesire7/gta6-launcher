**公开测试版 · VODKA v0.8.1 对齐继续：全量中文词条、autoRuntimes、预设 Undo（v2.28.26）**

按“功能对齐、页面样式对齐与汉化，其他不改”的范围继续补齐 VODKA v0.8.1 启动器行为；没有改其他线路的调度、安装和启动逻辑。

### 汉化补全

- 引入上游 v0.8.1 的官方 `zh-CN.ts` 词条作为后备表（879 条此前缺失的翻译），并保留本启动器自己的中文覆盖和扩展词条。
- 新内容全部有中文：HDR 四项、Perf Alerts、左右摇杆灵敏度/曲线、Sharpening filter/NIS、F9/F10 overlay 三项设置、PS5 Pro 标签、Quality preset 名称/提示、Console 提示、Host-only 设置标签等。
- 新加的预设和 Console 提示改为走 `t()`；英文界面仍保留英文原文。
- 补上 F9/F10 设置选择项（左上/右上/左下/右下）等下拉选项的中文。
- UI 回归新增中文文本断言（`HDR 峰值亮度`、`性能提醒`、`F9 性能面板位置`、`悬浮界面不透明度`、`画质预设`）。

### 功能对齐

- **autoRuntimes**（上游 v0.8.0）：Game 设置页新增「Install runtimes automatically」，默认开启；VODKA 线路点 Play 前会用现有 runtime_status 找到 GPU/当前设置推荐的缺失或校验失败运行库，自动安装并重新校验，全部就绪后才启动。安装失败会显示未完成的运行库并中止启动，不会带缺失运行库进游戏。
- **预设 Undo**：Console Profile 和 Quality preset 操作现在记录上一次被改动的 launch/settings 值；设置页和快速设置的预设区域出现「撤销」按钮，可一步恢复（例如先选 PS5 Pro 再改 Performance，再撤销会回到 Pro 的设置）。换线路后不会误撤销到别的线路。
- PS5 Pro / Quality preset 按钮只在非 foreign、非 Victory 的 VODKA 类线路显示，避免在 More Better / NVIDIA 自己的设置表上提交不支持的字段。
- 旧版配置 JSON 没有 autoRuntimes 字段时按默认开启（不覆盖原有 autoMinimize 等字段）；新字段有单测覆盖默认值与 round-trip。

### 验证

- `vodka_v081_settings_ui.py` 扩展：中文标签、autoRuntimes 开关、Quality presets、Undo 恢复、PS5 Pro 切回 Series X 清理。
- `cargo test`（含新增 auto_runtimes_defaults_on_and_round_trips_without_touching_old_configs）、Node、tsc、Vite、helper、Tauri release 构建。
- 既有 RDNA / More Better / VODKA / Victory / track settings / FastGithub 等回归复跑。
- 仍未移植上游 Profiles、Last run VRAM 徽章及整页布局重做；本轮未改这些，也未在游戏内逐项实测新选项画面效果。
