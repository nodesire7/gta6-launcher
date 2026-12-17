> **中文译本** — 对应上游 `docs/environment-variables.md`。上游更新后请同步本文件。

# 命令行命令与环境变量参考

---

## 1. 命令行子命令（`larp.exe`）

| 命令 | 说明 |
|---|---|
| `larp.exe run "<game_exe>" --execute [--console series-x\|series-s] [--stream-budget <MB>]` | 运行游戏（通常由 `series-s.cmd` / `series-x.cmd` 调用）。 |
| `larp.exe nv-profile` | 显示 `larp.exe` 当前的 NVIDIA 驱动着色器堆（`0x001ABC0F`）设置（无需管理员权限）。 |
| `larp.exe nv-profile --mb 2048` *（或 `1024`）* | 创建/更新 `"Larp (shader heap)"` 的 NVIDIA 驱动配置（需在**管理员** PowerShell/CMD 中运行）。 |
| `larp.exe nv-profile --remove` | 删除 `"Larp (shader heap)"` NVIDIA 配置（需要管理员权限）。 |
| `larp.exe zip-logs` | 把 `logs/*.log`、`options.ini`、`controls.ini`、`crashes.log` 和 `settings.ini` 打包到 `Larp\logs\larp-logs-<timestamp>.zip`，并抹去你的 Windows 用户名。 |
| `larp.exe config` | 显示当前生效的 `LARP_GAME_DIR`、`LARP_CACHE_DIR` 和 `LARP_DATA_DIR` 路径。 |

---

## 2. 环境变量（`LARP_*`）

在 `Larp\bin\launch.ps1` 中设置（或在运行 `larp.exe run` 之前在你的 shell 中设置）：

### 输入、鼠标与 DualSense
| 变量 | 取值 | 默认 | 说明 |
|---|---|---|---|
| `LARP_CONTROLS` | `auto`, `mnk`, `pad` | `auto` | `mnk` 强制使用 PC 鼠标键盘模式；`pad` 禁用 Raw Input 鼠标捕获；`auto` 先用键鼠，直到你使用手柄。 |
| `LARP_MOUSE_SENS` | float（例如 `1.0`、`1.5`） | `1.0` | 鼠标视角灵敏度倍率（也可在 `controls.ini` 中设置）。 |
| `LARP_MOUSE_INVERT_Y` | `0`, `1` | `0` | 为 `1` 时反转鼠标垂直视角。 |
| `LARP_WHEEL_SCROLL_INVERT` | `0`, `1` | `0` | 反转滚轮切换武器/电台的方向。 |
| `LARP_VEHICLE_AUTO_CENTER` | `0`, `1` | `1` | 设为 `0` 可让载具镜头停在你离开时的位置（不自动回正；build 1.0.2.1）。亦可在 `controls.ini` 中写 `vehicle_auto_center`。 |
| `LARP_KEYBOARD_DRIVING` | `0`, `1` | `0` | 设为 `1` 启用键盘驾驶：在车上时 W / S 为油门 / 刹车，Shift / Ctrl 为倾斜，鼠标右键 / 左键为 LB / RB（build 1.0.2.1）。亦可在 `controls.ini` 中写 `keyboard_driving`。 |
| `LARP_PROMPTS` | `auto`, `playstation`, `keys`, `xbox` | `auto` | 游戏内按键图标样式，启动时选定一次。`auto` = 当 `LARP_CONTROLS=mnk` 或未连接手柄时显示键帽，连接 DualSense/DS4 时显示 PlayStation 符号，否则显示 Xbox；`keys` = PC 键盘键帽。 |
| `LARP_DS_TRIGGERS` | `0`, `1` | `0`（`launch.ps1` 中为 `1`） | 通过 USB 与蓝牙启用 DualSense 自适应扳机。 |
| `LARP_DS_TRIGGER_RUMBLE` | `0`, `1` | `0` | 把手柄震动同步到 DualSense 扳机上。 |
| `LARP_DS_LIGHTBAR` | `RRGGBB` 十六进制色值或 `off` | 蓝色 | 自定义 DualSense LED 灯条颜色（例如 `FF0080`）或 `off`。 |

