**公开测试版 · VIctory Bogdy 的原生快捷键现在可以在启动器里修改（v2.28.10）**

- 「设置 → 按键绑定」对 **VIctory Bogdy** 线路新增 **Bogdy Menu 原生热键** 编辑区，直接读写引擎目录的 `mods\BogdyMenu\settings.ini`，可修改：
  - `menu_key` 打开/关闭菜单（VIctory 自动键：F7）
  - `clean_key` 干净录制模式（F8）、`ghost_key` Ghost Observer（F9）、`noclip_key` Noclip（F11）、`first_person_key` 第一人称（F5）、`spooner_key` Spooner（F6）
  - `waypoint_key`、`undo_teleport_key`、`auto_drive_key`、`vehicle_jump_key`、`restore_character_key`、`reload_plugins_key`（默认无）
  - 留空或填 `auto` = 自动键位，填 `none` = 不绑定；修改后重启游戏生效。
- 这些值是 Bogdy Menu 自己支持的设置（Bogdy Menu 的 Settings → Hotkeys 页使用同一个 settings.ini），所以这次是真正可改的；引擎自身的 F10 设置菜单 / F1 画面菜单 / F3 统计面板等仍是引擎写死的键。
- 上一版 v2.28.9 已修正 VODKA / 官方 Larp / More Better 原生快捷键列表里写错的默认值（例如 VODKA 的 F5 是强制步行模式，不是键盘驾驶；补上 F6/F7/[ ]/Alt+Enter 等）。这些引擎的 F 键在源码里是编译常量，没有可改配置，启动器只能如实列出；可改的仍是游戏操作键（按键绑定 / 键盘、鼠标与手柄映射）。
- 验证：界面测试在 VIctory 线路的按键绑定页把 `menu_key` 从 F10 改为 F8，确认 `mods\BogdyMenu\settings.ini` 中 `menu_key=F8` 且其它行保留；启动计划与状态测试通过。