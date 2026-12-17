**公开测试版 · 修正「游戏内原生快捷键」的默认值（v2.28.9）**

- 之前列出的原生快捷键部分默认值是错的：
  - **VODKA**：F5 是「强制步行模式（Force On-Foot）」，不是键盘驾驶；补上 F6 光标锁定/解锁、F7 第一人称、`[` / `]` 瞄准灵敏度、Alt+Enter 无边框全屏、F9 性能 HUD、F10 设置与实时控制编辑器（按 VODKA v0.7.5 README）。
  - **官方 Larp（larpcity）**：改为文档列出的 F10 设置/语言/实时控制、F7 第一人称、F11 模拟扳机、Backspace 的 MFG Unlocker 菜单（启用 `LARP_MFG_UNLOCKER=1` 时），去掉不确定的调试键。
  - **More Better**：保留 F10 快速侧栏/设置面板（含性能 HUD）、F9、Ctrl+F12 Bug 报告包，补充手柄 Start+Select 菜单组合键（默认关闭，F10 → Controls 开启）。
- 这些功能键在 VODKA v0.7.5、官方 Larp、More Better 的引擎源码里是写死的常量（例如 `perf_key` 固定 F9、F10 菜单键固定 0x79、VODKA 的 F5–F8 实时键写死在输入模块里），没有任何设置项、环境变量或 bindings.ini 字段可以改绑，所以启动器只能如实列出，不能提供改键；可改的是游戏操作键（设置 → 按键绑定 / 键盘、鼠标与手柄映射）。
- 界面测试同步更新并通过；启动计划/状态测试通过。