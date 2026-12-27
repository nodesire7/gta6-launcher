# Windows PowerShell 5.1. Simulate adapters without reading hardware, user preferences or game files.
param([Parameter(Mandatory)][string]$Helper)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $Helper).Path))
$gpuType = $assembly.GetType('LarpZhLauncher.GpuInfo', $true)
$tracks = $assembly.GetType('LarpZhLauncher.Tracks', $true)
$flags = [Reflection.BindingFlags]'Static,Public,NonPublic'
$vendorOf = $gpuType.GetMethod('VendorOf', $flags)
$primary = $tracks.GetMethod('Recommended', $flags)
$secondary = $tracks.GetMethod('SecondaryRecommendation', $flags)

function New-GpuFixture([string]$Name) {
    $gpu = [Activator]::CreateInstance($gpuType)
    $gpu.Name = $Name
    $gpu.Vendor = $vendorOf.Invoke($null, @($Name))
    return $gpu
}

$nvidia = New-GpuFixture 'NVIDIA GeForce RTX 3080 Ti'
$amd = New-GpuFixture 'AMD Radeon RX 6800 XT'
$intel = New-GpuFixture 'Intel Arc A770'
$unknown = New-GpuFixture 'Unrecognized adapter'

function Assert-Recommendations($Gpu, [string]$First, [string]$Second = '') {
    # Unary comma preserves the single null argument when no adapter is detected.
    $main = $primary.Invoke($null, (,$Gpu))
    $backup = $secondary.Invoke($null, (,$Gpu))
    if ($main.Id -cne $First) { throw "Expected $First, received $($main.Id)" }
    if ($Second) {
        if (!$backup -or $backup.Id -cne $Second) { throw "Expected $Second as the alternative to $First" }
    } elseif ($null -ne $backup) { throw "Unexpected secondary choice for $First" }
}
Assert-Recommendations $nvidia 'vodka-continued' 'morebetter'
Assert-Recommendations $amd 'victory'
Assert-Recommendations $intel 'nvidia'
Assert-Recommendations $unknown 'nvidia'
Assert-Recommendations $null 'nvidia'
Write-Output 'PASS NVIDIA, AMD, Intel, unknown adapter and missing adapter recommendations'

$initial = $tracks.GetMethod('InitialTrack', $flags)
$installedType = $initial.GetParameters()[4].ParameterType
function Assert-InitialTrack($Gpu, [string]$Expected, [string[]]$Installed = @(), $Saved, $Manual, $Detected) {
    $predicate = { param($track) $Installed -ccontains $track.Id }.GetNewClosure()
    $isInstalled = [System.Management.Automation.LanguagePrimitives]::ConvertTo($predicate, $installedType)
    $actual = $initial.Invoke($null, @($Gpu, $Saved, $Manual, $Detected, $isInstalled))
    if ($actual -cne $Expected) { throw "Expected initial track $Expected, received $actual" }
}

# Empty installations, conflicting directory discovery, and partial installations.
Assert-InitialTrack $nvidia 'vodka-continued'
Assert-InitialTrack $amd 'victory'
Assert-InitialTrack $intel 'nvidia'
Assert-InitialTrack $null 'nvidia'
Assert-InitialTrack $intel 'vodka' -Installed 'vodka','nvidia' -Detected 'vodka'
Assert-InitialTrack $unknown 'morebetter' -Installed 'morebetter','nvidia' -Detected 'morebetter'
Assert-InitialTrack $nvidia 'vodka-continued' -Installed 'nvidia','morebetter','vodka-continued' -Detected 'nvidia'
Assert-InitialTrack $nvidia 'morebetter' -Installed 'vodka','morebetter' -Detected 'vodka'
Assert-InitialTrack $nvidia 'vodka' -Installed 'vodka' -Detected 'vodka'
Assert-InitialTrack $amd 'victory' -Installed 'vodka-rdna','victory' -Detected 'vodka-rdna'
Assert-InitialTrack $amd 'vodka-rdna' -Installed 'vodka-rdna','morebetter' -Detected 'vodka-rdna'

# A valid saved choice takes priority even if uninstalled. An explicit path outranks discovery.
Assert-InitialTrack $nvidia 'amd' -Saved 'amd' -Manual 'morebetter' -Installed 'morebetter','vodka-continued'
Assert-InitialTrack $amd 'vodka' -Saved 'vodka' -Installed 'victory'
Assert-InitialTrack $nvidia 'morebetter' -Manual 'morebetter' -Installed 'morebetter','vodka-continued'
Assert-InitialTrack $amd 'victory' -Saved 'trainer' -Installed 'victory'
Assert-InitialTrack $nvidia 'vodka-continued' -Saved 'invalid' -Installed 'vodka-continued'
Write-Output 'PASS first launch, installed alternatives, manual paths and saved choices'
