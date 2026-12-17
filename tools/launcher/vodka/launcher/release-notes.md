**公开测试版 · Larp-MoreBetter 游戏内 F10「Dusk Settings」中文（v2.28.14）**

### 本版重点：Dusk Settings 真正中文化

上一版（v2.28.13）只让引擎的「经典菜单」跟随中文；你按 F10 看到的 **DUSK SETTINGS** 新界面在官方 v0.6.3 里是硬编码英文（官方中文只覆盖桌面启动器的 `bin/lang` 与经典菜单的 `locales`），所以 Dusk 界面仍然是英文。本版直接修改并重新编译 More Better 引擎，把 Dusk 界面汉化：

- 汉化 **131 条** Dusk 界面文字：标题、简单/高级、四个标签页、21 项设置的名称与说明、选项值、状态徽章（即时生效/重置帧/需要重启）、冲突提示、重启横幅、提示消息、页脚按钮与按键提示；术语沿用官方中文（超分辨率/帧生成/光线重建/超分质量/帧率上限/锐化/纹理细节/按键提示等）。
- 补充系统中文回退字体（微软雅黑等），Dusk 界面能正常显示中文；英文界面保持原字体。
- 启动器会自动为 Larp-MoreBetter 安装这份中文引擎（v0.6.3）：
  - 安装/更新 More Better 后，以及每次准备启动 More Better 时检查 `bin/larp.exe`；
  - 仅替换**官方 v0.6.3 原版引擎**（按 SHA-256 识别），替换前保留 `bin/larp.exe.v0.6.3-official.bak`；
  - 下载失败/离线时保留官方英文引擎，不阻塞游戏启动，下次启动/安装自动重试。
- 中文引擎通过引擎自带测试（`larp-ingame-ui` 146 项 + 集成测试、`larp-ui` 93 项 + golden 测试），并用引擎自身 UI 渲染器检查过 zh-CN 画面。
- 仅简体中文（zh-CN）；繁体（zh-TW）Dusk 界面暂仍为英文。品牌/单位/按键名（DLSS、HDR、nits、VRR、Enter、Esc、Tab 等）保留英文。

### 官方源码与 GPL

- 本版中文引擎基于官方 **larp-more-better v0.6.3**（https://git.gtahub.st/larp-more-better/larp-more-better ，main af6892cd7f / tag v0.6.3）源码修改，许可为 **GPL-3.0-or-later**。
- 修改后的源码与补丁随本 release 提供：`larp-more-better-v0.6.3-zh-source.zip`、`larp-more-better-v0.6.3-zh.patch`。
- 官方 README 指向 GitHub Release 下载；本启动器原本即安装官方 v0.6.3 发行包。官方中文覆盖范围见上。

### 文件 / 校验

- `GTA6-Launcher-v2.28.14.exe` — SHA-256 `d2d67958c01ea37c777d33b3c5115e0aaea5f682e7ebf5db0fc5206139f9671a`
- `larp-more-better-v0.6.3-zh.exe` — SHA-256 `f14377e2cfd97f7a04314791a93f7e3b16258d6518d80707bc42c5fd5c1eb664`
- `larp-more-better-v0.6.3-zh-source.zip` — SHA-256 `4085b1ce01f37e8314455bf81e40e27656a7d3697d2ae4b8c3dfb9d80f41048f`
- `larp-more-better-v0.6.3-zh.patch` — SHA-256 `9e26ef70057af6eceb238fcd4eff0130d40ad5e50a2b261d73b313c2be20b00b`
- 全部见 `SHA256SUMS.txt`。

### 使用提示

- 中文启动器会把引擎语言设为 `zh-CN`（已在 v2.28.13 起生效）；如果之前手动设过其他语言，请在「设置 → 语言」选「简体中文」。
- 本版启动器更新后，第一次启动 More Better 时会自动下载一次中文引擎（约 28 MB），之后走本地缓存。