**公开测试版 · VODKA 启动器 P0 同步（v2.28.18）**

本版按《VODKA 功能同步更新计划》先交付两项 P0：启动器 DLL 搜索隔离，以及 Auto + Ultrawide 原生分辨率修复。未夹带 v0.8.0 的显存估算、HUD、设置覆盖层等候选功能。

### P0-A：启动器进程不再加载运行时目录里的代理 DLL

- 发布用 `GTA6中文启动器.exe` 的静态导入通过 `/DEPENDENTLOADFLAG:0x800` 限制到 Windows System32；程序进入 `main` 后立即调用进程级的 `SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32)`，之后的按名加载也只能在 System32 搜索。
- 限制只作用于启动器进程，不会通过环境变量或全局设置传播给游戏/运行时子进程；原有的 MOD 代理 DLL 加载方式保持不变。
- 没有对启动器内置的 C# 桥接工具套用同样的系统目录限制：它运行在启动器自己的缓存目录，并按绝对路径加载自己的 SDL3 / steam_api64；先盘点后保持原样，避免破坏合法原生依赖。
- 未修改 Release 查询、下载、SHA256 校验、镜像 fallback 或运行时更新流程。

### P0-B：Resolution = Auto 时按真实显示模式解析

- 启动器通过 `EnumDisplaySettingsW(ENUM_CURRENT_SETTINGS)` 读取当前显示模式，并把它提供给设置页的预览、Native 资格判断和渲染尺寸预览。
- 关闭 Ultrawide 时，Auto 在控制台显存档位内按与显示比例/像素数选择合适分辨率；只有与主机默认档位不同时才向 VODKA 传 `LARP_RESOLUTION`。
- 开启 Ultrawide 且显示尺寸在 640–7680 × 360–4320 范围内时，Auto 直接使用显示器自身尺寸（如 3840×1600、5120×2160、5120×1440 等，即使它不在手动分辨率列表里）；该场景不设置 `LARP_RESOLUTION`，让游戏按原始逻辑应用原生超宽输出和 `uw-options.ini`。
- 用户手动选择的分辨率始终优先，不会被 Auto/Ultrawide 覆盖；缺失或超出范围/不被接受的显示模式回退到既有的控制台默认解析。标准 16:9、4K、3440×1440 和手动值沿用现有规则。
- 该项目目前没有显存估算模块，因此本次只统一启动器预览与实际启动环境中的分辨率解析，不新增显存估算。

### 验证

- Rust 单元测试：143 通过，3 个需要外部资源的测试保持 ignored。包含启动器 PE 的 `DependentLoadFlags` 校验、在代理 DLL 同级目录启动并确认不加载它们的测试，以及 Auto/Ultrawide 分辨率与启动环境测试。
- 前端 Node 测试：新增 Auto/Ultrawide 映射、边界回退、手动优先级、Native 判断和渲染预览一致性用例，全部通过。
- helper、TypeScript 类型检查、Vite 构建、Tauri release 构建通过；既有启动器界面回归测试通过。
- 真实超宽显示器/多显示器硬件的实际画面仍需在对应显示器上复核；本版没有把模拟分辨率表的结果宣称为实机显示测试。

### 文件 / 校验

- `GTA6-Launcher-v2.28.18.exe` — SHA-256 见 `SHA256SUMS.txt`。
