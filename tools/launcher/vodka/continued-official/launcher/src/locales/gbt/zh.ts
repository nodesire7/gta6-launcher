// These launcher-owned overrides survive replacements of the upstream catalogs.
// Each entry pairs Simplified and Traditional Chinese under one exact English key.
type Pairs = Record<string, readonly [string, string]>

const controls: Pairs = {
  "Tracks": [
    "线路",
    "線路",
  ],
  "Extensions": [
    "修改器",
    "修改器",
  ],
  "Path tracing needs the Legacy renderer.": [
    "路径追踪需要 Legacy 渲染器。",
    "路徑追蹤需要 Legacy 渲染器。",
  ],
  "Native draws straight from the game’s own data, which can give more FPS. It works best on Windows 11 with Resizable BAR. Path tracing does not work with it yet, and some other settings have no effect. Your saves are backed up before it starts.": [
    "通过「开始游戏」启动时，Native 和 Legacy 均优先使用匹配的中文包。缺少匹配包时使用上游原版。原生模式直接读取游戏数据，可能提高帧率，在启用 Resizable BAR 的 Windows 11 上表现最佳。暂不支持路径追踪，部分设置无效。启动前会备份存档。",
    "透過「開始遊戲」啟動時，Native 和 Legacy 均優先使用相符的中文包。缺少相符的版本時使用上游原版。原生模式直接讀取遊戲資料，可能提高幀率，在啟用 Resizable BAR 的 Windows 11 上表現最佳。暫不支援路徑追蹤，部分設定無效。啟動前會備份存檔。",
  ],
  "Retrying download…": [
    "正在重新连接…",
    "正在重新連線…",
  ],
  "Resuming download…": [
    "正在断点续传…",
    "正在續傳…",
  ],
  "Using verified cache": [
    "正在使用已校验的缓存",
    "正在使用已驗證的快取",
  ],
  "Reusing verified local files": [
    "正在复用已校验的本地文件",
    "正在重用已驗證的本機檔案",
  ],
  "Native graphics setup failed. Check your graphics driver or switch to the Legacy renderer.": [
    "原生模式图形设置失败。请检查显卡驱动程序或切换到 Legacy 渲染器。",
    "原生模式圖形設定失敗。請檢查顯示卡驅動程式或切換至 Legacy 算繪器。",
  ],
  "Native play is unavailable on Radeon RX 6000. Switch to the Legacy renderer.": [
    "Radeon RX 6000 系列显卡暂不支持原生模式。请切换到 Legacy 渲染器。",
    "Radeon RX 6000 系列顯示卡無法使用原生模式。請切換至 Legacy 算繪器。",
  ],
  "The first start prepares its shaders again, which takes several minutes. You can switch back at any time under Settings → Graphics → Renderer.": [
    "通过「开始游戏」启动时，Native 和 Legacy 均优先使用匹配的中文包。缺少匹配包时使用上游原版。首次启动会重新准备着色器，需要几分钟。可随时在「设置 → 图形 → 渲染器」切换。",
    "透過「開始遊戲」啟動時，Native 和 Legacy 均優先使用相符的中文包。缺少相符的版本時使用上游原版。首次啟動會重新準備著色器，需要幾分鐘。可隨時在「設定 → 畫面 → 算繪器」切換。",
  ],
  "Stable": [
    "稳定版",
    "穩定版",
  ],
}

