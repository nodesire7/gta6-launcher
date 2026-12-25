# VODKA 独立中文覆盖表

GTA6 中文启动器保留上游 `vodka.exe`。同目录的 `vodka-zh.exe` 由对应上游版本的源码构建，给文字测量和绘制增加中文覆盖、Windows 字体回退。启动器通过 `LARP_ZH_OVERLAY` 指定独立的 UTF-8 词库。其他线路按各自的流程启动。

## 玩家使用

更新到启动器 v2.29.2 后，通过中文启动器进入 VODKA 主线，或在「线路」点击「恢复游戏内中文」。0.9.0 和 0.9.1 自带对应中文程序；v0.9.2 中文程序由 `vodka-zh-0.9.2` 发布页按官方 exe 摘要匹配下载。已运行的游戏需下次启动才会加载。直接使用上游启动器仍运行官方程序。

启动器在临时目录校验新版官方文件和配套中文程序，成功后再一并安装。回退旧版也会重新匹配。配套包尚未就绪时，可以保留已安装的版本，或选择安装英文原版。使用其他工具覆盖游戏目录后，下次正常启动时会重新检查。中文程序和官方文件必须匹配，不会用旧引擎启动新版。v0.9.2 配套中文程序由 `vodka-zh-0.9.2` 发布页按官方 exe 摘要匹配下载。

## 词库

[zh-CN.tsv](zh-CN.tsv) 随启动器维护，包含 2586 条固定译文和 270 条模板（v0.9.2 更新：新增 2213 条，词条总表 2856 条，已同步上游 v0.9.2 的 `zh-CN.ts`）。v2.33.0 又合入 Vodka Continued 1.0.2 官方简体中文更新 108 条，并为该分支发布独立中文运行时 `vodka-continued-zh-1.0.2`（详见 [vodka-continued-zh 说明](../vodka-continued-zh/README.md)）；词库现为 2964 条。按原文精确匹配，找不到时再查模板。新增或改写的原文找不到译文时保留英文。

玩家可在 `%LOCALAPPDATA%\GBTGame\Launcher\vodka-zh\zh-CN.user.tsv` 增加自己的翻译。文件使用 UTF-8 编码，各列之间是一个制表符。自定义的同名原文优先，更新、修复和回退均保留此文件。启动器将合并结果写入同目录的 `zh-CN.tsv`，此文件会自动重建。

```text
Graphics	图形设置
Raw reflections	原始反射
{} settings need a game restart to apply	{0} 项设置需要重启游戏才能生效	p
```

模板第三列为 `p`。原文中的 `{}` 按顺序对应译文中的 `{0}`、`{1}` 等。变量中的设置名和单位也会查询词库。

## 后续正式版

[独立构建任务](../../../.github/workflows/vodka-zh.yml) 每半小时查询 [VODKA 主站](https://git.vodka.build/skuza/vodka/releases)，不可用时改用 [GTA HUB](https://git.gtahub.st/skuza/vodka/releases)。也可以在 Actions 手动指定稳定版标签。已存在的配套包会跳过。

1. 只读的 Windows 构建任务验证版本、ZIP 摘要、源码提交及官方两份 EXE 的构建编号。随后应用 [文字覆盖补丁](vodka-zh-0.9.0.patch)，运行词典和绘制测试，编译同版引擎。
2. 单独的发布任务只上传中文程序和对应源码包。发布标签为 `vodka-zh-版本号`，标为预发布，不会占用启动器的 Latest。
3. 启动器根据本机官方 EXE 的 SHA-256 从本仓库查找 `vodka-zh-版本号-官方摘要.exe`，核验 GitHub 附件元数据、文件长度、SHA-256 和源码提交前缀。校验后的配套包按版本缓存，可离线复用。
4. 如上游更改了文字绘制接口，补丁无法应用或测试失败时不会自动发包。维护者需更新补丁并重新运行构建。

## 本地构建与测试

使用 Windows x64、PowerShell 7.4 或以上、Git、Rustup、Visual Studio C++ 工具和带 DXC 的 Windows SDK。在独立的构建环境中从仓库根目录执行。工作和输出目录需为空。

```powershell
rustup toolchain install 1.99.1-x86_64-pc-windows-msvc --profile minimal
pwsh -File tools/launcher/vodka-zh/build-overlay.ps1 -Tag v0.9.1 -WorkDir ../work-091 -OutDir ../pack-091
```

打包时使用 `-VodkaZhRuntime090` 和 `-VodkaZhRuntime091` 指定对应的中文 EXE，构建脚本自动压缩资源。内置版本配对的文件大小和摘要见 [VodkaZh.cs](../VodkaZh.cs)。重新编译产生的中文文件如果不同，应先核实构建来源再更新配对值和测试，保持官方校验值不变。省略内置包时可使用已验证的本地缓存或本仓库已发布的配套包。

- [vodka_zh_runtime.py](../vodka/launcher/tests/vodka_zh_runtime.py) 验证独立词库、用户词条、篡改修复和线路隔离。
- [vodka-release-cycle.ps1](../vodka/launcher/tests/vodka-release-cycle.ps1) 使用官方压缩包验证 0.9.0 → 0.9.1 → 0.9.0。
- [vodka-zh-release.ps1](../vodka/launcher/tests/vodka-zh-release.ps1) 验证 GitHub 中文包匹配。使用未内嵌中文包的工具配合 `-Live -OfficialZip <0.9.1 的 ZIP 路径>` 可测试在线下载及离线恢复。
