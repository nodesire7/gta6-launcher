**公开测试版 · GitHub 更新接入 FastGithub 优选 IP 加速（v2.28.23）**

为引用 GitHub release 的线路更新加入 **FastGithub 风格的开源加速功能**：不再只依赖公共代理前缀，而是在本进程内给 GitHub 官方直连选择更快的 IP。

### 做了什么

- 参考 FastGithub（https://github.com/creazyboyone/FastGithub ，MIT）的多 DNS 纯净解析 + IP TCP 时延测速 + 最短时延 IP 缓存思路：
  - 并行向 FastGithub 的 fallback DNS（8.8.8.8 / 119.29.29.29 / 114.114.114.114，TCP）及系统 DNS 查询 `github.com`、`*.github.com`、`*.githubusercontent.com`（包含 release 跳转到的资产 CDN 域名）；
  - 对各候选 IP 做 443 TCP 建连测速，保留时延最短的前 3 个，域名结果缓存 5 分钟；首次测速会并行进行，某个 DNS 或 IP 超时不影响其它候选；
  - 通过仅监听 `127.0.0.1` 的按需 CONNECT 代理，让本启动器自己的 HTTPS 请求接到优选 IP；TLS 端到端直通、SNI/证书仍是原 GitHub 域名，**不修改系统 DNS / 系统代理 / 不安装 CA 证书**；
  - 如果走优选 IP 失败，代理内部会退回普通域名连接；若检测到用户已配置系统代理，则不覆盖它。
- 直接 GitHub 下载源显示为 **“GitHub 官方直连（FastGithub 优选 IP）”**。更新时仍会与现有 gh-proxy 等公共源并发测速，按结果选最快的可用源。
- 接入范围：`Updater.GetBytes`、`Updater.Download`、`Updater.HeadStatus`、VODKA 运行时的 Range 下载和启动器 self-update 的 GitHub HEAD 请求；也就是 GitHub 上的 `amd` / `lowvram` / `morebetter` / `vodka` / `vodka-rdna` 等线路更新（含 release 元数据、资产下载和 VODKA runtime 更新）都会受益。自托管线路（nvidia LarpCity / victory）不经过这些 URL，不受影响。
- 首次路由测速前预热 `github.com` 的候选，避免 FastGithub 首轮 DNS + 建连解析超过 4 秒测速窗口，导致官方直连被误判不可用。

### 验证

- 新增 `tests/fastgithub_routes.py`（真实网络）：加载构建后的 helper，运行 `Updater.Routes()`，确认直连 GitHub 路由可用且带 FastGithub 标记（本机实测它成为测速胜出的源）。
- 实测通过 `Updater.DownloadVerified` 下载 RDNA v1.4.2 资产 `vodka-rdna-win64.zip`（21,692,799 字节），走加速直连，SHA-256 校验通过；下载 + 路由测速合计约 6.3 秒。
- 原始未加速测试中 GitHub 官方直连在 4 秒测速窗口内超时；加入解析预热/优选后直连成功进入竞争，实际 21MB 下载通过校验。
- 版本 2.28.23 的 helper / Tauri release 构建、既有 Rust / Node / LAUNCHER 回归均重新执行。
- 本功能只加速启动器自身的 GitHub 下载，不影响游戏内网络，也不修改系统设置。