// The update API supplies Markdown. Match individual source lines, never just a
// version number: a newly added warning or revised fact must remain visible.
const notes: Pairs = {
  "1.1.5 is a quick repair for 1.1.4. It fixes a crash and memory that kept growing during play. The launcher offers it to you. Your saves and settings stay.": [
    "1.1.5 为 1.1.4 修复了崩溃和内存占用持续上升的问题。可直接在启动器中更新，存档和设置会保留。",
    "1.1.5 為 1.1.4 修復了當機和記憶體用量持續上升的問題。可直接在啟動器中更新，存檔和設定會保留。",
  ],
  "**The first start takes longer,** because Native prepares its shaders again.": [
    "首次启动耗时较长，Native 会重新准备着色器。",
    "首次啟動耗時較長，Native 會重新準備著色器。",
  ],
  "## Fixed": [
    "已修复",
    "已修復",
  ],
  "All fixes are by **Sinkleberg**.": [
    "本次修复均由 Sinkleberg 完成。",
    "本次修復均由 Sinkleberg 完成。",
  ],
  "- **Native: a crash right after the shader preparation.** The game found no room at low memory addresses. Reported in [#900](https://git.gtahub.st/ClemEsBot1/vodka-continued/issues/900) ([#920](https://git.gtahub.st/ClemEsBot1/vodka-continued/pulls/920)).": [
    "• Native 完成着色器准备后，低地址内存不足可能导致游戏立即崩溃。（#900、#920）",
    "• Native 完成著色器準備後，低位址記憶體不足可能導致遊戲立即當機。（#900、#920）",
  ],
  "- **Native: video memory that grew during play.** Raw reflections made new buffers for every frame, and Ray Reconstruction and Frame Warp kept what they no longer used ([#932](https://git.gtahub.st/ClemEsBot1/vodka-continued/pulls/932), [#912](https://git.gtahub.st/ClemEsBot1/vodka-continued/pulls/912), [#933](https://git.gtahub.st/ClemEsBot1/vodka-continued/pulls/933), [#934](https://git.gtahub.st/ClemEsBot1/vodka-continued/pulls/934)).": [
    "• Native 在游戏过程中显存占用持续上升。原始反射曾逐帧新建缓冲区，光线重建和帧扭曲也未及时释放闲置资源。（#932、#912、#933、#934）",
    "• Native 在遊戲過程中顯示記憶體用量持續上升。原始反射曾逐幀建立緩衝區，光線重建和畫格扭曲也未及時釋放閒置資源。（#932、#912、#933、#934）",
  ],
  "- **Legacy: memory for shaders in the background.** It now stops earlier, before Windows runs low ([#935](https://git.gtahub.st/ClemEsBot1/vodka-continued/pulls/935)).": [
    "• Legacy 会在 Windows 可用内存即将不足时，提前停止后台着色器处理。（#935）",
    "• Legacy 會在 Windows 可用記憶體即將不足時，提早停止背景著色器處理。（#935）",
  ],
  "- **Native: a rare mistake with memory still in use by the graphics card** ([#913](https://git.gtahub.st/ClemEsBot1/vodka-continued/pulls/913)).": [
    "• Native 偶尔会错误处理显卡仍在使用的内存。（#913）",
    "• Native 偶爾會錯誤處理顯示卡仍在使用的記憶體。（#913）",
  ],
  "## Still open": [
    "仍待解决",
    "仍待解決",
  ],
  "- **The graphics card stops in Native after 20 to 50 minutes** on some NVIDIA cards. These fixes may help, but that is not proven. If it happens to you, choose **Settings → Graphics → Renderer → Legacy**.": [
    "• 部分 NVIDIA 显卡在 Native 下运行 20 至 50 分钟后可能停止响应。这次修复能否缓解该问题尚未证实。遇到这种情况，请在「设置 → 图形 → 渲染器」选择 Legacy。",
    "• 部分 NVIDIA 顯示卡在 Native 下執行 20 至 50 分鐘後可能停止回應。這次修復能否緩解該問題尚未證實。遇到這種情況，請在「設定 → 畫面 → 算繪器」選擇 Legacy。",
  ],
  "- **Please send a report after such a crash.** Native now writes down why the card stopped and how much memory was free ([#914](https://git.gtahub.st/ClemEsBot1/vodka-continued/pulls/914), [#918](https://git.gtahub.st/ClemEsBot1/vodka-continued/pulls/918)).": [
    "• 如发生上述崩溃，请提交报告。Native 会记录显卡停止响应的原因及当时的可用显存。（#914、#918）",
    "• 如發生上述當機，請提交報告。Native 會記錄顯示卡停止回應的原因及當時可用的顯示記憶體。（#914、#918）",
  ],
  "- **Water, glass and shadows under cars** can still look wrong in Native.": [
    "• Native 中的水面、玻璃和车底阴影仍可能显示异常。",
    "• Native 中的水面、玻璃及車底陰影仍可能顯示異常。",
  ],
  "- **Raw reflections** can turn themselves off shortly after the start ([#878](https://git.gtahub.st/ClemEsBot1/vodka-continued/issues/878)).": [
    "• 原始反射可能在启动后不久自动关闭。（#878）",
    "• 原始反射可能在啟動後不久自動關閉。（#878）",
  ],
  "- **NVIDIA with DLSS frame generation:** please use driver **617.42**.": [
    "• NVIDIA 用户开启 DLSS 帧生成时，上游建议使用 617.42 驱动。",
    "• NVIDIA 使用者開啟 DLSS 影格生成時，上游建議採用 617.42 驅動程式。",
  ],
  "New in 1.1.4 were Native as the default, the Multiplayer page and path tracing. See its [release notes](https://git.gtahub.st/ClemEsBot1/vodka-continued/releases/tag/vodka-continued-1.1.4).": [
    "1.1.4 起默认使用 Native，并加入了多人游戏页面和路径追踪。详见 1.1.4 的发行说明。",
    "1.1.4 起預設使用 Native，並加入了多人遊戲頁面和路徑追蹤。詳見 1.1.4 的發行說明。",
  ],
  "## Install": [
    "安装方式",
    "安裝方式",
  ],
  "**From 1.0.0 or newer:** choose **Update** in the launcher.": [
    "1.0.0 及以上版本可直接在启动器中选择「更新」。",
    "1.0.0 及以上版本可直接在啟動器中選擇「更新」。",
  ],
  "**From VODKA 0.9.x or by hand:** back up your saves, then extract `vodka-continued-win64.zip` over your folder. For Linux, take `vodka-continued-linux-x86_64.tar.gz`.": [
    "从 VODKA 0.9.x 升级或手动安装时，请先备份存档，再把 vodka-continued-win64.zip 解压到原目录。Linux 请使用 vodka-continued-linux-x86_64.tar.gz。",
    "從 VODKA 0.9.x 升級或手動安裝時，請先備份存檔，再把 vodka-continued-win64.zip 解壓縮到原目錄。Linux 請使用 vodka-continued-linux-x86_64.tar.gz。",
  ],
  "<details>": [
    "",
    "",
  ],
  "<summary>How we tested</summary>": [
    "上游测试情况",
    "上游測試情況",
  ],
  "**Sinkleberg** ran the fixes against 1.1.4 for six hours in total, without a crash. The peak of video memory in Native was 334 MiB lower.": [
    "Sinkleberg 在 1.1.4 基础上测试这些修复共六小时，未发生崩溃。Native 峰值显存占用降低了 334 MiB。",
    "Sinkleberg 在 1.1.4 基礎上測試這些修復共六小時，未發生當機。Native 峰值顯示記憶體用量降低了 334 MiB。",
  ],
  "On our PC (RTX 4070 SUPER, driver 621.47, 4K with DLSS Quality, city, one minute), Native ran at 38.7 FPS with a 1% low of 31, as fast as 1.1.4. It used 8.9 GB of video memory at the peak, so we did not see the saving in this short drive. A second drive with Ray Reconstruction ran without errors. Raw reflections turned themselves off after two seconds in it, so we could not test that fix ourselves. Both used a test build with the same game code.": [
    "上游使用 RTX 4070 SUPER、621.47 驱动、4K 和 DLSS 质量模式在市区行驶一分钟。Native 平均 38.7 FPS，1% 低帧为 31 FPS，与 1.1.4 相当。峰值显存占用为 8.9 GB，短时测试没有观察到显存节省。第二次开启光线重建后运行正常，但原始反射在两秒后自动关闭，未能验证这项修复。两次均使用相同游戏代码的测试版。",
    "上游使用 RTX 4070 SUPER、621.47 驅動程式、4K 和 DLSS 品質模式在市區行駛一分鐘。Native 平均 38.7 FPS，1% 低幀為 31 FPS，與 1.1.4 相當。峰值顯示記憶體用量為 8.9 GB，短時間測試未觀察到用量降低。第二次開啟光線重建後運作正常，但原始反射在兩秒後自動關閉，未能驗證這項修復。兩次均使用相同遊戲程式碼的測試版。",
  ],
  "AMD and Intel cards, real 8 GB cards, Windows 10 and Linux were not tested by us.": [
    "上游未测试 AMD、Intel 显卡、实际显存为 8 GB 的显卡、Windows 10 或 Linux。",
    "上游未測試 AMD、Intel 顯示卡、實際顯示記憶體為 8 GB 的顯示卡、Windows 10 或 Linux。",
  ],
  "</details>": [
    "",
    "",
  ],
  "## Community": [
    "社区",
    "社群",
  ],
  "Questions and problems: our **[Fluxer server](https://fluxer.gg/YJWuNBDf)** or an [issue](https://git.gtahub.st/ClemEsBot1/vodka-continued/issues).": [
    "有疑问或遇到问题，可访问上游 Fluxer 社区 https://fluxer.gg/YJWuNBDf 或提交问题 https://git.gtahub.st/ClemEsBot1/vodka-continued/issues 。",
    "有疑問或遇到問題，可前往上游 Fluxer 社群 https://fluxer.gg/YJWuNBDf 或回報問題 https://git.gtahub.st/ClemEsBot1/vodka-continued/issues 。",
  ],
  "## Download only from here": [
    "请仅从官方渠道下载",
    "請僅從官方管道下載",
  ],
  "There is a **fake website**, `vodkacontinued[.]com`, that spreads malware under our name. The only official websites are [GTA Hub](https://git.gtahub.st/ClemEsBot1/vodka-continued) and [CodeFloe](https://codefloe.com/ClemEsBot1/vodka-continued). New files are unknown to virus scanners, so some may warn about ours too. Check your download with `SHA256SUMS.txt`.": [
    "上游提醒，仿冒网站 vodkacontinued[.]com 正在散布恶意软件。官方站点仅有 GTA Hub 和 CodeFloe。安全软件可能对新文件发出警告，请使用 SHA256SUMS.txt 校验下载的文件。",
    "上游提醒，仿冒網站 vodkacontinued[.]com 正在散布惡意軟體。官方站點僅有 GTA Hub 和 CodeFloe。安全軟體可能對新檔案發出警告，請使用 SHA256SUMS.txt 驗證下載的檔案。",
  ],
}

export function launcherZh(language: 'zh-CN' | 'zh-TW') {
  const index = language === 'zh-CN' ? 0 : 1
  const select = (pairs: Pairs) => Object.fromEntries(Object.entries(pairs).map(([key, pair]) => [key, pair[index]]))
  return { controls: select(controls), notes: select(notes) }
}
