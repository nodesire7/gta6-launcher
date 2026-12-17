**公开测试版 · 启动器改用独立仓库 `nodesire7/gta6-launcher`（v2.27.0）**

### 更新渠道迁移

- 原 `nodesire7/larp` 仓库已被 GitHub 以 DMCA 屏蔽（HTTP 451），启动器无法再从那里检查或下载更新。
- 启动器自己的更新检查、更新下载、说明链接、WorldSmith 数据热修地址，现全部改为独立仓库：**https://github.com/nodesire7/gta6-launcher**（只放启动器源码与启动器发行版）。
- 启动器的自动更新只检查该仓库的 `GTA6-Launcher-vX.Y.Z.exe`；游戏线路（Larp / Larp-AMD / DelusionFix / VODKA / More Better）仍各自从上游更新，不受影响。
- 旧版启动器的更新按钮仍指向已屏蔽的地址，所以需要手动下载本版一次；从本版起恢复在线更新。

### 同时包含（原定 v2.26.0 的内容）

- **新线路 More Better**（larp-more-better，通用 x64）：安装到 `Larp-MoreBetter`，使用 `cache-v06`；来源 `git.gtahub.st/larp-more-better/larp-more-better`，下载走同版本 GitHub 单文件 `universal.zip`（Forgejo 发行包为 3 个分卷）。`options.ini` 的 `frame_rate = menu/default` 不再被强行改成 60。
- **按线路独立的设置**：每条线路的设置单独保存；切换线路时保存当前线路并载入目标线路；与游戏内 F10 修改合并（较新的文件生效）；更换存档目录时同步当前线路。
- **设置页随线路切换**：More Better 使用其 v0.6.3 自带的设置表（HDR 多项、`rr_mode`/`rr_preset`、`hud_scale` 等），不再套用 VODKA 专用控件；nvidia / amd / lowvram 的界面仍沿用 VODKA 设置表（存储已独立）。
- 旧线路启动时也会把启动器的「分辨率」通过 `LARP_RESOLUTION` 传给游戏。

### 说明

- 旧仓库 `nodesire7/larp` 不再使用；其 Release 资产（含 WorldSmith 数据热修）已迁移/重新发布到新仓库。
- 新仓库只包含启动器源码（`tools/launcher/`、`zh-cn/`），不含游戏兼容层源码。

验证：TypeScript 类型检查、Rust 测试 135 项通过；成品界面实测新线路与每线路独立设置切换正常；用旧版 exe 检查更新可从新仓库查到 v2.27.0；新版 exe 自检为最新（不再受 GitHub API 限流影响，改用 releases.atom + 发行页校验 SHA-256）。