**公开测试版 · Larp 官方线路改用 git.larpcity.xyz，并按线路对齐设置表（v2.28.0）**

### Larp（官方 NVIDIA）更新源改为 Forgejo

- 官方 Larp 线路的上游更新地址改为 **https://git.larpcity.xyz/larpcity/larp**（GitHub 地址已被 DMCA 屏蔽）。
- 启动器新增 Forgejo 发行版读取：直接读取该站的 releases API 与资产列表，下载不再经过 GitHub 代理；Windows 包优先按 FULL / UPDATE 选择（已安装时优先 UPDATE）。
- 修了版本匹配：`BUILD.txt` 里 `v1.3.1-rc.1` 不会再被误判成已安装 `v1.3.1`。
- 随线路一起的 DLSS FG / DittoSR 组件下载也改用新地址。

### 官方 Larp 设置页对齐其自带设置表

- 使用 larpcity/larp 的设置表（`settings.rs`）：`weather_fix`、`hdr`/`hdr_paper_white`/`hdr_peak_nits`、`antilag2`、`draw_scale`、四项 FOV、`exposure` 等按其定义显示；不再套用 VODKA 专用控件。设置按该表校验并单独保存。
- More Better 的 `bin\dlss`、`bin\dittosr`、`bin\fsr`、`bin\streamline` 存在时，启动时把对应路径传给引擎。

### 尚待处理

- **AMD 线（iceboerg00/larp-amd）已返回 HTTP 451，DelusionFix 线（DelusionalWizard/DelusionFix）已 404**：这两条线路的在线更新目前不可用，设置界面仍是 VODKA 设置表。需要新的上游地址（或把 AMD 线改成 larpcity 的 AMD 构建），请告知。
- More Better 的 `options.ini`/`env.ini` 完整启动项映射、按键编辑、运行库配合没有实机验证；没有做真实下载安装与进游戏测试。
- 上游最新发布若标为 `[Test]` / RC，仍按“最新发布”提示（与之前行为一致）。

验证：TypeScript 检查通过；Rust 测试 136 项通过；界面测试覆盖 VODKA / More Better / Larp 三套设置表切换与各自 `frame_rate` 独立保存；Forgejo 发行版读取与标签匹配用真实站点验证（能读到 v1.4-rc.2；`BUILD.txt` 精确匹配后不再提示）。