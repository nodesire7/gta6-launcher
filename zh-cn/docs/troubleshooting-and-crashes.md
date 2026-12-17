> **中文译本** — 对应上游 `docs/troubleshooting-and-crashes.md`。上游更新后请同步本文件。

# 故障排查、退出码与崩溃地址自诊断

用这份指南，配合 `Larp\logs\play.log` 和 `Larp\data\7952987A\crashes.log`，几秒钟就能定位任何启动报错、退出码或游戏中途的崩溃。

---

## 1. 退出码速查表

| 退出码（十进制） | 十六进制 | 含义 | 首要修复方法 |
|---|---|---|---|
| **`-2005270523`** | `0x887A0005` | `DXGI_ERROR_DEVICE_REMOVED`（GPU 挂起 / 驱动重置） | **NVIDIA：** 以管理员身份运行 `larp.exe nv-profile --mb 2048`（或 `1024`）。<br>**AMD / 显存偏低：** 改用 `series-s.cmd`，调低 `stream_budget`，删除 `Larp\cache`。 |
| **`-1073741819`** | `0xC0000005` | 访问冲突（最常见于 **AMD RX 9060 XT / 9070 / 9070 XT** 编译着色器时） | 升级到 **Enhanced v2+**（`SHA-256: 19FC9199...`），**删除 `Larp\cache`**，然后重新启动。 |
| **`-1073740791`** | `0xC0000409` | 主动中止（`WaterTarget: no host copy of the texture; stopping`） | **笔记本 / 双显卡：** 在 Windows 图形设置里把 `Larp\bin\larp.exe` 强制设为 **高性能 GPU**。<br>**8 GB 显存显卡：** 改用 `series-s.cmd`，并在 `options.ini` 里设 `stream_budget = 2500`。 |
| **`-2147483645`** | `0x80000003` | 引擎断点 / 断言（`int3`） | 把 `Larp\data\7952987A\crashes.log` 里的 `+0x...` 偏移拿去对照下面的**第 3 节**！（通常是缺了 `ttdb_graphics.ttpf`，或在 `settings.ini` 里自定义了 `resolution`。） |

---

## 2. 常见错误的具体修复方法

### A. `exit -2005270523`（`0x887A0005` / `0x887A0006` 设备移除 / Device Removed）
- **NVIDIA 显卡上：** 几乎都是 NVIDIA 默认的 **512 MiB 着色器堆**被填满导致的 —— 加载画面一结束，就要一口气加载 2,200 条以上光追 / 计算管线。
  - **修复：** 以**管理员身份打开 PowerShell**，执行一条命令：
    ```powershell
    & "C:\path\to\Larp\bin\larp.exe" nv-profile --mb 2048
    ```
    *（8 GB 显卡用 `--mb 1024`。）* 执行 `& "C:\path\to\Larp\bin\larp.exe" nv-profile` 可确认是否生效。
  - 确认 BIOS 里已开启 **Resizable BAR**，Windows 的**硬件加速 GPU 计划（HAGS）**也已开启。
- **NVIDIA，已经设置过着色器堆，但进游戏几分钟后还是被移除：** 旧版本日志里那行 `no breadcrumbs (... 0x887A0004)` *不是*原因（它只说明设备移除的数据没开）；真正的原因是它后面那条 `0x887A0005`。要找出兼容层的哪一部分跟着一起被移除：在 `Larp` 文件夹里打开 `cmd` 窗口，一次只改一项，每项都跑到它崩溃、或明显超过平时能撑的时间为止：
  1. `set LARP_D3D12_DRED=1` —— 行为不变；之后日志会写出出错的命令和故障地址。请把那份 `play.log` 附到 issue 里。如果日志说没有在途的命令列表、也没有缺页，那设备就是在 larp 的命令列表之外被移除的：先检查上面说的着色器堆。
  2. `set LARP_BYTE_VIEWS=0` —— 缓冲视图改为按元素寻址，而不是 1.620 版的字节偏移视图。
  3. `set LARP_SHADER_REPLACE=0` —— 不做着色器替换（首次启动会重新编译受影响的管线）。
  然后运行 `series-s.cmd`。第一个能让设备移除消失的开关，就是嫌疑对象。日志里还会写出 Windows 的 TDR 设置（`TdrLevel`、`TdrDelay`、`TdrDdiDelay`），并在 GPU 挂起会冻住整机、或直接蓝屏而不是以设备移除结束本次运行时给出警告。
