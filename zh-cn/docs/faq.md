> **中文译本** — 对应上游 `docs/faq.md`。上游更新后请同步本文件。

# 常见问题（社区问答）

以下是最常见问题的解答，来自 Reddit 和 GitHub Issues。

---

### 1. 为什么 `larp` 的内存占用（约 10 GB）和帧数比早期版本好这么多？它是怎么处理 UMA 的？
主机游戏预期的是 16 GB 的**统一内存架构（UMA）**：CPU 和 GPU 共享同一块物理内存。早期的兼容层每帧都要对内存页做比对、保护和镜像，白白耗掉大量 CPU 和 PCIe 时间。`larp` 用四种方式避开了这些开销：
1. **图形堆直送（`heapfeed.rs`）：** 在游戏发出资源公告时，把游戏的图形堆（`0x10340000+0xae00000`）通过异步复制队列直接灌进一块 GPU 缓冲区 —— 没有页保护，不做逐字节的 CPU 比对，也不回读。
2. **D3D12 平铺 / 预留资源（`sparse.rs`）：** 光线追踪加速结构（BVH）、三角形位置池和流式加载的几何体都改用硬件平铺资源（`Tier 2+`），只在真正用到的位置映射物理显存页。
3. **池化放置纹理（`texheap.rs`）：** 在你的显卡显存预算内，从 64 MB 的 `D3D12MemAlloc` 堆里切分纹理。
4. **磁盘备份的 PSO 释放（`pipeline/make.rs`）：** 没被请求的图形管线先编译成磁盘 blob，随即从主机内存释放 —— 相比让约 95,000 个 PSO 全部常驻，省下**约 11.7 GB 系统内存**！

---

### 2. 光线追踪默认开启吗？`series-s` 和 `series-x` 各跑什么分辨率？
- **光线追踪：** **默认开启！** 只要你的显卡支持硬件光追，`series-s` 和 `series-x` 都会**自动启用**硬件光线追踪（经 `bvh.rs` / `rt.rs` 走 DXR `Tier 1.1+`）。
- **分辨率：**
  - **`series-s.cmd`** 输出 `1920x1080` 画面（由内部渲染分辨率经 DLSS 或 FSR 放大，例如质量档 720p、性能档 540p）。
  - **`series-x.cmd`** 输出 `3840x2160`（4K）画面（由内部渲染分辨率经 DLSS 或 FSR 放大，例如质量档 1440p、性能档 1080p）。
  - 按 **`Alt + Enter`** 切到无边框全屏后，窗口会干净地拉伸铺满显示器。

---

### 3. 怎么全屏？
- 游戏中随时按 **`Alt + Enter`** 切换无边框全屏。
- 或者在 Enhanced 版 `larp.exe` 里，把 `$env:LARP_DISPLAY_MODE = 'borderless'` 加进 `Larp\bin\launch.ps1`，以后每次启动都直接是无边框全屏。

---

