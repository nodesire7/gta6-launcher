# Native is shipped in the same official ZIP, but uses its own renderer DLL.
# Hash every file used in the isolated copy, including the helper programs.
function Get-NativeOverlayHashes([string]$Archive) {
    $names = @('README.md', 'NOTICE.md', 'CREDITS.md', 'THIRD-PARTY-LICENSES.txt',
        'vodka-native.exe', 'hustler.exe', 'hustler_game.dll', 'shadermaker.exe', 'packtool.exe')
    $zip = [IO.Compression.ZipFile]::OpenRead($Archive)
    $files = [ordered]@{}
    try {
        $native = @($zip.Entries | Where-Object { $_.FullName.StartsWith('native/', [StringComparison]::OrdinalIgnoreCase) -and $_.Name })
        if ($native.Count -ne $names.Count) { throw 'Native package layout changed. Review the runtime files before publishing.' }
        foreach ($name in $names) {
            $entry = @($native | Where-Object { $_.FullName -ceq "native/$name" })
            if ($entry.Count -ne 1 -or $entry[0].Length -le 0 -or $entry[0].Length -gt 64MB) {
                throw "Missing or invalid native/$name"
            }
            $stream = $entry[0].Open()
            try {
                $files[$name] = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)).ToLowerInvariant()
            } finally { $stream.Dispose() }
        }
    } finally { $zip.Dispose() }
    return $files
}

function New-NativeOverlayPackage([string]$Path, [string]$Dll, [string]$Version, [string]$Core, $Files) {
    if ((Get-Item -LiteralPath $Dll).Length -gt 64MB) { throw 'Unexpected DLL size.' }
    $localized = Get-OverlaySha256 $Dll
    $bytes = [IO.File]::ReadAllBytes($Dll)
    $text = [Text.Encoding]::ASCII.GetString($bytes)
    $pe = [BitConverter]::ToInt32($bytes, 0x3c)
    if ($localized -eq $Files['hustler_game.dll'] -or !$text.StartsWith('MZ') -or
        [BitConverter]::ToUInt32($bytes, $pe) -ne 0x4550 -or [BitConverter]::ToUInt16($bytes, $pe + 4) -ne 0x8664 -or
        !([BitConverter]::ToUInt16($bytes, $pe + 22) -band 0x2000) -or
        !$text.Contains('hustler_start') -or !$text.Contains('LARP_ZH_OVERLAY')) {
        throw 'Expected a localized x64 hustler_game.dll with the Native entry point.'
    }
    $manifest = [ordered]@{schema=1; version=$Version; core=$Core; localized=$localized; files=$Files}
    $zip = [IO.Compression.ZipFile]::Open($Path, [IO.Compression.ZipArchiveMode]::Create)
    try {
        $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $Dll, 'hustler_game.dll')
        $writer = [IO.StreamWriter]::new($zip.CreateEntry('manifest.json').Open(), [Text.UTF8Encoding]::new($false))
        try { $writer.Write(($manifest | ConvertTo-Json -Compress -Depth 3)) } finally { $writer.Dispose() }
    } finally { $zip.Dispose() }
}

function Invoke-NativeOverlayBuild([string]$Source, [string]$Work, [string]$Toolchain) {
    # Native has a separate Cargo workspace and CPU baseline. Do not inherit Legacy's x86-64-v3 flags.
    $dxc = $env:DXC
    if (!$dxc) {
        $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
        $dxc = Get-ChildItem -Path "$kits/*/x64/dxc.exe" -ErrorAction SilentlyContinue |
            Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
    }
    if (!$dxc) { $dxc = (Get-Command dxc.exe -CommandType Application -ErrorAction Stop).Source }
    $cargoHome = $env:CARGO_HOME ?? (Join-Path $HOME '.cargo')
    $target = Join-Path $Work 'native-target'
    $save = $env:DXC, $env:CARGO_TARGET_DIR, $env:CARGO_ENCODED_RUSTFLAGS, $env:CFLAGS_x86_64_pc_windows_msvc, $env:CXXFLAGS_x86_64_pc_windows_msvc
    Push-Location -LiteralPath $Source
    try {
        $env:DXC = $dxc
        $env:CARGO_ENCODED_RUSTFLAGS = @(
            "--remap-path-prefix=$HOME=home"
            "--remap-path-prefix=$cargoHome=cargo"
            "--remap-path-prefix=$Source=vodka"
            "--remap-path-prefix=$target=target"
            '-Clink-arg=/PDBALTPATH:%_PDB%'
        ) -join [char]31
        $env:CARGO_TARGET_DIR = Join-Path $Work 'overlay-tests'
        cargo "+$Toolchain" test --locked -p larp-overlay | Out-Host
        Set-Location -LiteralPath (Join-Path $Source 'native')
        $env:CARGO_TARGET_DIR = $target
        $env:CFLAGS_x86_64_pc_windows_msvc = "/d1trimfile:$Source\"
        $env:CXXFLAGS_x86_64_pc_windows_msvc = $env:CFLAGS_x86_64_pc_windows_msvc
        cargo "+$Toolchain" build --release --locked --target x86_64-pc-windows-msvc -p hustler-game --lib | Out-Host
        cargo "+$Toolchain" test --release --locked --target x86_64-pc-windows-msvc -p hustler-pc --lib panels:: | Out-Host
        return Join-Path $target 'x86_64-pc-windows-msvc/release/hustler_game.dll'
    } finally {
        Pop-Location
        $env:DXC, $env:CARGO_TARGET_DIR, $env:CARGO_ENCODED_RUSTFLAGS, $env:CFLAGS_x86_64_pc_windows_msvc, $env:CXXFLAGS_x86_64_pc_windows_msvc = $save
    }
}
