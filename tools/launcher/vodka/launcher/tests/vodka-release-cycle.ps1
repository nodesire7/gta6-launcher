# Exercise the installed C# helper against two official Windows release archives in a private fixture.
param(
    [Parameter(Mandatory)][string]$Helper,
    [Parameter(Mandatory)][string]$NewZip,
    [Parameter(Mandatory)][string]$OldZip,
    [Parameter(Mandatory)][string]$AgilityCore,
    [string]$NewTag = 'v0.7.0',
    [string]$OldTag = 'v0.6.3'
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
try {
    [IO.Directory]::CreateDirectory($seed) | Out-Null
    Copy-Item -LiteralPath $AgilityCore -Destination (Join-Path $seed 'D3D12Core.dll')
    $old = [IO.Path]::GetFullPath($OldZip)
    $new = [IO.Path]::GetFullPath($NewZip)
    $null = $install.Invoke($null, @($target, $old, $OldTag, $null))
    $saved = @('data/progress.dat', 'cache/pipeline.bin', 'mods/player.asi', 'bindings.ini',
               'shader-replace/1111222233334444.pixel.dxil')
    foreach ($name in $saved) {
        $path = Join-Path $target $name
        [IO.Directory]::CreateDirectory((Split-Path $path -Parent)) | Out-Null
        [IO.File]::WriteAllText($path, 'user content')
    }
    $null = $install.Invoke($null, @($target, $new, $NewTag, $null))
    Assert-Value ($runtime.GetMethod('Version').Invoke($null, @($target)) -eq $NewTag) 'Upgrade tag mismatch'
    $marker = Join-Path $target '.gbt-vodka-version'
    [IO.File]::WriteAllText($marker, $OldTag)
    Assert-Value ($runtime.GetMethod('Version').Invoke($null, @($target)) -eq $NewTag) 'Manual ZIP update hidden by stale marker'
    $changelog = Join-Path $target 'CHANGELOG.md'
    [IO.File]::Move($changelog, $changelog + '.held')
    Assert-Value ($runtime.GetMethod('Version').Invoke($null, @($target)) -eq $OldTag) 'Missing metadata did not fall back to marker'
    [IO.File]::Move($changelog + '.held', $changelog)
    $optional = Join-Path $target 'shader-replace/nvidia-od/191ecaed66eea3b1.compute.dxil'
    Assert-Value (Test-Path -LiteralPath $optional) 'Missing optional NVIDIA shader after update'
    $rejected = $false
    try { $null = $install.Invoke($null, @($target, $new, $OldTag, $NewTag)) }
    catch { $rejected = $true }
    Assert-Value $rejected 'Mismatched rollback build should be rejected'
    $null = $install.Invoke($null, @($target, $old, $OldTag, $NewTag))
    Assert-Value ($runtime.GetMethod('Version').Invoke($null, @($target)) -eq $OldTag) 'Rollback tag mismatch'
    Assert-Value (!(Test-Path -LiteralPath $optional)) 'Retired optional shader remains active'
    foreach ($name in $saved) {
        Assert-Value ([IO.File]::ReadAllText((Join-Path $target $name)) -ceq 'user content') "User file changed: $name"
    }
    Assert-Value (![bool]$runtime.GetMethod('IsPrevious').Invoke($null, @($NewTag, 'v0.4.14'))) 'Unpaired build accepted'
    Assert-Value (![bool]$runtime.GetMethod('IsPrevious').Invoke($null, @($NewTag, 'v0.6.3-rc1'))) 'Prerelease accepted'
    Write-Host "PASS $OldTag -> $NewTag -> $OldTag; build validation, shader retirement, and all five user files"
}
finally {
    $actual = [IO.Path]::GetFullPath($fixture)
    if ((Split-Path $actual -Parent) -eq $tempBase -and (Split-Path $actual -Leaf) -match '^gbt-release-qa-[a-f0-9]{32}$') {
        if (Test-Path -LiteralPath $actual) { Remove-Item -LiteralPath $actual -Recurse -Force }
    }
}
