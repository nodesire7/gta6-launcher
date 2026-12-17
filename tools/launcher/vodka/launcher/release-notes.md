**公开测试版 · Larp-MoreBetter 中文化 + 按键配置统一（v2.28.11）**

### Larp-MoreBetter 中文适配

- 补全 More Better 设置的简体中文：32 个设置标题、39 段说明（语言、射线重建、HUD 位置/缩放、曝光、HDR/RenoDX 全组、第一人称、时间抗锯齿等）。
- 选项名称也做了中文：无限制、居中、屏幕边缘、无、超高质量（实验性）、原生 / DLAA（实验性）、语言选项（英语/德语/法语/…/简体中文/繁体中文）以及 ACES / DICE / OKLab / ICtCp / RenoDRT / RenoDX / DittoSR / DLSS-RR 等规范写法。

### 统一按键配置（以 VODKA 为准）

- 「设置 → 按键绑定」现在所有使用 `bindings.ini` 的线路都显示**和 VODKA 相同的按键编辑器**（同一套动作、默认值、分组与说明）：VODKA、Larp-MoreBetter、VIctory Bogdy、AMD、以及没有 controls.ini 的 lowvram 线路。
- 这些线路共用同一个 `bindings.ini`（默认位于游戏目录，由启动器通过 `LARP_MNK_BINDINGS` 传给引擎），也就是**同一份按键配置对所有线路生效**。More Better 引擎明确支持 `LARP_MNK_BINDINGS`，会读取这份统一配置。
- VIctory Bogdy 的按键绑定页现在也包含统一的 bindings 编辑器、原生快捷键卡片和 Bogdy Menu 热键（三者都在）；之前只有 Bogdy Menu 热键。
- 官方 Larp（larpcity）引擎使用另一套 `controls.ini`（动作名不同），仍由「键盘、鼠标与手柄映射」工具编辑 controls.ini，没有强行套用 bindings.ini，以免设置无效。
- 补充/修正 More Better 原生快捷键：F10 快速侧栏、Shift+F10 经典菜单、F9 性能面板、Alt+Enter 无边框全屏、Ctrl+F12 Bug 报告包、手柄 Start+Select 菜单组合键。

### 验证

- 界面测试：More Better 的设置页显示中文（HUD 位置、无限制、语言选项等）；More Better 按键绑定页出现与 VODKA 相同的编辑器（39 组动作、73 个可改键位）；VODKA/More Better/VIctory 其它界面测试全部通过。