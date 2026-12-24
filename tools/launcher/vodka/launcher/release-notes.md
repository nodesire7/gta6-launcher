**GTA6 中文启动器 v2.32.2 · x3GPS 独立中文菜单（仅通过启动器启动时生效）**

### x3GPS 独立汉化

- 用 x3GPS v0.3.2 上游 MIT 源码编译了一个独立汉化版，翻译菜单的全部文本：预设、12 项设置名、开关、公路模式、箭头颜色和底部按键提示；中文模式使用 Microsoft YaHei UI 字体。
- 汉化版放在启动器自己的目录：`%LOCALAPPDATA%\GBTGame\Launcher\x3gps-zh\0.3.2\x3GPS.dll`，**不修改 game\mods\x3GPS.dll**。
- 只有通过本启动器开始游戏时，才把该目录作为最高优先级的 `LARP_MODS_DIR` 传入（VODKA 的加载器会先加载同名 DLL，原版 `x3GPS.dll` 被遮住），并设置 `GBT_X3GPS_ZH=1`。直接运行游戏或使用上游 VODKA 启动器时没有这些变量，显示原版英文。
- 启动器只接受上游 v0.3.2（并用原版 x3GPS.dll 的 SHA-256 确认）才启用汉化；上游未来出新版则不会用旧汉化冒充新版，也不会覆盖独立保存的汉化文件。更新 x3GPS 原版文件与汉化文件相互独立。
- 还需要保持通过启动器启动：如果用户配置了自定义额外模组目录（Mods → Extra mods folder），为避免覆盖该目录的 `LARP_MODS_DIR`，不会启用汉化阴影目录；默认配置下正常生效。
- 本版本中文源码修改见 `tools/launcher/x3gps-zh/x3gps-zh-0.3.2.patch`；生成的 DLL SHA-256 `ee218afb6ecfc5828f3f63ec6557765e55a9ed6aad9c8ca99e4db6600023b053`，已作为 GbtTools 资源内置。

其余功能保持 v2.32.1：三个功能模组在「模组」页，六条线路支持并按线路隐藏不支持项；已有修改器、Kerosene 安装和备份均不变。
