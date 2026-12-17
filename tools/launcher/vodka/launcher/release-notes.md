**公开测试版 · 修复「所有下载源都不可达」（v2.28.1）**

### 原因

下载源测速用的是 `https://github.com/larpcity/larp/releases.atom`，该 GitHub 地址已经不存在（404），所以所有源都被判定失败，More Better 等 GitHub 线路在安装/更新时就报「所有下载源都不可达」。

### 修复

- 测速改用长期存在的固定地址（`github.com/cli/cli/releases.atom`），并校验返回的确实是 atom（过滤代理错误页）。
- 下载源列表加入 **gh-proxy.org**（本次实测可用），顺序改为：GitHub 官方直连、gh-proxy.com、gh-proxy.org、ghproxy.net、ghfast.top、github.moeyy.xyz、hub.gitmirror.com，另外仍可使用「更新代理」里的自定义代理。
- 实测（本机网络）：GitHub 直连、gh-proxy.com、gh-proxy.org 可访问；ghproxy.net、ghfast.top、github.moeyy.xyz、hub.gitmirror.com 本次不可用/被拒。修好后 More Better 的更新检查已能读到 v0.6.3。

### 关于 CDN

- GitHub Release 资产本身走 GitHub 的 CDN（`release-assets.githubusercontent.com`），没有可替代的公共 CDN（jsDelivr 等不提供 release 资产）；在国内加速只能靠上面的公开代理或自己的反向代理。
- 本仓库的启动器更新同样经由这些线路；Larp 官方线路已直接走 `git.larpcity.xyz`，不依赖 GitHub 代理。

验证：用 2.28.1 的 GbtTools 对 More Better 做真实 offer 测试，返回 `v0.6.3`；启动器自检已切到 v2.28.1。