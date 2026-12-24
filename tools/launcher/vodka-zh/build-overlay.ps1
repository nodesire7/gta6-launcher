#Requires -Version 7.4
<#
.SYNOPSIS
Build a separate VODKA Chinese runtime for an official Windows release.
.EXAMPLE
pwsh -NoProfile -File build-overlay.ps1 -Tag v0.9.1 -WorkDir .\work -OutDir .\dist
.NOTES
Run on a disposable Windows x64 builder with Git, Rustup, Visual C++ and DXC.
Cargo builds upstream code. This job needs no credentials or publishing rights.
Both directories must be new or empty. No game installation is read or modified.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Tag,
    [Parameter(Mandatory)][string]$WorkDir,
    [Parameter(Mandatory)][string]$OutDir
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-StrictMode -Version Latest
if ($Tag -cnotmatch '\Av(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\z') {
    throw 'Expected a stable vMAJOR.MINOR.PATCH tag.'
}
$version = $Tag.Substring(1)
$toolchain = '1.99.1-x86_64-pc-windows-msvc'
$patch = Join-Path $PSScriptRoot 'vodka-zh-0.9.0.patch'
$dictionary = Join-Path $PSScriptRoot 'zh-CN.tsv'

function Get-OverlaySha256([string]$Path) {
    (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant()
}

function Get-OverlayBuildId([string]$Path) {
    $data = [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($Path))
    $ids = @([regex]::Matches($data, 'VODKA-BUILD-ID:([a-f0-9]{12}-[0-9]{14});') |
        ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
    if ($ids.Count -ne 1) { throw "Missing or ambiguous VODKA build ID in $Path" }
    return $ids[0]
}

function Get-OverlayRelease([string]$Directory, [string]$ReleaseTag) {
    # Fetch the source, manifest and package from a single forge per attempt.
    foreach ($forge in 'git.vodka.build', 'git.gtahub.st') {
        $repo = "https://$forge/skuza/vodka"
        $downloads = "$repo/releases/download/$ReleaseTag"
        $base = Join-Path $Directory $forge
        $source = Join-Path $base 'source'
        $null = New-Item -ItemType Directory -Path $base
        try {
            git -c credential.helper= clone --config core.autocrlf=false --depth 1 --single-branch --branch $ReleaseTag "$repo.git" $source
            foreach ($name in 'SHA256SUMS.txt', 'vodka-win64.zip') {
                Invoke-WebRequest -Uri "$downloads/$name" -OutFile (Join-Path $base $name) -MaximumRetryCount 2 -RetryIntervalSec 3
            }
            return $base
        } catch {
            if ($forge -eq 'git.gtahub.st') { throw }
            Write-Warning "Download failed on $forge. Retrying from GTA HUB."
        }
    }
}

function Confirm-OverlayRelease([string]$Release, [string]$Source, [string]$ReleaseTag, [string]$CheckDir) {
    $commit = git -C $Source rev-parse HEAD
    $tagCommit = git -C $Source log -1 --format=%H "refs/tags/$ReleaseTag" --
    $manifest = Get-Content -LiteralPath (Join-Path $Source 'launcher/package.json') -Raw | ConvertFrom-Json
    if ($commit -cnotmatch '\A[a-f0-9]{40}\z' -or $commit -cne $tagCommit -or "v$($manifest.version)" -cne $ReleaseTag) {
        throw 'Source tag, commit and launcher version must match.'
    }

    $archive = Join-Path $Release 'vodka-win64.zip'
    $checksums = Get-Content -LiteralPath (Join-Path $Release 'SHA256SUMS.txt') -Raw
    $hashes = [regex]::Matches($checksums, '(?m)^([a-fA-F0-9]{64})[ \t]+\*?vodka-win64\.zip\r?$')
    if ($hashes.Count -ne 1 -or (Get-OverlaySha256 $archive) -ne $hashes[0].Groups[1].Value) {
        throw 'Missing, ambiguous or incorrect SHA-256 for vodka-win64.zip.'
    }

    # Extract only the two known files. Never run the downloaded executables.
    $null = New-Item -ItemType Directory -Path $CheckDir
    $zip = [IO.Compression.ZipFile]::OpenRead($archive)
    try {
        foreach ($name in 'vodka.exe', 'vodka-launcher.exe') {
            $files = @($zip.Entries | Where-Object { $_.FullName -eq $name })
            if ($files.Count -ne 1 -or $files[0].Length -le 0 -or $files[0].Length -gt 128MB) {
                throw "Unexpected $name in package."
            }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($files[0], (Join-Path $CheckDir $name))
        }
    } finally { $zip.Dispose() }

    $engine = Join-Path $CheckDir 'vodka.exe'
    $launcher = Join-Path $CheckDir 'vodka-launcher.exe'
    # vodka.exe has no Windows version resource. The paired launcher does.
    $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($launcher)
    $current = "v$($info.FileMajorPart).$($info.FileMinorPart).$($info.FileBuildPart)"
    $id = Get-OverlayBuildId $engine
    if ($current -cne $ReleaseTag -or $info.FilePrivatePart -ne 0 -or
        (Get-OverlayBuildId $launcher) -cne $id -or $id -cnotmatch '\A([0-9a-f]{12})-[0-9]{14}\z') {
        throw 'Official package version or build id is invalid.'
    }
    # Upstream builds the Windows package first and only later tags that commit.
    # v0.9.2 is built from 91e3fde (recorded in the exe build id), while the tag
    # was placed one commit later on 330ec30. Build the overlay from the exact
    # commit named by the official exe, provided it is an ancestor of the tag.
    $buildPrefix = $Matches[1]
    if (!$commit.StartsWith($buildPrefix)) {
        git -C $Source fetch --deepen=100 origin
        $buildCommit = (git -C $Source rev-parse $buildPrefix).Trim()
        git -C $Source merge-base --is-ancestor $buildCommit $commit
        if ($LASTEXITCODE -ne 0) { throw 'Official build commit is not an ancestor of the release tag.' }
        git -C $Source checkout --quiet --detach $buildCommit
        $manifest = Get-Content -LiteralPath (Join-Path $Source 'launcher/package.json') -Raw | ConvertFrom-Json
        if ("v$($manifest.version)" -cne $ReleaseTag) {
            throw 'Official build commit does not carry the requested launcher version.'
        }
        $commit = $buildCommit
    }
    return [pscustomobject]@{ Commit = $commit; BuildId = $id; Sha = Get-OverlaySha256 $engine }
}

function Add-OverlayTests([string]$Source, [string]$DictionaryPath) {
    # Exercise the real launcher dictionary in its own process (the overlay loads it once).
    $tests = Join-Path $Source 'crates/larp-overlay/tests'
    [IO.File]::Copy($DictionaryPath, (Join-Path $tests 'launcher-zh.tsv'))
    $test = @'
use larp_overlay::zh_overlay::localized;

#[test]
fn launcher_dictionary_keeps_known_strings_and_passes_unknowns_through() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/launcher-zh.tsv");
    // SAFETY: the only test in this integration binary, before initializing the overlay.
    unsafe { std::env::set_var("LARP_ZH_OVERLAY", &path) };
    let table = std::fs::read_to_string(&path).unwrap();
    for line in table.lines() {
        let fields: Vec<_> = line.split('\t').collect();
        if fields.len() == 2 && !line.contains('\\') {
            assert_eq!(localized(fields[0]).as_ref(), fields[1], "{}", fields[0]);
        }
    }
    assert_eq!(localized("Performance overlay key").as_ref(), "性能面板快捷键");
    assert_eq!(localized("Smooth frame pacing").as_ref(), "平滑帧间隔");
    let new_label = "An unknown setting from the next upstream release";
    assert_eq!(localized(new_label).as_ref(), new_label);
}
'@
    Set-Content -LiteralPath (Join-Path $tests 'launcher_dictionary.rs') -Value $test -Encoding utf8NoBOM
}

function New-OverlaySourceArchive([string]$Source, [string]$Path, [string]$Instructions) {
    # Include the exact patched tree and integration tests, excluding .git, build outputs and caches.
    git -C $Source add -f -- crates/larp-overlay/tests/launcher_dictionary.rs crates/larp-overlay/tests/launcher-zh.tsv
    $tree = git -C $Source write-tree
    git -C $Source archive --format=zip --prefix=source/ "--output=$Path" $tree
    $zip = [IO.Compression.ZipFile]::Open($Path, [IO.Compression.ZipArchiveMode]::Update)
    try {
        foreach ($file in $patch, $dictionary, $PSCommandPath) {
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file, 'overlay/' + [IO.Path]::GetFileName($file))
        }
        $writer = [IO.StreamWriter]::new($zip.CreateEntry('BUILD.txt').Open())
        try { $writer.WriteLine($Instructions) } finally { $writer.Dispose() }
    } finally { $zip.Dispose() }
}

