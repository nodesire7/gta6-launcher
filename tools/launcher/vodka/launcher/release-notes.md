**公开测试版 · 新增 VODKA RDNA 推荐 AMD 线路（v2.28.22）**

新增新线路 **VODKA RDNA**（https://github.com/VGLALALA/vodka-rdna）：这是把 VODKA 带到 AMD Radeon 的独立分支，官方压缩包为扁平布局（`vodka.exe`、`vodka-launcher.exe`、`play.ps1` 在根目录），已作为 AMD 推荐线路加入。

### 安装 / 更新

- AMD 显卡的推荐线路改为 **VODKA RDNA**；原来的 `victory` / `larp-amd` 仍可在下拉列表中手动选择，NVIDIA 推荐的官方线路不变。
- 从 release 的真实文件列表中选择精确的 **`vodka-rdna-win64.zip`**（不会误装 `vodka-nr-win64.zip`、Linux 包或更新包）。
- 新版本选择最新的 **正式版**（发布列表里的预发布如 `v1.5.0-pre.1` 不会作为默认安装）；当前正式版为 **v1.4.2**。
- 安装到 `<游戏启动器目录>\VODKA-RDNA`，从 `CHANGELOG.md` 读取版本；安装/更新解压后写入 `.gbt-track`。
- 与已有 `VODKA`（skuza-oss）完全独立：`VodkaRuntime.Installed` 不会把 RDNA 根目录当成 VODKA，zh 运行时不套用到 RDNA。RDNA 的官方 `play.ps1` 会自己获取着色器/运行库并放在自己的目录。

### 启动

- `Play` 不再套用旧的 LaunchPlan 直接启动，改用 RDNA 官方文档的 **`play.ps1 -Game <游戏目录> -Console series-s|series-x`**：
  - 由 PowerShell 运行，脚本负责 `LARP_FSR_PATH`、着色器/运行库下载、`vodka.exe run ... --execute --console ...`；
  - 启动器只传入 `LARP_DATA_DIR`、启动器管理的 `LARP_CACHE_DIR`，以及输入绑定路径（`LARP_MNK_BINDINGS` 等）；
  - 不把旧计划的 `LARP_DLSS_PATH`、`LARP_FRAME_RATE=60` 等残留环境带给 RDNA；
  - `frame_rate` 采用本线路自己的设置值，在设置保存后通过 `LARP_FRAME_RATE` 传入官方脚本（否则 `play.ps1` 会用默认 60 覆盖 UI 设置）；
  - `resolution` 继续由现有启动选项 `LARP_RESOLUTION` 传入；
  - `Prepare Shaders` 指向 RDNA 的 `vodka.exe`，由它的 `prepare-shaders` 命令处理。
- 不同线路的设置完全独立；RDNA 使用其官方的 v1.4.2 设置表（包含 `fsr_version`、20–120 帧率档位等），在「设置 → 图形」中帧率选项按 RDNA 自己的 choices 显示（含 45 / 120 等）。

### 测试

- 新增 `vodka_rdna_launch.py`：临时安装结构下验证识别、版本 v1.4.2、返回 PowerShell + 官方 `play.ps1` 参数、DATA/CACHE/绑定环境、无旧 LaunchPlan 残留环境、重复调用幂等、`shader-target` 指向 RDNA 的 `vodka.exe`。
- 新增 `vodka_rdna_track_ui.py`：WebView 切换到 VODKA RDNA，验证其设置页显示 RDNA 自己的 45 帧选项。
- 实际安装流程做过独立 profile 的端到端测试：从 GitHub 选择 `vodka-rdna-win64.zip` 正式版 v1.4.2，解压 19 个文件 → state 显示 installed/v1.4.2 → prepare 返回官方计划。
- Rust 新增 `vodka_rdna_uses_its_own_settings_schema` 单测，确认 RDNA 设置表独立（有 `fsr_version`，且不会把它写进 VODKA v0.8.1 的设置）。
- 本机为 NVIDIA，所以 **没有在 AMD 实机启动游戏测帧率**；官方 `play.ps1` 的参数/环境按仓库 README 与脚本内容核对，本机只完成了安装/识别/设置/准备计划的验证。
