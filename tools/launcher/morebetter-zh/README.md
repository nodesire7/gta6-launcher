# More Better 独立中文覆盖表

`zh-CN.tsv` 由启动器内置，并在启动时写入启动器自己的缓存目录。`larp-zh.exe` 通过环境变量 `LARP_ZH_OVERLAY` 读取它；官方 More Better 的文件不读取、也不被改写这份覆盖表。

格式：

- 普通行：`英文原文<TAB>中文译文`（精确匹配）。
- 模板行：`英文模板<TAB>中文模板<TAB>p`。模板里的 `{}` 是通配符，中文里的 `{0}`、`{1}` 是对应捕获值；捕获到的设置名称/单位会再查一次覆盖表，例如 `Auto-Fix: HDR Output turned On` 会变成「自动修复：HDR 输出 改为 开启」。
- 译文缺失时直接显示英文原文；旧条目不会因上游新增字符串而失效。

覆盖表复用 v0.6.3 Dusk 设置及 v0.7.0 Quick Panel / Full Menu 的 317 条译文，并合入 v0.8.1 官方 `locales/en.json`/`zh-CN.json` 的 428 条新界面译文（共 745 条）。运行时本体按 More Better 引擎版本配套；当前配套 `v0.8.1` 的引擎提交 `ec5b73abe2899ad708eef8b95baaf36c93896a8f`，对应本地化资源包 release `morebetter-zh-0.8.1`。

改动覆盖表后重新构建 helper，内置资源会随启动器 exe 更新；外部译文文件由启动器在缓存目录中更新，不修改官方 More Better 目录里的任何原有文件。
