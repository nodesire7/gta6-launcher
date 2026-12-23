# Exercise the installed C# helper against two official Windows release archives in a private fixture.
param(
    [Parameter(Mandatory)][string]$Helper,
    [Parameter(Mandatory)][string]$NewZip,
    [Parameter(Mandatory)][string]$OldZip,
    [Parameter(Mandatory)][string]$AgilityCore,
    [string]$NewTag = 'v0.9.1',
    [string]$OldTag = 'v0.9.0'
)
$ErrorActionPreference = 'Stop'
$dll = [Reflection.Assembly]::LoadFrom((Resolve-Path $Helper).Path)
$runtime = $dll.GetType('LarpZhLauncher.VodkaRuntime', $true)
$install = $runtime.GetMethod('InstallArchive')
$tempBase = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$fixture = Join-Path $tempBase ('gbt-release-qa-' + [Guid]::NewGuid().ToString('N'))
$target = [IO.Path]::Combine($fixture, 'VODKA')
$seed = Join-Path $fixture 'Larp/bin/D3D12'
function Assert-Value($ok, [string]$message) { if (!$ok) { throw $message } }
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Get-ReleaseFiles([string]$archive) {
    $zip = [IO.Compression.ZipFile]::OpenRead($archive)
    try {
        foreach ($entry in $zip.Entries) {
            if ($entry.Name -and $entry.FullName -match '^(shader-replace|licenses)/') {
                $entry.FullName
            }
        }
    }
    finally { $zip.Dispose() }
}
$originalLocal = $env:LOCALAPPDATA
try {
    $env:LOCALAPPDATA = Join-Path $fixture 'local'
    [IO.Directory]::CreateDirectory($seed) | Out-Null
    Copy-Item -LiteralPath $AgilityCore -Destination (Join-Path $seed 'D3D12Core.dll')
    $old = [IO.Path]::GetFullPath($OldZip)
    $new = [IO.Path]::GetFullPath($NewZip)
    $oldFiles = @(Get-ReleaseFiles $old)
    $newFiles = @(Get-ReleaseFiles $new)
    $null = $install.Invoke($null, @($target, $old, $OldTag, $null))
    $zh = Join-Path $target 'vodka-zh.exe'
    $dict = Join-Path $env:LOCALAPPDATA 'GBTGame/Launcher/vodka-zh/zh-CN.tsv'
    $first = (Get-FileHash -LiteralPath $zh).Hash
    $words = (Get-FileHash -LiteralPath $dict).Hash
    $custom = Join-Path (Split-Path $dict -Parent) 'zh-CN.user.tsv'
    [IO.File]::WriteAllText($custom, "Graphics`t自定义画面")
    $saved = @('data/progress.dat', 'cache/pipeline.bin', 'mods/player.asi', 'bindings.ini',
               'shader-replace/1111222233334444.pixel.dxil')
    foreach ($name in $saved) {
        $path = Join-Path $target $name
        [IO.Directory]::CreateDirectory((Split-Path $path -Parent)) | Out-Null
        [IO.File]::WriteAllText($path, 'user content')
    }
    # A different official build with the same version must not replace a working Chinese installation.
    $unpaired = Join-Path $fixture "different-build.zip"
    Copy-Item -LiteralPath $new -Destination $unpaired
    $zip = [IO.Compression.ZipFile]::Open($unpaired, [IO.Compression.ZipArchiveMode]::Update)
    try {
        $stream = $zip.GetEntry('vodka.exe').Open()
        try { $stream.Position = $stream.Length; $stream.WriteByte(1) } finally { $stream.Dispose() }
    } finally { $zip.Dispose() }
    $pending = $false
    try { $null = $install.Invoke($null, @($target, $unpaired.ToString(), $NewTag, $null)) }
    catch { if (!$_.Exception.ToString().Contains('[VODKA_ZH_PENDING]')) { throw }; $pending = $true }
    Assert-Value $pending 'Unpaired build should wait for explicit user choice'
    Assert-Value ($runtime.GetMethod('Version').Invoke($null, @($target)) -eq $OldTag) 'Unpaired upgrade changed current release'
    Assert-Value ((Get-FileHash -LiteralPath $zh).Hash -eq $first) 'Unpaired upgrade changed working Chinese binary'
    Assert-Value ((Get-FileHash -LiteralPath $dict).Hash -eq $words) 'Unpaired upgrade changed active dictionary'
    $null = $install.Invoke($null, @($target, $new, $NewTag, $null))
    Assert-Value ($runtime.GetMethod('Version').Invoke($null, @($target)) -eq $NewTag) 'Upgrade tag mismatch'
    Assert-Value ((Get-FileHash -LiteralPath $zh).Hash -ne $first) 'Old Chinese runtime was reused'
    Assert-Value ([IO.File]::ReadAllText($dict).Contains("Graphics`t自定义画面")) 'Custom overlay missing after upgrade'
    $customHash = (Get-FileHash -LiteralPath $dict).Hash
    Assert-Value ($customHash -ne $words) 'Dictionary was not rebuilt'
    $marker = Join-Path $target '.gbt-vodka-version'
    [IO.File]::WriteAllText($marker, $OldTag)
    Assert-Value ($runtime.GetMethod('Version').Invoke($null, @($target)) -eq $NewTag) 'Manual ZIP update hidden by stale marker'
    $changelog = Join-Path $target 'CHANGELOG.md'
    [IO.File]::Move($changelog, $changelog + '.held')
    Assert-Value ($runtime.GetMethod('Version').Invoke($null, @($target)) -eq $OldTag) 'Missing metadata did not fall back to marker'
    [IO.File]::Move($changelog + '.held', $changelog)
    foreach ($name in $newFiles) {
        Assert-Value (Test-Path -LiteralPath (Join-Path $target $name) -PathType Leaf) "Missing release file after update: $name"
    }
    $rejected = $false
    try { $null = $install.Invoke($null, @($target, $new, $OldTag, $NewTag)) }
    catch { $rejected = $true }
    Assert-Value $rejected 'Mismatched rollback build should be rejected'
    $null = $install.Invoke($null, @($target, $old, $OldTag, $NewTag))
    Assert-Value ($runtime.GetMethod('Version').Invoke($null, @($target)) -eq $OldTag) 'Rollback tag mismatch'
    Assert-Value ((Get-FileHash -LiteralPath $zh).Hash -eq $first) 'Incorrect Chinese build on rollback'
    Assert-Value ((Get-FileHash -LiteralPath $dict).Hash -eq $customHash) 'Dictionary changed on rollback'
    foreach ($name in $newFiles) {
        if ($name.StartsWith('shader-replace/') -and $oldFiles -notcontains $name) {
            Assert-Value (!(Test-Path -LiteralPath (Join-Path $target $name))) "Retired shader remains active: $name"
        }
    }
    foreach ($name in $oldFiles) {
        Assert-Value (Test-Path -LiteralPath (Join-Path $target $name) -PathType Leaf) "Missing release file after rollback: $name"
    }
    foreach ($name in $saved) {
        Assert-Value ([IO.File]::ReadAllText((Join-Path $target $name)) -ceq 'user content') "User file changed: $name"
    }
    Assert-Value (![bool]$runtime.GetMethod('IsPrevious').Invoke($null, @($NewTag, 'v0.4.14'))) 'Unpaired build accepted'
    Assert-Value (![bool]$runtime.GetMethod('IsPrevious').Invoke($null, @($NewTag, 'v0.6.3-rc1'))) 'Prerelease accepted'
    Write-Host "PASS $OldTag -> $NewTag -> $OldTag; build validation, shader retirement, and all five user files"
}
finally {
    $env:LOCALAPPDATA = $originalLocal
    $actual = [IO.Path]::GetFullPath($fixture)
    if ((Split-Path $actual -Parent) -eq $tempBase -and (Split-Path $actual -Leaf) -match '^gbt-release-qa-[a-f0-9]{32}$') {
        if (Test-Path -LiteralPath $actual) { Remove-Item -LiteralPath $actual -Recurse -Force }
    }
}