- **AMD 显卡上（例如 RX 6700 XT / 6900 XT / 7000 / 9000）：**
  - 先用 **`series-s.cmd`** 启动（Series X 模式会分配大得多的堆和光追池）。
  - 更新驱动或 `larp.exe` 之后，删掉 `Larp\cache`。
  - 在 `options.ini` 里设 `stream_budget = 2500`（8–12 GB 显卡），避免进入世界时因显存驱逐而卡死。
- **实际跑的是哪套 D3D12 运行时：** larp.exe 会向 Windows 请求 `bin\D3D12\` 里的 Agility SDK 运行时（1.620）。如果那个 `D3D12Core.dll` 缺失、或者是别的版本，larp 就改用 Windows 自带的运行时、或该文件自身的版本，并在日志里说明（`D3D12 runtime: asking Windows for SDK version ...`）。要二分定位设备移除，可以用 `set LARP_AGILITY=0` 改跑 Windows 自带的 D3D12 运行时（它同时也会关掉字节偏移缓冲视图）。

### B. `exit -1073741819`（`0xC0000005`），出现在 AMD RX 9060 XT / RX 9070 / RX 9070 XT 上
- **原因：** AMD 的 `amdxc64.dll` 着色器编译器在 RDNA 3/4 驱动上有两处空指针崩溃：
  1. 当缓冲的 `getDimensions` 尺寸查询与该缓冲的读取共用同一个 uniform 堆句柄时。
  2. 编译像素着色器 `cad3ecfdcdcf2a7d`（碎玻璃 alpha 预通道）时。
- **修复：**
  1. 从 [`v2026.12.05-enhanced-v2`](https://github.com/gamingwithhomie/larp/releases/tag/v2026.12.05-enhanced-v2)（或更新版本）下载最新的 **`larp.exe`**，放到 `Larp\bin\larp.exe`。
  2. **把整个 `Larp\cache` 文件夹删掉**（必须做 —— 否则转换器修复之前就已缓存的 DXIL 还会被继续喂给 `amdxc64.dll`！）。
  3. 用 `series-s.cmd` 启动。
  4. 如果某个新的着色器哈希在实验版 AMD 驱动上仍然出错，可以用 `$env:LARP_LEAVE_OUT = '<16-char-hex-hash>'` 把它跳过。

### C. `exit -1073740791`（`WaterTarget: no host copy of the texture; stopping`）
- 也顺便检查 Windows 的**提交限制（commit limit）**：这个游戏的内存分配远超物理内存。按 `Win+R`，运行 `SystemPropertiesPerformance.exe` → 高级 → 虚拟内存：选**系统管理的大小**，或在有剩余空间的 SSD 上自定义至少 **2 倍物理内存**的分页文件。16–32 GB 的机器上分页文件太小或已禁用，是造成这个退出的已知原因（也是 Windows 扩大提交时卡住好几秒的原因）。
- **原因：** `larp` 启动时无法为 `WaterTarget` 分配宿主端的 D3D12 纹理 / 回读副本。
- **修复 1（90% 的情况 —— 笔记本，以及带核显的台式机 CPU，如 Ryzen 7000/9000 或 Intel 非 F 系列）：**
  - Windows 把 `larp.exe` 分给了你的 Radeon / Intel 核显，而不是独立显卡！
  - 打开 **Windows 设置 > 系统 > 显示 > 图形**，点**添加桌面应用**，浏览到 `Larp\bin\larp.exe`，把它设为**高性能**。
- **修复 2（6–8 GB 显卡显存紧张）：**
  - 用 **`series-s.cmd`**（不要用 `series-x.cmd`）。
  - 编辑 `Larp\options.ini`，设 `stream_budget = 2000`（或 `2500`）。
  - 关掉吃显存的后台程序（浏览器、Wallpaper Engine、硬件加速的叠加层）。

### D. `Error: no replacement shaders: none of these folders exists`
- **原因：** 你在 Larp 运行时文件夹之外运行了 `larp.exe`（或者从源码编译后直接跑了 `target\release\larp.exe`，没有设 `LARP_SHADER_REPLACE`）。
- **修复：** 把 `larp.exe` 复制到完整 Larp 包的 **`Larp\bin\`** 文件夹里（和 `shader-replace\`、`dlss\`、`fsr\` 放在一起），然后用 `series-s.cmd` 或 `series-x.cmd` 启动游戏。

### E. 命令提示符窗口一闪就关
- **原因：** 可能是从没运行过 `configure.cmd`（报错 `no game-dir.txt`）、`game-dir.txt` 指向了错误的文件夹（里面没有 `game_scarlett_master.exe`）、`options.ini` 里有无效值（`frame_rate` 只接受 `30`、`40` 或 `60`），或者你直接双击了 `larp.exe`。
- **修复：** 先运行 `configure.cmd`，检查 `Larp\options.ini`，然后在已经打开的命令提示符窗口里运行 `series-s.cmd`，这样就能看到它打印的报错信息。

---

## 3. 按精确崩溃偏移诊断 `exit -2147483645`（`0x80000003`）

只要游戏以 **`-2147483645`** 退出，就用记事本打开 **`Larp\data\7952987A\crashes.log`**，看文件末尾的 `#0`：
```text
larp: unhandled exception 0x80000003 at larp-image-b99f876b74d4a77f.dll+0x3e42541
```
把 `dll` 后面的 **`+0x...`** 偏移拿去对照下表：

