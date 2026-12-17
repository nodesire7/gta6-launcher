> **中文译本** — 对应上游 `docs/releases.md`。上游更新后请同步本文件。

# 发行版 —— 该下载哪一个？

发行版发布在 [GitHub](https://github.com/gamingwithhomie/larp/releases) 上，并在 [Codeberg](https://codeberg.org/gamingwithhomie/larp/releases) 提供镜像（文件相同）。

## 通道

| 通道 | 发行版标题大致长这样 | 适合谁 |
|---|---|---|
| **Stable** | `vX.Y.Z - Windows (NVIDIA) + Linux/Proton [Stable]`（标注为 **Latest**） | Windows 上的 NVIDIA 用户，以及 Linux/Proton 用户（NVIDIA 版和 Linux 版压缩包都附在同一个发行版里） |
| **AMD test** | `vX.Y.Z - AMD Radeon [Test]`（标注为 **Pre-release**） | Windows 上的 AMD Radeon 用户 —— 包含 AMD 专属的着色器/着色器堆修复（`LARP_NO_LIVE_QUADS`、`LARP_LOOP_EXIT`、`LARP_EVEN_PACING`）。**AMD 用户必须用这个版本，不要用 Stable 的 `larp.exe`。** |
| **Linux test** | `vX.Y.Z - Linux/Proton [Test]`（标注为 **Pre-release**，在 Stable 之前提前发布时） | 想提前测试 Linux/RADV 修复的 Linux / SteamOS / Proton + `vkd3d-proton` 用户 |
| **Previous** | 当前这一对发行版下面的那两个发行版 | 只用于回滚/二分定位。**不要用它们来玩游戏。** |
| **Archive** | *（不在 Releases 页面上）* | 更老的构建（`v1.0.6`–`v1.0.11`、按日期命名的 `Enhanced` 构建、DualSense 测试构建、原版 `1c2a608`）已从 Releases 页面移除，以保持页面整洁易读。它们的 **git 标签和源码仍然保留**在仓库里（例如标签 `v1c2a608-stock-original`、分支 `stock-original`）—— 如果你确实需要，可以从该标签自行构建。 |

版本号格式为 `MAJOR.MINOR.PATCH`：patch 是修复，minor 是新功能，major 是破坏性变更。

## 每个发行版里的文件

| 文件 | 什么时候用它 |
|---|---|
| `larp-vX.Y.Z-windows-nvidia-FULL.zip` | NVIDIA 用户首次安装 —— 完整、开箱即用的 `Larp\` 文件夹 |
| `larp-vX.Y.Z-windows-nvidia-UPDATE.zip` | NVIDIA 用户更新已有的 `Larp\` 文件夹（替换 `bin\larp.exe`） |
| `larp-vX.Y.Z-linux-proton-FULL.zip` / `-UPDATE.zip` | 同上，用于 Linux/Proton |
| `larp-vX.Y.Z-windows-amd-FULL.zip` / `-UPDATE.zip` | 同上，位于 **AMD** 发行版中 |

FULL 压缩包就是整个包（`configure.cmd`、`series-x.cmd`、`series-s.cmd`、`bin\larp.exe`、`bin\dlss\`、`bin\fsr\`、`bin\D3D12\`、`bin\shader-replace\`）。**不需要额外的基础包/CNF 包，也不包含任何游戏文件** —— 游戏文件夹由你自己提供。

## 更新时不必重新编译着色器

把新的 FULL 压缩包解压到一个*新*文件夹，再把旧文件夹里的 `cache\`、`data\` 和 `game-dir.txt` 复制过去 —— 或者干脆把 **UPDATE** 压缩包直接解压覆盖到现有文件夹上。如果从空的 `cache\` 开始，就会强制完整重新编译着色器。

从 **v1.1.7（PR #376）** 起，Windows 原生管线 blob 按适配器、驱动版本和 PIX 模式分别存放（`cache\pipelines\blobs-windows-v1-<adapter>-<driver>-plain`），因此更新驱动后会自动启用一个干净的缓存文件夹，不会与旧驱动的 blob 冲突。你也可以用 `LARP_PIPELINE_CACHE_DIR` 或 `settings.ini` 里的 `pipeline_cache_dir` 把 `cache\pipelines` 移到其他盘（**#512**）。

**发行策略：** 补丁版（`v1.1.x`）尽可能保持 **Cache: NONE**；着色器翻译器的升级会集中打包到重要的里程碑版本（例如 `v1.2.0`），这样用户只需要重新编译一次。

## 着色器/管线缓存标签（每个发行版的说明里都有）

每个发行版都会在标题正下方说明：从上一个版本更新会对你的缓存做什么 —— 这样如果你不想重新编译，就可以跳过这次更新：

| 标签 | 含义 |
|---|---|
| **NONE** | 不需要重新编译着色器/管线。直接替换 `larp.exe` 即可，首次启动和平时一样。 |
| **PARTIAL** | 首次启动只为新增/变更的功能创建管线（耗时略长，但不是完整重编译）。已有的着色器缓存会被复用。 |
| **FULL** | 着色器翻译器或替换着色器有变化，因此首次启动会重新编译所有着色器/管线（可能要等一段时间）。之后的启动会复用新缓存。请保留你的 `cache\` 文件夹 —— 它会自动失效，删掉它也不会改变任何结果。 |

同一个发行版里包含不同构建时，标签是按文件分别标注的（例如同一个发行版里 NVIDIA 压缩包可能是 **NONE**，而 Linux 压缩包是 **FULL**）。维护者注意：标签取决于自上一个标签以来 `crates/larp-shader/`、`crates/larp-gpu/src/shader_cache.rs` 或 `shaders/replace/` 是否有变更（`git diff <prev-tag>..<tag> -- crates/larp-shader crates/larp-gpu/src/shader_cache.rs shaders`）—— 这些位置只要有改动，该构建就是 **FULL**；只做管线层面的功能开发是 **PARTIAL**；两者都没有则是 **NONE**。

## 校验下载文件

每个发行版都会在说明里列出其压缩包以及 `bin\larp.exe` 的 SHA-256。在 PowerShell 中：`Get-FileHash .\the-file.zip -Algorithm SHA256`。
