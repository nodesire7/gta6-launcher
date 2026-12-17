> **中文译本** — 对应上游 `docs/controls-and-input.md`。上游更新后请同步本文件。

# 操作、键鼠、DualSense 与修改器指南

---

## 1. 键鼠（`LARP_CONTROLS=auto|mnk|pad`）

原版 `larp` 只支持把键盘按键当作手柄按键，没有任何鼠标输入。我们的**增强分支（v2+）**加入了原始输入（Raw Input，`WM_INPUT`）鼠标视角、鼠标扳机、滚轮切换、PC 键盘键帽提示，以及可自定义的 `controls.ini` 键位。

### 捕获与释放鼠标
- 在 `auto` 模式下，正在使用的实体手柄优先。最后一个活跃手柄空闲 300 ms 后（或一断开就立刻），键鼠映射会恢复。`mnk` 则不管之前有没有手柄输入，都保持已配置的键位可用。
- 捕获鼠标期间，采样到的一次短促按键/扳机按压会保留给下一次手柄读取，最长 100 ms。这不会改变按键绑定，不会延长鼠标移动，也不会产生重复按压。
- **捕获鼠标：** 等启动阶段的着色器编译结束，然后在**游戏窗口内单击左键**（没有手柄在使用时，或 `LARP_CONTROLS=mnk` 时随时都可以）。
- **释放鼠标：** 按 **`F10`**（打开设置面板），或按 **`Alt+Tab`** 切出窗口。

### 默认键鼠键位

| 操作 | 默认按键 / 鼠标键 | 对应 Xbox 手柄 |
|---|---|---|
| **移动 / 转向** | `W` `A` `S` `D` | 左摇杆 |
| **视角 / 瞄准** | **鼠标移动** *（或 `I` `J` `K` `L`）* | 右摇杆 |
| **射击 / 加速（油门）** | **鼠标左键** *（或 `X`）* | 右扳机（`RT`） |
| **瞄准 / 刹车 / 倒车** | **鼠标右键** *（或 `Z`）* | 左扳机（`LT`） |
| **冲刺** | `Left Shift` | `A` |
| **确认 / 接受** | `Enter` | `A` |
| **跳跃 / 手刹** | `Space` | `X` |
| **换弹 / 取消 / 返回** | `R` / `Backspace` | `B` |
| **上车 / 下车** | `F` | `Y` |
| **互动 / 情境操作** | `E` | 方向键右 |
| **武器轮盘** | `Tab` / **鼠标侧键 4** | 左肩键（`LB`） |
| **进入掩体** | `Q` / **鼠标侧键 5** | 右肩键（`RB`） |
| **切换武器 / 方向键左右** | **鼠标滚轮** | 方向键左 / 右 |
| **蹲下 / 潜行** | `Left Ctrl` | 左摇杆按下（`L3`） |
| **向后看** | `C` / **鼠标中键** | 右摇杆按下（`R3`） |
| **手机 / 方向键** | `1` `2` `3` `4` *（或方向键）* | 方向键上 / 下 / 左 / 右 |
| **相机模式 / 视角** | `V` | View / Select |
| **暂停 / 地图** | `Esc` / `P` / `M` | Menu / Start |
| **Larp 设置菜单** | **`F10`** | — |
| **Larp 性能面板** | **`F9`** | — |
| **无边框窗口切换** | **`Alt + Enter`** | — |

### 可选载具操作（默认关闭）
- **键盘驾驶**（在 `controls.ini` 中设 `keyboard_driving = 1`，或 `LARP_KEYBOARD_DRIVING=1`）：坐在驾驶位时（飞机除外），`W` / `S` 是油门 / 刹车，`Shift` / `Ctrl` 是侧倾，鼠标右 / 左键是 `LB` / `RB`。
- **载具镜头不自动回正**（`vehicle_auto_center = 0`，或 `LARP_VEHICLE_AUTO_CENTER=0`）：在载具里镜头会停在你最后留下的位置。

两项都需要 1.0.2.1 及以上的构建（启动时会检查），保持关闭时不会改变任何东西。

### 自定义键位与灵敏度（`controls.ini`）
`controls.ini` 是**可选**的（不创建它也会自动使用默认值）。要自定义键位或灵敏度：
1. 把 [`docs/controls.example.ini`](./controls.example.ini) 复制到你的主 **`Larp\`** 文件夹，并把文件名改成 **`controls.ini`**（与 `options.ini` 放在一起）。
2. 修改任意按键或灵敏度数值，然后重启游戏。

### 在游戏内显示 PC 键帽按键提示
使用 `LARP_PROMPTS=auto`（默认值）时，只要设置了 `LARP_CONTROLS=mnk` 或没有连接手柄，启动时就会选用键帽提示。如果你想强制启用（例如插着手柄时），可在 `Larp\bin\launch.ps1` 里设置：
```powershell
$env:LARP_PROMPTS = 'keys'
```

---

## 2. PlayStation DualSense / DualSense Edge / DualShock 4

增强版 `larp.exe` 在 **USB 和蓝牙**下都内置了**原生 HID 支持** —— 不需要任何第三方重映射工具！

1. 启动前请**完全关闭 DS4Windows 和 Steam**！这两个工具会拦截或创建虚拟 Xbox 手柄，与原生 HID 轮询冲突。
2. 用 USB 或蓝牙连接你的 DualSense 或 DualShock 4，然后启动 `series-s.cmd` 或 `series-x.cmd`。
3. 当 `LARP_PROMPTS=auto` 检测到 PlayStation 手柄时，**PlayStation 按键提示**（`Cross`、`Circle`、`Square`、`Triangle`、`L1`–`R2`、`Touchpad`）会**自动**启用。
4. **自适应扳机**（`LARP_DS_TRIGGERS=1`）在 `launch.ps1` 里默认开启。
5. **可选自定义**（在 `Larp\bin\launch.ps1` 中）：
   - `$env:LARP_DS_LIGHTBAR = 'FF0080'`（十六进制 RGB 颜色，或 `'off'` 关闭灯条）
   - `$env:LARP_DS_TRIGGER_RUMBLE = '1'`（把游戏的震动马达映射到自适应扳机上）
   - `$env:LARP_PROMPTS = 'xbox'`（如果你在 PlayStation 手柄上更习惯 Xbox ABXY 图标）

---

## 3. 原生 `mods\` 加载器与修改器（WorldSmith / Z-ROX / Kerosene）

增强版 `larp.exe` 会在启动时原生加载 `.dll` 和 `.asi` 模组 —— 不需要 `xinput1_4.dll` 代理：

1. 在你的 `Larp\` 文件夹里创建一个 **`mods`** 文件夹（`Larp\mods\`）。
2. 把你的修改器 `.dll` 或 `.asi`（例如 `worldsmith.dll`）放进 `Larp\mods\`。
3. **Z-ROX 手柄接管（`LARP_TRAINER=1`）：** 设置 `LARP_TRAINER=1` 后，`larp.exe` 会映射共享的 Z-ROX 内存页（`0x5A52_4F58_0000`），这样用手柄浏览 Z-ROX 菜单时，游戏内的方向键 / A / B / LB / RB 输入会自动暂停。
4. 如果你想在临时禁用所有模组的情况下启动，设置 `$env:LARP_NO_MODS = '1'`。