if (!$IsWindows -or ![Environment]::Is64BitProcess) { throw 'Requires Windows x64.' }
$work = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($WorkDir)
$out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutDir)
if ($work -eq $out) { throw 'WorkDir and OutDir must differ.' }
foreach ($dir in $work, $out) {
    $null = [IO.Directory]::CreateDirectory($dir)
    if (Get-ChildItem -LiteralPath $dir -Force) { throw "Expected an empty directory: $dir" }
}
$release = Get-OverlayRelease $work $Tag
$source = Join-Path $release 'source'
$official = Confirm-OverlayRelease $release $source $Tag (Join-Path $work 'checked')
$name = "vodka-zh-$version-$($official.Sha)"
$buildId = $official.Commit.Substring(0,12) + '-' + [DateTime]::UtcNow.ToString('yyyyMMddHHmmss')
Write-Host "$Tag $($official.Commit) official $($official.BuildId) localized $buildId"

git -C $source apply --index --check $patch
git -C $source apply --index $patch
Add-OverlayTests $source $dictionary
$instructions = @"
VODKA $Tag with a Simplified Chinese overlay by A-FEI- / GBTGame
Upstream https://git.vodka.build/skuza/vodka @ $($official.Commit)
Official Windows build $($official.BuildId), vodka.exe SHA-256 $($official.Sha)
License and upstream credits are in source/LICENSE and source/README.md.

