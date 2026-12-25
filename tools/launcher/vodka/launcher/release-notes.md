**GTA6 中文启动器 v2.32.3 · More Better 0.8.1 独立中文运行时（修复更新后变英文）**

### 问题与修复

More Better 更新到 v0.8.1 后变英文，是因为之前的 More Better 独立中文运行时只匹配 v0.7.0-experimental。v0.8.1 换了引擎提交（ec5b73a）和启动器，旧中文运行时校验不通过，启动器按设计回退到了官方英文 `bin\larp.exe`。

- 从 More Better v0.8.1 官方源码（tag eb5ba05，engine_commit ec5b73abe2899ad708eef8b95baaf36c93896a8f）重新应用「启动器独占外部覆盖表」补丁，编译新的独立中文引擎。
- 发布 `morebetter-zh-0.8.1` 资源包：中文运行时 `larp-more-better-v0.8.1-zh.exe`（44,297,728 字节，SHA-256 3a3a8fb9…）、源码包、补丁、更新后的译文表。
- 启动器新版本号对应 `MoreBetterZh.EngineVersion = 0.8.1`、`EngineCommit = ec5b73a…`、`RuntimeSha = 3a3a8fb9…`。校验官方 BUILD 版本/提交后，下次从启动器开始游戏时会自动下载并换上 `bin\larp-zh.exe`，官方 `bin\larp.exe` 不改。中文通过 `LARP_ZH_OVERLAY` 覆盖表生效。
- 翻译表从旧 317 条加到 **745 条**：保留 v0.7 人工译文，合入 More Better 0.8.1 官方 `locales/en.json` / `zh-CN.json` 的 428 条新界面译文。未命中的新文字仍回退英文。

### 以后更新不再把中文弄丢

- 以前手动「检查更新」遇到尚未适配汉化的 More Better 新版，仍可选择「安装原版」；现在改为只提示「新版本尚未适配中文运行时」，自动保留当前中文版本并跳过该版本，不提供英文原版覆盖更新。
- 自动更新本来就不会越过未适配的版本；现在手动更新也遵循同一规则。等新引擎配套中文运行时报发布后，启动器才会继续提供该更新。
- 旧的 v0.7 中文运行时不冒充 v0.8.1；独立运行时不修改官方文件，仍由启动器专用缓存和 `LARP_ZH_OVERLAY` 加载。

### 其他

v2.32.2 的 x3GPS 启动器独占汉化、v2.32.1 的模组页位置与 v2.31.x 的修改器开关等均保持不变。