### `+0x3e42541` —— 标题画面过后几秒就崩溃
- **寄存器：** `rcx = 0x1f31873945e`, `rsi = 0xf98c39ca2f0cd62a`, `rdi = 0x29db39a8e9fc1f17`
- **确切原因：** 你的游戏文件夹缺少 **`data\ttdb\graphics\ttdb_graphics.ttpf`**（精确大小 **`34,411,776` 字节**）。不完整的游戏转储有时 `data\ttdb\` 里只有 `ttdb_peds.ttpf`、`ttdb_props.ttpf` 和 `textures_loose.ttpf`，没有 `graphics\` 子文件夹。当游戏在进入世界时查询某个图形纹理数据库键，就会正好撞上这个断点。
- **修复：** 检查 `<game_dir>\data\ttdb\graphics\ttdb_graphics.ttpf`。从完整的游戏包恢复 / 重新校验这个文件，并确认 `Larp\game-dir.txt` 指向的是完整的游戏目录。

### `+0x247af2d` —— 改分辨率后启动瞬间崩溃（`System Init, Frame 0`）
- **确切原因：** 把 `Larp\data\7952987A\settings.ini` 里的 `resolution`、或在 `F10` 菜单里把它改成主机预设原生输出尺寸以外的值（`series-x.cmd` 下是 `3840x2160`，`series-s.cmd` 下是 `1920x1080`）—— 比如在 Series X 上强设 `2560x1440` 或 `1920x1080`，或强设带鱼屏尺寸 —— 都会让引擎的 UI 渲染目标池检查在 `+0x247af2d` 处断言。
- **修复：**
  1. 打开 `Larp\data\7952987A\settings.ini`，**删掉 `resolution = ...` 这一行**，游戏就能正常启动了。
  2. 输出分辨率保持默认（Series X 上是 `3840x2160`，Series S 上是 `1920x1080`），改用 `F10` 菜单里的 **`Upscaler Scale`**（`DLSS Quality` / `Balanced` / `Performance`）来调整内部渲染分辨率！
  3. 想要 **21:9 / 32:9 带鱼屏**，请装 [VI-Ultrawide](https://github.com/outcome/VI-Ultrawide) 这个 mod，别只改 `settings.ini`。

### `+0x2219650` —— Series S 上在启动画面期间崩溃
- **寄存器：** `rdx = rdi = 0x882000`, `r8 = rsi = 0x10000`
- **确切原因：** Series S 模式不支持原生 `1920x1080` 的 DLAA（`upscaler_scale = 1.0`）。
- **修复：** 打开 `Larp\data\7952987A\settings.ini`，把 `upscaler_scale` 改成 `quality`（`0.67`）或 `performance`（`0.5`），或者改用 `series-x.cmd`。

### `+0x2237178` 或 `+0x2237320` —— 1 秒内崩溃（`System Init, Frame 0`）
- **确切原因：** 包挂载失败 —— `appdata0.rpf` 缺失、损坏、被改名（比如 `appdata0 (1).rpf`），或者 `game_scarlett_master.exe` 放在了 `.rpf` 文件的上一层文件夹里。
- **修复：** 让 `game_scarlett_master.exe` 和 `appdata0.rpf` 及其他 `.rpf` 归档待在同一个目录里，然后重新运行 `configure.cmd`。

### `+0x1ce6e13` 或 `+0x29defb1` —— 启动时崩溃，或在加载画面进行 1–4 分钟后崩溃
- **确切原因：** `.rpf` 文件被截断或填了零（常见于复制 / 解压中途被打断的 `pack\story000_restofworld\story000_restofworld.rpf` 或 `levels.rpf`，而文件大小看起来还是对的）。
- **修复：** 重新校验文件完整性，把任何损坏的 `.rpf` 文件从你的原始备份重新复制一遍。

### `+0x4dcbc9d` —— 启动约 15 秒后崩溃（`Frame: 82`）
- **寄存器：** `rax = 0x17fb0`, `rbx = 0x50`, `rsi = r8 = 0x6c0`
- **确切原因：** 游戏没能初始化你的默认播放设备（它要在上面用 Windows 空间音频 `ISpatialAudioClient`），于是就带着“没有音频输出”的状态继续跑。在这种状态下，它的音频混音会拿住音频流锁却不还回去（这是游戏自己的 bug，主机上永远走不到）。音频线程随后就无限等这把锁，游戏每个 tick 填进去的效果命令缓冲没人清空，一旦填满游戏就崩。
- **修复：** larp 已修复：游戏那段提前返回现在会走它自己的解锁出口，所以游戏能继续跑下去。没有输出时它没有声音，日志里也会写明（`audio: the title found no audio output it could use`）；在播放设备变化、或你重启游戏之前，它可能一直是静音。可以试试：在出现这个问题的唯一一台 PC 上，默认播放设备从没设置过空间音效，设置一次（**设置 → 系统 → 声音 → 你的设备 → 空间音效 → 用于耳机的 Windows Sonic**，之后想关再调回**关**）之后，游戏的初始化就一直成功了。当时到底是设置中的哪一步失败，目前还不清楚。

### `+0x2215c35` 或 `+0x23cf683` —— 卡住 30 秒后崩溃
- **确切原因：** 游戏的 30 秒卡死看门狗触发了，因为主循环卡住了（通常是首次着色器编译太重，或磁盘 I/O 卡顿）。
- **想看到底卡在哪：** `set LARP_STACKS_AT_KILL=1` 会在 kill 时打印每个线程的栈。**想硬扛过卡顿：** `set LARP_TITLE_WATCHDOG=0` 会让看门狗退出（这样真卡死时也不会自己结束了）。
- **修复：** 直接重新启动就行 —— `Larp\cache` 里已经编译好的管线二进制块会保留，下次启动会从上次停下的地方接着来。

---

## 4. 画面、音频与输入方面的怪问题

- **标题画面下手柄 / 键盘 / 鼠标没反应：**
  - 等屏幕上方那个管线编译计数器走完！在所有排队的管线编译完成前，输入是被故意挂起的。
  - 如果之后手柄还是没反应，关掉 **Steam**（Steam Input 会抢占手柄）和 **DS4Windows**（不需要它 —— DualSense 和 DS4 在 Enhanced 版 `larp.exe` 里原生支持）。
- **1440p 显示器上，`series-x.cmd` 按 `Alt+Enter` 画面变白：**
  - 已知怪问题：在某些 `2560x1440` 显示器上按 `Alt+Enter` 强拉 `3840x2160` 的 Series X 交换链时会出现（打开暂停菜单能暂时恢复）。
  - **绕过办法：** 用普通窗口模式玩（Windows DWM 会干净地缩放，不会变白），或者用第三方无边框窗口工具（比如 Borderless Gaming），或者直接跑 `series-s.cmd`。
- **电话里缺语音 / 没声音：**
  - **已在 [`v2026.12.05-enhanced-v5`](https://github.com/gamingwithhomie/larp/releases/latest)+ 修复** —— 移植了完整的 `DECODE_CONVERT_OPUS` 和 `CONVERT_PCM` 采样率转换（`xapu.dll`），以及 XMA2 重叠缓冲的接力 / 续接（`acphal.dll` / `larp-formats`）。用最新发行版替换 `Larp\bin\larp.exe`。
  - *(注：如果开启 FSR 帧生成时来电头像或字幕会闪烁 / 抖动，可以在 `F10` 里试着把 **帧生成：关**（Frame Generation: Off）切一下。)*
- **Windows Defender 报毒 `larp.exe` / `larp.zip`：**
  - 误报：`larp.exe` 是一个未签名的 Rust 兼容层，它会在内存里映射并修补一个 Xbox PE 可执行文件，因此会触发通用的启发式检测。如果你愿意自己审计并运行 `cargo build --release -p larp`，完整的 GPL-3.0 源码就在本仓库里。
- **GTX 10 系列（Pascal，比如 GTX 1080 Ti）/ 不支持 DXR 或网格着色器的老显卡：**
  - 这游戏大量使用 DirectX 12 Ultimate 特性（Shader Model 6.6、硬件光追 / DXR、平铺资源）。不支持 DXR / SM 6.6 的卡（GTX 10 系列、GTX 16 系列）不在 Larp 的 GPU 层支持范围内。
- **Linux / Proton（`vkd3d-proton`）：**
  - 用 **Linux/Proton 发行版 zip** 和里面的 `linux/` 脚本（见压缩包里的 `README-LINUX.txt`）—— 不要在 Linux 上用 `configure.cmd`/`series-x.cmd`（它们是 Windows PowerShell 包装脚本）。脚本是纯 LF 换行。
  - Linux 上世界 / 模型全黑但 UI 正常 = Wine 的占位 `d3dcompiler_47.dll`：运行 `linux/setup.sh`（会装上微软的正版），或者 `winetricks -q d3dcompiler_47`。
  - **AMD RDNA 2 / RADV 热缓存损坏（`#732`）：** 在 `linux.env` 里设 `LARP_PIPELINE_BLOBS=0`（跳过磁盘上的二进制块反序列化，同时保留 `created-pipelines.bin` 和 Mesa 的缓存）。
  - **AMD RADV 复制队列（选用，`#498`）：** 在 Mesa RADV 上设 `LARP_RADV_TRANSFER_QUEUE=1`（或 `RADV_EXPERIMENTAL=transfer_queue`）—— 有报告称在 RX 7900 XTX 上帧时间改善约 2 倍。
  - `Unable to read VR Path Registry ... openvrpaths.vrpath`（`#472`）在非 VR 环境下无害 —— 不要装 SteamVR；去翻前面 `play.log` 的行找真正的错误。
