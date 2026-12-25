# Vodka Continued 独立中文运行时

启动器不修改官方 `vodka-continued.exe`。在官方文件的 SHA-256、大小与构建提交均匹配后，启动器下载 `vodka-continued-zh-1.0.2` 发布页里的中文运行时，放到自己的缓存，并在游戏目录生成单独的 `vodka-continued-zh.exe`。中文显示由 `LARP_ZH_OVERLAY` 指定的 UTF-8 词库完成；官方文件保持原样。

- 配套：Vodka Continued `v1.0.2`（tag `vodka-continued-1.0.2`，commit `b585238aa3ea`）
- 官方 `vodka-continued.exe`：40,568,320 字节，SHA-256 `275ab512ab7f507ea26ed8a25ec9fa61727b102b6615cd6d3289751a6b6f2453`
- 中文 `vodka-continued-zh.exe`：40,242,176 字节，SHA-256 `4f4aac0649e8908873f73f694ccebc1471cdc87522cddef4b3c6af8188a21ca7`
- 构建标记：`b585238aa3ea-20261226003000`
- 发布资产：https://github.com/nodesire7/gta6-launcher/releases/tag/vodka-continued-zh-1.0.2

## 与 VODKA 的差别

Vodka Continued 1.0.2 重写了 `larp-overlay/src/text.rs`（Outfit 可变字体、GPOS/TTF 测量、字形缓存）。0.9.x 的补丁不能直接套用，因此 `vodka-continued-zh-1.0.2.patch` 中对文字绘制部分按 1.0.2 重做，仍然在翻译后统一走测量、换行、截断与绘制，并在 `LARP_ZH_OVERLAY` 存在时加载 Windows 自带的 CJK 字体回退；附有 `larp-overlay` 56 个库测试及覆盖表集成测试。

`zh-CN.tsv` 在原 VODKA 词库 2,856 条的基础上合入 108 条 Vodka Continued 1.0.2 官方简体中文更新（含 `vodka-continued.exe` 改名后的提示、新界面文字和新增崩溃说明），共 2,964 条。未命中的更新字符串回退英文。

## 启动器行为

- 在「线路」页选择 Vodka Continued 后，状态行会显示「游戏内中文」并自动校验；首次启动会在后台按官方摘要下载并校验中文运行时。
- 损坏或缺失时可点击「恢复游戏内中文」重新下载；中文引擎与官方 1.0.2 的摘要、大小、提交前缀不匹配时不会使用。
- 下载源是启动器仓库的 `vodka-continued-zh-1.0.2` 预发布资源，不占 Latest；包括中文 exe、完整对应源码 zip、补丁、词库与 SHA256SUMS。
