# 中文启动器 v2.35.1 重构审查

本次对照 main 上的 v2.34.1（fd41e6d）、首次导入的官方界面（1228304）与 [GUI 重构要求](GUI-REWORK-NOTES.md)（f6c6a37）。以下记录审查时的问题和本分支的处理结果。

## Standards

1. 上游署名缺失。原有 NOTICE 只记录到 VODKA 0.9.0。已在 [NOTICE](NOTICE.md) 标明 Continued 来源、提交、许可与改动，保留上游说明和授权文件。
2. 导入范围较大。首次导入包含完整工程，界面构建会引用同级 crates 里的着色器清单，测试也使用设置定义。保留原导入历史，本次只同步 1.1.1 的启动器、关联设置和测试依赖。未启用远端崩溃报告服务。
3. 配置入口分散。官方路径探测可能读到其他安装的配置。现按安装目录隔离，首次从同一安装迁移偏好，按存档目录和线路分别维护设置。长路径回归覆盖超过 300 个字符的目录。

## Spec

1. 计划第 1、2 项要求 “Add a Rust ... module” 和 “tracks ... event”。导入后构建脚本仍指向旧界面。现由 build.ps1 构建 continued-official/launcher，嵌入经校验的工具，传递 tracks 并发出 tracks://changed。
2. 第 3 至 5 项要求 “Route ... non-Continued tracks through bridge” 和 “Reattach Chinese runtime”。现已接入非 Continued 的启动、检查和设置，Continued 使用官方流程。扩展页只为兼容线路启用工具。已分离中文启动器、上游原版和配套中文程序的更新目标。更新前按当前存档目录备份，重启失败时恢复原文件，未配套的版本不会误用旧中文程序。
3. 第 6 项要求 “Validate all official tabs visually via WebView2 screenshots”。原导入只有基线编译和测试记录。现在使用实际发行 EXE，在独立 Windows 桌面和临时配置中验证界面、二维码、窗口图标、网络设置及线路切换。

## 验收

- 官方 1.1.1 启动器源码来自 aeb1a96139ed58d815f60d8804dcb4c8eedb2fd5。打包版本、界面基线和实际安装的引擎版本分开跟踪。
- TypeScript 检查、Vite 构建、557 项前端测试通过。Rust 默认运行 746 项通过，另有 15 项标记为忽略，其中 FastGithub 联网用例已单独运行通过。
- [WebView2 回归](continued-official/launcher/tests/gbt_desktop.py)覆盖七个主页面及运行库、性能测试、日志，使用临时文件验证 VODKA、RDNA、More Better、VIctory、AMD、Larp、Continued 之间切换。Delusion 2 为独立安装入口。
- [代理回归](launcher/tests/network_proxy.py)覆盖系统、自动、FastGithub、直连、HTTP、SOCKS4/4A、SOCKS5/5H、socks 别名、凭据保护和无效配置。带认证的 HTTP 与 SOCKS5H 已在两个网络后端分别测试。重定向时按新域名解析 Windows 代理与 FastGithub 规则。自定义代理覆盖整个请求，保存只影响新请求。
- [启动回归](continued-official/launcher/tests/gbt_launch_desktop.py)在隔离桌面挂起中文包请求后点击启动。测试替身收到启动参数，界面和原生调用仍可用。游戏内中文修复使用独立进度，在锁定修复任务和破坏缓存后仍可从内置程序恢复 1.1.1 中文。
- [FastGithub 回归](launcher/tests/fastgithub_routes.py)验证官方域名、443 端口、回环认证与释放。在线验证了检查和附件传输中断清理，完整更新文件的版本与 SHA-256 检查使用本地代理和已发布的 2.34.1 原件。
- 新的 Continued 工作流随分支提交，定时任务只在默认分支运行。发布采用独立预发布资源。旧版 Steam 大厅及 GBT 联机界面尚未移植，Menyoo 联机组件仍在扩展中。
- 本次只测试启动器和离线启动计划。未进入游戏，未测 AMD 实机、联机或性能。未改变游戏缓存格式和图形默认值，未删除玩家的着色器缓存。

审查共记录 Standards 3 项，首要问题是上游署名缺失。Spec 3 项，首要问题是构建仍指向旧界面。
