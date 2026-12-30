# Windows PowerShell 5.1. Exercise the built helper without starting any
# launcher, running a game, connecting to the network, or writing user data.
# Pass official assets to additionally verify/expand those local packages.
param(
    [Parameter(Mandatory)][string]$Helper,
    [string]$Darner,
    [string]$Tequila,
    [string]$SuspectLauncher,
    [string]$SuspectNative
)
$ErrorActionPreference = 'Stop'
$assembly = [Reflection.Assembly]::LoadFrom((Resolve-Path -LiteralPath $Helper).Path)
$catalog = $assembly.GetType('LarpZhLauncher.NativeCatalog', $true)
$package = $assembly.GetType('LarpZhLauncher.NativePackage', $true)
$valid = $assembly.GetType('LarpZhLauncher.NativeRelease', $true).GetMethod('Valid', [Reflection.BindingFlags]'NonPublic,Instance')
$start = $catalog.GetMethod('StartInfo', [Reflection.BindingFlags]'NonPublic,Static')
$all = $catalog.GetField('All').GetValue($null)
if (($all.Id | Sort-Object) -join ',' -cne 'darner,suspect-native,tequila') { throw 'Unexpected catalog' }
if (($all.Folder | Sort-Object -Unique).Count -ne $all.Count) { throw 'Directories must be distinct' }
if ([bool]$SuspectLauncher -ne [bool]$SuspectNative) { throw 'Supply both Suspect files' }
[string]$temp = Join-Path ([IO.Path]::GetTempPath()) ('gbt-native-' + [guid]::NewGuid().ToString('N'))
[string]$game = Join-Path $temp ('Game & ' + [char]0x6e38 + [char]0x620f)
[string]$target = Join-Path $game 'game_scarlett_master.exe'
$null = [IO.Directory]::CreateDirectory($game)
try {
    [IO.File]::WriteAllText($target, 'fixture')
    foreach ($item in $all) {
        [string]$dir = Join-Path $temp $item.Folder
        $plan = $start.Invoke($null, @($item, $dir, $game))
        if ($plan.FileName -cne (Join-Path $dir $item.Exe) -or $plan.WorkingDirectory -cne $dir) {
            throw "Invalid $($item.Id) executable or working directory"
        }
        $assets = @()
        switch ($item.Id) {
            'darner' {
                if ($plan.Arguments -cne ('--lang zh-CN run "' + $target + '"') -or !$plan.UseShellExecute -or
                    $plan.CreateNoWindow -or $plan.WindowStyle -ne 'Normal' -or $plan.RedirectStandardInput -or
                    $plan.RedirectStandardOutput -or $plan.RedirectStandardError) {
                    throw 'Darner must get an interactive console and the exact quoted game path'
                }
                foreach ($bad in @('', $temp, ($game + '" --console series-s'))) {
                    try {
                        $null = $start.Invoke($null, @($item, $dir, [string]$bad))
                        throw 'Accepted an invalid game path'
                    } catch {
                        if ($_.Exception.GetBaseException() -isnot [IO.IOException]) { throw }
                    }
                }
                if ($Darner) { $assets = @($Darner) }
            }
            'tequila' {
                if ($plan.Arguments -or $plan.UseShellExecute -or $plan.EnvironmentVariables['LARP_GAME_DIR'] -cne $game -or
                    $plan.EnvironmentVariables['LARP_DATA_DIR'] -cne (Join-Path $dir 'data') -or
                    $plan.EnvironmentVariables['LARP_CACHE_DIR'] -cne (Join-Path $dir 'cache') -or
                    $plan.EnvironmentVariables['LARP_MNK_BINDINGS'] -cne (Join-Path $dir 'bindings.ini')) {
                    throw 'Tequila should open its GUI with isolated defaults'
                }
                if ($Tequila) { $assets = @($Tequila) }
            }
            'suspect-native' {
                if ($plan.Arguments -or $plan.UseShellExecute -or $item.Files.Count -ne 2 -or
                    $item.Files[0].FileName -cne 'Suspect-Launcher.exe' -or
                    $item.Files[1].FileName -cne ('Suspect-Native-' + $item.Tag.TrimStart('v') + '.exe')) {
                    throw 'Suspect requires the official launcher and matching local Native bundle'
                }
                if ($SuspectLauncher) { $assets = @($SuspectLauncher, $SuspectNative) }
            }
        }
        if (Test-Path -LiteralPath $dir) { throw 'Building a command changed the installation' }
        Write-Output "PASS $($item.Id) isolated launch plan"
        if (!$assets.Count) { continue }
        if ($assets.Count -ne $item.Files.Count) { throw 'Incorrect asset count' }
        $null = [IO.Directory]::CreateDirectory($dir)
        for ($i = 0; $i -lt $assets.Count; $i++) {
            $file = $item.Files[$i]
            [string]$source = (Resolve-Path -LiteralPath $assets[$i]).Path
            if ((Get-Item -LiteralPath $source).Length -ne $file.Size -or
                !$package.GetMethod('Match').Invoke($null, @($source, $file.Sha))) { throw "Bad package $source" }
            if ($file.Archive) {
                $package.GetMethod('Extract').Invoke($null, @($source, $dir))
            } else {
                [IO.File]::Copy($source, (Join-Path $dir $file.FileName))
            }
        }
        if (!$valid.Invoke($item, @($dir, $true))) { throw "Invalid install: $($item.Id)" }
        [string]$check = if ($item.Id -eq 'tequila') { 'native\tequila_native.dll' } else { $item.Files[-1].FileName }
        [IO.File]::WriteAllText((Join-Path $dir $check), 'damaged')
        if ($valid.Invoke($item, @($dir, $true))) { throw "Damaged file accepted: $check" }
        Write-Output "PASS $($item.Id) official package and corruption check"
    }
    if ([IO.File]::ReadAllText($target) -cne 'fixture' -or [IO.Directory]::GetFileSystemEntries($game).Length -ne 1) {
        throw 'Game files changed'
    }
} finally {
    if ([IO.Directory]::Exists($temp) -and [IO.Path]::GetDirectoryName($temp) -eq [IO.Path]::GetTempPath().TrimEnd('\') -and
        [IO.Path]::GetFileName($temp) -match '^gbt-native-[0-9a-f]{32}$') {
        [IO.Directory]::Delete($temp, $true)
    }
}