- **AMD Radeon 进入世界时 `0x887A0006` / `0x887A0005`（`-2005270523`）：**
  - 用 **`v1.1.8-amd`（或更新的 `-amd` 预发布版）** 构建，它加入了 **`LARP_NO_LIVE_QUADS`**（`#353`/`#430` 的 live-quads kill-form 修复）和原始 null UAV 视图（`#761`/`#762`）。如果还会出现，用 `LARP_D3D12_DRED=1` 跑一次并附上 `zip-logs`。
- **240Hz+ DSC 显示器在无边框全屏下显示“无信号”：**
  - **已在 v1.1.8（`#804`）修复** —— 升级到 `v1.1.8+`。
- **`LARP_DS_TRIGGERS=1` 时 DualSense R2 扳机发硬 / 卡在按下状态：**
  - **已在 v1.1.8（`#875`）修复** —— 零力度模式 `0x26` 现在会发 `effect_off()`（`0x05`），退出时扳机能干净地释放。
- **`controls.ini` 好像被忽略 / 按键不对：**
  - 日志（`logs\play.log`）现在会明确告诉你：搜 `controls.ini` —— 要么是 `loaded custom controls.ini path=... entries=N`，要么是 `no controls.ini found (default keybinds in use)` 并列出所有查找过的路径。把 `controls.ini` 放到 `options.ini` 旁边（`Larp\` 文件夹根目录），或者把 `LARP_CONTROLS_INI` 设成它的完整路径。游戏内 **F10 → 控制（Controls）**（v1.1.3+）可以直接编辑并保存。
- **每次启动都重新编译管线（同一版本）：**
  - 先看发行版上标明的**着色器 / 管线缓存（Shader/pipeline cache）**状态（标为 NONE 的更新永远不会重编译）。如果还是重编译：(1) 你这次启动的文件夹和上次不是同一个 —— `cache\` 在 `Larp\` 文件夹里，所以别在两份解压之间来回切；(2) 有东西在删 `cache\`（杀毒软件清理、把更新解压覆盖到文件夹时用了“删除多余文件”）；(3) 你跨过了一个 FULL-cache 的发行版。移动文件夹时要把 `cache\` + `data\` + `game-dir.txt` 一起拷走。
- **更新后卡在第一人称视角：**
  - 这是存下来的设置，不是你的存档：按 **F7** 切回去，或者在 `data\7952987A\settings.ini` 里设 `first_person = off`（F10 → 画面 → *第一人称视角*（First-person view）也能看到它的状态）。最常见的原因是误按了 F7。
- **阴影像素化 / 一块一块（1080p 以上更明显）：**
  - 按顺序试：游戏内 **RT Local Shadows（光追局部阴影）** 调到**低**、用 `series-s.cmd`（它的阴影设置不一样）、F10 的 *纹理细节*（Texture detail）拉到最高。如果方块只在启动时管线还在编译那会儿出现、过一分钟就自己消失，那是管线预热，不是设置问题。之后还是一块一块？附上 `zip-logs` —— 我们需要最早的 `refused`/`dropped` 行。
- **每 5 秒卡顿一次 / 越玩越慢、声音越来越爆：**
  - **升级到 v1.1.8+**，它去掉了每 5 秒阻塞一次的 GPU `settle()` 卡顿（`#464`），修掉了宿主内存的渐进式泄漏（`#795`/`#826`），把 XMA 音频解码和混音器卡顿解耦（`#515`），并新增了 `LARP_AUDIO_LOCK=1`（`#860`）。
  - 开车时着色器编译造成的卡顿，可以用 `LARP_PIPELINE_WAIT_MS=8` 启动，把 Windows 分页文件放在有剩余空间的 SSD 上，并在 `F9` 面板里看节奏数据。

---

## 5. 如何正确报告 bug（`larp zip-logs`）

如果上面的办法都没解决你的问题，可以一键安全打包日志（它**会自动把所有路径里的 Windows 用户名抹掉**！）：

1. 打开 **PowerShell** 或**命令提示符**，运行：
   ```powershell
   & "C:\path\to\Larp\bin\larp.exe" zip-logs
   ```
2. 生成的 `larp-logs-<timestamp>.zip` 就在 **`Larp\logs\`** 里。
3. 到 **[github.com/gamingwithhomie/larp/issues](https://github.com/gamingwithhomie/larp/issues)** 开一个新 issue，附上：
   - `larp-logs-*.zip` 文件
   - 你的 **GPU 型号 + 显存**、**驱动版本**、**CPU** 和 **内存**
   - 你启动的是 **`series-s.cmd`** 还是 **`series-x.cmd`**
