# 把「官方 FULL 包」+「中文启动器」+「中文文档」合成一个可以直接发网盘的 ZIP。
#
# 游戏目录里只放两样东西：
#   Larp\GTA6中文启动器.exe    ← 唯一的启动入口
#   Larp\zh-cn\                ← 7 篇中文文档 + 二维码（不含任何脚本/源码）
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\package-zh.ps1 -ReleaseZip D:\larp-v1.1.9-windows-nvidia-FULL.zip
#   powershell ... -File zh-cn\tools\package-zh.ps1 -ReleaseZip ... -OutDir D:\out -SkipBuild

[CmdletBinding()]
param(
    # 官方 FULL 包（larp-vX.Y.Z-windows-nvidia-FULL.zip / -amd- / -linux-proton-）
    [Parameter(Mandatory = $true)]
    [string]$ReleaseZip,

    # 输出目录，默认是仓库上一级
    [string]$OutDir,

    # 输出文件名，默认按官方包名推导
    [string]$Name,

    # 跳过重新编译启动器（用 tools\launcher\bin 里现成的）
    [switch]$SkipBuild,

    # 保留临时解压目录（调试用）
    [switch]$KeepTemp
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression

$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$zhcn = Join-Path $repo 'zh-cn'
$launcherBuild = Join-Path $repo 'tools\launcher\build.ps1'
$launcherExe = Join-Path $repo 'tools\launcher\bin\GTA6中文启动器.exe'

if (-not (Test-Path -LiteralPath $ReleaseZip)) {
    Write-Host ('找不到官方包：' + $ReleaseZip) -ForegroundColor Red
    exit 1
}
if (-not (Test-Path -LiteralPath (Join-Path $zhcn 'README.md'))) {
    Write-Host ('找不到汉化目录：' + $zhcn) -ForegroundColor Red
    exit 1
}
if (-not $OutDir) { $OutDir = Split-Path -Parent $repo }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$base = [IO.Path]::GetFileNameWithoutExtension($ReleaseZip)
if (-not $Name) {
    if ($base -match '^(larp-.+?)-(FULL|UPDATE)$') {
        $Name = $Matches[1] + '-zh-CN-' + $Matches[2] + '.zip'
    }
    else {
        $Name = $base + '-zh-CN.zip'
    }
}
$outZip = Join-Path $OutDir $Name

Write-Host ''
Write-Host '=== 1/5 编译启动器 ===' -ForegroundColor Cyan
if ($SkipBuild) {
    if (-not (Test-Path -LiteralPath $launcherExe)) {
        Write-Host '  -SkipBuild 但 bin 里没有 exe，先编译一次。' -ForegroundColor Yellow
        & powershell -NoProfile -ExecutionPolicy Bypass -File $launcherBuild
        if ($LASTEXITCODE -ne 0) { exit 1 }
    }
    else {
        Write-Host ('  跳过编译，使用：' + $launcherExe) -ForegroundColor Green
    }
}
else {
    & powershell -NoProfile -ExecutionPolicy Bypass -File $launcherBuild
    if ($LASTEXITCODE -ne 0) { Write-Host '编译失败，中止。' -ForegroundColor Red; exit 1 }
}
if (-not (Test-Path -LiteralPath $launcherExe)) {
    Write-Host ('没有编译产物：' + $launcherExe) -ForegroundColor Red
    exit 1
}

$temp = Join-Path ([IO.Path]::GetTempPath()) ('larp-zh-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
Write-Host '=== 2/5 解压官方包 ===' -ForegroundColor Cyan
Write-Host ('  ' + $ReleaseZip)
[IO.Compression.ZipFile]::ExtractToDirectory($ReleaseZip, $temp)

$larp = Join-Path $temp 'Larp'
if (-not (Test-Path -LiteralPath $larp)) {
    $candidates = Get-ChildItem -LiteralPath $temp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'bin\larp.exe') }
    if ($candidates.Count -eq 1) { $larp = $candidates[0].FullName }
}
if (-not (Test-Path -LiteralPath (Join-Path $larp 'bin\larp.exe'))) {
    Write-Host '这个 ZIP 里找不到 bin\larp.exe —— 你下的是 UPDATE 包还是源码包？' -ForegroundColor Red
    Write-Host ('解压目录：' + $temp)
    exit 1
}
Write-Host ('  Larp 根目录：' + $larp) -ForegroundColor Green

