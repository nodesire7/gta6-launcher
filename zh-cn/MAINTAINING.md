# 汉化维护说明

这份文档是给**维护者**（也就是你自己）看的：汉化怎么放、上游更新怎么合、发布怎么打。普通用户看 [README.md](README.md) 就够了。

## 一、核心设计：只加文件，不改上游

所有汉化内容都在 `zh-cn/` 目录下**新增**，上游的文件一个都没动：

| 上游路径 | 本汉化是否改动 | 说明 |
|---|---|---|
| `README.md`、`docs/**` | ❌ 不动 | 中文译本放 `zh-cn/docs/`，不覆盖原文件 |
| `locales/*.json` | ❌ 不动 | 上游简体中文 420/420 已全译，没必要改（改了反而和上游冲突） |
| `crates/**`、`apps/**`、`shaders/**` | ❌ 不动 | 不碰代码，就不会影响编译与行为 |
| `Cargo.toml`、`Cargo.lock`、`.github/ci.yml` | ❌ 不动 | — |
| `zh-cn/**` | ✅ 新增 | 汉化的全部内容 |
| `.github/workflows/zh-cn-sync.yml` | ✅ 新增 | 独立工作流，不改上游 CI |

**结果：`git merge upstream/main` 永远是零冲突的自动合并。** 这是"不影响上游更新"的技术保证——不是承诺，是结构决定的。

唯一需要注意的例外：如果哪天上游也建了 `zh-cn/` 目录（几乎不可能），那才会冲突。

## 二、目录职责

```text
zh-cn/                          文档与工具（随包发布，进 Larp\zh-cn\）
├── README.md            用户总入口：安装、显存对应表、故障速查、文档索引
├── AUTHOR.md            作者信息、网盘、二维码、转载规则、上游致谢
├── MAINTAINING.md       本文件
├── assets/
│   ├── gbtgame-qr.png   网盘二维码（640px 卡片，含中文说明）
│   ├── gbtgame-qr.svg   矢量版，印刷用
│   └── launcher-*.png   启动器界面截图（主菜单 / 日志 / 关于）
├── docs/                7 篇中文文档（对应上游 docs/ 的 7 个文件）
└── tools/
    ├── sync-upstream.ps1       合并上游（fetch + merge + 校验）
    ├── check-locales.ps1       检查界面文案翻译有没有落后
    ├── package-zh.ps1          官方包 + 启动器 + 文档 → 可发布 ZIP
    ├── normalize-encodings.ps1 统一编码/换行（防乱码；只查 zh-cn\）
    └── make-qr.py              重新生成网盘二维码

tools/launcher/                 启动器源码（不进游戏目录，产物才进）
├── Launcher.cs          ★ 界面 + 启动逻辑，唯一要改的文件
├── Font5x9.cs           上游 5×9 点阵字体（由 make-font.py 生成，别手改）
├── make-font.py         从上游 crates/larp-gpu/src/overlay/font.rs 重新生成
├── app.ico              图标
├── build.ps1            编译脚本（用 Windows 自带的 csc.exe，不需要 SDK）
└── bin/                 产物：GTA6中文启动器.exe（已 gitignore）
```

**游戏目录里只放一个 exe。** 源码、脚本、构建产物全部在仓库里，`package-zh.ps1` 只把编译好的 exe 和 `zh-cn\` 文档塞进发布包。

## 三、跟随上游更新

> 本 fork 的**默认分支是 `zh-cn`**（这样打开仓库首页就能看到 `README.zh-CN.md` 和 `zh-cn/`）。上游的 `main` 仍然是纯镜像，没有被汉化改动过；想随时对照原版就 `git checkout main`。

### 手动（推荐，能看清每一步）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\sync-upstream.ps1
```

它会：检查工作区是否干净 → 确保 `upstream` remote → fetch → `git merge upstream/main` → 跑编码校验 → 跑翻译覆盖检查。合并后确认没问题再：

```powershell
git push origin zh-cn
```

出问题时它会打印中文处理建议（`git merge --abort` / `git checkout --theirs <文件>`）。

### 自动

`.github/workflows/zh-cn-sync.yml` 每周一自动跑一次：把 `upstream/main` 合进 `zh-cn` 并推送。首次需要在 fork 的 **Actions** 页面点一次 **Enable workflows**。

它只在"能干净合并"时推送；一旦冲突就 abort 并报红，不会把半合并的状态推上去。

### 上游更新后要额外留意三件事

1. **界面新增文案** → 跑 `check-locales.ps1`。缺的键在游戏里会显示英文，用中文提示补上（或等上游补）。
2. **`bin\launch.ps1` 改了启动流程 / 新增 `LARP_*` 变量** → 启动器是**照着它**设环境变量的（`LaunchPlan.Build`），不是调用它。上游加了新的必填变量时，要跟着改 `Launcher.cs` 里的 `LaunchPlan.Build`，否则新功能会缺参数。核对办法：`--dry-run` 输出的 `env.*` / `arguments=` 与上游 `bin\launch.ps1` 逐项比对。
3. **`docs/` 某篇大改** → 对应中文译本要跟着改。用 `git log --oneline -- docs/<文件>` 看改动，**只改受影响段落**，别整篇重排。