### 显示、HDR、超分辨率与帧生成
| 变量 | 取值 | 默认 | 说明 |
|---|---|---|---|
| `LARP_RESOLUTION` | `<WxH>` | 游戏默认 | 启动时选择输出分辨率。在零售版 build 1.0.2.1 上，`3440x1440` 和 `5120x1440` 可启用原生超宽屏输出。`LARP_NATIVE_OUTPUT` 和 `LARP_NATIVE_SIZE` 按此顺序优先。 |
| `LARP_DISPLAY_MODE` | `windowed`, `borderless`, `fullscreen` | `windowed` | 启动时自动进入无边框或独占全屏。 |
| `LARP_DISPLAY_REFRESH` | `<Hz>`（`24..500`） | 桌面 | `LARP_DISPLAY_MODE=fullscreen` 时的目标刷新率。 |
| `LARP_DARK_TITLE` | `auto`, `1`, `0` | `auto` | 应用 Windows 10/11 深色标题栏（`auto` 跟随系统主题）。 |
| `LARP_SKIP_INTRO` | `0`, `1` | `0` | 启动时跳过开场影片（3840x2160、450 帧的第一段影片），直接进入菜单。不会跳过之后的影片。 |
| `LARP_SKIP_BINK` | `0`, `1`, `all` | `0` | 跳过 Bink 影片：`1` 跳过只播放一次的（Logo、开场），`all` 连循环播放的也跳过（菜单背景，之后会保持全黑）。通过 `GetProcAddress` 查找的影片不会被包装。 |
| `LARP_EXPOSURE` | `-2.0` .. `+2.0` | `0.0` | 实时亮度偏移，单位 EV（也可在 `F10` 菜单中实时调整）。 |
| `LARP_HDR` | `0`, `1` | `0` | Windows HDR 开启时启用原生 HDR10（`DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020`）。 |
| `LARP_HDR_MAX_NITS` | `200..10000` | EDID | 覆盖 HDR10 模式下向游戏报告的显示器峰值亮度。 |
| `LARP_HDR_PAPER_WHITE` | `80..500` | `150` | `LARP_HDR=1` 时 SDR HUD / UI 的亮度（nits）。 |
| `LARP_MFG_UNLOCKER` | `0`, `1` | `0` | 在 D3D12/NGX 初始化前从 `mfg\` 加载 `winmm.dll`，以在 RTX 30 系 GPU 上解锁 DLSS 帧生成（也对应 `F10` 中的 **Start → MFG Unlocker** 行）。解锁器只能通过 NVIDIA Streamline 生效：在 `LARP_FG_BACKEND` 未设置时，若能找到 `sl.interposer.dll`、`sl.common.dll`、`sl.dlss_g.dll`、`sl.reflex.dll` 和 `sl.pcl.dll`（见 `LARP_STREAMLINE_DIR`），并且找到解锁器的 `winmm.dll`，就会自动选用 `streamline` 后端。否则后端保持不变，日志中会有一条警告指明缺失的文件和搜索过的文件夹。 |
| `LARP_MFG_UNLOCKER_DLL` | `<path>` | unset | MFGUnlocker `winmm.dll` 的显式路径。 |
| `LARP_CVV` | `0`, `1`, `off`, `on` | `0`（`off`） | 可选开启的 NVIDIA NVAPI CPU 可见显存（CVV），用于 D3D12 `GPU_UPLOAD` 不可用时、支持 Resizable BAR / 扩展 BAR1（> 256 MiB）的 NVIDIA GPU（例如 RTX 20 Turing 或 Windows 10 / 24H2 之前的 RTX 30/40/50；也可在 `F10` -> `nvapi_cvv` 中切换，下次启动生效）。 |
| `LARP_FRAME_GENERATOR` | `dlss`, `fsr`, `mvfg`, `ditto`（或 `1`..`4`，按此顺序） | 未设置：能用 DLSS 生成就用 DLSS，否则用 FSR | 决定在游戏的帧之间由什么来生成帧（也对应 `F10` 中的 **Frame generator** 行；该变量优先于它）：NVIDIA DLSS 帧生成、AMD FSR 的帧生成、MVFG（本兼容层自带，任何显卡）或 DittoSR 的帧生成。在此指定的生成器失败时不会被替换：该次运行的帧生成会一直关闭。 |
| `LARP_FG_HUDLESS` | `0`, `off`, `false`, `no` 可禁用 | on | 帧生成会把游戏界面排除在外（DLSS-G `HUDLess` / FSR `HUDLessColor`），做法是在 UI 合成前捕获帧。仅当该捕获行为异常时才设为 `0`；此时帧生成按其引入前的行为工作。 |
| `LARP_FG_PACE_MADE` | `0` 可禁用 | on | 帧生成从 GPU 做出第一个生成帧的时刻起安排显示帧的节奏，而不是从游戏的 present 起算。此前，生成帧要晚一个生成周期的 GPU 时间才上屏，而游戏自身的帧仍占住自己的时隙，于是间隔一短一长交替（偶数帧数下出现抖动）。`0` 恢复旧的时间安排。 |
| `LARP_FG_BACKEND` | `ngx`, `streamline` | `ngx` | DLSS 帧生成的后端。`ngx` 是 larp 自己的路径（Windows 与 Wine 相同）。`streamline` 为可选开启：NVIDIA Streamline（`sl.interposer.dll` + `sl.dlss_g`/`sl.reflex`/`sl.pcl`/`sl.common`、`nvngx_dlssg.dll`）在设备创建前加载，直接队列与交换链通过它的代理创建，DLSS-G 在每次 present 时生成帧并安排节奏；Reflex 也随之走 Streamline。未启用时不会加载任何 Streamline 组件（为 `LARP_MFG_UNLOCKER` 自动选用时除外，见该变量；显式设置本变量——包括设为 `ngx`——总是优先于那次自动选用）。缺少任何一项时：给出一条警告并走普通 present。 |
| `LARP_STREAMLINE_DIR` | `<path>` | 依次为 `<exe>\streamline`、`<exe>\dlss`、`LARP_DLSS_PATH` 中第一个存在 `sl.interposer.dll` 的目录 | Streamline 所在文件夹（`LARP_FG_BACKEND=streamline`，或为 `LARP_MFG_UNLOCKER` 自动选用时）。 |
| `LARP_STREAMLINE_VERIFY` | `0` 跳过 | on | 加载 `sl.interposer.dll` 前进行 Authenticode 签名校验（仅 Streamline 后端）。 |
| `LARP_STREAMLINE_LOG` | `<folder>` | unset | Streamline 自身的详细日志，写入该文件夹（仅 Streamline 后端）。 |
| `LARP_SL_BUFFERS` | `2..8` | `4` | Streamline 接管交换链时的后台缓冲数量（仅 Streamline 后端）。 |
| `LARP_DLSS_PATH` | `<folder>` | 未设置（启动器会设为 `bin\dlss`） | 模型文件夹：NGX 在 `larp.exe` 自身文件夹之后查找 DLSS 模型（`nvngx_dlss.dll`，DLSS 帧生成还需 `nvngx_dlssg.dll`）的位置。也是查找 Streamline 的目录之一（见 `LARP_STREAMLINE_DIR`）。 |
|
| `LARP_DITTOSR_PATH` | `<folder>` | `larp.exe` 旁的 `dittosr\` | 存放 DittoSR 的 `amd_fidelityfx_dx12.dll`（及其 `dittosr.ini`）的文件夹：对应 `F10` 菜单中的超分辨率 `dittosr` 与帧生成器 `ditto`。DittoSR 的帧生成拿到的是不含界面的帧，界面会原样叠加回它的帧上（`LARP_FG_HUDLESS=0` 时关闭）。 |
| `LARP_MOUSE_CAMERA` | `direct`, `1`, `native` | 未设置（右摇杆） | 可选开启的 1:1 直接鼠标镜头（无摇杆死区/平滑），移植自 Darner；`LARP_MOUSE_CAMERA_SENS` 设置每个鼠标计数对应的弧度（默认 `0.0015`）。 |
| `LARP_MAP_MOUSE` | `0` 禁用 | on（鼠标键盘） | 世界地图上的鼠标操作：单击 = 设置航点，拖动 = 平移，滚轮 = 缩放，右键 = 返回。 |
| `LARP_FIRST_PERSON` | `0`, `1` | `0` | 游戏自带的第一人称视角（也对应 `F10` 中的 `first_person` 行，游戏中按 `F7`）。仅游戏 build 1.0.2.1。 |

### 模组、AMD 兼容处理、性能与诊断
| 变量 | 取值 | 默认 | 说明 |
|---|---|---|---|
| `LARP_NO_MODS` | `0`, `1` | `0` | 为 `1` 时跳过从 `mods\` 加载 `.dll`/`.asi` 文件。 |
| `LARP_HOST_NAME` | `<file name>`（例如 `host.exe`） | unset | 从 `run --execute` 开始到模组加载完成（`larp.exe` 旁的 `winmm.dll` 代理、MFG Unlocker、`mods\`；像 NVIDIA 那样早期加载的库也可能自行把代理拉进来）这段时间里，进程的主模块对外使用这个文件名（在同一文件夹内），以适配那些只在它们认识的主程序中才启动的模组（在其 `DllMain` 中调用 `GetModuleFileNameW(NULL)`）。之后会立即改回，因此 larp 自身的路径保持不变。`winmm.dll` 是延迟加载的，所以 `larp.exe` 旁的代理会在那一刻按完整路径加载，而不是在进程启动时；日志和运行摘要会列明所用的 `winmm.dll`。 |
| `LARP_AGILITY` | `0` | 未设置（来自 `bin\D3D12\` 的 Agility SDK 1.620） | `0` 改用 Windows 自带的 D3D12 运行时，而不用随附的 Agility SDK；此时缓冲视图退回按元素创建。若没有 `bin\D3D12\D3D12Core.dll`，或其版本不同，larp 也会向 Windows 请求该运行时或版本。用于二分定位 `0x887A0005`。 |
| `LARP_TRAINER` | `0`, `1` | `0` | 在 `0x5A52_4F58_0000` 映射 Z-ROX 的共享手柄保持页。 |
| `LARP_AMD_GLASS_PREPASS` | `0`, `1` | `0` | 为 `1` 时在 AMD GPU 上保留可破坏玻璃着色器 `cad3ecfdcdcf2a7d`（AMD 上默认跳过，以防 `amdxc64` 崩溃）。 |
| `LARP_LEAVE_OUT` | `<hash1>,<hash2>` | unset | 以逗号分隔的 16 位十六进制着色器哈希，其管线将被跳过。 |
| `LARP_PRELOAD_THREADS` | `low`, `medium`, `high`, `max`, `<1..32>` | 按处理器与内存 | 后台着色器/管线编译的工作线程数。未设置时：逻辑处理器数量的 75%（2 到 24），而在游戏被保持在菜单进行首次编译期间为每个逻辑处理器一个线程；两者都受已安装内存限制（16 GB 及以下 4 个，24 GB 6 个，32 GB 12 个，64 GB 16 个，更高 24 个）。在此设定值会同时作为两者的线程数。编译时每个工作线程会让 `larp.exe` 多占约 0.5 GB。 |
| `LARP_PIPELINE_HOLD_PRIORITY` | `below`, `normal` | `below` | 游戏被保持在菜单期间编译工作线程的优先级。`normal` 会在整个首次编译期间与 PC 上运行的其他一切争抢，在唯一一次成对测量中约快 3%；保持结束后工作线程始终低于 normal。 |
| `LARP_PRELOAD` | `0`, `1` | `0` | 管线预载运行：制作此前各次运行列出的管线，保存列表与二进制块，然后在接受任何输入前退出，使下次启动的菜单保持时间很短。`LARP_PRELOAD_FLUSH_S`（默认 `120`）是退出前等待二进制块写入的最长时间；所有二进制块写完即退出。 |
| `LARP_WORKER_STACK_MB` | `0`, `<1..1024>` | Wine 下为 `64`，其他环境为 Rust 默认 | 管线工作线程的栈大小。在 Wine 下，vkd3d-proton 的 DXIL 到 SPIR-V 转换可能递归超过默认的 2 MiB。只保留地址空间，不提交内存。`0` = Rust 默认（2 MiB）。 |
| `LARP_GUARD_HOT` | `<ms>`, `0` | Wine 下为 `20`，其他环境为 `0` | 被守护的内存块若在守护后这段时间内又被游戏写入，就会在这段时间内保持不设守护，改为在每次刷新时重新复制。减少写入错误和保护属性变更，这些在 Wine 下代价高得多。`0` = 关闭。 |
| `LARP_WINE_NO_SPARSE` | `0`, `1` | Wine 下为 `1`，其他环境为 `0` | 不使用保留（tiled）缓冲：光追结构内存、位置池和流式几何缓冲都改为整块分配。用于绕过 Proton + vkd3d-proton 下 NVIDIA 驱动的 GPU VA 映射失败（`intermapRegisterDmaMapping: Failed to insert new mapping node`），该问题曾导致整台 PC 死机。`0` = 继续使用保留缓冲。 |
| `LARP_PIPELINE_CACHE_DIR` | `<folder>` | 未设置（`LARP_CACHE_DIR` 下的 `pipelines\`） | 仅存放已编译管线缓存的文件夹（`blobs-windows-v1-*`、`created-pipelines.bin`、`created-shaders.bin`、`quad-pipelines.txt`），例如放在另一块硬盘上；其他内容仍留在 `LARP_CACHE_DIR` 下。不存在时会创建。也可在 `data\<title id>\settings.ini` 中写 `pipeline_cache_dir = <folder>`；该变量优先于文件。无法创建（或位于 larp 源码树内）的文件夹会报一条警告并改用默认值。移动文件夹不会移动已有文件：请自行复制，否则管线会被重新编译。 |
| `LARP_PIPELINE_BLOBS` | `0`, `1` | `1` | `0` 不在磁盘上保留已编译管线（`pipelines\blobs-*`），也不从那里加载：每次运行都重新编译所有管线，而此前各次运行的管线列表仍保留。用于绕过 Wine + Mesa RADV 下缓存二进制块导致的损坏（#732）。 |
| `LARP_PIPELINE_WAIT_MS` | `<ms>`（例如 `8`） | `0`（关闭） | 可选开启的每帧等待预算（ms），用于非持久图形管线，以消除驾驶时的着色器编译卡顿。 |
| `LARP_LANGUAGE` | `auto`, `en`, `de`, `fr`, `es`, `pl`, `pt-BR`, `tr`, `zh-CN`, `zh-TW` | `auto`（系统 UI） | UI/覆盖层/命令行语言（也可在 `F10` 菜单中或通过 `--lang` 实时切换）。 |
| `LARP_DSTORAGE_WORKERS` | `<1..64>` | 逻辑核心数 | DirectStorage 解压的工作线程数。 |
| `LARP_DSTORAGE_STAGING_MB` | `<16..512>` | `32` | DirectStorage 暂存缓冲大小（MiB），用于高速 NVMe 硬盘。 |
| `LARP_STACKS_AT_KILL` | `0`, `1` | `0` | `1` 会在游戏的 30 秒看门狗终止运行时（写入地址 0，`+0x23cf683`）打印每个线程的栈，以指出帧循环卡在哪里。 |
| `LARP_TITLE_WATCHDOG` | `0` | 未设置（保持原样） | `0` 让游戏的 30 秒看门狗退出（仅 1.0.2.1），这样长时间停顿不会在 `+0x23cf683` 处被当作崩溃结束。此时真正的挂起仍然是挂起。 |
| `LARP_MEMORY_ORPHANS` | `0`, `1` | `0` | 实验性（#468）：游戏已释放、但仅被读取内存的着色器的地址表引用的缓冲，其宿主副本在闲置 8 帧后释放，而不是一直保留到 1,023 个编号全部用满。尚未在实际游玩中验证；日志中的 `memory:` 行（每分钟一次）会显示它释放了什么。 |
| `LARP_NO_ADVISOR` | `0`, `1` | `0` | 关闭启动时的 NVIDIA 着色器堆与 XMP/EXPO 内存速度警告。 |
| `LARP_D3D12_DEBUG` | `0`, `1` | `0` | 启用 Windows D3D12 调试层（需要“图形工具”可选功能）。 |
| `LARP_D3D12_DRED` | 设置 / 不设置 | unset | 设备移除（Device Removed）数据：发生设备移除时，日志会指出每个列表停在哪条命令以及出错的 GPU 地址。有少量 CPU 开销。 |
| `LARP_BYTE_VIEWS` | `0` | 未设置（支持时开启） | `0` 让所有缓冲视图按元素创建，而不用 `ID3D12Device15::TryCreateShaderResourceView` 的字节偏移视图。用于二分定位 `0x887A0005`。 |
| `LARP_SHADER_REPLACE` | `<folder>`, `0` | `bin\shader-replace` | 替换着色器所在的文件夹；`0` 表示所有着色器按翻译结果运行（无需文件夹）。用于二分定位 `0x887A0005`。 |
| `LARP_OWNERLESS_VIEWS` | `<n>`, `0` | `1048576` | 保留多少个没有资源可释放的视图表条目。不再适配某个形状记录的已放置视图会变成一个此类条目，而别处不会释放它：形状填满后每秒约 15,000 个，70 分钟后达 16.7 GB，帧时间翻倍。`0` 表示全部保留，与以前一样。超出上限的最旧条目会被丢弃。仍指向已丢弃条目的槽位在游戏重新写入该槽位前会被当作无视图。 |
| `LARP_KEPT_MIPS_MB` | `<MiB>` | 未设置（显卡预算剩多少就用多少） | 保留纹理 mip 层级的存储最多可占用显卡的多少内存。未设置时，只有当纹理堆的剩余空间低于预算所需时才会丢弃保留的层级，而这部分剩余空间会把纹理放不进去的空洞也算在内（#889：在 8-12 GB 显卡上会一路涨到上限）。在这类显卡上 `512` 是个值得一试的值；设得太低，重新访问某个区域时纹理会再次读取。 |
| `LARP_FAST_HEAP_TABLES` | `0`/`off` 禁用（重启后生效） | on | 在 `draw::State::heap_buffers` 与 `view_shifts` 中走快速路径的 `(list.id(), heaps)` 缓存检查。 |
| `LARP_OPT_COPY_BATCH` | `0`/`off` 禁用（重启后生效） | on | 把互不相交的 `pieces_send` + `small_send` + `heapfeed` 复制统一为一次 `copy_send`，对连续复制排序/合并，并用 `COPY_DEST` 全局增强屏障在同一个 `ID3D12GraphicsCommandList7` 上为重叠区间排序。 |
| `LARP_OPT_VIEW_MIRROR` | `0`/`off` 禁用（重启后生效） | on | 通过每槽位的 `null_kind` 跳过冗余的 `null_for` D3D12 调用，影子化 `strides` 以避免空操作的 WC GPU 内存刷新，并在 `HostHeap::note_buffer` 中使用无锁的 `is_buffer` 位集（在 64 条带的 `HostHeap::made` 之上）。 |
| `LARP_OPT_LIST_REUSE` | `0`/`off` 禁用（重启后生效） | on | 对已释放的列表跳过 `HostList::reset()` 中冗余的 `HostList::clear()`，为空 `own_back()` 加保护，并在 `list::recycle()` 中批量处理 `SPARE_STATES`/`IDLE` 加锁。 |
| `LARP_OPT_RELEASE_HELD` | `0`/`off` 禁用（重启后生效） | on | 在推测性的 `queue::release_held` 调用中跳过对 `RELEASING` 的争用（`try_lock` + `RECHECK` 交接），并把已完成的纯释放型 COM 上传/影子交给一个数量受限的低优先级 `larp-reaper` 线程处理。 |
| `LARP_AUDIO_LOCK` | `1` 启用，`0`/`off` 禁用 | off | 把 APU 堆页（XMA 输入与环形缓冲）锁定在进程工作集中，最多 1 GiB，这样在长时间会话中、larp 已提交的大部分内存被换出后，突然出现的一批新语音不会因等待这些页而错过混音器时限。 |
