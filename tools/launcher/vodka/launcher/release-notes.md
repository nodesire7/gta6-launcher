**公开测试版 · 新增「More Better（larp-more-better）」线路，并按线路独立设置**

### 新增线路：More Better（larp-more-better）

- 来源：`git.gtahub.st/larp-more-better/larp-more-better`（GitHub 镜像 `larp-more-better/larp-more-better`；Forgejo 上的发行包拆成 3 个分卷，启动器改用同版本的 GitHub 单文件 `universal.zip` 下载安装）。
- 安装到游戏目录下的 `Larp-MoreBetter`，启动 `bin\larp.exe`，使用该上游的 `cache-v06` 着色器缓存。
- 启动参数与 `.ini` 对齐：`options.ini` 的 `frame_rate = menu/default` 不再被强行改成 60 帧；`--stream-budget`、主机模拟、存档目录等沿用现有机制。

### 按线路独立的设置（所有线路）

- 每个线路的设置单独保存（`%APPDATA%\me.gbtgame.vodka-launcher\...\track-settings\<线路>.ini`），切换线路时自动保存当前线路设置、载入目标线路设置；共用存档目录不变。
- 启动游戏前会与游戏内 F10 的修改合并（较新的一份生效）；更换存档目录时也会同步当前线路设置。
- 切换线路时设置页同步切换。

### More Better 设置页对齐其自带设置表

- 使用 larp-more-better 的 `crates/larp-game/src/settings.rs`（v0.6.3）作为该线路的设置定义：画面页包含 HDR 多项、`rr_mode`/`rr_preset`、`hud_scale` 等；超分辨率页为 `upscaler`、`rr_mode`、`rr_preset`、`frame_generation`、`frame_generator`、`reflex` 等；引擎测试项在高级页。
- 该线路页面按定义表生成控件，不再套用 VODKA 专用选项（例如帧率上限显示 30/40/60/120，而不是 20/30/40/60）。
- 解析/写入按该线路的设置表校验，未知键与注释仍保留。

### 说明与限制

- nvidia / amd / lowvram 三个旧线路的设置**存储**已改为独立，界面仍沿用 VODKA 设置表（未移植它们各自上游的设置表）。
- 旧线路启动时也会把启动器里选择的「分辨率」通过 `LARP_RESOLUTION` 传给游戏。
- 本次新增的运行库/Mod/联机等现有功能不变。

验证：TypeScript 类型检查、Rust 测试 135 项通过；成品界面实测新线路出现在线路列表，切换线路时设置页切换为 More Better 的设置表（`hud_scale`/`rr_mode` 出现、VODKA 字段消失），VODKA 帧率 30 与 More Better 帧率 40 各自保留、互不影响。