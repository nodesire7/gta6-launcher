# Windows PowerShell 5.1. Offline test, no EngineHook executable is launched.
# Supply all four published ZIPs in one folder, keeping upstream filenames.
param([Parameter(Mandatory)][string]$Helper, [Parameter(Mandatory)][string]$Archives)
$ErrorActionPreference = 'Stop'
$asm = [Reflection.Assembly]::LoadFrom((Resolve-Path -LiteralPath $Helper).Path)
$type = $asm.GetType('LarpZhLauncher.EngineHookRuntime', $true)
$flags = [Reflection.BindingFlags]'Static,NonPublic'
$stage = $type.GetMethod('Stage', $flags)
$editions = $type.GetField('Editions', $flags).GetValue($null)
$vendor = $asm.GetType('LarpZhLauncher.GpuVendor', $true)
$nvidia = [Enum]::Parse($vendor,'Nvidia')
$amd = [Enum]::Parse($vendor,'Amd')
$root = Join-Path ([IO.Path]::GetTempPath()) ('gbt-enginehook-' + [guid]::NewGuid().ToString('N'))
[string]$dir = $root
[string]$game = Join-Path $root "Player's Game"
function Check-Status($gpu) {
    return $type.GetMethod('Status').Invoke($null, @($dir, $game, $gpu))
}
function Assert-Refused([string]$op, [string]$variant) {
    try {
        $null = $type.GetMethod('Run').Invoke($null, @($dir, $game, $op, $variant, $null))
    } catch {
        if ($_.Exception.GetBaseException() -is [IO.IOException] -or
            $_.Exception.GetBaseException() -is [ArgumentException]) { return }
        throw
    }
    throw "Unexpected success for $op $variant"
}
try {
    $null = [IO.Directory]::CreateDirectory($game)
    [IO.File]::WriteAllText((Join-Path $game 'game_scarlett_master.exe'), 'fixture')
    $s = Check-Status $nvidia
    if ($s.variants.Count -ne 4 -or $s.variants[0].id -ne 'nvidia' -or
        (Check-Status $amd).variants[0].id -ne 'amd') { throw 'GPU default mismatch' }
    Assert-Refused native-install '../invalid'
    $unknown = Join-Path $root 'EngineHook\zh'
    $null = [IO.Directory]::CreateDirectory($unknown)
    [IO.File]::WriteAllText((Join-Path $unknown 'owner.txt'), 'keep')
    Assert-Refused native-install zh
    if ([IO.File]::ReadAllText((Join-Path $unknown 'owner.txt')) -ne 'keep') { throw 'Overwrote unknown installation' }
    foreach ($id in 'zh','nvidia','standard','amd') {
        $item = $editions[[array]::IndexOf($editions.Id, $id)]
        [string]$zip = (Resolve-Path -LiteralPath (Join-Path $Archives ([IO.Path]::GetFileName($item.Url)))).Path
        [string]$target = Join-Path $root "EngineHook\$id"
        if ($id -eq 'zh') {
            [IO.File]::Move((Join-Path $unknown 'owner.txt'),(Join-Path $root 'owner.txt'))
        }
        $stage.Invoke($null, @($zip, $target, $item, $game))
        $null = $type.GetMethod('Run').Invoke($null, @($dir,$game,'native-verify',$id,$null))
        $status = Check-Status $item.Gpu
        $variant = $status.variants | Where-Object Id -eq $id
        if (!$variant.installed -or !$variant.canOpen -or $variant.canInstall -or $variant.canOpenData) { throw 'Initial state' }
        if (($id -eq 'zh' -or $id -eq 'standard') -and $status.variants[0].id -ne $id) { throw 'Prefer installed matching GPU' }
        $config = Join-Path $target 'enginehook.toml'
        $line = [IO.File]::ReadAllLines($config)[1]
        if (($line.Substring(11) | ConvertFrom-Json) -ne $game) { throw 'Incorrect game_dir' }
        $null = [IO.Directory]::CreateDirectory((Join-Path $target 'data\cache'))
        $marker = Join-Path $target 'data\cache\keep.txt'
        [IO.File]::WriteAllText($marker, 'keep')
        if (!((Check-Status $item.Gpu).variants | Where-Object Id -eq $id).canOpenData) { throw 'Missing data folder' }
        Assert-Refused native-install $id
        if ([IO.File]::ReadAllText($marker) -ne 'keep') { throw 'Existing data modified' }
        [IO.File]::AppendAllText($config, "cache_dir = 'E:\ExternalCache'")
        if (((Check-Status $item.Gpu).variants | Where-Object Id -eq $id).canOpenData) { throw 'External path followed' }
        $file = Join-Path $target 'dstorage.dll'
        [IO.File]::AppendAllText($file, 'tampered')
        Assert-Refused native-verify $id
        Write-Output "PASS EngineHook $id package and runtime integrity, isolated data and no overwrite"
    }
    if (([IO.Directory]::GetFileSystemEntries($game)).Length -ne 1) { throw 'Wrote to the game directory' }
} finally {
    if ([IO.Directory]::Exists($root)) { [IO.Directory]::Delete($root, $true) }
}
