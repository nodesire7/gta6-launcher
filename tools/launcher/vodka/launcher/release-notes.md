**公开测试版 · Larp-MoreBetter 中文化 + 按键配置统一（v2.28.12）**

### Larp-MoreBetter 中文适配（v2.28.11 起）

- 补全 More Better 设置的中文：32 个设置标题、39 段说明（语言、射线重建、HUD 位置/缩放、曝光、HDR/RenoDX 全组、第一人称、时间抗锯齿等）。
- 选项名称也中文：无限制、居中、屏幕边缘、无、超高质量（实验性）、原生 / DLAA（实验性）、语言选项（英语/德语/…/简体中文/繁体中文），以及 ACES / DICE / OKLab / ICtCp / RenoDRT / RenoDX / DittoSR / DLSS-RR 等规范写法。

### 统一按键配置（以 VODKA 为准）

- 「设置 → 按键绑定」对 VODKA、Larp-MoreBetter、VIctory Bogdy、AMD、以及没有 controls.ini 的 lowvram 显示**同一套 VODKA 按键编辑器**（同样的动作/默认值/分组/说明）。
- 这些线路共用**同一份 `bindings.ini`**（默认在游戏目录，由启动器传给引擎）：
  - VODKA / More Better / AMD 通过 `LARP_MNK_BINDINGS` 读取；
  - **VIctory Bogdy 通过 `BOGDY_MNK_BINDINGS` 读取**（本版补上；之前 Victory 引擎只读自己目录的 bindings.ini，统一编辑器对 Victory 不生效）。
  - 共享文件不存在时会自动用 VODKA 默认键位创建，保证编辑器显示与实际生效的一致。
- 官方 Larp（larpcity）引擎用另一套 `controls.ini`（动作名不同），仍用「键盘、鼠标与手柄映射」编辑 controls.ini，不强行套用 bindings.ini。
- More Better 原生快捷键卡片更新：F10 快速侧栏、Shift+F10 经典菜单、F9 性能面板、Alt+Enter 无边框全屏、Ctrl+F12 Bug 报告包、手柄 Start+Select 菜单组合键。

### 验证

- 界面测试：More Better 设置页中文（HUD 位置、无限制、语言选项）；More Better/VODKA/VIctory 按键绑定页均为同一编辑器（39 组动作、73 个可改键位）；VIctory 启动计划包含 `BOGDY_MNK_BINDINGS=<共享 bindings.ini>`。
- Rust 测试 136 项通过；TypeScript 检查通过。