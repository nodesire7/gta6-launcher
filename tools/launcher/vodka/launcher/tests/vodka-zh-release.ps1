# Windows PowerShell. Validate the release protocol without executing a downloaded engine.
param(
    [Parameter(Mandatory)][string]$Helper,
    [string]$OfficialZip,
    [switch]$Live
)
$ErrorActionPreference = 'Stop'
$dll = [Reflection.Assembly]::LoadFrom((Resolve-Path -LiteralPath $Helper).Path)
$zh = $dll.GetType('LarpZhLauncher.VodkaZh', $true)
$flags = [Reflection.BindingFlags]'Static,NonPublic'
$parser = $zh.GetMethod('ReadRelease', $flags)
$packType = $zh.GetNestedType('Pack', 'NonPublic')
$pack = [Activator]::CreateInstance($packType, $true)
$pack.Version = '0.9.2'
$pack.OfficialSha = 'a' * 64
$tag = 'vodka-zh-0.9.2'
$name = $tag + '-' + $pack.OfficialSha + '.exe'
$url = "https://github.com/nodesire7/gta6-launcher/releases/download/$tag/$name"
$asset = @{ name=$name; state='uploaded'; digest=('sha256:' + ('b' * 64)); size=39400000; browser_download_url=$url }
$release = @{ tag_name=$tag; draft=$false; prerelease=$true; assets=@($asset) }
function Test-OverlayManifest([bool]$Valid) {
    $ok = $false
    $data = ConvertTo-Json -InputObject $release -Compress -Depth 5
    try { $null = $parser.Invoke($null,@($pack,$data.ToString())); $ok = $true }
    catch { if ($Valid) { throw } }
    if ($ok -ne $Valid) { throw "Unexpected manifest result for $data" }
}
Test-OverlayManifest $true
if ($pack.DownloadUrl -cne $url -or $pack.RuntimeSha -cne ('b' * 64) -or $pack.RuntimeSize -ne $asset.size) {
    throw 'Wrong runtime pairing'
}
foreach ($bad in @(@{ name='vodka-zh-0.9.2.exe' }, @{ state='new' }, @{ digest='sha256:1234' },
    @{ browser_download_url='https://example.org/unknown.exe' }, @{ size=0 }, @{ size=134217729 })) {
    $copy = $asset.Clone()
    foreach ($key in $bad.Keys) { $copy[$key]=$bad[$key] }
    $release.assets = @($copy)
    Test-OverlayManifest $false
}
$release.assets = @($asset,$asset)
Test-OverlayManifest $false
$release.assets = @($asset)
$release.draft = $true
Test-OverlayManifest $false
$release.draft = $false
$release.tag_name = 'vodka-zh-0.9.3'
Test-OverlayManifest $false
Write-Output 'PASS release and digest bound to a single matching asset, rejected wrong tag, draft, host, sizes, state and duplicates'
$htmlParser = $zh.GetMethod('ReadAssetPage', $flags)
$row = '<li><a href="' + ([Uri]$url).AbsolutePath + '">runtime</a><span>sha256:' + ('c' * 64) + '</span></li>'
$other = $row.Replace($name, 'another.exe').Replace('c' * 64, 'a' * 64)
$null = $htmlParser.Invoke($null,@($pack,($other+$row)))
if ($pack.DownloadUrl -ne $url -or $pack.RuntimeSha -ne ('c' * 64)) { throw 'Wrong release page asset or hash' }
foreach ($invalid in @($other, ($row+$row), ($other+$row.Replace('sha256:', '')), $row.Replace('</li>', (' sha256:' + ('d' * 64) + '</li>')))) {
    $accepted = $false
    try { $null = $htmlParser.Invoke($null,@($pack,$invalid.ToString())); $accepted = $true } catch { }
    if ($accepted) { throw 'Accepted an invalid public asset row' }
}
Write-Output 'PASS anonymous API fallback binds the unique release row to the correct SHA-256'
if (!$Live) { return }
if (!$OfficialZip -or $dll.GetManifestResourceInfo('VodkaZhRuntime091')) {
    throw 'For a real download, provide the official 0.9.1 ZIP and build GbtTools without embedded packs.'
}
if ((Get-FileHash -LiteralPath $OfficialZip).Hash -ne '4d03d6493c246b33a69490f38fe852b56cd525ea1ff137b9d4b28b870410e068') {
    throw 'Unexpected official ZIP'
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$parent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$root = Join-Path $parent ('gbt-zh-live-' + [Guid]::NewGuid().ToString('N'))
$originalLocal = $env:LOCALAPPDATA
try {
    $env:LOCALAPPDATA = Join-Path $root 'local'
    $dir = Join-Path $root 'VODKA'
    $null = [IO.Directory]::CreateDirectory($dir)
    $zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $OfficialZip).Path)
    try {
        foreach ($file in 'vodka.exe','CHANGELOG.md') {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($file),(Join-Path $dir $file))
        }
    } finally { $zip.Dispose() }
    $original = (Get-FileHash -LiteralPath (Join-Path $dir 'vodka.exe')).Hash
    $zh.GetMethod('Require').Invoke($null,@($dir.ToString(),$null))
    $localized = Join-Path $dir 'vodka-zh.exe'
    $hash = (Get-FileHash -LiteralPath $localized).Hash
    [IO.File]::WriteAllText($localized,'stale')
    $used = $zh.GetMethod('Ensure').Invoke($null,@($dir.ToString(),$null,$null))
    if ($used -ne $localized -or (Get-FileHash -LiteralPath $localized).Hash -ne $hash -or
        (Get-FileHash -LiteralPath (Join-Path $dir 'vodka.exe')).Hash -ne $original) { throw 'Offline repair failed' }
    Write-Output "PASS dynamic runtime release, validated official engine and offline restoration ($hash)"
} finally {
    $env:LOCALAPPDATA = $originalLocal
    if ((Split-Path $root -Parent) -eq $parent -and (Split-Path $root -Leaf) -match '^gbt-zh-live-[a-f0-9]{32}$') {
        if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
    }
}
