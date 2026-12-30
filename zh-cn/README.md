# larp 简体中文整合包 — GTA VI（GTA 6）PC 兼容层

<p align="center">
  <img src="assets/launcher-dawn.png" alt="GTA6 中文启动器" width="620"><br>
  <sub>VODKA v0.9.0 Dawn 中文界面 · 显示设置</sub>
</p>

| 项目 | 信息 |
|---|---|
| **汉化 / 整合** | **A-FEI-** |
| **资源网盘** | **[GBTGame 网盘 — pan.gbtgame.me](https://pan.gbtgame.me)**（[二维码](assets/gbtgame-qr.png)） |
| **上游项目** | [LarpCity](https://git.larpcity.xyz/larpcity/larp) · [VODKA](https://git.vodka.build/skuza/vodka) · [全部线路](#routes) |
| **原始汉化基线** | `zh-cn`，基于上游 `v1.1.11`（`main` @ `0ef11a7`） |
| **许可** | GPL-3.0-or-later |

> ⚠️ **本仓库不含任何游戏文件。** 你需要自己拥有游戏本体（解包后含 `game_scarlett_master.exe` 的目录）。本汉化只提供中文启动器、中文文档和打包工具，不提供游戏资源。

---

## 一、先说清楚：界面中文，上游本来就有

很多人以为这层兼容层的界面是纯英文。**不是。** 上游从 v1.0.6 起就内置了 9 种界面语言，简体中文是**完整翻译**的——我把上游 `locales/en.json` 和 `locales/zh-CN.json` 逐键比对过：**420 条消息、420 条中文，缺失 0 条**（只有 `MFG Unlocker`、`NVIDIA Reflex` 两个专有名词保留英文）。

下面这些**本来就是中文**，不需要汉化补丁：

- 游戏内 **F10 设置菜单**（画面 / 质量 / 纹理 / 阴影 / 水与体积 / 帧生成 / 内存 / 控制 / 语言 等全部标签页）
- **F9 性能面板**（帧率、0.1% 低帧、显存、管线数、缓冲池明细）
- 启动时的**着色器编译进度条**、**硬件/驱动顾问提示**、**诊断与状态文字**

在中文 Windows 上它会自动读系统语言，开箱就是简体中文。也可以手动指定：

```powershell
Larp\bin\larp.exe --lang zh-CN          # 命令行
set LARP_LANGUAGE=zh-CN                 # 环境变量
F10 → 语言 → 简体中文                    # 游戏内，立即生效
```

所以这个汉化包**不重复翻译界面**，它补的是上游**只有英文**的那部分：启动方式、安装引导、使用文档、故障排查。上游的启动方式是 `configure.cmd` + `series-x.cmd` / `series-s.cmd` 这几个批处理文件（**上游没有 exe 启动器**，`bin\larp.exe` 是兼容层本体，双击它起不了游戏），所以这里给了一个独立的中文启动器 exe。

---

## 二、这个汉化包给你什么

| 内容 | 位置 | 说明 |
|---|---|---|
| **1 个独立启动器 exe** | `GTA6中文启动器.exe` | 80 KB，双击即用，不装任何运行时；选游戏目录、按 Series X / S 启动、修着色器堆、Defender 白名单、看日志、一键导出日志、检查并更新上游版本、看二维码。选中项有说明、底部有键位提示，所有弹窗都是同一套面板 |
| **7 篇中文文档** | `zh-cn\docs\` | 对应上游 `docs/` 下的 7 个文件，逐篇翻译，命令/路径/`LARP_*` 变量原样保留 |
| **网盘二维码** | `zh-cn\assets\gbtgame-qr.png` | 指向 [pan.gbtgame.me](https://pan.gbtgame.me)，启动器「关于与二维码」页也能直接看 |
| **一键打包脚本** | `zh-cn\tools\package-zh.ps1` | 把官方 FULL 包 + 汉化合成一个可直接发网盘的 ZIP |
| **上游同步脚本** | `zh-cn\tools\sync-upstream.ps1` | 一条命令合并上游最新代码，汉化内容不受影响 |
| **每周自动同步** | `.github/workflows/zh-cn-sync.yml` | 上游更新后自动把 `upstream/main` 合进 `zh-cn` 分支 |

**关键设计：本汉化没有修改上游任何一个文件。** `README.md`、`docs/`、`locales/`、`crates/`、`apps/`、`shaders/` 全部保持上游原样，所有内容都是 `zh-cn/` 和 `tools/launcher/` 下的**新增文件**。上游怎么更新都不会冲突。

---

## 三、Dawn 界面与线路切换

在顶部打开「线路」，选择要使用的运行时。首次使用时点击「安装线路」，已安装时可检查更新。点「更新来源」旁的链接可查看原始发行页。独立站点直接查询，启动器自身的更新则来自本仓库的 GitHub Releases。

设置页会跟随当前线路切换。VODKA 主线支持命名配置，可在设置页右上角创建、导入或导出。存档备份与恢复位于「存档」，运行库、日志和性能测试位于「系统」。

<a id="routes"></a>

### 八条常规线路与四条独立线路

NVIDIA 显卡首选 Vodka Continued，次选 More Better。AMD 显卡首选 VIctory Bogdy。手动切换后，启动器会记住你的选择。

| 线路 | 发行页 | 默认目录 | 安装说明 |
|---|---|---|---|
| Vodka Continued | [ClemEsBot1](https://git.gtahub.st/ClemEsBot1/vodka-continued/releases) | `VODKA-CONTINUED` | 使用稳定版，中文程序和词库独立保存 |
| Larp | [LarpCity](https://git.larpcity.xyz/larpcity/larp/releases) | `Larp` | 自动选择 Windows NVIDIA 包 |
| Larp AMD | [GTA HUB 只读归档](https://git.gtahub.st/github/iceboerg00--larp-amd/releases/tag/amd-4.7.4) | `Larp-AMD` | iceboerg00 的 4.7.4 归档，保留本地更高版本 |
| VODKA RDNA | [VGLALALA](https://git.gtahub.st/VGLALALA/vodka-rdna/releases) | `VODKA-RDNA` | AMD，优先稳定版 |
| VIctory Bogdy | [VIctory](https://victorybogdy.xyz/git/victory-bogdy/victory-bogdy/releases) | `Larp-Victory` | AMD，按上游脚本启动 |
| 低显存 | [Delusion 2](https://github.com/DelusionalWizard/Delusion/releases/tag/v2.0.0-rc.1) | `Delusion` | 解压后需手动运行 `Setup.cmd` 编译引擎。独立管理存档和设置，保留旧版 `Larp-Delusion` |
| More Better | [larp-more-better](https://git.gtahub.st/larp-more-better/larp-more-better/releases) | `Larp-MoreBetter` | 自动合并并校验分卷。保留 0.7 中文版，手动安装 0.8.1 原版时使用独立目录 |
| VODKA | [skuza](https://git.vodka.build/skuza/vodka/releases) · [备用站](https://git.gtahub.st/skuza/vodka/releases) | `VODKA` | RTX，v0.9.0 / v0.9.1 内置[独立中文运行时](../tools/launcher/vodka-zh/README.md) |

在「线路 → 独立线路」可安装 EngineHook、Darner、Tequila 和 Suspect Native。[版本、安装目录和数据管理说明](../README.md#独立线路)

[WorldSmith 修改器](https://git.gtahub.st/WorldSmith/WorldSmithTrainerVI/releases)可从「修改器」页管理。

<details>
<summary>旧版启动器界面与操作记录</summary>

上游没有 exe 启动器，但它的**游戏内菜单**有一套很明确的视觉规范。我直接从源码里把这套参数挖出来照做，而不是随便画个窗口：

| 元素 | 取值 | 来源 |
|---|---|---|
| 网格 | 单元格 12px、字形 18px、行高 26、标题行 34、分隔行 12、边距 20 | `crates/larp-gpu/src/overlay.rs` |
| 背景 / 描边 | `#101218` / `#3A4A66` | 同上 `BACKGROUND` / `BORDER` |
| 标题条 / 选中条 | `#1A202E` / `#243656` | `TITLE_BAND` / `SELECTED_BAND` |
| 正文 / 弱化 / 数值 | `#D6DCE6` / `#808A98` / `#92D2FF` | `Tone::Text` / `Dim` / `Value` |
| 分隔线 | `#2E3646` | `RULE` |
| ASCII 字形 | 上游自绘 5×9 点阵，Scale2x 放大到 10×18 | `crates/larp-gpu/src/overlay/font.rs` |
| 中文字形 | GDI 微软雅黑，**统一字号、统一基线**：墨迹高 ≈ 17px，底边压在 ASCII 点阵的同一条基线上（不拉伸、不逐字缩放） | 上游 `windows_gdi::rasterize`：`CreateFontW(宽 0, 高 0.88×行高)` 保持比例，整串同一个字体画过去 |
| 交互 | `↑↓` 移动、`Enter` 确认、`Esc` 关闭，底部一行键位提示 | `menu.hints.browse` |
| 选中项说明 | 列表下方固定两行说明，跟着光标走 | `ABOUT_ROWS = 2`（`look.rs`） |
| 弹窗 | 选目录、着色器堆、Defender、错误提示**全部是面板内页面**，不用系统对话框 | 本汉化自定 |

三页：

| 主菜单（选中项带说明） | 运行日志 | 关于与二维码 |
|---|---|---|
| ![主菜单](assets/launcher-main.png) | ![日志](assets/launcher-log.png) | ![关于](assets/launcher-about.png) |

| 选择游戏目录（面板内浏览） | 修复着色器堆（面板内选项） |
|---|---|
| ![选择目录](assets/launcher-folder.png) | ![着色器堆](assets/launcher-heap.png) |

| 运行日志（已整理） | 一键导出 | 版本与更新 | 显卡与线路 |
|---|---|---|---|
| ![日志](assets/launcher-log.png) | ![导出](assets/launcher-export.png) | ![更新](assets/launcher-update.png) | ![线路](assets/launcher-tracks.png) |

| 重编译前确认 |
|---|
| ![确认](assets/launcher-update-confirm.png) |

操作方式和游戏内菜单一致：`↑↓` 选，`Enter` 执行，`Esc` 返回/关闭；选中哪一项，列表下方就显示那一项的说明，最底下一行常驻键位提示。

**日志页**会把 larp.exe 的输出整理成人能看的格式：剥掉 ANSI 颜色转义（原始日志里每行带好几个 ESC[..m，直接显示就是一堆 [2m），把 tracing 行压成 16:14:13 INFO 消息，按词折行并让续行对齐正文，按级别上色（INFO/WARN/ERROR）。F2 或菜单里的「导出运行日志」会写一份带抬头的 txt 到 Larp\logs\launcher-<时间>.log，可一键打开所在文件夹。

**主页面上每条已装的线路各有一条「启动 · 线路名」**（右边显示它的版本号和当前主机档位），选中直接按 Enter 就启动那一条，不需要先切来切去；所有线路共用下面那行「主机模拟」开关（Series X / Series S，Enter 切换）。启动某条线路时，它的 cache / data / 日志 / 设置会一起成为当前运行时。

**没有任何系统弹窗**：选择游戏目录是一个面板内的文件夹浏览器（分页 + 上一级 + 就选这个文件夹），修着色器堆/加 Defender 白名单是面板内的选项页，出错提示也是面板内的一页，确认后回到原来的位置。

启动器只做三件事：找到 Larp 运行时、记住游戏目录（写进 `Larp\game-dir.txt`，与上游 `configure.cmd` 同一份约定）、按上游 `bin\launch.ps1` **完全相同的规则**设好 `LARP_*` 并启动 `bin\larp.exe`。**兼容层本身一行没改。**

</details>

---

## 四、安装（3 步）

### 第 0 步 — 准备
1. 你自己的游戏本体，目录里必须有：
   - `game_scarlett_master.exe`
   - `appdata0.rpf` / `common.rpf` / `levels.rpf` 等 `.rpf` 归档
   - `data\ttdb\graphics\ttdb_graphics.ttpf`（`34,411,776` 字节，缺了会 `exit -2147483645`）
2. Windows 10 / 11 x64，显卡驱动更新到最新。

### 第 1 步 — 下载并解压
从 **[GBTGame 网盘](https://pan.gbtgame.me)** 或 [上游 Releases](https://git.larpcity.xyz/larpcity/larp/releases) 下载整包，解压到**任意位置**（建议 NVMe SSD）：

| 你的显卡 | 下载哪个 |
|---|---|
| NVIDIA | `…windows-nvidia-FULL.zip` |
| AMD Radeon | 上游 **AMD 测试通道**的 `…windows-amd-FULL.zip`（**不要**用 NVIDIA 稳定版） |
| Linux / SteamOS / Proton | `…linux-proton-FULL.zip` |

> ❗ 别下 GitHub 页面上的 "Source code (zip)"，那是源码，没有 `bin\shader-replace\`，会直接报 `Error: no replacement shaders`。

### 第 2 步 — 双击启动器
双击 **`GTA6中文启动器.exe`**（跟 `Larp\` 并排放，或放在 `Larp\` 里面都行，两种位置都能自动认出兼容层）。

1. 选 **「选择游戏目录」** → 指到含 `game_scarlett_master.exe` 的那一层
2. 选 **「启动游戏（Xbox Series X）」** 或 **「启动游戏（Xbox Series S）」**
3. NVIDIA 显卡如果闪退，先选 **「修复 NVIDIA 着色器堆」**（见第五节）

> ⏳ **首次启动会编译着色器**，窗口顶部进度条到 100% 之前，**键盘、鼠标和手柄会被故意锁住**——这是在编译管线，不是卡死。首次可能要几分钟到十几分钟。启动器会切到「运行日志」页，能实时看到进度。

---

## 五、按显存选启动方式

| 显存 | 启动器里选 | `options.ini` 建议 | F10 菜单建议 |
|---|---|---|---|
| **16–32 GB**（4080/4090/5080/5090、RX 7900/9070 XT） | **Xbox Series X** | `stream_budget = default` | DLSS/FSR 质量、帧生成 2x–4x、Reflex 开 |
| **12 GB**（3060 12G、4070、5070、6700 XT） | **Xbox Series S**（或 X + 预算） | `stream_budget = 3000` | DLSS/FSR 质量或均衡、帧生成 2x |
| **8–10 GB**（3070、3080 10G、4060 Ti） | **Xbox Series S** | `stream_budget = 2500` | DLSS 质量或均衡、帧生成 2x、纹理细节 默认 / -1 |
| **6 GB**（2060、4060 笔记本 — *吃紧*） | **Xbox Series S** | `stream_budget = 1500` | DLSS 性能、纹理细节 -2、关掉浏览器和覆盖层 |

`options.ini` 在 `Larp\` 根目录，用记事本改，改完重启游戏即可（启动器的「帧率上限 / 流式预算」两行会实时反映）。

---

## 六、首次必做（三件事，按需）

### 1. NVIDIA 显卡：设置着色器堆（必做）
NVIDIA 驱动默认只给已编译着色器 **512 MiB**，游戏过了加载画面就会 `exit -2005270523`（`0x887A0005` 设备移除）。

启动器里选 **「修复 NVIDIA 着色器堆」**，按显存选：
- **1024 MiB** — 8 GB 显存
- **2048 MiB** — 12 GB 及以上（推荐）

（会弹 UAC 提权。等价命令：`Larp\bin\larp.exe nv-profile --mb 2048`）

### 2. 笔记本 / 双显卡：指定独显
**Windows 设置 > 系统 > 屏幕 > 显示卡** → 添加桌面应用 → 选 `Larp\bin\larp.exe` → 设为**高性能**。
否则可能被分派给核显，报 `exit -1073740791`（`WaterTarget: no host copy`）。

### 3. 可选：Defender 白名单，首次编译快一点
首次启动会在 `Larp\cache\pipelines` 写下约 **7.5 万个小文件（2.5 GB）**，Defender 实时保护会逐个扫描。启动器里选 **「Defender 白名单」** 把这一层目录排除掉即可（只排除这一层，里面是编译后的着色器数据，不含程序）。

---

## 七、目录结构

```text
GTA 6\                                  ← 游戏目录（本项目所在的盘）
├── GTA6中文启动器.exe                   ← 本汉化：唯一需要双击的文件
├── Larp\                               ← 上游官方运行时（原样不动）
│   ├── bin\larp.exe                    ← 兼容层本体
│   ├── bin\launch.ps1                  ← 上游启动逻辑（启动器按同样规则启动）
│   ├── configure.cmd / series-x.cmd     ← 上游自带的批处理（可不用）
│   ├── options.ini / controls.ini
│   ├── cache\ data\ logs\              ← 运行后自动生成
│   └── zh-cn\                          ← 本汉化的中文文档
│       ├── README.md
│       ├── AUTHOR.md
│       ├── MAINTAINING.md
│       ├── assets\gbtgame-qr.png       ← 网盘二维码
│       └── docs\                       ← 7 篇中文文档
└── （源码不在游戏目录里，全部在仓库 F:\Code\larp）
```

> 启动器也支持放在 `Larp\` 里面（`Larp\GTA6中文启动器.exe`），它会向上找 `bin\larp.exe`。

---

## 八、文档索引

| 文档 | 讲什么 |
|---|---|
| [安装与快速上手](docs/setup-and-quickstart.md) | 文件夹结构、首次启动、显存对应表、存档迁移、AmericasLauncher |
| [发行版怎么选](docs/releases.md) | Stable / AMD / Linux 通道，FULL 与 UPDATE 的区别，缓存标签 NONE/PARTIAL/FULL，SHA-256 校验 |
| [故障排查与退出码](docs/troubleshooting-and-crashes.md) | `-2005270523`、`-1073741819`、`-1073740791`、`-2147483645` 逐条对症下药 |
| [操作、键鼠、手柄与模组](docs/controls-and-input.md) | Raw Input 鼠标、默认按键、`controls.ini`、DualSense、`mods\` 加载 |
| [常见问题 FAQ](docs/faq.md) | 为什么内存/FPS 更好、光追与分辨率默认值、8 GB 闪退、Profile Inspector 误用 |
| [命令行与环境变量](docs/environment-variables.md) | 全部 `larp.exe` 子命令与 `LARP_*` 开关 |
| [自定义键位模板](docs/controls.example.ini) | 复制成 `Larp\controls.ini` 后改键 |

---

## 九、常见故障速查

| 现象 | 处理 |
|---|---|
| `exit -2005270523`（`0x887A0005`，过场后闪退） | GPU 设备移除。启动器里选「修复 NVIDIA 着色器堆」（2048 / 1024），再改用 Series S 并把 `stream_budget` 降到 2500 |
| `exit -1073741819`（AMD RX 9070 等） | AMD `amdxc64` 着色器编译器崩溃。换最新 `larp.exe`，并**删掉整个 `Larp\cache`** 重新编译 |
| `exit -1073740791`（`WaterTarget`） | 用错显卡或显存不足。按第六节第 2 条指定独显，改用 Series S，`stream_budget = 2000` |
| `exit -2147483645`（标题界面后、`+0x3e42541`） | 缺纹理数据库：确认 `data\ttdb\graphics\ttdb_graphics.ttpf` 存在且为 `34,411,776` 字节 |
| 键鼠、手柄一开始完全没反应 | 正常。等顶部管线编译进度到 100%；手柄用户另外关掉 Steam 与 DS4Windows |
| 启动器说「没找到 bin\larp.exe」 | 启动器离 `Larp\` 太远。把它放回 `Larp\` 旁边，或用启动器里的「重新定位兼容层」 |
| `Error: no replacement shaders` | 你把 `larp.exe` 拿到 `Larp\` 外面单跑了。用启动器，别直接双击 exe |

完整对照表见 [故障排查与退出码](docs/troubleshooting-and-crashes.md)。反馈问题时用 `Larp\bin\larp.exe zip-logs` 生成日志包（会自动抹掉 Windows 用户名）。

---

## 十、汉化怎么跟上上游更新

汉化内容全在 `zh-cn/` 与 `tools/launcher/`，**上游文件一个都没动**，所以同步永远不冲突：

```powershell
# 1) 拉取上游最新代码并合并（不会产生冲突）
powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\sync-upstream.ps1

# 2) 上游新增界面文案了？检查中文翻译有没有漏
powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\check-locales.ps1

# 3) 重新编译启动器（改了 Launcher.cs 之后）
powershell -NoProfile -ExecutionPolicy Bypass -File tools\launcher\build.ps1

# 4) 官方 FULL 包 + 汉化 → 可直接发网盘的 ZIP
powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\package-zh.ps1 -ReleaseZip D:\larp-v1.1.11-windows-nvidia-FULL.zip
```

`.github/workflows/zh-cn-sync.yml` 会**每周自动**把 `upstream/main` 合进 `zh-cn` 分支（需要在 fork 的 Actions 页面启用一次）。细节见 [MAINTAINING.md](MAINTAINING.md)。

---

## 十一、免责声明、许可与致谢

- **不含游戏文件。** 本仓库只有开源兼容层、中文启动器与文档。游戏必须自备。
- **与游戏开发商、发行商无关**，未获其授权或背书。
- **许可：GPL-3.0-or-later。** 本汉化同样以 GPL-3.0-or-later 发布；启动器里的 5×9 点阵字体取自上游 `overlay/font.rs`，同属 GPL。
- **上游致谢：** [VIctory](https://github.com/Marvisak/VIctory)（Marvisak 及贡献者）、[Darner](https://github.com/tyr0nsur/Darner)、[XCL](https://github.com/ivall/xcl)，以及 `gamingwithhomie/larp` 的所有提交者、测试者和审阅者。
- **汉化 / 整合：A-FEI-** — 中文启动器、中文文档、打包与同步工具。
- **资源网盘：[GBTGame 网盘 pan.gbtgame.me](https://pan.gbtgame.me)**

<p align="center">
  <img src="assets/gbtgame-qr.png" alt="扫码进入 GBTGame 网盘" width="220"><br>
  <sub>扫码进入 GBTGame 网盘 · pan.gbtgame.me</sub>
</p>
