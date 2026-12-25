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

# 源码必须是 UTF-8 with BOM + CRLF，否则 csc 会按系统代码页读中文，编出来的界面全是乱码。
# 编辑器经常悄悄去掉 BOM，所以每次编译前强制修一次。
$bytes = [IO.File]::ReadAllBytes($source)
$hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
$text = (New-Object System.Text.UTF8Encoding($false)).GetString($bytes)
if ($hasBom) { $text = $text.TrimStart([char]0xFEFF) }
$normalized = ($text -replace "`r`n", "`n") -replace "`n", "`r`n"
if (-not $hasBom -or $normalized -ne $text) {
    [IO.File]::WriteAllText($source, $normalized, (New-Object System.Text.UTF8Encoding($true)))
    Write-Host '已把 Launcher.cs 规范为 UTF-8 with BOM + CRLF。' -ForegroundColor Yellow
}

$fontBytes = [IO.File]::ReadAllBytes($fontSource)
$fontText = (New-Object System.Text.UTF8Encoding($false)).GetString($fontBytes)
$fontBom = ($fontBytes.Length -ge 3 -and $fontBytes[0] -eq 0xEF)
if ($fontBom) { $fontText = $fontText.TrimStart([char]0xFEFF) }
[IO.File]::WriteAllText($fontSource, $fontText, (New-Object System.Text.UTF8Encoding($true)))

$updaterBytes = [IO.File]::ReadAllBytes($updaterSource)
$updaterText = (New-Object System.Text.UTF8Encoding($false)).GetString($updaterBytes)
$updaterBom = ($updaterBytes.Length -ge 3 -and $updaterBytes[0] -eq 0xEF)
if ($updaterBom) { $updaterText = $updaterText.TrimStart([char]0xFEFF) }
$updaterText = ($updaterText -replace "`r`n", "`n") -replace "`n", "`r`n"
[IO.File]::WriteAllText($updaterSource, $updaterText, (New-Object System.Text.UTF8Encoding($true)))

$tracksBytes = [IO.File]::ReadAllBytes($tracksSource)
$tracksText = (New-Object System.Text.UTF8Encoding($false)).GetString($tracksBytes)
$tracksBom = ($tracksBytes.Length -ge 3 -and $tracksBytes[0] -eq 0xEF)
if ($tracksBom) { $tracksText = $tracksText.TrimStart([char]0xFEFF) }
$tracksText = ($tracksText -replace "`r`n", "`n") -replace "`n", "`r`n"
[IO.File]::WriteAllText($tracksSource, $tracksText, (New-Object System.Text.UTF8Encoding($true)))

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
    (Join-Path $here "VictoryRuntime.cs"),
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
foreach ($pair in @(@('090', $VodkaZhRuntime090), @('091', $VodkaZhRuntime091))) {
    if (!$pair[1]) { continue }
    $resource = 'VodkaZhRuntime' + $pair[0]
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
$ui = Join-Path $here 'vodka/launcher'
$steamDir = Join-Path $here 'obj/steam'
New-Item -ItemType Directory -Force -Path $steamDir | Out-Null
$coop = Join-Path $here 'obj/coop'
& (Join-Path $here 'coop/native/build.ps1') -OutFile (Join-Path $coop 'GBTCoop.asi')
if (!$?) { throw 'GBT game component compilation failed' }
$hookDir = Join-Path $coop 'ViceHook-0.6.1'
$archive = Join-Path $coop 'ViceHook-0.6.1-windows-x64.zip'
if ((Get-FileHash -LiteralPath $archive).Hash -ne 'CB56E6D23A53651A406C8C777B998DA8B4CA7D3501DACE068B5763C99A2CBC5C') { throw 'ViceHook release digest mismatch' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($archive)
try {
    foreach ($name in @('bin/ViceHook.dll', 'LICENSE', 'NOTICE.md')) {
        $dest = Join-Path $hookDir $name
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest)) | Out-Null
        [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($name), $dest, $true)
    }
} finally { $zip.Dispose() }
$mh = Join-Path $coop 'MinHook-LICENSE.txt'
$mhHash = 'D5C2224982B0B95A16B098A561335FA93F3EAF4D0AA964B7843EDB986DF78DC8'
if (!(Test-Path -LiteralPath $mh) -or (Get-FileHash -LiteralPath $mh).Hash -ne $mhHash) {
    Invoke-WebRequest -UseBasicParsing 'https://raw.githubusercontent.com/TsudaKageyu/minhook/v1.3.3/LICENSE.txt' -OutFile $mh
    if ((Get-FileHash -LiteralPath $mh).Hash -ne $mhHash) { throw 'MinHook licence digest mismatch' }
}
$steamApi = Join-Path $steamDir 'steam_api64.dll'
$steamHash = 'E6D9BAFB9A41E42FBA7B21553DB49F8719027AF3F0DEB23FF86CFC44D60E776D'
if (!(Test-Path -LiteralPath $steamApi) -or (Get-FileHash -LiteralPath $steamApi -Algorithm SHA256).Hash -ne $steamHash) {
    $pending = Join-Path $steamDir ('steam_api64-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try {
        Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/rlabrecque/Steamworks.NET/2025.165.0/com.rlabrecque.steamworks.net/Plugins/steam_api64.dll' -OutFile $pending
        if ((Get-FileHash -LiteralPath $pending -Algorithm SHA256).Hash -ne $steamHash) { throw 'Steam 运行库校验失败' }
        Copy-Item -LiteralPath $pending -Destination $steamApi -Force
    } finally {
        if (Test-Path -LiteralPath $pending) { Remove-Item -LiteralPath $pending }
    }
}
& $csc /nologo /target:exe /platform:x64 /optimize+ /codepage:65001 /r:System.Core.dll /r:System.Web.Extensions.dll `
    "/out:$(Join-Path $steamDir 'Directory.exe')" (Join-Path $ui 'steam/Directory.cs') (Join-Path $ui 'steam/GameTransport.cs')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Push-Location $ui
try {
    & pnpm.cmd install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & node node_modules/typescript/bin/tsc --noEmit
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & node node_modules/vite/bin/vite.js build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & cargo +1.99.1-x86_64-pc-windows-msvc build --manifest-path src-tauri/Cargo.toml --release --locked
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $out = Join-Path $here 'bin/GTA6中文启动器.exe'
    New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
    Copy-Item -LiteralPath 'src-tauri/target/release/larp-launcher.exe' -Destination $out -Force
    & python (Join-Path $here 'windows-version.py') $out
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally { Pop-Location }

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
