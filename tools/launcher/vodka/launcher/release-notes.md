**公开测试版 · 替换引擎时保留已有的 DLSS/Streamline 与着色器缓存（v2.28.7）**

接 v2.28.6 的 VIctory Bogdy 直接安装/启动：

- 替换/更新 `Larp-Victory` 引擎时，会保留旧目录里已有的 `dlss`、`streamline` 运行库和 `bogdy-cache` 着色器缓存（不随引擎包一起被清掉），避免 NVIDIA 机器上重新下载约 100 MB 的 DLSS/Streamline，或重新做着色器准备。
- 上游 Releases 的连接偶尔会停顿：引擎分卷与便携 PowerShell 分卷的下载现在按分段重试（最多 3 次），避免一次停顿导致整次安装失败。
- 存档与 F10 设置仍在 `%LOCALAPPDATA%\VIctoryBogdy`，不受影响；保留旧目录的 DLSS/着色器缓存后，已有的 `VIctory-Bogdy-Launcher.exe` 会被移除。
- 其余同 v2.28.6：从上游 `engine-catalog` 读取最新引擎（当前 V2.5.0），下载 4 个分卷、逐卷与合并包 SHA-256 校验后解压；用引擎自带 `scripts\PLAY_AMD.ps1` 直接启动（需要时自动下载便携 PowerShell 7.7.1），不再需要上游启动器。
- 验证：真实替换已有的引擎目录后，`dlss` / `streamline` 共 12 个文件与缓存均保留，版本显示为 `v2.5.0`，旧的上游启动器已移除；启动计划与界面测试通过。