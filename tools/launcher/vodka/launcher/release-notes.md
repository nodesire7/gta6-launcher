**公开测试版 · 修复 VIctory Bogdy 开始游戏时报「系统找不到指定路径」（v2.28.8）**

- 原因：启动 VIctory Bogdy 时，启动器会先在自己的日志目录写入 `Larp-Victory\logs\play.log`，但新安装的引擎目录里还没有 `logs` 文件夹，于是报「系统找不到指定的路径」。
- 修复：启动引擎前自动创建 `Larp-Victory\logs`（Rust 启动器与启动计划两侧都会保证）。不需要重装引擎，更新启动器后直接选 VIctory Bogdy 线路点「开始游戏」即可。
- 同时启动计划里也会确保该目录存在；其它内容同 v2.28.6 / v2.28.7（直接下载/校验引擎、保留 DLSS/Streamline 与缓存、自动准备便携 PowerShell 7）。
- 验证：用真实引擎目录生成启动计划成功，`Larp-Victory\logs` 已创建；线路状态显示 `v2.5.0`；原有测试通过。