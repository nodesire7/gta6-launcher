$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path "$PSScriptRoot/obj/GbtTools.exe").Path
Add-Type -Path "$PSScriptRoot/input/TestControls.cs" -ReferencedAssemblies System.Windows.Forms,System.Drawing,System.Core,System.IO.Compression
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ('larp-controls-test-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot | Out-Null
try {
    [TestControls]::Run($exe, $testRoot)
    & python "$PSScriptRoot/garage/test_plugin.py"
    if ($LASTEXITCODE -ne 0) { throw 'Garage plugin integration tests failed.' }
    Write-Host 'Keyboard, SDL controller, MOD, proxy and Menyoo ABI tests passed.'
} finally {
    if ((Split-Path -Parent ([IO.Path]::GetFullPath($testRoot))).TrimEnd('\') -eq ([IO.Path]::GetTempPath()).TrimEnd('\') -and (Split-Path -Leaf $testRoot) -match '^larp-controls-test-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $testRoot -Recurse -Force
    }
}