source/ contains the complete patched code. Do not apply the patch twice.
overlay/ contains the original launcher dictionary, patch and automation script.
Use Windows x64 with Visual Studio C++ and the Windows SDK including DXC.
From the extracted directory in PowerShell, run

Set-Location source
rustup toolchain install $toolchain --profile minimal
`$env:VODKA_BUILD_ID = '$buildId'
`$env:RUSTFLAGS = '-C target-cpu=x86-64-v3'
cargo +$toolchain test --locked -p larp-overlay
cargo +$toolchain build --release --locked -p larp --bin vodka

The launcher uses the resulting target/release/vodka.exe as a separate vodka-zh.exe
and points LARP_ZH_OVERLAY at zh-CN.tsv. Leave the official vodka.exe intact.
"@
$archivePath = Join-Path $work "$name-source.zip"
New-OverlaySourceArchive $source $archivePath $instructions

$before = $env:CARGO_TARGET_DIR, $env:RUSTFLAGS, $env:VODKA_BUILD_ID
Push-Location -LiteralPath $source
try {
    $env:CARGO_TARGET_DIR = Join-Path $work 'target'
    $env:RUSTFLAGS = '-C target-cpu=x86-64-v3'
    $env:VODKA_BUILD_ID = $buildId
    cargo "+$toolchain" test --locked -p larp-overlay
    cargo "+$toolchain" build --release --locked -p larp --bin vodka
    $binary = Join-Path $env:CARGO_TARGET_DIR 'release/vodka.exe'
    if ((Get-OverlayBuildId $binary) -cne $buildId) { throw 'Incorrect build ID in localized runtime.' }
    [IO.File]::Copy($archivePath, (Join-Path $out "$name-source.zip"))
    [IO.File]::Copy($binary, (Join-Path $out "$name.exe"))
    Get-ChildItem -LiteralPath $out -File | Get-FileHash -Algorithm SHA256
} finally {
    Pop-Location
    $env:CARGO_TARGET_DIR, $env:RUSTFLAGS, $env:VODKA_BUILD_ID = $before
}
