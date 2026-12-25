**GTA6 中文启动器 v2.32.4 · 新增 Vodka Continued 线路（只同步非测试稳定版）**

### 新线路：Vodka Continued

- 来源：https://git.gtahub.st/ClemEsBot1/vodka-continued/releases 。这是 VODKA 社区维护分支，使用 `vodka-continued.exe` / `vodka-continued-launcher.exe`，有自己的更新源和校验清单。
- 新线路 `vodka-continued` 显示为「Vodka Continued（稳定版）」，支持自动识别已安装目录 `VODKA-CONTINUED`、查看版本、安装/更新、启动以及设置页。
- **只接受稳定版本**：只选择 Gitea API 中 `draft=false`、`prerelease=false`，标签严格为 `vodka-continued-数字.数字.数字` 的发行版，并按语义版本选最高。`1.1.0-beta.1` 和其他测试版、旧 `v0.9.2-vram.*` 不会被提示或下载。
- 下载使用官方 `vodka-continued-win64.zip`，从同版本 `SHA256SUMS.txt` 取 SHA-256 校验后安装；安装包只允许官方文件、保留原有 data/cache/logs/mods，并自动补齐 Agility SDK D3D12Core。
- 已检测本机 `F:\Game\GTA 6\VODKA-CONTINUED` 为 v1.0.2，可直接在线路页选择。
- 本版只接入线路本体；Vodka Continued 尚未制作类似 VODKA 的独立中文运行时，因此游戏内菜单是否中文取决于该分叉自身。
