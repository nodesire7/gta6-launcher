> **中文译本** — 对应上游 `docs/setup-and-quickstart.md`。上游更新后请同步本文件。

# 安装、快速上手与存档迁移指南

> **重要：** 本仓库**只**包含开源的 `larp.exe` 兼容层（`GPL-3.0-or-later`），**不含**任何游戏文件、游戏素材或专有 SDK DLL。

---

## 1. 前置条件与文件夹结构

要跑起游戏，你需要**两样东西**：
1. **已解包的游戏文件夹**，里面有 `game_scarlett_master.exe`、各个 `.rpf` 归档（`appdata0.rpf`、`common.rpf`、`levels.rpf` 等），以及 `data\ttdb\graphics\ttdb_graphics.ttpf`（`34,411,776` 字节）。
2. **完整的 Larp 运行文件夹**（内含 `configure.cmd`、`series-s.cmd`、`series-x.cmd`、`options.ini`、`bin\dlss\`、`bin\fsr\`、`bin\shader-replace\` 和 `bin\SDL3.dll`）。

> [!WARNING]
> **请下载 `...-FULL.zip` 发行版压缩包，不要下 "Source code (zip)"！**
> 在没有 `shader-replace\` 的情况下，于 `Larp\bin\` 之外运行 `larp.exe` 会立刻失败，报错如下：
> `Error: no replacement shaders: none of these folders exists: ...\shader-replace`
> 首次安装请从 [**Releases**](https://github.com/gamingwithhomie/larp/releases/latest) 下载你所用通道的 **`...-FULL.zip`**；更新时则把 **`...-UPDATE.zip`** 解压覆盖到现有的 `Larp\` 文件夹，这样存档和缓存都不会丢。

预期的 `Larp\` 文件夹结构：
```text
Larp\
├── configure.cmd
├── series-s.cmd
├── series-x.cmd
├── options.ini
├── controls.ini          (optional — see docs/controls.example.ini)
├── game-dir.txt          (created by configure.cmd)
├── mods\                 (optional — drop .dll / .asi trainers here)
├── mfg\                  (optional — drop MFGUnlocker winmm.dll here; it also needs bin\streamline\)
└── bin\
    ├── larp.exe          <-- replace this with the Enhanced release binary
    ├── launch.ps1
    ├── SDL3.dll
    ├── dlss\
    ├── fsr\
    ├── streamline\       (optional — NVIDIA Streamline: sl.interposer.dll, sl.common.dll, sl.dlss_g.dll, sl.reflex.dll, sl.pcl.dll; needed by MFGUnlocker)
    └── shader-replace\
