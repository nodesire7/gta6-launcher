# 统一键位（Unified Input）

六条线路（VODKA、More Better、官方 NVIDIA LARP、VIctory Bogdy、AMD、低配显存 DelusionFix）共用一份语义键位配置。它写在游戏目录的**父目录**下的 `seting` 文件夹：

```
<游戏目录父目录>\seting\input-profile.ini
```

对本机当前游戏目录 `F:\Game\GTA 6\Gamefile`，即：

```
F:\Game\GTA 6\seting\input-profile.ini
```

备份在 `seting\backups\<线路>\<文件名>.orig`（原文件存在）或 `.absent`（原文件不存在）。统一键位**默认开启**；关闭后恢复各线路原文件，重新启用后再次生成。

## 语义配置

`input-profile.ini` 以游戏动作（而不是某个引擎的字段名）为键：

- `[Movement]`：`move_forward/backward/left/right`、`sprint`、`jump`
- `[Vehicle]`：`keyboard_driving`、`accelerate`、`brake`、`steer_left/right`、`handbrake`、`lean_forward/backward`
- `[VehicleExtra]`：`horn`、`radio`、`headlights`
- `[Mouse]`：`aim`、`shoot`
- `[Actions]`：近战、装弹、取消、确认、上下车、互动、掩体、武器轮盘、回头看、Focus、蹲下、慢走、暂停、地图、视角、菜单、十字键、半按扳机、右摇杆鼠标/拖动、右摇杆视角
- `[Extras]`：快速投掷、切换肩视角、扑倒、载具瞄准
- `[Aircraft]`：油门、偏航、俯仰、滚转、开火、起落架

默认值见 `InputProfileManager.cs` 的 `BuildFields()`。例如 Movement 默认 W/S/A/D、Shift、Space；载具默认 `keyboard_driving=1`、W/S/A/D、Space 手刹、Shift/Ctrl 倾斜；鼠标默认 Mouse2 瞄准、Mouse1 射击。

首次生成时优先从 `Gamefile\bindings.ini`（VODKA、也是兼容格式的主文件）迁移；没有该文件时再读 More Better 的 `controls.ini`，再读 Other 线路的原生键位。当前方案的字段映射为 A=奔跑/确认、X=跳跃、B=装弹/取消/近战、LS=蹲下；`Actions.melee` 并入 B/reload 字段，不再加入 X/jump 字段，避免“设置 jump=Space 但 X 仍然跳跃”。只读取能识别的字段，原生文件里的未知字段、注释和 VODKA 专属字段（例如 `Sprint`）会在各适配器生成时保留。

## 适配器

