# 把上游 gamingwithhomie/larp 的最新代码合并进当前分支，汉化内容不受影响。
#
# 本汉化没有修改上游任何文件（所有内容都在 zh-cn/ 下新增），所以正常情况是零冲突自动合并。
# 合并完会顺带跑一次编码校验和翻译覆盖检查。
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File zh-cn\tools\sync-upstream.ps1
#   powershell ... -File zh-cn\tools\sync-upstream.ps1 -Push          # 合并后推到 origin
#   powershell ... -File zh-cn\tools\sync-upstream.ps1 -UpstreamBranch main

[CmdletBinding()]
param(
    [string]$Remote = 'upstream',
    [string]$UpstreamRepo = 'https://github.com/gamingwithhomie/larp.git',
    [string]$UpstreamBranch = 'main',
    [switch]$Push,
    [switch]$SkipChecks
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)

function Invoke-Git([string[]]$GitArgs, [switch]$AllowFail) {
    $out = & git -C $repo @GitArgs 2>&1
    if ($LASTEXITCODE -ne 0 -and -not $AllowFail) {
        Write-Host ('git ' + ($GitArgs -join ' ') + ' 失败：') -ForegroundColor Red
        $out | ForEach-Object { Write-Host ('  ' + $_) }
        throw 'git failed'
    }
    return $out
}

Write-Host ''
Write-Host '=== 同步上游 ===' -ForegroundColor Cyan
Write-Host ('仓库：' + $repo)

$branch = (Invoke-Git @('rev-parse', '--abbrev-ref', 'HEAD')) -join ''
Write-Host ('当前分支：' + $branch)
if ($branch -ne 'zh-cn') {
    Write-Host '提示：汉化通常在 zh-cn 分支上维护。' -ForegroundColor Yellow
}

# 工作区必须是干净的，否则合并失败会把改动搅乱
$dirty = (Invoke-Git @('status', '--porcelain')) -join "`n"
if ($dirty.Trim()) {
    Write-Host '工作区有未提交的改动，先提交或 stash 再同步：' -ForegroundColor Red
    Write-Host $dirty
    exit 1
}

# 确保 upstream remote 存在
$remotes = (Invoke-Git @('remote')) -join "`n"
if ($remotes -notmatch ("(?m)^" + [regex]::Escape($Remote) + '$')) {
    Write-Host ('添加远程 ' + $Remote + ' -> ' + $UpstreamRepo)
    Invoke-Git @('remote', 'add', $Remote, $UpstreamRepo) | Out-Null
}

Write-Host '拉取上游…'
Invoke-Git @('fetch', '--prune', $Remote) | Out-Null

$target = $Remote + '/' + $UpstreamBranch
$behind = ((Invoke-Git @('rev-list', '--count', ('HEAD..' + $target))) -join '').Trim()
$ahead = ((Invoke-Git @('rev-list', '--count', ($target + '..HEAD'))) -join '').Trim()
Write-Host ('落后上游 ' + $behind + ' 个提交，领先 ' + $ahead + ' 个提交')

if ($behind -eq '0') {
    Write-Host '已经是最新的，无需合并。' -ForegroundColor Green
}
else {
    Write-Host ('合并 ' + $target + ' …')
    $mergeOut = Invoke-Git @('merge', '--no-edit', $target) -AllowFail
    $mergeOut | ForEach-Object { Write-Host ('  ' + $_) }
    if ($LASTEXITCODE -ne 0) {
        Write-Host ''
        Write-Host '合并出现冲突。本汉化只新增文件，正常不会冲突；如果冲突了，说明上游也动了同名路径：' -ForegroundColor Red
        $conflicts = (Invoke-Git @('diff', '--name-only', '--diff-filter=U')) -join "`n"
        Write-Host $conflicts
        Write-Host ''
        Write-Host '处理建议：' -ForegroundColor Yellow
        Write-Host '  1) 保留上游版本：git checkout --theirs <文件> && git add <文件>'
        Write-Host '  2) 想放弃合并：  git merge --abort'
        Write-Host '  3) 处理完再：    git commit'
        exit 1
    }
    Write-Host '合并完成。' -ForegroundColor Green
}

if (-not $SkipChecks) {
    Write-Host ''
    Write-Host '=== 编码校验 ===' -ForegroundColor Cyan
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'normalize-encodings.ps1') -Check
    $encCode = $LASTEXITCODE

    Write-Host ''
    Write-Host '=== 翻译覆盖检查 ===' -ForegroundColor Cyan
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'check-locales.ps1')
    $locCode = $LASTEXITCODE

    if ($encCode -ne 0) {
        Write-Host ''
        Write-Host '有文件编码不合规，运行 normalize-encodings.ps1 修正。' -ForegroundColor Yellow
    }
    if ($locCode -ne 0) {
        Write-Host ''
        Write-Host '上游新增了界面文案但中文没跟上（上面列出的键）。' -ForegroundColor Yellow
        Write-Host '这些键在游戏中会回退显示英文；可以等上游补翻，或自行补 locales 后提交。' -ForegroundColor Yellow
    }
}

if ($Push) {
    Write-Host ''
    Write-Host '=== 推送到 origin ===' -ForegroundColor Cyan
    Invoke-Git @('push', 'origin', $branch) | ForEach-Object { Write-Host ('  ' + $_) }
    Write-Host '已推送。' -ForegroundColor Green
}

Write-Host ''
Write-Host '同步结束。' -ForegroundColor Green
exit 0
