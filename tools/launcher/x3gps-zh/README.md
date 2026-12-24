# x3GPS 独立汉化（启动器专用）

对应上游：https://github.com/Alexr03/x3GPS ，版本 v0.3.2，提交 f68662c（MIT，见 LICENSE.txt）。

## 工作方式

- `x3GPS-zh-0.3.2.dll` 是用上游 0.3.2 源码加上 `x3gps-zh-0.3.2.patch` 编译的独立汉化版。
- 只有环境变量 `GBT_X3GPS_ZH=1` 时菜单才显示中文；没有该变量时菜单保持上游英文。因此把此文件当普通 x3GPS 使用不会变成中文。
- 启动器把汉化 DLL 放在 `%LOCALAPPDATA%\GBTGame\Launcher\x3gps-zh\0.3.2\x3GPS.dll`，仅在通过启动器开始游戏时把它的文件夹作为 `LARP_MODS_DIR` 传入。VODKA 的 mods 加载顺序中 `LARP_MODS_DIR` 在先、同名 DLL 去重，所以游戏加载到的是这个汉化版，而 `mods\x3GPS.dll` 的原文件保持不变。
- 不通过启动器（VODKA 上游启动器、直接运行等）没有 `GBT_X3GPS_ZH` 和这个 `LARP_MODS_DIR`，加载到的仍是上游原版英文 `x3GPS.dll`。
- 启动器更新 x3GPS 时只替换原版 DLL。汉化文件独立存放在 LocalAppData，不在原版压缩包里，因此上游更新不会覆盖它。
- 汉化版目前只匹配上游 v0.3.2 的菜单结构；启动器安装/更新时只在这个版本启用，未知新版本会拒绝覆盖并保留现有版本（避免旧汉化套到新上游上）。

## 汉化范围

x3GPS 的菜单：预设名称、12 行设置名称和值、开关、公路模式、箭头颜色、底部操作提示。字体在中文模式使用 Microsoft YaHei UI。英文/中文两个版本都在同一个 DLL 里，按环境变量切换。

日志和 x3Console 的命令输出保持英文（上游调试文本，不是菜单）。

## 重新编译（Windows x64）

从 `F:\Code\_work\trainer-research\x3GPS` 的 0.3.2 源码（提交 f68662c）开始，应用 `x3gps-zh-0.3.2.patch`，使用 Visual Studio 2022/CMake：

```powershell
cmake -S <patched-source> -B <build> -A x64
cmake --build <build> --config Release
ctest --test-dir <build> -C Release --output-on-failure
```

产物为 `build\Release\x3GPS.dll`，体积 444416，SHA-256：
`ee218afb6ecfc5828f3f63ec6557765e55a9ed6aad9c8ca99e4db6600023b053`

原版 v0.3.2 的 `x3GPS.dll`（305664 字节）SHA-256：
`075e4fdcfb0af129bb8b6f912ba8070999fe050463b98128a1d4fb615df71502`

启动器以这个原版哈希确认当前安装确实是 0.3.2 后才启用汉化，防止误把旧汉化套到新版本。
