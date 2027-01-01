# 编译「GTA6 中文启动器」——单个独立 exe，用 Windows 自带的 .NET Framework 4.8 编译器。
#
# 为什么用系统自带的 csc.exe：不装 SDK、不装运行时、不用 PyInstaller，
# Windows 10/11 出厂就带 .NET Framework 4.8，编出来的 exe 只有几十 KB，双击即开。
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\launcher\build.ps1
#   powershell ... -File tools\launcher\build.ps1 -OutDir "F:\Game\GTA 6"
#
# 产物：tools\launcher\bin\GTA6中文启动器.exe

[CmdletBinding()]
param(
    # 编译后额外复制到这个目录（例如游戏目录）
    [string]$OutDir,
    [string]$VodkaZhRuntime090,
    [string]$VodkaZhRuntime091,
    [string]$VodkaContinuedZhRuntime111,
    [string]$VodkaContinuedZhRuntime112,
    [string]$VodkaContinuedZhRuntime113,
    [string]$VodkaContinuedZhRuntime114,
    [string]$VodkaContinuedZhRuntime115,
    [string]$VodkaContinuedNativeZh115,
    [string]$VodkaContinuedNativeZh114,
    [switch]$UseInstalledDependencies,
    [switch]$ToolsOnly
)

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$repo = Split-Path -Parent (Split-Path -Parent $here)
$source = Join-Path $here 'Launcher.cs'
$fontSource = Join-Path $here 'Font5x9.cs'
$updaterSource = Join-Path $here 'Updater.cs'
$tracksSource = Join-Path $here 'Tracks.cs'
$icon = Join-Path $here 'app.ico'
$qr = Join-Path $repo 'zh-cn\assets\gbtgame-qr.png'
$out = Join-Path $here 'obj\GbtTools.exe'

foreach ($path in @($source, $fontSource, $updaterSource, $tracksSource, $icon, $qr)) {
    if (-not (Test-Path -LiteralPath $path)) {
        Write-Host ('缺少文件：' + $path) -ForegroundColor Red
        exit 1
    }
}

