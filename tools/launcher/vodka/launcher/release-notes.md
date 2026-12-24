**GTA6 中文启动器 v2.32.0 · 新增 Leonida Map Tracker、NativeQuit、x3GPS 三个模组支持**

### 新增模组

在「修改器与车库」新增三个模组卡片，均只对支持的线路显示：

| 模组 | 作用 | 支持线路 / 安装位置 |
|---|---|---|
| **Leonida Map Tracker** | 把收藏品和探索进度标到游戏大地图/小地图并自动勾选 | 六条 VISE/ViceHook 线路；装到 VISE `plugins\`（缺 VISE 自动先装；推荐 VISE 以获得彩色自定义图标） |
| **NativeQuit** | 暂停菜单增加 Quit Game 和原版风格确认窗口（可选保存后退出） | 六条 VISE 线路，需 VISE；缺 VISE 时自动先装；`plugins\NativeQuit.asi` 和 `NativeQuit.ini` |
| **x3GPS** | 更聪明的 GPS 路线、小地图缩放、道路箭头 | 六条支持线路；独立 `x3GPS.dll`，不需要脚本扩展；VODKA/RDNA/MoreBetter/Victory 放线路 `mods\`，Larp/larp-amd 按上游说明放 `%LOCALAPPDATA%\larp\mods`。按 Home 打开菜单 |

支持线路：Larp、larp-amd、More Better、VODKA、VODKA RDNA、VIctory（Delusion 低配线路不显示）。

- 三个模组都支持安装/更新，并带有与其它新增修改器一致的 **停用 / 启用** 开关、`.disabled` 无损停放、`已启用 vX / 已停用 vX` 状态显示。
- 更新时保留已有用户配置：NativeQuit.ini、x3gps.ini、LeonidaNativeMap.ini 不被升级覆盖。
- 安装均从各自官方 GitHub Release：dimouch-design/Leonida-Map-Tracker v1.39、0xAuro/NativeQuit v0.4.4、Alexr03/x3GPS v0.3.2。下载通过现有 GitHub 路由/代理。
- 依赖保护：Modmee、NativeQuit、Leonida Map Tracker 使用 VISE 时，不能直接停用 VISE（会提示先停用这些插件）。
- 本机已安装的 Kerosene 与原有 Menyoo/WorldSmith 不变；此版本不会自动安装这三个新模组。
