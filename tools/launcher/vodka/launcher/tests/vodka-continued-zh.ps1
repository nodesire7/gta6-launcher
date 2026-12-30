# Windows PowerShell 5.1. Exercise the actual runtime-selection code offline.
# Use a verified release ZIP and its matching Chinese asset. No executable is run.
param(
    [Parameter(Mandatory)][string]$Helper,
    [Parameter(Mandatory)][string]$OfficialZip,
    [Parameter(Mandatory)][string]$Localized
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$assembly = [Reflection.Assembly]::LoadFrom((Resolve-Path -LiteralPath $Helper).Path)
$runtime = $assembly.GetType('LarpZhLauncher.VodkaContinuedRuntime', $true)
$overlay = $assembly.GetType('LarpZhLauncher.VodkaContinuedZh', $true)
$ensure = $overlay.GetMethod('Ensure')
$status = $overlay.GetMethod('Status')
$stamp = $runtime.GetMethod('BuildStamp', [Reflection.BindingFlags]'Static,NonPublic')
function Get-Sha([string]$Path) {
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}
$previous = $env:LOCALAPPDATA
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('gbt-continued-zh-' + [guid]::NewGuid().ToString('N'))
$null = [IO.Directory]::CreateDirectory($scratch)
try {
    $env:LOCALAPPDATA = $scratch
    [string]$root = Join-Path $scratch 'VODKA-CONTINUED'
    $null = [IO.Directory]::CreateDirectory($root)
    $zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $OfficialZip).Path)
    try {
        foreach ($file in 'vodka-continued.exe', 'CHANGELOG.md') {
            $entry = $zip.GetEntry($file)
            if (!$entry -or $entry.Length -gt 128MB) { throw "Invalid release entry: $file" }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $root $file))
        }
    } finally { $zip.Dispose() }

    [string]$official = Join-Path $root 'vodka-continued.exe'
    $officialSha = Get-Sha $official
    $version = $runtime.GetMethod('Version').Invoke($null, @($root)).TrimStart('v')
    if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Not a stable version' }
    if ([version]$version -ge [version]'1.1.4') {
        [string]$stage = Join-Path $scratch 'release'
        [string]$archivePath = (Resolve-Path -LiteralPath $OfficialZip).Path
        $unpack = $runtime.GetMethod('Unpack', [Reflection.BindingFlags]'Static,NonPublic')
        $unpack.Invoke($null, @($archivePath, $stage))
        foreach ($item in 'vodka-native.exe', 'hustler_game.dll', 'hustler.exe', 'shadermaker.exe', 'packtool.exe') {
            if (!(Test-Path -LiteralPath (Join-Path $stage "native\$item") -PathType Leaf)) { throw "Missing $item" }
        }
        [IO.File]::WriteAllText((Join-Path $stage 'CHANGELOG.md'), "## $version Beta 3")
        if ($runtime.GetMethod('Version').Invoke($null, @($stage)) -ne "v$version-beta.3") { throw 'Beta misidentified as stable' }
        Write-Output 'PASS Native release payload and Beta identification'
    }
    $name = "vodka-continued-zh-$version-$officialSha.exe"
    if ([IO.Path]::GetFileName($Localized) -cne $name) { throw 'Incorrect release asset name' }

    # Recreate a successful download receipt against the official executable.
    $dir = Join-Path $scratch 'GBTGame\Launcher\vodka-continued-zh'
    $cache = Join-Path $dir $version
    $null = [IO.Directory]::CreateDirectory($cache)
    $cacheFile = Join-Path $cache "vodka-continued-zh-$version.exe"
    Copy-Item -LiteralPath $Localized -Destination $cacheFile
    $sha = Get-Sha $cacheFile
    $receipt = Join-Path $cache "$name.verified"
    $size = (Get-Item -LiteralPath $cacheFile).Length
    [IO.File]::WriteAllText($receipt, "$sha $size", [Text.Encoding]::ASCII)
    $userFile = Join-Path $dir 'zh-CN.user.tsv'
    $custom = "Performance overlay key" + [char]9 + "custom-label"
    [IO.File]::WriteAllText($userFile, $custom)
    [string]$target = Join-Path $root 'vodka-continued-zh.exe'
    [IO.File]::WriteAllText($target, 'obsolete runtime')
    $vars = [System.Collections.Generic.Dictionary[string,string]]::new()
    $selected = $ensure.Invoke($null, @($root, $vars, $null))
    if ($selected -ne $target -or (Get-Sha $target) -ne $sha -or $vars['LARP_LANGUAGE'] -cne 'zh-CN' -or
        $vars['LARP_ZH_OVERLAY'] -ne (Join-Path $dir 'zh-CN.tsv')) { throw 'Did not select the localized runtime' }
    $table = [IO.File]::ReadAllLines($vars['LARP_ZH_OVERLAY'])
    if ($table.Count -lt 2800 -or $table[0] -cne $custom -or [IO.File]::ReadAllText($userFile) -cne $custom) {
        throw 'The launcher dictionary or user edits were lost'
    }
    if (!$status.Invoke($null, @($root)).ready) { throw 'Overlay status not ready' }
    $id = $stamp.Invoke($null, @($target))
    if ($id.Substring(0, 12) -ne $stamp.Invoke($null, @($official)).Substring(0, 12)) {
        throw 'Mismatched build ID'
    }
    Write-Output "PASS Continued $version local overlay $id with $($table.Count) rows and user override"

    # A stale/incorrect receipt must never authorize a mismatched executable.
    [IO.File]::WriteAllText($receipt, (('0' * 64) + " $size"), [Text.Encoding]::ASCII)
    [IO.File]::WriteAllText($target, 'incorrect runtime')
    [IO.File]::WriteAllText($cacheFile, 'incorrect cached runtime')
    $vars.Clear()
    $resource = 'VodkaContinuedZhRuntime' + $version.Replace('.', '')
    $embedded = $assembly.GetManifestResourceNames() -contains $resource
    $require = $overlay.GetMethod('Require')
    $lock = [IO.File]::Open((Join-Path $cache "$officialSha.repair-lock"), 'OpenOrCreate', 'ReadWrite', 'None')
    try {
        try {
            $require.Invoke($null, @($root, $null))
            throw 'Duplicate repair was allowed'
        } catch {
            if ($_.Exception.GetBaseException().GetType().Name -ne 'ZhRepairException') { throw }
        }
        # A Play request must complete offline even while the repair is locked.
        $selected = $ensure.Invoke($null, @($root, $vars, $null))
        if ($embedded) {
            if ($selected -ne $target -or (Get-Sha $target) -ne $sha -or (Get-Sha $cacheFile) -ne $sha -or
                !$status.Invoke($null, @($root)).ready) { throw 'Embedded runtime recovery failed' }
            Write-Output 'PASS corrupt cache restored from verified embedded translation while repair locked'
        } elseif ($selected -ne $official -or $vars.Count -ne 0 -or $status.Invoke($null, @($root)).ready) {
            throw 'Invalid receipt accepted'
        }
        if ((Get-Sha $official) -ne $officialSha) { throw 'Official runtime changed' }
    } finally { $lock.Dispose() }
    Write-Output 'PASS invalid receipt rejected, official file intact, duplicate repair declined'
}
finally {
    $env:LOCALAPPDATA = $previous
    $item = Get-Item -LiteralPath $scratch
    if ($item.FullName -ne [IO.Path]::GetFullPath($scratch) -or
        $item.Name -notmatch '^gbt-continued-zh-[0-9a-f]{32}$' -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Unexpected temporary directory'
    }
    Remove-Item -LiteralPath $item.FullName -Recurse -Force
}