| 线路 | 引擎接口 | 本次生成的入口 | 映射与限制 |
|---|---|---|---|
| **VODKA** | `bindings.ini`（`LARP_MNK_BINDINGS`，v0.7.7 已确认读取；字段/默认值来自 v0.7.5 源码及 v0.7.7 二进制） | `Gamefile\bindings.ini`；启动 VODKA 时前端把该路径传给 Rust 运行器 | 生成完整 39 个动作及设置；`KeyboardDriving=1`、`AutoPadLayout=1`；`A=Shift, Enter`、`X=Space`、`B=R, Backspace, X`、`LS=Ctrl`；近战键并入 B 字段，X 只保留跳跃键。VODKA 无独立载具油门/刹车/转向字段、无自定义倾斜、无慢走/半按扳机/摇杆拖动字段。 |
| **More Better** | `controls.ini`（`profile=custom`、`inherit_bindings=0`、`keyboard_driving=1`、`vehicle_throttle/vehicle_brake`；lmb v0.6.3 源码） | `Larp-MoreBetter\controls.ini`；同时 `Gamefile\bindings.ini` 仍作为 `LARP_MNK_BINDINGS` 的底层文件 | 字段名是手柄按钮名，按当前游戏手柄方案映射：`sprint`(A)=Shift, Enter（奔跑/确认）、`jump`(X)=Space（跳跃）、`crouch`(LS)=Ctrl（蹲下）、`reload`(B)=R, Backspace, X（装弹/取消/近战）；`vehicle_throttle/vehicle_brake` 写 W/S，转向使用 `move_left/right`。X 键不再被加入 jump 字段；近战并入 B 字段。这修复了 More Better 车辆仍由 LMB/RMB 控制的问题：`keyboard_driving=1`。More Better 的 `profile` 不自动识别手柄方案；若游戏内控制器方案是 Default（A=跳跃、X=近战），需要改用 Default 风格字段。无独立倾斜键、无视角右摇杆/Extras 字段。 |
| **官方 NVIDIA LARP** | `controls.ini`；C# `InputProfile.EnvironmentFor` 传 `LARP_CONTROLS_INI`（larpcity 当前 main 源码） | `Larp\controls.ini` | `profile=custom`、`pad_layout=classic`、`keyboard_driving=1`；`sprint`(A)=Shift, Enter、`jump`(X)=Space、`crouch`(LS)=Ctrl、`reload`(B)=R, Backspace, X（近战并入 B，X 只跳跃）；`melee` 隐藏字段置 none；写入完整受支持字段。无独立载具字段、无自定义倾斜、无 Extras 字段。 |
| **VIctory Bogdy** | `bindings.ini`（VODKA 格式，`BOGDY_MNK_BINDINGS`；v2.5.0 源码/运行日志） | `Gamefile\bindings.ini` | 与 VODKA 共用兼容文件；`KeyboardDriving=1`、`AutoPadLayout=1`；`A=Shift, Enter`、`X=Space`、`B=R, Backspace, X`、`LS=Ctrl`。无 `controls.ini` 读取。 |
| **AMD** | 线路根目录 `bindings.ini`（Darner 20 键；`LARP_MNK_BINDINGS`），`options.ini` 设 `darner_mouse=on`；4.5.1 包文档/脚本/二进制 | `Larp-AMD\bindings.ini`、`Larp-AMD\options.ini`；C# AMD 的 `GameKeyFile` 改为根目录文件 | 只写 Darner 20 键，按当前游戏手柄方案：A=Shift, Enter（奔跑/确认）、X=Space（跳跃）、B=R, Backspace, X（装弹/取消/近战）、LS=Ctrl（蹲下）、RT/LT=Mouse1/Mouse2。**AMD 4.5.1 没有 `keyboard_driving`/手刹/倾斜字段，不能声称修复键盘驾驶**；`focus`/视角/慢走/喇叭/电台/车灯/半按扳机/拖动/飞机/Extras 也未暴露。无完整源码，物理语义为 UNVERIFIED。 |
| **低配显存 DelusionFix** | `controls.ini`（DF 1.5.2 二进制/启动脚本；`LARP_CONTROLS_INI`）；启动器检测到 `controls.ini` 后按 official 线路处理 | `Larp-Delusion\controls.ini` | 只写 DF 1.5.2 支持的 controls.ini 字段子集；`keyboard_driving=1`；`sprint`(A)=Shift, Enter、`jump`(X)=Space、`crouch`(LS)=Ctrl、`reload`(B)=R, Backspace, X（近战并入 B，X 只跳跃）。无独立确认/取消/暂停/地图、无慢走/喇叭/电台/车灯/半按扳机/视角/拖动/飞机/Extras 字段；倾斜实现与精确合并规则 UNVERIFIED。 |

### 鼠标与手柄

- 在 `controls.ini` 系引擎（More Better、NVIDIA、DelusionFix）里 LMB/RMB 默认硬绑定 RT/LT。统一默认 `Mouse.aim=Mouse2`、`Mouse.shoot=Mouse1` 时，适配器把 `aim_key/shoot_key` 写成 `none`，避免键盘 fallback（lmb 默认 X/Z）与近战键等冲突，LMB/RMB 仍由引擎硬绑定工作；用户改成其他鼠标键时再写入这些 fallback，引擎会释放硬绑定。VODKA/VIctory/AMD 使用显式 `LT/RT`。
- 统一键位不修改 `gbt-gamepads.txt`，也不写手柄映射；手柄继续由启动器现有手柄映射工具/引擎自身处理。

## 迁移、备份、错误

- 生成前用原子写入（临时文件 + 替换）；原文件先备份成 `.orig`，原本不存在的文件记 `.absent`，关闭统一键位时恢复/删除。保留未知字段、注释和未管理的设置。
- 迁移顺序：`Gamefile\bindings.ini`（VODKA/兼容格式）→ More Better `controls.ini` → 官方 LARP `controls.ini` → VIctory/AMD/低配显存的兼容文件。More Better 与 larpcity 的迁移会按字段判断它是当前方案（A=Shift、X=Space、LS=Ctrl）还是旧 Default 方案。
- 缺失游戏目录、配置缺项（使用默认值）、损坏配置（未知键名/非法值）、不可写目标都会以明确错误返回；不会静默退回某条线路的旧键位。保存非法值不会改动文件。
- 统一配置本身缺失时自动创建；版本字段为 1。

