**GTA6 中文启动器 v2.31.0 · 接入 Kerosene、VISE、Modmee、GTA6Master、ViceHook**

### 修改器与车库新增

在「修改器与车库」页新增 5 个官方 GitHub 修改器，按当前线路自动显示；不支持的线路不显示该卡片。已有的 Menyoo DX12、WorldSmith、车辆及模型列表修复保持不变，不重复添加。

| 修改器 | 支持的线路 | 菜单键 |
|---|---|---|
| Kerosene | Larp、larp-amd、More Better、VODKA、VODKA RDNA、VIctory | F4（VIctory 为 F7） |
| VISE | 同上六条线路 | Insert / F4 |
| Modmee Character Editor | 同上六条线路（需要 VISE，安装时自动先安装） | F5 |
| GTA6Master-Vodka | VODKA、VODKA RDNA | Insert / Home |
| ViceHook / ViceMenu | 同上六条线路 | F4 |

- 每个新增修改器都有「管理」弹窗：显示当前线路状态、说明、官方仓库；点一次「安装或更新」从官方 GitHub release 下载对应 Windows 包并安装/更新到该线路。
- Kerosene：按线路选官方 `-larp.zip` 或 `-victory-darner.zip`；Larp/larp-amd/VODKA/VODKA RDNA 写 xinput 加载器，More Better/VIctory 使用原生 mods 加载；若线路已有 VISE 则保留 VISE 加载器（VISE 可承载 ViceHook/Kerosene 插件）。
- VISE：官方 Runner Bundle 9.10 的 `xinput1_4.dll`、`vise_core.dll`、ViceHook 兼容、VISE Menu、插件/Luau 脚本一起安装；默认 `vise.ini` 启用 overlay 与 Luau。
- Modmee：安装前若 VISE 未装会先自动装 VISE，再合并官方 ZIP 的 `payload/editor/plugins`（`modmee.asi`、`modmee_core` 等）。
- GTA6Master：独立注入器装到本机启动器训练器目录；在 VODKA/VODKA RDNA 点「开始游戏」时自动启动加载器，等游戏窗口出现后自动注入（菜单 Insert/Home）。其他线路不支持，不显示该卡片。
- ViceHook：安装官方 windows-x64 的 ViceHook.dll、ViceMenu 和各 `.asi`；Larp/larp-amd 没有原生 mods 加载器且未装 VISE 时，额外安装官方 ViceHook loader 作为 xinput1_4.dll。
- 每条线路用 `.gbt-*.tag` 记录已安装版本；「重新检查」显示 `已安装 vX`、`未安装` 等状态，可重复点「安装或更新」升级。
- 安装走现有 GitHub 加速/代理和下载进度提示；下载仅来自各项目官方 GitHub Releases。
- 本机 VODKA 已先安装 Kerosene 0.14.5-alpha，并将安装前的 VODKA mods 完整备份到 `F:\Game\GTA 6\updata\VODKA-mods-backup-before-Kerosene-20261224-220402.zip`（不随本版本自动安装其他修改器）。