## 四、编码规则（乱码全部来自这里）

| 文件类型 | 编码 | 换行 | 原因 |
|---|---|---|---|
| `.ps1` | **UTF-8 with BOM** | CRLF | Windows PowerShell 5.1 没有 BOM 会按 GBK 解析，中文全乱 |
| `.cmd` / `.bat` | **UTF-8 without BOM** | CRLF | BOM 会被 cmd 当命令回显；脚本内用 `chcp 65001` 切码页 |
| `.md` / `.ini` / `.json` / `.py` | UTF-8 without BOM | LF | GitHub 与 git 的正常约定 |
| 打进包里的 `使用说明-简体中文.txt` | UTF-8 with BOM | CRLF | 让老版记事本也能正确显示中文 |

改完文件**一定**跑一遍：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\normalize-encodings.ps1        # 修正
powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\normalize-encodings.ps1 -Check # 只检查
```

> 注意：很多编辑器（包括一些自动补全工具）保存时会**悄悄去掉 BOM**。每次提交前跑一次校验，比事后查乱码省事得多。

## 五、翻译约定

- **保留原文不译**：命令、路径、文件名、`LARP_*`、注册表值、十六进制偏移、退出码、issue/PR 编号、DLL/API 名、产品名（DLSS/FSR/Reflex/DualSense/NVIDIA/AMD/Proton/Wine…）。
- **术语表**（保持全篇一致）：兼容层、着色器、管线、管线状态对象（PSO）、帧生成、超分辨率、流式加载预算、显存、缓存、二进制块、卡顿、崩溃、退出码、设备移除（Device Removed）、着色器堆、存档、手柄、键鼠、核显、发行版、通道。
- **每篇译本第一行**必须是：
  `> **中文译本** — 对应上游 \`docs/<文件名>\`。上游更新后请同步本文件。`
- **内部链接**指向同目录中文兄弟文件（`./faq.md`），**不保留 `#锚点`**（标题翻译后锚点就变了）。
- 译文里不写作者信息、不加原文没有的章节。作者与网盘信息只出现在 `README.md`、`AUTHOR.md` 和根目录 `README.zh-CN.md`。

## 六、重新生成二维码

```powershell
python zh-cn\tools\make-qr.py
```

依赖 `qrcode` 与 `Pillow`（`pip install qrcode[pil]`）。脚本里 `URL = "https://pan.gbtgame.me"`，换网盘地址只改这一行。生成后建议扫码确认一次（微信/手机相机都行）。

## 七、打包发布

```powershell
# 1) 打好包（自动放入 zh-cn\ 并在根目录生成中文说明）
powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\package-zh.ps1 `
  -ReleaseZip D:\larp-v1.1.9-windows-nvidia-FULL.zip `
  -OutDir D:\release

# 2) 输出形如 D:\release\larp-v1.1.9-windows-nvidia-zh-CN-FULL.zip
#    并打印大小与 SHA-256
```

发布时**务必**把 SHA-256 一起写进网盘说明，用户可以用 `Get-FileHash` 核对。

### 发布检查清单

- [ ] `sync-upstream.ps1` 跑过，已在最新上游上
- [ ] `normalize-encodings.ps1 -Check` 通过
- [ ] `check-locales.ps1` 通过（或已知缺失项是上游新加的）
- [ ] `package-zh.ps1` 打包成功，ZIP 里 `Larp\zh-cn\` 和 `Larp\使用说明-简体中文.txt` 都在
- [ ] 解压新包，实测：双击 `GTA6中文启动器.exe` → 「选择游戏目录」→「启动游戏（Xbox Series X）」（能到着色器编译画面即可）
- [ ] `README.md` / `AUTHOR.md` 里的作者信息、网盘地址、二维码是对的
- [ ] 网盘说明里带上版本号、SHA-256、更新日期

## 八、已知取舍

1. **启动时会有 3 行英文**（`game:` / `options.ini:` / `log:`）。这是上游 `bin\launch.ps1` 自己的输出。选择保留它，是为了让启动逻辑始终等于上游（上游改了行为我们自动跟随），也方便用户拿这几行去对照上游文档。中文启动器会在前后补上中文摘要和中文退出码解释。
2. **界面中文依赖上游 `locales/zh-CN.json`**，我们不改它。所以上游补译 = 我们自动受益；上游新增文案未译 = 我们靠 `check-locales.ps1` 发现并提示。
3. **不改上游 `README.md`**，所以 fork 首页仍是英文。中文入口放在根目录 `README.zh-CN.md`（仓库根目录） 和这里，用户从网盘拿到的是 `Larp\使用说明-简体中文.txt`。