$csc = $null
foreach ($candidate in @(
        (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
        (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'))) {
    if (Test-Path -LiteralPath $candidate) { $csc = $candidate; break }
}
if (-not $csc) {
    Write-Host '找不到 C# 编译器 csc.exe（需要 .NET Framework 4.x，Windows 10/11 自带）。' -ForegroundColor Red
    exit 1
}

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $out) | Out-Null
if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Force }

# Both csc invocations use /codepage:65001. Build without modifying tracked sources.
Write-Host ('编译器：' + $csc) -ForegroundColor Gray
Write-Host ('源码  ：' + $source) -ForegroundColor Gray

$garage = Get-Item (Join-Path $here 'obj/GBTGarage.dll') -ErrorAction SilentlyContinue
$garageInputs = Get-Item (Join-Path $here 'garage/menu.rs'), (Join-Path $here 'garage/display.rs'), (Join-Path $here 'garage/roster.rs'), (Join-Path $here 'garage/summon.rs'), (Join-Path $here 'garage/summon-record.patch'), (Join-Path $here 'garage/edit.rs'), (Join-Path $here 'garage/build.py')
if (-not $garage -or ($garageInputs | Where-Object LastWriteTimeUtc -gt $garage.LastWriteTimeUtc) -or -not (Test-Path (Join-Path $here 'obj/SDL3.dll'))) {
    & python (Join-Path $here 'garage/build.py')
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
$display = Join-Path $here 'obj/GBTGarageDisplay.exe'
$framework = Split-Path -Parent $csc
$kits = (Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows Kits\Installed Roots').KitsRoot10
$metadata = Get-ChildItem (Join-Path $kits 'UnionMetadata') -Directory | Where-Object Name -match '^10\.' | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
& $csc /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/r:$(Join-Path $metadata.FullName 'Windows.winmd')" "/r:$framework/System.Runtime.dll" "/r:$framework/System.Runtime.WindowsRuntime.dll" "/out:$display" /r:System.Windows.Forms.dll /r:System.Drawing.dll (Join-Path $here 'garage/GarageDisplay.cs') (Join-Path $here 'garage/DisplayTheme.cs') (Join-Path $here 'garage/MenuSurface.cs')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$cscArgs = @(
    '/nologo',
    '/target:winexe',
    '/platform:x64',
    '/optimize+',
    '/codepage:65001',
    ('/win32icon:' + $icon),
    ('/resource:' + $qr + ',GBTGameQr'),
    ('/resource:' + (Join-Path $here 'morebetter-zh/zh-CN.tsv') + ',MoreBetterZhOverlay'),
    ('/resource:' + (Join-Path $here 'vodka-zh/zh-CN.tsv') + ',VodkaZhOverlay'),
    ('/resource:' + (Join-Path $here 'vodka-continued-zh/zh-CN.tsv') + ',VodkaContinuedZhOverlay'),
    ('/resource:' + (Join-Path $here 'worldsmith-zh/basketball.tsv') + ',WorldSmithBasketball'),
    ('/resource:' + (Join-Path $here 'worldsmith-zh/zh-CN.tsv') + ',WorldSmithZhOverlay'),
    ('/resource:' + (Join-Path $here 'menyoo-zh/zh-CN.json') + ',MenyooZhCN'),
    ('/resource:' + (Join-Path $here 'worldsmith-zh/basketball.tsv') + ',MenyooBasketball'),
    ('/resource:' + (Join-Path $here 'menyoo-zh/locations-zh.tsv') + ',MenyooLocationsZh'),
    ('/resource:' + (Join-Path $here 'menyoo-zh/location-categories-zh.tsv') + ',MenyooLocationCategoriesZh'),
    ('/resource:' + (Join-Path $here 'menyoo-zh/data-zh.json') + ',MenyooDataZh'),
    ('/resource:' + (Join-Path $here 'x3gps-zh/x3GPS-zh-0.3.2.dll') + ',X3GpsZhRuntime'),
    ('/resource:' + (Join-Path $here 'vodka/shipped-shaders.txt') + ',VodkaShippedShaders'),
    ('/out:' + $out),
    ('/resource:' + (Join-Path $here 'input/xbox.png') + ',Pad_xbox'),
    ('/resource:' + (Join-Path $here 'input/dualsense.png') + ',Pad_dualsense'),
    ('/resource:' + (Join-Path $here 'input/dualshock4.png') + ',Pad_dualshock4'),
    ('/resource:' + (Join-Path $here 'input/switch_pro.png') + ',Pad_switch_pro'),
    ('/resource:' + (Join-Path $here 'input/pad-layout.tsv') + ',PadLayout'),
    ('/resource:' + (Join-Path $here 'input/pad-license.txt') + ',PadLicense'),
    ('/resource:' + (Join-Path $here 'obj/SDL3.dll') + ',InputSDL'),
    ('/resource:' + (Join-Path $here 'obj/SDL-LICENSE.txt') + ',SDLLicense'),
    ('/resource:' + $display + ',GarageDisplay'),
    ('/resource:' + (Join-Path $here 'obj/GBTGarage.dll') + ',GaragePlugin'),
    ('/resource:' + (Join-Path $here 'garage/NOTICE.md') + ',GarageNotice'),
    ('/resource:' + (Join-Path $here 'obj/garage-source/LICENSE') + ',GarageLicense'),
    ('/resource:' + (Join-Path $here 'obj/menyoo-source/LICENSE') + ',GarageSdkLicense'),
    '/r:System.Core.dll',
    '/r:System.dll',
    '/r:System.Drawing.dll',
    '/r:System.Windows.Forms.dll',
    '/r:System.IO.Compression.dll',
    '/r:System.IO.Compression.FileSystem.dll',
    '/r:System.Management.dll',
    '/r:System.Web.Extensions.dll',
    $source,
    $fontSource,
    $updaterSource,
    $tracksSource,
    (Join-Path $here "VodkaRuntime.cs"),
    (Join-Path $here "VodkaContinuedRuntime.cs"),
    (Join-Path $here "VodkaRdnaRuntime.cs"),
    (Join-Path $here "FastGithubAcceleration.cs"),
    (Join-Path $here "NetworkProxy.cs"),
    '/r:System.Security.dll',
    (Join-Path $here "VictoryRuntime.cs"),
    (Join-Path $here "NativePackage.cs"),
    (Join-Path $here "EngineHookRuntime.cs"),
    (Join-Path $here "NativeCatalog.cs"),
    (Join-Path $here "NativeRoutes.cs"),
    (Join-Path $here "DelusionRuntime.cs"),
    (Join-Path $here "MoreBetterZh.cs"),
    (Join-Path $here "VodkaZh.cs"),
    (Join-Path $here "VodkaContinuedZh.cs"),
    (Join-Path $here "MenyooZh.cs"),
    (Join-Path $here "WorldSmithZh.cs"),
    (Join-Path $here "SaveDirectory.cs"),
    (Join-Path $here "ExtraTrainers.cs"),
    (Join-Path $here "LauncherBridge.cs"),
    (Join-Path $here "NativeTools.cs"),
    (Join-Path $here 'LauncherPackages.cs'),
    (Join-Path $here 'input/InputProfile.cs'),
    (Join-Path $here 'input/InputProfileManager.cs'),
    (Join-Path $here 'input/PadDevice.cs'),
    (Join-Path $here 'input/InputDiagram.cs'),
    (Join-Path $here 'input/BindingEditor.cs'),
    (Join-Path $here 'garage/GarageAddon.cs')
)
foreach ($pair in @(@('VodkaZhRuntime090', $VodkaZhRuntime090), @('VodkaZhRuntime091', $VodkaZhRuntime091),
                    @('VodkaContinuedZhRuntime111', $VodkaContinuedZhRuntime111),
                    @('VodkaContinuedZhRuntime112', $VodkaContinuedZhRuntime112),
                    @('VodkaContinuedZhRuntime113', $VodkaContinuedZhRuntime113),
                    @('VodkaContinuedZhRuntime114', $VodkaContinuedZhRuntime114),
                    @('VodkaContinuedZhRuntime115', $VodkaContinuedZhRuntime115))) {
    if (!$pair[1]) { continue }
    $resource = $pair[0]
    if ($resource -eq 'VodkaContinuedZhRuntime111' -and
        (Get-FileHash -LiteralPath $pair[1] -Algorithm SHA256).Hash -ne '6fee06aa247e1687839fa9a263271f7b0090dada7dc08c238ee87760463fb424') {
        throw 'Vodka Continued 1.1.1 中文程序校验失败'
    }
    if ($resource -eq 'VodkaContinuedZhRuntime112' -and
        (Get-FileHash -LiteralPath $pair[1] -Algorithm SHA256).Hash -ne 'c83be6970e8507013c5f682e8183f55ce5c1de32dff4435a3820999f5e97cc15') {
        throw 'Vodka Continued 1.1.2 中文程序校验失败'
    }
    if ($resource -eq 'VodkaContinuedZhRuntime113' -and
        (Get-FileHash -LiteralPath $pair[1] -Algorithm SHA256).Hash -ne 'f05d1e69a2968919979ad1b8e165a4220e1bda169c9107beaca169b86586a95d') {
        throw 'Vodka Continued 1.1.3 中文程序校验失败'
    }
    if ($resource -eq 'VodkaContinuedZhRuntime114' -and
        (Get-FileHash -LiteralPath $pair[1] -Algorithm SHA256).Hash -ne 'be07d032fd18d9a69a130381ab2a029315e4d9442054a6667dd7d9194dbd71a6') {
        throw 'Vodka Continued 1.1.4 中文程序校验失败'
    }
    if ($resource -eq 'VodkaContinuedZhRuntime115' -and
        (Get-FileHash -LiteralPath $pair[1] -Algorithm SHA256).Hash -ne 'a406c411e27b51c8d0ff69e32ec9eff9c1c189996e87e86e83fb31c725736b9f') {
        throw 'Vodka Continued 1.1.5 中文程序校验失败'
    }
    $zhRuntime = Get-Item -LiteralPath $pair[1] -ErrorAction Stop
    $compressed = Join-Path $here ("obj/" + $resource + ".gz")
    $inputFile = $zhRuntime.OpenRead()
    try {
        $outputFile = [IO.File]::Create($compressed)
        try {
            $zip = [IO.Compression.GZipStream]::new($outputFile, [IO.Compression.CompressionMode]::Compress)
            try { $inputFile.CopyTo($zip) } finally { $zip.Dispose() }
        } finally { $outputFile.Dispose() }
    } finally { $inputFile.Dispose() }
    $cscArgs += ('/resource:' + $compressed + ',' + $resource)
}
& $csc @cscArgs
if ($LASTEXITCODE -ne 0) {
    Write-Host '编译失败。' -ForegroundColor Red
    exit $LASTEXITCODE
}

if ($ToolsOnly) { exit 0 }
$ui = Join-Path $here 'vodka/continued-official/launcher'
$nativeFile = $null
$nativeBefore = $env:GBT_NATIVE_ZH_114
$nativeBefore115 = $env:GBT_NATIVE_ZH_115
$nativeFile115 = if ($VodkaContinuedNativeZh115) { (Resolve-Path -LiteralPath $VodkaContinuedNativeZh115).Path }
if ($nativeFile115 -and (Get-FileHash -LiteralPath $nativeFile115).Hash -ne '9f7a278feed741bf8c2f948c8d0ed627bc0db8ea7aca6c8afec5bdbbda37f057') {
    throw 'Continued 1.1.5 Native 中文包校验失败'
}
if ($VodkaContinuedNativeZh114) {
    $nativeFile = (Resolve-Path -LiteralPath $VodkaContinuedNativeZh114).Path
    if ((Get-FileHash -LiteralPath $nativeFile).Hash -ne '69c2199394c93a43e3926634a12eaef4178bc8e2f1af08033bf9979a0998349b') {
        throw 'Continued 1.1.4 Native 中文组件校验失败'
    }
}
Push-Location $ui
try {
    $env:GBT_NATIVE_ZH_114 = $nativeFile
    $env:GBT_NATIVE_ZH_115 = $nativeFile115
    if (!$UseInstalledDependencies) {
        & pnpm.cmd install --frozen-lockfile
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    & node node_modules/typescript/bin/tsc --noEmit
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & node node_modules/vite/bin/vite.js build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & cargo +1.99.1-x86_64-pc-windows-msvc build --manifest-path src-tauri/Cargo.toml --release --locked
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $out = Join-Path $here 'bin/GTA6中文启动器.exe'
    New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
    $targetDir = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { 'src-tauri/target' }
    Copy-Item -LiteralPath (Join-Path $targetDir 'release/larp-launcher.exe') -Destination $out -Force
    & python (Join-Path $here 'windows-version.py') $out
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally { $env:GBT_NATIVE_ZH_114 = $nativeBefore; $env:GBT_NATIVE_ZH_115 = $nativeBefore115; Pop-Location }

$info = Get-Item -LiteralPath $out
$version = (Get-Item -LiteralPath $out).VersionInfo
Write-Host ''
Write-Host '编译成功：' -ForegroundColor Green
Write-Host ('  文件    ：' + $out)
Write-Host ('  大小    ：' + [math]::Round($info.Length / 1KB, 1) + ' KB')
Write-Host ('  产品名  ：' + $version.ProductName)
Write-Host ('  公司    ：' + $version.CompanyName)
Write-Host ('  说明    ：' + $version.FileDescription)
Write-Host ('  SHA-256 ：' + (Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash)

if ($OutDir) {
    New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
    $dest = Join-Path $OutDir (Split-Path -Leaf $out)
    Copy-Item -LiteralPath $out -Destination $dest -Force
    Write-Host ('  已复制到：' + $dest) -ForegroundColor Green
}

exit 0
