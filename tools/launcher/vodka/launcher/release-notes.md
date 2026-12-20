**公开测试版 · More Better 0.7 启动修复（v2.28.21）**

修复反馈：More Better 0.7 通过本启动器启动时帧生成不生效、帧率只有约 30 FPS，而从 More Better 文件夹自带启动器启动就正常。

### 根因

More Better 0.7 的 `bin\launch.ps1` 是新的 Frontier 启动器。它会在启动前读取 `options.ini` / `settings.ini`，重建完整的 `LARP_*` 环境（当前版本有 100 多项），包括 `LARP_FG_BACKEND=streamline`、帧生成档位守卫、DLSS 预设、RT 与画质选项、GPU/内存运行时默认值等。

本启动器之前仍用为旧版 More Better 拼的固定启动计划：只设置少量路径和输入环境，没有设置 `LARP_FG_BACKEND` 等 0.7 新字段。当 `frame_generator=mvfg`（或相似的自动选择组合）时，引擎拿不到 Streamline 后端，帧生成不启动，于是只剩基础帧率。用官方脚本对同一份设置做无启动跟踪时，环境里确实有 `LARP_FG_BACKEND=streamline`；旧计划没有。

### 修复

- **More Better 0.7 的 Play 改为直接交给它自己的 `bin\launch.ps1`**：选项、`settings.ini`、帧生成守卫、运行时默认值全部由官方脚本决定，不再在启动器里重写/猜测。
- 中文运行时放到官方脚本 `-Build bench` 使用的独立槽位 `bin\larp-bench.exe`（若该槽位已有官方文件则用 `larp-diag.exe` 槽位）；官方 `larp.exe` 逐字节不变。`-Build bench` 只换可执行文件，不改游戏参数或运行语义。
- `-DataRoot` 指向启动器管理的存档/设置目录（目录名不是 `data` 时用启动器缓存里的目录连接）；`-ToolEnv` 只额外提供中文覆盖表、语言、输入配置路径（如自定义 `bindings.ini`）等启动器自有设置。
- 启动前按官方格式写 `game-dir.txt`；Tauri 侧不再把 PowerShell 启动器当成游戏 exe 去做 NVIDIA profile 检查。
- 若官方 0.7 结构不存在、两个 bench/diag 槽位都已被官方文件占用或准备失败，才回退旧的直接启动方式。

### 线路启动入口核对

- More Better 0.7：已改为官方 `bin\launch.ps1`（本版修改）。
- VODKA：仍由 Tauri 的 `prepare_command` 设置环境并直接调用 `vodka.exe run ... --execute --console series-s/series-x`，与官方 v0.8.1 CLI 一致。
- 官方 Larp（nvidia）/ AMD / 低配显存：仍使用各自的 `bin\larp.exe run ... --execute`；启动参数未用 More Better 的 0.7 字段覆盖。
- Victory Bogdy：继续走官方 `PLAY_AMD.ps1` + `victory-amd.exe`（已有独立测试）。
- 验证：新增 `morebetter07_frontier_launch.py`，用实际 More Better 0.7 文件隔离运行 `prepare`，断言返回官方 PowerShell 计划、中文槽位哈希、官方 `larp.exe` 未变、`-DataRoot`/`-ToolEnv` 和重复调用幂等；对官方脚本做无启动跟踪确认其最终环境包含 `LARP_FG_BACKEND=streamline` 和中文覆盖环境。
- 仍没有在本机实际启动游戏跑帧率测量；修正依据是官方脚本与旧启动计划的环境差异及官方脚本的无启动跟踪结果。

### 文件 / 校验

- `GTA6-Launcher-v2.28.21.exe` — SHA-256 见 `SHA256SUMS.txt`。