```

---

## 2. 首次启动步骤

### 第 1 步 — 让 Larp 找到你的游戏文件夹
在 `Larp\` 文件夹里双击 **`configure.cmd`**，选中你解包后的游戏目录（也就是包含 `game_scarlett_master.exe` 的那个文件夹）。这一步会写入 `game-dir.txt`。

### 第 2 步 — 应用 NVIDIA 着色器堆修复（仅 NVIDIA 显卡）
默认情况下，NVIDIA 的 D3D12 驱动把着色器堆限制在 **512 MiB**，这会导致游戏刚过加载画面就出现 **`exit -2005270523`（`0x887A0005` 设备移除（Device Removed））**。

用 Enhanced 版 `larp.exe` 时，你**不需要** NVIDIA Profile Inspector。以**管理员身份**打开 **Windows PowerShell**，运行**一行**命令即可（把路径换成你实际的 `Larp\bin\larp.exe` 路径）：

- **12 GB 及以上显存**（RTX 3060 12GB、3080 12GB、3090、4070+、5070+、5080、5090）：
  ```powershell
  & "C:\path\to\Larp\bin\larp.exe" nv-profile --mb 2048
  ```
- **8–10 GB 显存**（RTX 3060 Ti、3070、3070 Ti、3080 10GB、4060、4060 Ti 8GB）：
  ```powershell
  & "C:\path\to\Larp\bin\larp.exe" nv-profile --mb 1024
  ```

*（不需要管理员权限，随时可以用 `& "C:\path\to\Larp\bin\larp.exe" nv-profile` 查看当前设置。）*

### 第 3 步 — 笔记本 / 双显卡用户：指定独立显卡
从 **v1.1.8（#852）** 起，`larp.exe` 会自动优先选择支持 Enhanced Barriers 的高性能硬件 D3D12 适配器，跳过不支持该特性的核显。如果你的笔记本仍然把 `larp.exe` 分派给核显（例如出现 `exit -1073740791` / `WaterTarget`），那还需要手动指定：
1. 打开 **Windows 设置 > 系统 > 屏幕 > 显示卡**。
2. 点 **添加桌面应用**，选择 `Larp\bin\larp.exe`。
3. 把 GPU 首选项设为 **高性能**（也就是你的独立 RTX / Radeon 显卡）。

### 第 4 步 — 按显存选择 `series-s.cmd` 或 `series-x.cmd`

| 显卡显存 | 推荐启动脚本 | 推荐 `options.ini` | 推荐 `F10` 菜单设置 |
|---|---|---|---|
| **16–32 GB**（RTX 4080/4090/5070 Ti/5080/5090、RX 7900/9070 XT） | `series-x.cmd` | `stream_budget = default` | DLSS/FSR 质量、帧生成 2x–4x、Reflex 开 |
| **12 GB**（RTX 3060 12GB、4070、5070、RX 6700 XT / 9060 XT） | `series-s.cmd` *（或用 `series-x.cmd` + 预算）* | `stream_budget = 3000`（若用 Series X） | DLSS/FSR 质量或均衡、帧生成 2x |
| **8–10 GB**（RTX 3070、3070 Ti、3080 10GB、4060 Ti 8GB） | **`series-s.cmd`** | `stream_budget = 2500` | DLSS 质量或均衡、帧生成 2x、纹理细节设为 默认 / -1 |
| **6 GB**（RTX 2060、3060 笔记本、4050 笔记本 — *相当吃紧！*） | **`series-s.cmd`** | `stream_budget = 1500` | DLSS 性能、纹理细节 -2、关掉浏览器和覆盖层 |

> [!NOTE]
> **是不是每次都该用 `series-s.cmd` 或 `series-x.cmd` 启动？**
> 是的！**不要**直接双击 `larp.exe` —— `series-s.cmd` 和 `series-x.cmd` 会设置 `LARP_CACHE_DIR`、`LARP_DATA_DIR`、`LARP_DLSS_PATH` 和 `LARP_FSR_PATH`。你可以右键 `series-s.cmd` 或 `series-x.cmd`，选择 **发送到 > 桌面快捷方式**，以后一键启动。
>
> **想给键鼠、Xbox 手柄、PlayStation 手柄各做一个一键启动？** 本汉化包自带的中文启动器已经把这些一次做完了（`LARP_PROMPTS=auto`，按所连手柄自动切换屏显）。想自己定制的话，上游仓库 `docs/launchers/` 里另有纯 ASCII 的 `.bat` 模板，可按 `keys` / `xbox` / `playstation` + DualSense 自适应扳机自行改写。

### 第 5 步 — 启动时请等着色器预编译完成！
首次启动（或清空 `Larp\cache` 之后），窗口顶部的管线编译计数没到 100% 之前，**所有键盘、鼠标和手柄输入都会被刻意屏蔽**。等 `play.log` 打出下面这行：
```text
pipelines: every queued one is made, the title gets its input
```
你的手柄、键盘和鼠标就会立刻可用！

---

## 3. 更新显卡驱动、迁移缓存，或更新 `larp.exe`

- **驱动更新（v1.1.7+）：** 原生 Windows 管线缓存会按适配器、驱动版本和 PIX 模式自动分目录存放（`cache\pipelines\blobs-windows-v1-<adapter>-<driver>-plain`，PR #376），所以更新驱动只会新建一个干净文件夹，不会和旧的 blob 撞车。你可以删掉旧驱动文件夹（或历史遗留的 `cache\pipelines\blobs\` 文件夹），回收大约 6 GB 空间。
- **把管线缓存挪到别的盘（#512）：** 设置 `LARP_PIPELINE_CACHE_DIR=D:\larp-pipelines`，或者在 `data\7952987A\settings.ini` 里加一行 `pipeline_cache_dir = D:\larp-pipelines`。
- **让 Windows 上的首次编译更快：** 可以在启动器里选 **「Defender 白名单」**（Windows 压缩包里附带），把 `cache\pipelines` 排除在杀毒软件的实时扫描之外。
- **删掉 `Larp\cache` 永远不会动到你的存档** —— 存档始终在 `Larp\data\` 里。

---

## 4. 迁移游戏存档（Darner / VIctory / FoxHound ↔ Larp）

存档在 Darner、VIctory、FoxHound 和 Larp 之间是**100% 兼容**的，因为它们用的是同一套 Xbox 存档容器格式 —— 前提是你把 **`saves` 和 `storage` 两个文件夹都复制到完全相同的那一层目录**：

1. **把游戏彻底关闭。**
2. 打开原来的存档目录：
   - **Darner：** `%LOCALAPPDATA%\darner\data\7952987A\`
   - **VIctory / FoxHound：** `%LOCALAPPDATA%\victory\data\7952987A\`
3. 同时复制 **`saves`** 文件夹和 **`storage`** 文件夹。
4. 直接粘贴到 **`Larp\data\7952987A\`**，最终路径应该是：
   - `Larp\data\7952987A\saves\`
   - `Larp\data\7952987A\storage\`

> [!IMPORTANT]
> 如果只复制 `saves` 而没复制 `storage`，或者不小心多套了一层文件夹（变成 `Larp\data\7952987A\7952987A\saves`），游戏会认为这个配置是空的，从头开档，然后把它覆盖掉！动手之前一定先备份。

---

## 5. 在 AmericasLauncher 里使用 `larp`（可选）

Larp 不需要外部启动器。不过如果你想用 **AmericasLauncher** 来构建并启动这个分支（感谢 `u/xI_AM_AFRICAx`）：

1. 关闭 **AmericasLauncher**。
2. 用记事本打开 `<AmericasLauncher>\Data\runners.json`。
3. 在结尾 `]` 之前的最后一个 `}` 后面补一个逗号 `,`，然后加入：
   ```json
   {
     "id": "larp",
     "name": "Larp (Enhanced)",
     "gitUrl": "https://github.com/gamingwithhomie/larp.git",
     "dependencies": [
       { "name": "Git", "wingetId": "Git.Git", "check": "command:git" },
       { "name": "Visual Studio Build Tools (C++)", "wingetId": "Microsoft.VisualStudio.2022.BuildTools", "check": "vsbuildtools" },
       { "name": "Rust (rustup)", "wingetId": "Rustlang.Rustup", "check": "command:rustup" }
     ],
     "buildCommands": [
       "cargo build --release -p larp"
     ],
     "exe": "target\\release\\larp.exe",
     "launchArgs": "run \"{gameExe}\" --execute",
     "notes": "Community Enhanced Larp fork.",
     "recommended": {}
   }
   ```
4. 注意：在 `Larp\bin\` 之外启动时，你还必须把 `LARP_SHADER_REPLACE`、`LARP_DLSS_PATH` 和 `LARP_FSR_PATH` 指向 Larp 运行包里对应的文件夹。
