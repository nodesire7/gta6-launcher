# Windows PowerShell 5.1. Exercise the production Forgejo updater without opening
# the launcher, changing installed games or running any downloaded executable.
param([string]$Helper, [switch]$Live, [switch]$Download)
$ErrorActionPreference = 'Stop'
if ($Helper) {
    $dll = [Reflection.Assembly]::LoadFrom((Resolve-Path -LiteralPath $Helper).Path)
} else {
    # Compile from source in memory for tests before bundling the full Tauri app.
    $root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
    $files = @((Get-ChildItem -LiteralPath $root -Filter '*.cs' -File).FullName)
    $files += @('input/InputProfile.cs','input/InputProfileManager.cs','input/PadDevice.cs',
        'input/InputDiagram.cs','input/BindingEditor.cs','garage/GarageAddon.cs') |
        ForEach-Object { Join-Path $root $_ }
    $opts = New-Object System.CodeDom.Compiler.CompilerParameters
    $opts.GenerateInMemory = $true
    $opts.CompilerOptions = '/codepage:65001 /optimize+ /platform:x64'
    foreach ($name in 'System','System.Core','System.Drawing','System.Windows.Forms','System.IO.Compression',
            'System.IO.Compression.FileSystem','System.Management','System.Web.Extensions','System.Security') {
        [void]$opts.ReferencedAssemblies.Add("$name.dll")
    }
    $compiler = New-Object Microsoft.CSharp.CSharpCodeProvider
    try { $build = $compiler.CompileAssemblyFromFile($opts, [string[]]$files) }
    finally { $compiler.Dispose() }
    if ($build.Errors.HasErrors) { throw (($build.Errors | ForEach-Object ToString) -join [Environment]::NewLine) }
    $dll = $build.CompiledAssembly
}
$runtime = $dll.GetType('LarpZhLauncher.VodkaRuntime', $true)
$flags = [Reflection.BindingFlags]'Static,NonPublic'
$parse = $runtime.GetMethod('PackageDigest', $flags)
$pin = 'c748557fd805ee45d5ee331cae6b08790b490f0882333018be9ce4759eaa437e'
$tag = 'v0.9.0'
$line = "$pin  vodka-win64.zip"
$nl = [Environment]::NewLine
if ($parse.Invoke($null,@("$pin  VODKA-Setup.exe$nl$line$nl",$tag)) -cne $pin) { throw 'Wrong checksum' }
foreach ($bad in @("$line$nl$line", "$line.bak", ('f'*64 + '  vodka-win64.zip'), '')) {
    $accepted = $false
    try { $null = $parse.Invoke($null,@($bad,$tag)); $accepted = $true }
    catch { if ($_.Exception.GetBaseException() -isnot [IO.InvalidDataException]) { throw } }
    if ($accepted) { throw 'Malformed or mismatching checksum accepted' }
}
Write-Output 'PASS release manifest, exact filename, duplicate and pinned digest checks'
if ($Live -or $Download) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $latest = $runtime.GetMethod('Latest')
    $current = $latest.Invoke($null, @($null,20000,$null))
    $fixed = $latest.Invoke($null, @($null,20000,$tag))
    if (!$current.Stable -or $current.Tag -notmatch '^v\d+\.\d+\.\d+$' -or $fixed.Tag -ne $tag -or
        $fixed.Digest -ne $pin -or $fixed.AssetSize -ne 26358082 -or
        $fixed.UpdateUrl -notmatch '^https://git\.(vodka\.build|gtahub\.st)/skuza/vodka/releases/download/v0\.9\.0/vodka-win64\.zip$') {
        throw 'Unexpected hosted release'
    }
    $history = $runtime.GetMethod('Previous').Invoke($null, @($tag))
    if ($history[0].Tag -ne 'v0.8.1' -or $history.Tag -notcontains 'v0.6.3' -or
        @($history | Where-Object { !$_.Stable -or $_.Tag.Contains('-') }).Count) {
        throw 'Missing rollback version or unstable build offered'
    }
    Write-Output "PASS latest $($current.Tag), exact $tag and $($history.Count) stable rollback entries"
    if ($Download) {
        $method = $runtime.GetMethod('DownloadPackage', $flags)
        foreach ($release in @($fixed,$history[0])) {
            $path = [IO.Path]::GetTempFileName()
            try {
                $null = $method.Invoke($null, @($release,$path,$null))
                $expected = if ($release.Tag -eq $tag) { $pin } else { 'e12bd35aa927ef22825e6ae130b85f83de66baf06bf6e869c755f0d3662de040' }
                if ((Get-FileHash -LiteralPath $path).Hash -ne $expected) { throw 'Downloaded archive mismatch' }
                Write-Output "PASS verified $($release.Tag) archive"
            }
            finally { Remove-Item -LiteralPath $path -ErrorAction SilentlyContinue }
        }
    }
}
