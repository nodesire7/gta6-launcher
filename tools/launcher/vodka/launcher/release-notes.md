**公开测试版 · 补齐 VODKA v0.8.1 设置：PS5 Pro / 画质预设 / HDR / 性能提醒 / 摇杆 / NIS（v2.28.24）**

反馈“新版 VODKA 的 PS5 Pro 等功能没有落地到启动器”确认属实。v2.28.20 只换了 VODKA 运行时，启动器的 VODKA 设置表与 UI 仍是旧版本：设置表少了 9 个 v0.8.1 选项，Console Profile 也只有 Series S / Series X。本版补齐。

### PS5 Pro 与画质预设

- **Console Profile** 现在有 `Series S / Series X / PS5 Pro` 三项。
  - PS5 Pro 按上游做法保存为 `Series X + 47 项 PS5 Pro 细节覆盖`（bvh_quality、反射/阴影/光照/纹理质量、车辆细节等）；
  - 切回 Series S / Series X 时，只撤销仍然等于 PS5 Pro 套装的项；手改过的项保留；
  - 显示/显存估算继续使用已移植的 budget.ts PS5 Pro 模型。
- **Quality preset** 新增 `Max FPS / Performance / Balanced / Quality` 四项，使用上游 v0.8.1 的模式/绘制距离/人群/车流/贴图档位，例如 Performance = Balanced upscaler + 70% draw + 50% crowd/traffic。
  - 预设不改帧生成设置，帧生成仍由现有快速设置独立控制。
  - 菜单在 Play → Quick settings 与 Settings → Graphics 都可使用。

### 新设置选项（来自 VODKA v0.8.1 官方 settings.rs）

将 vendored 的 VODKA 设置表从旧快照同步到 v0.8.1 上游（`094d43f5…`），补上：

- **HDR**：`hdr_peak_brightness`（400–4000 nits）、`hdr_black_level`、`hdr_brightness`（0–100）、`hdr_paper_white`（HUD/菜单白点亮度）；
- **Perf Alerts**：`auto / always / off`（F11 隐藏提醒）；
- **手柄摇杆**：`left/right_stick_sensitivity`（25%–200%）、`left/right_stick_curve`（Linear / Quadratic）；
- **锐化滤镜新增 NIS**：`upscaler_sharpener` 现可选 RCAS / CAS / NIS（NIS 在 HDR 线性空间做锐化，DLSS 与 FSR 都可用）；
- 上游更新的说明文字、默认值（如 profile-dependent upscaler mode 的 Auto）与内部设置解析。

HDR、Perf Alerts、`upscaler_sharpener` 在 Graphics / Upscaling 页；摇杆选项在 Graphics 页（避免统一输入开启时 Keybinds 页不渲染的问题）。RDNA 仍使用自己 1.4.2 的设置表（它同样包含这些字段）。

### 验证

- 新增 `vodka_v081_settings_ui.py`（WebView 实际页面）：
  - Play → Console Profile 选择 PS5 Pro 后 `settings.ini` 写入 `bvh_quality=ultra`、`vehicle_max_texture_quality=ultra`、`ray_reconstruction=on`；
  - Graphics 页能看到 `hdr_peak_brightness` / `perf_alerts` 与摇杆选项，Upscaling 页出现 NIS 按钮；
  - 点击 Performance 预设后写入 `upscaler_mode=balanced`、`draw_scale=70%`；
  - 切回 Series X 后 PS5 Pro 的 `bvh_quality=ultra` 被清理。
- Rust 新增 `vodka_v081_catalog_exposes_the_new_settings_and_choices` 单测；Rust 测试（含 RDNA schema 独立测试）与 Node、tsc、Vite、helper、Tauri release 构建通过；已有 MoreBetter/VODKA/RDNA/Victory/设置等回归复跑。
- 没有在游戏内实机验证每个新选项的画面效果；字段值、choices 与默认值直接取 VODKA v0.8.1 官方源码，UI 写入的 `settings.ini` 通过真实 WebView 测试确认。