Write-Host '=== 3/5 放入启动器 ===' -ForegroundColor Cyan
$exeDest = Join-Path $larp 'GTA6中文启动器.exe'
Copy-Item -LiteralPath $launcherExe -Destination $exeDest -Force
Write-Host ('  ' + (Split-Path -Leaf $exeDest) + '  (' + [math]::Round((Get-Item -LiteralPath $exeDest).Length / 1KB, 1) + ' KB)') -ForegroundColor Green

Write-Host '=== 4/5 放入中文文档（不含脚本/源码）===' -ForegroundColor Cyan
$docDest = Join-Path $larp 'zh-cn'
if (Test-Path -LiteralPath $docDest) { Remove-Item -LiteralPath $docDest -Recurse -Force }
New-Item -ItemType Directory -Force -Path $docDest | Out-Null

# 只拷文档与图片：docs\、assets\、README.md、AUTHOR.md、MAINTAINING.md
$copied = 0
foreach ($file in @('README.md', 'AUTHOR.md', 'MAINTAINING.md')) {
    $from = Join-Path $zhcn $file
    if (Test-Path -LiteralPath $from) {
        Copy-Item -LiteralPath $from -Destination (Join-Path $docDest $file) -Force
        $copied++
    }
}
foreach ($sub in @('docs', 'assets')) {
    $from = Join-Path $zhcn $sub
    if (-not (Test-Path -LiteralPath $from)) { continue }
    $to = Join-Path $docDest $sub
    New-Item -ItemType Directory -Force -Path $to | Out-Null
    foreach ($file in Get-ChildItem -LiteralPath $from -File) {
        Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $to $file.Name) -Force
        $copied++
    }
}
Write-Host ('  已复制 ' + $copied + ' 个文档文件 -> Larp\zh-cn\') -ForegroundColor Green
if (Test-Path -LiteralPath (Join-Path $docDest 'tools')) {
    Write-Host '  警告：文档目录里出现了 tools\，发布包不应包含脚本。' -ForegroundColor Yellow
}

Write-Host '=== 5/5 重新打包（UTF-8 文件名）===' -ForegroundColor Cyan
if (Test-Path -LiteralPath $outZip) { Remove-Item -LiteralPath $outZip -Force }
$zip = [IO.Compression.ZipFile]::Open($outZip, 'Create', [Text.Encoding]::UTF8)
try {
    $rootName = Split-Path -Leaf $larp
    foreach ($file in Get-ChildItem -LiteralPath $larp -Recurse -File) {
        $rel = $file.FullName.Substring($larp.Length + 1).Replace('\', '/')
        $entryName = $rootName + '/' + $rel
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $entryName, [IO.Compression.CompressionLevel]::Optimal)
    }
}
finally {
    $zip.Dispose()
}

$hash = (Get-FileHash -LiteralPath $outZip -Algorithm SHA256).Hash
$sizeMb = [math]::Round((Get-Item -LiteralPath $outZip).Length / 1MB, 1)
Write-Host ''
Write-Host '打包完成：' -ForegroundColor Green
Write-Host ('  文件：' + $outZip)
Write-Host ('  大小：' + $sizeMb + ' MB')
Write-Host ('  SHA-256：' + $hash)
Write-Host ''
Write-Host '网盘说明里建议写上：版本号、SHA-256、更新时间。' -ForegroundColor Gray
Write-Host ('  Get-FileHash .\' + $Name + ' -Algorithm SHA256')

if (-not $KeepTemp) {
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
else {
    Write-Host ('  临时目录保留在：' + $temp) -ForegroundColor Gray
}
exit 0
