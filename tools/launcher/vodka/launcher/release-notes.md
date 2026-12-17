**公开测试版 · 六线路统一键位配置（v2.28.15）**

### 本版重点：一份配置管理六条线路的键位

- 设置 → 按键绑定新增默认开启的**统一键位**。配置文件为游戏目录父目录下的 `seting\input-profile.ini`；首次检查、保存或启动时自动创建，并优先从现有 `Gamefile\bindings.ini` 迁移，保留未知字段和备份。
- 统一键位页面改为**内联 VODKA 按键编辑器风格**：工具栏、提示条、设置行、键位分组、键位胶囊、`+ 添加/绑定`、录入提示和折叠分组；没有新增独立弹窗或额外样式。点击键位胶囊即可用键盘、鼠标键或滚轮录入，`Esc` 取消；修改后自动串行保存。
- 六条线路共用同一份语义键位：VODKA、More Better、官方 NVIDIA LARP、VIctory Bogdy、AMD、低配显存 DelusionFix。关闭统一键位会恢复各线路原有文件，备份位于 `seting\backups`。

### 键位落地修正

按当前游戏手柄方案映射：**A=奔跑/确认、X=跳跃、B=装弹/取消/近战、LS=蹲下**。

- More Better `controls.ini`：`sprint = Shift, Enter`、`jump = Space`、`crouch = Ctrl`、`reload = R, Backspace, X`；近战并入 B 字段，不再加入 X 跳跃字段。修复 X 仍跳跃、Space 变成冲刺、Shift 不生效的问题。
- VODKA / VIctory 共用 `bindings.ini`：`A = Shift, Enter`、`X = Space`、`B = R, Backspace, X`、`LS = Ctrl`。
- 官方 NVIDIA：`profile = custom`、`pad_layout = classic`，字段同步为 A=奔跑/确认、X=跳跃、B=装弹/取消/近战、LS=蹲下。
- AMD 与低配显存：同样写入当前方案；AMD 4.5.1 仍没有 `keyboard_driving`/手刹/倾斜字段。
- More Better 继续使用 `keyboard_driving = 1`、`vehicle_throttle = W`、`vehicle_brake = S`、`move_left/right = A/D`，修复车辆仍由 LMB/RMB 控制的问题；`aim_key/shoot_key` 在默认鼠标方案下写 `none`。

### 适配与限制

- VODKA / VIctory 写完整 39 个动作及设置，`KeyboardDriving=1`、`AutoPadLayout=1`。
- More Better 写 `Larp-MoreBetter\controls.ini`；NVIDIA 写 `Larp\controls.ini`；AMD 写线路根目录 `bindings.ini` 和 `options.ini`；低配显存写 DF 支持的 `controls.ini` 字段子集。
- AMD 无 `keyboard_driving`/手刹/倾斜字段，不能声称修复其键盘驾驶；AMD、DelusionFix 的精确字段语义为 UNVERIFIED。NVIDIA/AMD/低配显存没有独立载具字段或完整 Extras。
- 当前映射按 A=奔跑、X=跳跃、B=装弹/取消/近战、LS=蹲下的游戏内控制器布局；若改用 A=跳跃、X=近战的 Default 布局，需要重新映射。NVIDIA 可把 `pad_layout` 改为 `default` 并调整字段。
- 真实游戏内按键仍需人工验证；自动化覆盖了配置迁移、六线路生成、开关恢复、VODKA 风格编辑器交互与构建。

### 文件 / 校验

- `GTA6-Launcher-v2.28.15.exe` — SHA-256 见 `SHA256SUMS.txt`。
- More Better 中文引擎资源保持 v2.28.14：`larp-more-better-v0.6.3-zh.exe`、源码 zip 与补丁仍在 v2.28.14 release；新版启动器继续按固定地址自动安装这份中文引擎。
- More Better 中文引擎下载失败/离线时保留官方英文引擎，不阻塞游戏启动。
