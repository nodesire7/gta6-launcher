**GTA6 中文启动器 v2.33.0 · 同步 Vodka Continued 1.0.2 最新 GUI · 全线路兼容 · Vodka Continued 独立汉化**

### 新的 GUI（同步 Vodka Continued 1.0.2 官方启动器）

- 新增「开始游戏」起始页：傍晚海湾（太阳、城市剪影、棕榈、水面反光）会随主题变色，状态大标题、GPU/显存说明、大号开始按钮与四格摘要（图形、显示、着色器、VRAM）。
- 顶部改为官网同款的圆角胶囊导航、圆角深色支持按钮、最新 V+ 图标；换用 Outfit 字体、更大的卡片圆角与底部渐变 Play 控件。直接移植 1.0.2 的 `theme.css`、`redesign.css` 的 shell/home/footer 样式与 `scene.ts`，并把原先排在前面的「线路」页保留为单独标签，所有原有线路页面、存档、模组、系统、修改器、联机页面继续可用。
- 默认 Sunset 配色更新为最新官方版（暮色紫/琥珀/玫红，以及逐主题的天空、夜景、水面色）。若你之前手动选了 Chalk/纸白等主题，启动器会保留你的选择；想体验新版默认外观可在外观中改选「落日余晖 Sunset」。
- 新 Home 页的状态、Play/更多启动菜单与底部原有状态栏共用一套状态，所以任意线路（NVIDIA、AMD、MoreBetter、VODKA 主线/RDNA、Vodka Continued、Victory、低显存）都有初始页；旧线路原有操作与自动更新没有移除。

### Vodka Continued 1.0.2 独占游戏内汉化

- 发布预发布资源 **`vodka-continued-zh-1.0.2`**：中文引擎 `vodka-continued-zh.exe`（40,242,176 B，SHA-256 4f4aac06…）、完整对应 GPLv3 源码包、相对 1.0.2 的源码补丁、2,964 条覆盖表和 SHA256SUMS。
- 从官方 Vodka Continued 1.0.2 源码重新编译。它重写了文字排版（Outfit 可变字体/TTF 测量），所以本版特别把 `larp-overlay/src/text.rs` 的 CJK 测量、换行与绘制补丁按新代码重做，而不是沿用不能应用的旧 VODKA 补丁。
- 词库在旧 VODKA 2,856 条上合入 1.0.2 官方简体中文的 108 条更新（改名后的 `vodka-continued.exe` 提示、新界面、新崩溃原因），共 2,964 条；未命中文字保留英文。
- 只读取官方 `vodka-continued.exe` 的摘要、大小与构建提交来配对；中文 exe 独立放在游戏目录 `vodka-continued-zh.exe`，官方文件不受修改。线路页会显示「游戏内中文」状态并可「恢复游戏内中文」，启动时会自动下载、校验并设置 `LARP_ZH_OVERLAY` 与 `LARP_LANGUAGE=zh-CN`。
- 运行 `cargo test -p larp-overlay`：56 个库测试与覆盖表集成测试全部通过；实测新引擎 build id `b585238aa3ea-20261226003000`，发布资产摘要和官方文件配对已验证。

### 版本

v2.32.4 的 Vodka Continued 稳定版线路（只同步非预发布、严格 `vodka-continued-X.Y.Z` 标签）保持不变；v2.32.3 的 More Better 0.8.1 中文运行时与防英文覆盖门禁保持不变。