### 4. 我找不到 `series-s.cmd`、`series-x.cmd` 或 `configure.cmd`！
有两种可能：
1. **Windows 默认隐藏文件扩展名：** 请在你 `Larp\` 文件夹里找名字只有 **`configure`**、**`series-s`** 和 **`series-x`** 的文件（图标是齿轮 / 命令窗口那种）。
2. **你下的是 GitHub 的 *Source code* ZIP，而不是发行版的 FULL ZIP：** 请始终从 [**Releases**](https://github.com/gamingwithhomie/larp/releases/latest) 下载 **`...-FULL.zip`**（不是 "Source code (zip)"）。FULL 压缩包里是完整的 `Larp\` 文件夹（`configure.cmd`、`series-s.cmd`、`series-x.cmd`、`bin\larp.exe`、`bin\dlss\`、`bin\fsr\`、`bin\D3D12\` 和 `bin\shader-replace\`）。体积更小的 **`...-UPDATE.zip`** 只在更新已有的 `Larp\` 文件夹时才用。

---

### 5. 我还需要用 NVIDIA Profile Inspector 吗？为什么用了 Profile Inspector 还是崩？
- **用 Enhanced 版 `larp.exe`：** **不需要** —— 只要在**管理员 PowerShell** 里运行一次 `& "C:\path\to\Larp\bin\larp.exe" nv-profile --mb 2048`（8 GB 显卡用 `1024`）就行。
- **为什么很多人手改 Profile Inspector 没效果：** 早期教程是从更老的版本抄的，第 10 步让人添加 `victory.exe`，而不是 **`larp.exe`**！因为可执行文件叫 **`larp.exe`**，添加 `victory.exe` 之后 `larp.exe` 仍停留在默认的 512 MiB 堆（启动时 `[advisor]` 会在 `larp.exe` 还是 512 MiB 的情况下提醒你）。
- **手动配置 NVIDIA Profile Inspector 的步骤（如果你用的是原版 `larp.exe`）：**
  1. 打开 `nvidiaProfileInspector.exe`，点 **Create new profile**（新建配置文件，太阳 / 星星图标），命名为 `larp`。
  2. 打开顶栏的 **Show unknown settings**（显示未知设置）过滤图标，让隐藏的驱动十六进制键显示出来。
  3. 找到 **`0x001ABC0F`**，把它设为 **`0x80000000`**（2 GB，适用于 12 GB 以上显卡）或 **`0x40000000`**（1 GB，适用于 8–10 GB 显卡）。
  4. 点 **Add application to current profile**（把应用程序加入当前配置文件），选择 **`Larp\bin\larp.exe`** *（不是 `victory.exe`！）*。
  5. 点右上角的 **Apply changes**（应用更改）。

---

### 6. 为什么 8 GB 显卡（比如 RTX 3070 笔记本 / 4060）玩 5–10 分钟就崩，或者开车时会莫名掉帧？
- **5–10 分钟后崩溃：**
  1. 确认 NVIDIA 着色器堆（`0x001ABC0F`）真的应用到了 **`larp.exe`** 上（运行 `& "C:\path\to\Larp\bin\larp.exe" nv-profile` 应显示 `1024 MiB` 或 `2048 MiB`，而不是 `512 MiB`）。
  2. 打开 `Larp\options.ini`，把 **`stream_budget = 2000`**（或 `2200`）设上，这样你开车跑图时流式加载的纹理就不会冲破 8 GB 显存。
  3. 在游戏里按 **`F10`**，如果显存还是顶满，就把 **纹理细节** 调到 **`-1`**。
  4. 16 GB 内存的机器，请确保 Windows 的**页面文件（虚拟内存）**开在 SSD 上（系统托管，或 16–32 GB）。
- **到新区域时卡顿 / 掉帧：**
  - 升到 **v1.1.8+**，它修掉了主机内存渐进泄漏（`#795`/`#826`）、去掉了会卡住 5 秒的 GPU 稳定（settle）停顿（`#464`），并把 XMA 音频解码与混音器阻塞解耦（`#515` + `LARP_AUDIO_LOCK=1`）。
  - 确保游戏和 `Larp\cache` 都在 **NVMe SSD** 上（可以用 `LARP_PIPELINE_CACHE_DIR` 或 `settings.ini` 里的 `pipeline_cache_dir` 把 `cache\pipelines` 挪到外一块 SSD），外外可以在启动器里选 **「Defender 白名单」**，别让 Windows Defender 去扫那 75,000 次 `.blob` 写入。
  - 从 **v1.1.7（#376）** 起，原生 Windows 缓存会按显卡和驱动版本自动分目录（`blobs-windows-v1-...`），更新显卡驱动后不用再手动清 `cache\`（不过更新完可以删掉旧的遗留 `cache\pipelines\blobs\` 文件夹，回收约 6 GB）。

---

### 7. 复制存档之后 Larp 崩了，或者直接从头开档！
- **从头开档：** 你必须把 **`saves\`** 和 **`storage\`** 都复制到 `Larp\data\7952987A\`（也就是要得到 `Larp\data\7952987A\saves\` 和 `Larp\data\7952987A\storage\`），中间不要多套一层文件夹。
- **复制完启动就崩：** **不要**从 Darner/VIctory 复制 `settings.ini` 或 `temp\` —— 只复制 **`saves`** 和 **`storage`** 两个文件夹！如果你不小心复制了别的移植版的设置文件，把 `Larp\data\7952987A\settings.ini` 删掉。

---

### 8. 源代码是从哪来的？如果我不信任别人编好的 `.exe` 呢？
- 最初的 `src.zip`（`commit 1c2a608`，`GPL-3.0-or-later`）由 CNF 在 Fluxer 公告里发布。
- [`stock-original`](https://github.com/gamingwithhomie/larp/tree/stock-original) 分支是**完全未改动**的原始源码包。
- 我们这个 Enhanced 分支（`main`）新增的每一行代码都是公开的，都能通过 GitHub 的提交 diff 审计。如果你从不运行网上别人编好的 `.exe`（这是好习惯！），那就装好 Rust + Visual Studio C++ Build Tools + Windows SDK，自己跑 `cargo build --release -p larp`。
