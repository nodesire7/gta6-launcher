# 统一 zh-cn/ 目录下各类文件的编码与换行，避免中文乱码。
#
#   .ps1          UTF-8 with BOM + CRLF   （Windows PowerShell 5.1 没有 BOM 会把中文读成 GBK 乱码）
#   .cmd / .bat   UTF-8 without BOM + CRLF（脚本里第一行 chcp 65001 生效；BOM 会被 cmd 当命令回显）
#   .md / .ini / .json / .py / .json  UTF-8 without BOM + LF
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\normalize-encodings.ps1
#   powershell ... -File zh-cn\tools\normalize-encodings.ps1 -Check    # 只检查，不写回

[CmdletBinding()]
param(
    [switch]$Check
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$utf8Bom = New-Object System.Text.UTF8Encoding($true)

$rules = @{
    '.ps1'  = @{ bom = $true;  crlf = $true }
    '.cmd'  = @{ bom = $false; crlf = $true }
    '.bat'  = @{ bom = $false; crlf = $true }
    '.md'   = @{ bom = $false; crlf = $false }
    '.ini'  = @{ bom = $false; crlf = $false }
    '.json' = @{ bom = $false; crlf = $false }
    '.py'   = @{ bom = $false; crlf = $false }
    '.txt'  = @{ bom = $false; crlf = $false }
}

$problems = New-Object System.Collections.ArrayList
$files = Get-ChildItem -LiteralPath $root -Recurse -File | Where-Object {
    $rules.ContainsKey($_.Extension.ToLowerInvariant()) -and $_.FullName -notmatch '\\assets\\'
}

foreach ($file in $files) {
    $rule = $rules[$file.Extension.ToLowerInvariant()]
    $bytes = [IO.File]::ReadAllBytes($file.FullName)
    if ($bytes.Length -eq 0) { continue }

    $hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $text = (New-Object System.Text.UTF8Encoding($false)).GetString($bytes)
    if ($hasBom) { $text = $text.TrimStart([char]0xFEFF) }

    $hasCrlf = $text.Contains("`r`n")
    $hasLoneCr = [regex]::IsMatch($text, "`r(?!`n)")

    # 统一成 LF 内存形态，再按规则输出
    $text = $text -replace "`r`n", "`n"
    $text = $text -replace "`r", "`n"

    $wantCrlf = [bool]$rule.crlf
    $wantBom = [bool]$rule.bom
    $needsBom = ($wantBom -ne $hasBom)
    $needsEol = ($hasLoneCr -or ($wantCrlf -ne $hasCrlf))

    $rel = $file.FullName.Substring($root.Length + 1)
    if ($needsBom -or $needsEol) {
        [void]$problems.Add(('{0}  bom:{1}->{2}  crlf:{3}->{4}' -f $rel, $hasBom, $wantBom, $hasCrlf, $wantCrlf))
        if (-not $Check) {
            $out = $text
            if ($wantCrlf) { $out = $out -replace "`n", "`r`n" }
            [IO.File]::WriteAllText($file.FullName, $out, $(if ($wantBom) { $utf8Bom } else { $utf8NoBom }))
        }
    }
}

if ($problems.Count -eq 0) {
    Write-Host ('编码检查通过：' + $files.Count + ' 个文件全部符合规则。') -ForegroundColor Green
    exit 0
}

if ($Check) {
    Write-Host '以下文件编码不符合规则：' -ForegroundColor Yellow
    $problems | ForEach-Object { Write-Host ('  ' + $_) }
    exit 1
}

Write-Host ('已修正 ' + $problems.Count + ' 个文件：') -ForegroundColor Green
$problems | ForEach-Object { Write-Host ('  ' + $_) }
exit 0