## 启动器 UI

设置 → 按键绑定中的统一键位**内联**显示，布局与 VODKA 按键绑定编辑器一致：顶部工具栏（配置路径、点击录入提示、重新加载/恢复默认/重新生成）、提示条、`统一键位` 设置区（启用开关、键盘驾驶开关、当前线路适配状态）、按语义分组的键位行、键位胶囊与 `+ 添加`/`+ 绑定`，以及折叠的其他线路状态/当前线路说明。不新增独立弹窗或额外样式。

- 默认开启；关闭后恢复各线路原有键位文件，下方显示当前线路原生编辑器（VODKA/More Better/VIctory 为现有 VODKA 风格编辑器；官方线路使用现有输入工具）。关闭状态下仍可在统一键位设置区重新开启。
- 键位录入沿用 VODKA 编辑器的交互：点击键位胶囊或 `+ 添加`/`+ 绑定`，按键盘、鼠标键（LMB–MB5）或滚轮录入；Esc 取消；支持多键和逐键移除。修改后自动保存（180ms 防抖并串行提交）。
- 当前线路适配器状态、生成的文件路径、不支持/未适配项显示在设置区；其他已安装线路在折叠区，当前线路的映射说明在“当前线路说明”折叠区。
- 打开页面只做只读检查（`unified_input_status` → `unified-input-inspect`，不占工作区互斥锁）；保存、重置、开关、启动/准备时才写原生文件。
- 统一键位开启时不再显示“当前线路输入设置”的原生键位按钮，避免和统一配置互相覆盖；关闭后恢复原有原生入口。
- VODKA 启动前前端调用 `unified-input-apply` 并把运行时 `bindings` 路径指向 `Gamefile\bindings.ini`；非 VODKA 线路在 C# `prepare/install` 内自动生成。

## 测试

在 `tools/launcher/vodka/launcher` 下执行：

```powershell
# 需要最新编译的 obj\GbtTools.exe 与 bin\GTA6中文启动器.exe
$env:PYTHONIOENCODING='utf-8'
F:\Soft\Python\python.exe -u -B tests\unified_input.py
F:\Soft\Python\python.exe -u -B tests\victory_direct_plan_ui.py
F:\Soft\Python\python.exe -u -B tests\morebetter_zh_patch.py
F:\Soft\Python\python.exe -u -B tests\native_hotkeys_ui.py
F:\Soft\Python\python.exe -u -B tests\track_settings_ui.py
F:\Soft\Python\python.exe -u -B tests\victory_track_ui.py
F:\Soft\Python\python.exe -u -B tests\track_detect_ui.py
```

`tests\unified_input.py` 覆盖：默认创建/迁移（VODKA 与 More Better-only）、六线路生成、More Better 与 VODKA 的载具对照、鼠标映射、手柄文件不被改动、保存/重置/恢复原文件开关、保留未知字段与备份、只读检查、缺失游戏目录/损坏配置/不可写错误。

本机已通过：`unified_input.py`、`victory_direct_plan_ui.py`、`morebetter_zh_patch.py`、`native_hotkeys_ui.py`、`track_settings_ui.py`、`victory_track_ui.py`、`track_detect_ui.py`。

未执行/未验证：

- `tests\settings_v070_desktop.py` 需要外部 v0.7.0 便携包和 Agility D3D12 目录，本机缺少这些夹具，未运行；已按新 UI 更新其开关断言。
- 未在真实游戏中自动按键验证；输入行为结论来自引擎源码/二进制接口和生成的 native 文件测试。AMD、DelusionFix 无完整源码，相关精确解析行为与手柄方案映射为 UNVERIFIED；无法验证的项已在适配器状态中列出。
- 当前按实测游戏手柄方案（A=奔跑/确认、X=跳跃、B=装弹/取消/近战、LS=蹲下）映射：NVIDIA 设 `pad_layout=classic`；More Better、AMD、DelusionFix 按该方案写字段；VODKA/VIctory 使用 `AutoPadLayout=1`。如果游戏内控制器方案改为 Default（A=跳跃、X=近战等），使用 `controls.ini` 的路线需要重新按 Default 风格映射（NVIDIA 可将 `pad_layout` 改为 `default` 并调整字段）。
