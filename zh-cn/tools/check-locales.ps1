# 检查界面文案的翻译覆盖：中文有没有漏译、有没有和英文一模一样、有没有多余/失效的键。
#
# 只读，不改任何文件。上游新增界面文案后，中文翻译可能落后，用它一眼看出来。
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\check-locales.ps1
#   powershell ... -File zh-cn\tools\check-locales.ps1 -Locale zh-TW -Verbose
#
# 退出码：0 = 全部通过；1 = 有缺失或未翻译（可用于 CI）。

[CmdletBinding()]
param(
    # 要检查的语言，默认简体中文
    [string]$Locale = 'zh-CN',
    # 允许保留英文的键（专有名词/产品名），用逗号分隔
    [string[]]$AllowEnglish = @('look.start.mfg_unlocker.label', 'setting.reflex.label')
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$localesDir = Join-Path $repo 'locales'

if (-not (Test-Path -LiteralPath $localesDir)) {
    Write-Host ('找不到 locales 目录：' + $localesDir) -ForegroundColor Red
    exit 1
}

# 逐行解析 "key": "value"，避开 ConvertFrom-Json 在 Windows PowerShell 5.1 下的编码坑。
function Read-Catalog([string]$Path) {
    $text = [IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8)
    $map = [ordered]@{}
    foreach ($line in ($text -split "`n")) {
        $m = [regex]::Match($line, '^\s*"([^"]+)"\s*:\s*"(.*)"\s*,?\s*$')
        if ($m.Success) {
            $key = $m.Groups[1].Value
            # tag / name 是语言元数据，不是界面文案
            if ($key -eq 'tag' -or $key -eq 'name') { continue }
            $map[$key] = $m.Groups[2].Value
        }
    }
    return $map
}

$enPath = Join-Path $localesDir 'en.json'
$xxPath = Join-Path $localesDir ($Locale + '.json')
foreach ($p in @($enPath, $xxPath)) {
    if (-not (Test-Path -LiteralPath $p)) {
        Write-Host ('找不到语言文件：' + $p) -ForegroundColor Red
        exit 1
    }
}

$en = Read-Catalog $enPath
$xx = Read-Catalog $xxPath

Write-Host ('英文键数: ' + $en.Count + '    ' + $Locale + ' 键数: ' + $xx.Count) -ForegroundColor Gray

$missing = @($en.Keys | Where-Object { -not $xx.Contains($_) })
$extra = @($xx.Keys | Where-Object { -not $en.Contains($_) })

$same = @()
foreach ($key in $en.Keys) {
    if (-not $xx.Contains($key)) { continue }
    if ($xx[$key] -eq $en[$key] -and ($AllowEnglish -notcontains $key)) { $same += $key }
}

$ok = $true

if ($missing.Count -gt 0) {
    $ok = $false
    Write-Host ''
    Write-Host ('缺少翻译（' + $missing.Count + ' 条，游戏里会回退成英文）：') -ForegroundColor Yellow
    $missing | Sort-Object | ForEach-Object { Write-Host ('  - ' + $_) }
}

if ($extra.Count -gt 0) {
    Write-Host ''
    Write-Host ('多余/失效的键（' + $extra.Count + ' 条，上游已删除或改名）：') -ForegroundColor Yellow
    $extra | Sort-Object | ForEach-Object { Write-Host ('  + ' + $_) }
}

if ($same.Count -gt 0) {
    $ok = $false
    Write-Host ''
    Write-Host ('与英文一模一样（' + $same.Count + ' 条，疑似未翻译）：') -ForegroundColor Yellow
    $same | Sort-Object | ForEach-Object { Write-Host ('  = ' + $_ + '  ->  ' + $xx[$_]) }
}

if ($ok) {
    Write-Host ''
    Write-Host ($Locale + ' 翻译完整：' + $xx.Count + ' 条消息，无缺失、无未翻译。') -ForegroundColor Green
    exit 0
}

Write-Host ''
Write-Host '翻译不完整。若缺的是上游新加的文案，请在 locales 里补齐后再提交（或等上游补上）。' -ForegroundColor Yellow
exit 1
