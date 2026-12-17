[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$OutFile,
    [switch]$RunTests,
    [string]$TestRelay
)
$ErrorActionPreference='Stop'
$version='0.6.1'
$expected='CB56E6D23A53651A406C8C777B998DA8B4CA7D3501DACE068B5763C99A2CBC5C'
$cache=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../obj/coop'))
$out=[IO.Path]::GetFullPath($OutFile)
if ($TestRelay) { $TestRelay=(Resolve-Path -LiteralPath $TestRelay).Path }
[IO.Directory]::CreateDirectory($cache) | Out-Null
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($out)) | Out-Null
$archive=Join-Path $cache "ViceHook-$version-windows-x64.zip"
if (!(Test-Path -LiteralPath $archive) -or (Get-FileHash -LiteralPath $archive).Hash -ne $expected) {
    $staged=Join-Path $cache ([guid]::NewGuid().ToString('N')+'.zip')
    try {
        Invoke-WebRequest -UseBasicParsing "https://github.com/0x000NULL/vicehook/releases/download/v$version/ViceHook-$version-windows-x64.zip" -OutFile $staged
        if ((Get-FileHash -LiteralPath $staged).Hash -ne $expected) { throw 'ViceHook SDK archive digest mismatch' }
        Copy-Item -LiteralPath $staged -Destination $archive -Force
    } finally {
        if (Test-Path -LiteralPath $staged) { Remove-Item -LiteralPath $staged }
    }
}
$work=Join-Path $cache ('build-'+[guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($work) | Out-Null
try {
    Expand-Archive -LiteralPath $archive -DestinationPath $work
    $sdk=Join-Path $work 'SDK'
    $finder=Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
    $studio=& $finder -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (!$studio) { throw 'Install the Visual Studio x64 C++ build tools.' }
    & (Join-Path $studio 'Common7/Tools/Launch-VsDevShell.ps1') -Arch amd64 -HostArch amd64 -SkipAutomaticLocation
    Push-Location -LiteralPath $work
    try {
        $flags=@('/nologo','/LD','/MT','/O2','/EHsc','/std:c++17','/utf-8',('/I'+(Join-Path $sdk 'inc')))
        & cl.exe @flags (Join-Path $PSScriptRoot 'plugin.cpp') /link /Brepro /INCREMENTAL:NO '/OUT:GBTCoop.asi' (Join-Path $sdk 'lib/ViceHook.lib') ws2_32.lib bcrypt.lib
        if ($LASTEXITCODE -ne 0) { throw 'GBTCoop.asi compilation failed.' }
        if ($RunTests -or $TestRelay) {
            & cl.exe @flags (Join-Path $PSScriptRoot 'tests/mock_host.cpp') /link /INCREMENTAL:NO '/OUT:ViceHook.dll'
            if ($LASTEXITCODE -ne 0) { throw 'Simulated SDK host compilation failed.' }
            foreach ($scenario in 'vehicle_world_test','combat_sdk') {
                $programFlags = @('/nologo','/MT','/O2','/EHsc','/std:c++17','/utf-8',('/I'+(Join-Path $sdk 'inc')))
                & cl.exe @programFlags (Join-Path $PSScriptRoot "tests/$scenario.cpp") /link /INCREMENTAL:NO ("/OUT:$scenario.exe")
                if ($LASTEXITCODE -ne 0) { throw "$scenario compilation failed." }
                & (Join-Path $work "$scenario.exe")
                if ($LASTEXITCODE -ne 0) { throw "$scenario failed." }
            }
            & python (Join-Path $PSScriptRoot 'tests/test_game_session.py') $work
            if ($LASTEXITCODE -ne 0) { throw 'GBT Co-op SDK/UDP regression failed.' }
            if (!$TestRelay) {
                $launcher=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../vodka/launcher'))
                $TestRelay=Join-Path $work 'test-relay.exe'
                $csc=Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
                & $csc /nologo /platform:x64 /codepage:65001 ('/out:'+$TestRelay) (Join-Path $launcher 'steam/GameTransport.cs') (Join-Path $launcher 'tests/steam-game-transport.cs')
                if ($LASTEXITCODE -ne 0) { throw 'Product bridge fixture compilation failed.' }
                & $TestRelay
                if ($LASTEXITCODE -ne 0) { throw 'Product bridge frame validation failed.' }
            }
            & python (Join-Path $PSScriptRoot 'tests/test_game_session.py') $work --relay $TestRelay
            if ($LASTEXITCODE -ne 0) { throw 'GBT Co-op Steam bridge regression failed.' }
        }
        Copy-Item -LiteralPath (Join-Path $work 'GBTCoop.asi') -Destination $out -Force
    } finally { Pop-Location }
} finally {
    if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($work)) -eq $cache -and (Test-Path -LiteralPath $work)) {
        Remove-Item -LiteralPath $work -Recurse -Force
    }
}
