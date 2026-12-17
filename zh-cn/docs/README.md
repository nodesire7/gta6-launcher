# 中文文档索引

这里是对上游 `docs/` 全部文档的简体中文译本。英文字段（命令、路径、环境变量、注册表值、退出码、issue 编号）**一律保持原样**，方便你对照上游原文。

| 中文文档 | 对应上游原文 | 一句话说明 |
|---|---|---|
| [setup-and-quickstart.md](setup-and-quickstart.md) | [`docs/setup-and-quickstart.md`](https://github.com/gamingwithhomie/larp/blob/main/docs/setup-and-quickstart.md) | 文件夹结构、首次启动、显存对应表、存档迁移、AmericasLauncher |
| [releases.md](releases.md) | [`docs/releases.md`](https://github.com/gamingwithhomie/larp/blob/main/docs/releases.md) | Stable / AMD / Linux 通道怎么选，FULL 与 UPDATE 的区别，缓存标签与 SHA-256 校验 |
| [troubleshooting-and-crashes.md](troubleshooting-and-crashes.md) | [`docs/troubleshooting-and-crashes.md`](https://github.com/gamingwithhomie/larp/blob/main/docs/troubleshooting-and-crashes.md) | 逐个退出码对症下药，含寄存器/偏移表 |
| [controls-and-input.md](controls-and-input.md) | [`docs/controls-and-input.md`](https://github.com/gamingwithhomie/larp/blob/main/docs/controls-and-input.md) | 键鼠、手柄、DualSense、`controls.ini`、`mods\` 加载 |
| [faq.md](faq.md) | [`docs/faq.md`](https://github.com/gamingwithhomie/larp/blob/main/docs/faq.md) | 为什么内存/FPS 更好、光追与分辨率默认值、8 GB 闪退等 |
| [environment-variables.md](environment-variables.md) | [`docs/environment-variables.md`](https://github.com/gamingwithhomie/larp/blob/main/docs/environment-variables.md) | 全部 `larp.exe` 子命令与 `LARP_*` 开关 |
| [controls.example.ini](controls.example.ini) | [`docs/controls.example.ini`](https://github.com/gamingwithhomie/larp/blob/main/docs/controls.example.ini) | 自定义键位模板（注释已中文，键名与取值原样） |

## 怎么用这些文档

- **第一次装**：先看 [安装与快速上手](setup-and-quickstart.md)。
- **启动失败 / 闪退**：直接看 [故障排查与退出码](troubleshooting-and-crashes.md)，按退出码查。
- **想调画质/帧生成**：游戏内 `F10`（已经是中文），对应说明见 [常见问题](faq.md)。
- **想改键位、用手柄**：看 [操作与手柄](controls-and-input.md)，模板是 [controls.example.ini](controls.example.ini)。
- **写了脚本/要做自动化**：看 [环境变量](environment-variables.md)。

## 译本维护约定

- 每篇文档第一行都标了对应的上游文件，例如
  `> **中文译本** — 对应上游 \`docs/faq.md\`。上游更新后请同步本文件。`
- 上游改了英文原文后，用 `git log --oneline -- docs/<文件>` 看差异，再只改对应段落；**不要**重排整篇，否则下一次对比会很痛苦。
- 译文里的内部链接都指向同目录的中文兄弟文件（`./faq.md` 等），不走 `#锚点`——锚点一旦翻译就变了，保持简单。
- 提交前跑 `../tools/normalize-encodings.ps1`，确保 UTF-8 无 BOM + LF。
