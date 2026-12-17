**公开测试版 · More Better 游戏内 F10 菜单中文化（v2.28.13）**

- 原因：More Better 引擎的 F10 内置菜单语言由它自己的 `language` 设置决定；该设置原为 `default`/auto，引擎会跟随 **Windows 显示语言**（你机器上是英文），所以启动器界面是中文、游戏内菜单仍是英文。
- 修复：当 `language` 还是 auto/default 时，启动器现在会按**启动器界面语言**写入引擎的 `language`（中文启动器 → `zh-CN`）。对 More Better 与官方 Larp（larpcity）的 `language` 设置都生效；手动在设置里选了别的语言时不再覆盖。
- 该值会写入 More Better 的每线路设置并同步到 `settings.ini`；之后 **重启游戏**，F10 菜单/性能面板/顾问即为中文（More Better 自带 `bin/lang/zh-CN.json`，527 条菜单翻译）。
- 更新后先在启动器里选一次 Larp-MoreBetter（让启动器写入语言设置），再点开始游戏即可；也可以手动在「设置 → 语言」里选「简体中文」。
- 验证：界面测试切到 More Better 后，语言选项自动变为「简体中文」；原有线路设置/按键/胜利引擎测试通过。