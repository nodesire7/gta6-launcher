param(
    [Parameter(Mandatory)] [string] $SteamApiDll,
    [Parameter(Mandatory)] [string] $OutputDirectory
)
$ErrorActionPreference = 'Stop'
$launcher = (Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$helper = Join-Path $launcher 'obj/GbtTools.exe'
if (!(Test-Path -LiteralPath $helper -PathType Leaf)) { throw '请先运行 tools/launcher/build.ps1 生成联机组件校验工具。' }
$dll = (Resolve-Path -LiteralPath $SteamApiDll).Path
$expected = 'E6D9BAFB9A41E42FBA7B21553DB49F8719027AF3F0DEB23FF86CFC44D60E776D'
if ((Get-FileHash -LiteralPath $dll -Algorithm SHA256).Hash -ne $expected) {
    throw '需要 Steamworks.NET 2025.165.0 包里的原版 x64 steam_api64.dll。'
}
$build = Join-Path $launcher 'obj/steam480-experiment'
New-Item -ItemType Directory -Force -Path $build | Out-Null
$dest = [IO.Path]::GetFullPath($OutputDirectory)
$entry = Join-Path $PSScriptRoot 'experiment.py'
& python -m PyInstaller --noconfirm --onefile --console --noupx --log-level WARN --name 'Steam480直连实验' `
    --specpath $build --workpath (Join-Path $build 'build') --distpath $dest --icon (Join-Path $launcher 'app.ico') `
    --add-data "${dll};." --add-data "${helper};." $entry
exit $LASTEXITCODE
