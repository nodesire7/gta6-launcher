# 汉化作者与来源

<p align="center">
  <img src="assets/gbtgame-qr.png" alt="GBTGame 网盘 pan.gbtgame.me 二维码" width="280"><br>
  <sub>扫码进入 GBTGame 网盘</sub>
</p>

## 汉化信息

| 项目 | 内容 |
|---|---|
| **汉化 / 整合** | **A-FEI-** |
| **资源网盘** | **[GBTGame 网盘 — pan.gbtgame.me](https://pan.gbtgame.me)** |
| **GitHub** | [nodesire7/gta6-launcher](https://github.com/nodesire7/gta6-launcher)（`main` 分支） |
| **上游项目** | [gamingwithhomie/larp](https://github.com/gamingwithhomie/larp) |
| **基线版本** | 上游 `v1.1.11`（`main` @ `0ef11a7`） |
| **许可** | GPL-3.0-or-later |

## 我做了什么

**只做加法，不动上游。** 具体是：

1. **1 个独立中文启动器 exe**（`tools/launcher/`）——选游戏目录、Series X / Series S 启动、Defender 白名单、NVIDIA 着色器堆修复、实时日志、二维码。界面**照搬游戏内 F10 菜单**的像素网格与配色（参数取自上游 `overlay.rs` / `overlay/font.rs`）；启动规则与上游 `bin\launch.ps1` 逐项一致，兼容层本身一行没改；退出码 `0x887A0005`、`0xC0000005` 这类会翻译成中文并给出处理步骤。
2. **7 篇中文文档**（`docs/`）——对应上游 `docs/` 下的 7 个文件逐篇翻译。所有命令、路径、`LARP_*` 变量、注册表值、十六进制偏移、issue 编号**一律保持原样**，只翻译说明文字，方便你对着上游原文核对。
3. **网盘二维码**（`assets/`）——指向 [pan.gbtgame.me](https://pan.gbtgame.me)，PNG + SVG 两种，可直接印刷或贴到说明页。
4. **维护工具**（`tools/`）——一键合并上游、检查界面文案翻译是否落后、把官方包和汉化打成一个 ZIP、统一文件编码。

**我没有做的事**（也不打算做）：

- ❌ 没有翻译游戏内的 F10 菜单和 F9 面板——**上游已经内置完整简体中文**（420/420 条），自己再翻一遍只会和上游打架。
- ❌ 没有修改任何上游文件（`README.md`、`docs/`、`locales/`、`crates/`、`apps/` 全部原样），所以你随时可以合并上游更新。
- ❌ 没有内置任何游戏文件、破解补丁或绕过验证的东西。

## 转载与分发

- 欢迎转载到任何论坛、群、网盘，**但请保留本文件和 `README.md` 里的作者信息与网盘地址**。
- **禁止用于售卖**（包括"付费入群""会员专享"等变相收费）。
- 本汉化和上游一样以 **GPL-3.0-or-later** 发布：你可以修改、再分发，但必须同样开源并保留原作者的版权声明。
- 汉化只是文本和脚本，**不改变游戏行为**，出问题请先按 [故障排查](docs/troubleshooting-and-crashes.md) 自查，再带上 `larp.exe zip-logs` 生成的日志反馈。

## 上游致谢

这个兼容层不是我写的，功劳属于上游：

- **[VIctory](https://github.com/Marvisak/VIctory)** — Marvisak 及贡献者
- **[Darner](https://github.com/tyr0nsur/Darner)** — DualSense HID、按键提示、`nv-profile`、HDR10、AMD `amdxc64` 修复
- **[XCL](https://github.com/ivall/xcl)** — 行为参考
- **`gamingwithhomie/larp`** — 所有提交者、测试者、审阅者，以及 AMD / Linux / 手柄 / 本地化各条线的贡献者（完整名单见上游 `README.md`）

如果这个汉化帮到了你，请先去给上游点个 Star：<https://github.com/gamingwithhomie/larp>

## 免责声明

本仓库与游戏开发商、发行商**没有任何关系**，未获其授权或背书。兼容层本身不含游戏代码或素材；游戏必须自备。请支持正版。

## 启动器整合的三条上游线路

启动器不是把源码合并到一起，而是**按显卡把三条独立的 GPL-3.0 构建分别装到各自目录**并负责启动、更新、装修改器：

| 线路 | 项目 | 许可 | 说明 |
|---|---|---|---|
| 官方 NVIDIA | [gamingwithhomie/larp](https://github.com/gamingwithhomie/larp) | GPL-3.0-or-later | 本汉化的基线 |
| AMD（CNF） | [iceboerg00/larp-amd](https://github.com/iceboerg00/larp-amd) | GPL-3.0 | CNF 的 AMD 构建 |
| DelusionFix | [DelusionalWizard/DelusionFix](https://github.com/DelusionalWizard/DelusionFix) | GPL-3.0 | 社区修复 / 8GB 优化 / LarpGpuFixer |
| WorldSmith | [worldsmithh/WorldSmithTrainerVI](https://github.com/worldsmithh/WorldSmithTrainerVI) | GPL-3.0 | 游戏内修改器（F8） |

这些项目的二进制由启动器在运行时从各自 Releases 下载，本仓库不转存它们的文件；分发时请同样保留各自的 LICENSE 与署名。
