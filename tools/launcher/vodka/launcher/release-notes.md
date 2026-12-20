**公开测试版 · VODKA v0.8.1 设置补漏：F9/F10 外观 + 离线着色器 console（v2.28.25）**

接上一版继续对照 VODKA v0.8.1 官方设置源码，发现还有两类没有落地，本版补上。

### 还缺的 3 个官方 VODKA 设置

VODKA v0.8.1 的显示设置不只在 `larp-game/settings.rs`；另外 3 个是 `larp-hle/settings/panels.rs` 里的 host-only 设置，上一版只同步了前者：

- `panel_position` — F9 性能面板所在屏幕角落（top-left / top-right / bottom-left / bottom-right，默认 top-left）；
- `menu_scale` — F10 设置菜单与文字大小（75%–115%，居中）；
- `overlay_opacity` — F9/F10/提示面板背景不透明度（40%–100%，默认 80%，文字保持不透明）。

这 3 项已加入 VODKA 与 VODKA RDNA 的设置目录，并显示在 Settings → Graphics，用中文说明。它们写入 `settings.ini` 后由 VODKA 运行时读取；环境变量名沿用上游 `LARP_PANEL_POSITION` / `LARP_MENU_SCALE` / `LARP_OVERLAY_OPACITY`。

### 离线着色器准备补上 console

VODKA v0.8.0 起 `prepare-shaders` 支持 `--console series-s|series-x`（让 Series S 预热游戏实际使用的管线）。之前本启动器的 `Prepare Shaders` 没有传 console，这是遗漏。现在对 CHANGELOG 版本 >= 0.8.0 的 VODKA 核心会传 `--console <当前档位>`；旧版 rollback 核心仍用原命令，不会因不识别参数而失败。

### 验证

- `vodka_v081_settings_ui.py` 扩展：Graphics 页能看到 `panel_position`、`menu_scale`、`overlay_opacity`；PS5 Pro / Quality presets / HDR / perf alerts / stick / NIS 断言继续通过。
- Rust `vodka_v081_catalog_exposes_the_new_settings_and_choices` 增加 3 个 host-only 设置；`cargo test` 通过；tsc/Vite/helper/Tauri release 构建通过。
- 已重新跑既有 More Better / VODKA / RDNA / track settings / unified input / route / Victory / FastGithub 等回归。
- 本版未在游戏内实机验证 overlay 外观与离线着色器效果；参数与默认值取自 VODKA v0.8.1 官方源码。

### 仍未落地的其他 v0.8.x 启动器功能（非设置项）

以下是审计确认仍与本启动器存在差异的上游功能，本轮没有改：

- `autoRuntimes`：自动下载并安装 GPU/设置所需运行库（上游 v0.8.0，新 runtime-auto 流程；本启动器仍是运行库页手动安装）。
- 设置 Profiles：新建/切换/导入/导出/复制配置（上游 v0.7.7）。
- 预设 Undo 历史、“Last run” VRAM 实测徽章、上游新设置页的信息面板/整体布局。
- 启动器内存窗口尺寸记忆/新启动器主题品牌等纯 UI 差异。
