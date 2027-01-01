#Requires -Version 7.4
<#
.SYNOPSIS
Build a separate Vodka Continued Chinese runtime for an official Windows release.
.EXAMPLE
pwsh -NoProfile -File build-overlay.ps1 -Tag vodka-continued-1.1.1 -WorkDir .\work -OutDir .\dist
.EXAMPLE
pwsh -NoProfile -File build-overlay.ps1 -Native -Tag vodka-continued-1.1.5 -WorkDir .\work -OutDir .\dist
.NOTES
Run on a disposable Windows x64 builder with Git, Rustup, Visual C++ and DXC.
Cargo builds upstream code. This job needs no credentials or publishing rights.
Both directories must be new or empty. No game installation is read or modified.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Tag,
    [Parameter(Mandatory)][string]$WorkDir,
    [Parameter(Mandatory)][string]$OutDir,
    [switch]$Native
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-StrictMode -Version Latest
if ($Tag -cnotmatch '\Avodka-continued-(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\z') {
    throw 'Expected a stable vodka-continued-MAJOR.MINOR.PATCH tag.'
}
$version = $Tag.Substring('vodka-continued-'.Length)
$toolchain = '1.99.1-x86_64-pc-windows-msvc'
$patch = Join-Path $PSScriptRoot 'vodka-continued-zh-1.0.2.patch'
$promptPatch = Join-Path $PSScriptRoot 'continued-prompts.patch'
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
    $repo = 'https://git.gtahub.st/ClemEsBot1/vodka-continued'
    $api = 'https://git.gtahub.st/api/v1/repos/ClemEsBot1/vodka-continued/releases'
    $agent = 'larp-launcher/continued-zh'
    $retry = @{ UserAgent = $agent; MaximumRetryCount = 2; RetryIntervalSec = 3 }
    $release = Invoke-RestMethod -Uri "$api/tags/$ReleaseTag" @retry
    if ($release.tag_name -cne $ReleaseTag -or $release.prerelease -ne $false -or $release.draft -ne $false -or
        $release.html_url -cne "$repo/releases/tag/$ReleaseTag") {
        throw 'Only an official, non-draft, non-prerelease Continued tag can be built.'
    }
    $source = Join-Path $Directory 'source'
    git -c credential.helper= clone --config core.autocrlf=false --depth 1 --single-branch --branch $ReleaseTag "$repo.git" $source
    foreach ($name in 'SHA256SUMS.txt', 'vodka-continued-win64.zip') {
        $asset = @($release.assets | Where-Object { $_.name -ceq $name })
        $limit = if ($name -eq 'SHA256SUMS.txt') { 1MB } else { 256MB }
        if ($asset.Count -ne 1 -or $asset[0].size -le 0 -or $asset[0].size -gt $limit) {
            throw "Missing or ambiguous $name"
        }
        $file = Join-Path $Directory $name
        Invoke-WebRequest -Uri "$repo/releases/download/$ReleaseTag/$name" -OutFile $file @retry
        if ((Get-Item -LiteralPath $file).Length -ne $asset[0].size) { throw "Incorrect size for $name" }
    }
    return $Directory
}

function Confirm-OverlayRelease([string]$Release, [string]$Source, [string]$ReleaseTag, [string]$CheckDir) {
    $commit = git -C $Source rev-parse HEAD
    $tagCommit = git -C $Source log -1 --format=%H "refs/tags/$ReleaseTag" --
    $manifest = Get-Content -LiteralPath (Join-Path $Source 'launcher/package.json') -Raw | ConvertFrom-Json
    if ($commit -cnotmatch '\A[a-f0-9]{40}\z' -or $commit -cne $tagCommit -or "vodka-continued-$($manifest.version)" -cne $ReleaseTag) {
        throw 'Source tag, commit and launcher version must match.'
    }

    $archive = Join-Path $Release 'vodka-continued-win64.zip'
    $checksums = Get-Content -LiteralPath (Join-Path $Release 'SHA256SUMS.txt') -Raw
    $hashes = [regex]::Matches($checksums, '(?m)^([a-fA-F0-9]{64})[ \t]+\*?vodka-continued-win64\.zip\r?$')
    if ($hashes.Count -ne 1 -or (Get-OverlaySha256 $archive) -ne $hashes[0].Groups[1].Value) {
        throw 'Missing, ambiguous or incorrect SHA-256 for vodka-continued-win64.zip.'
    }

    # Extract only the two known files. Never run the downloaded executables.
    $null = New-Item -ItemType Directory -Path $CheckDir
    $zip = [IO.Compression.ZipFile]::OpenRead($archive)
    try {
        foreach ($name in 'vodka-continued.exe', 'vodka-continued-launcher.exe') {
            $files = @($zip.Entries | Where-Object { $_.FullName -eq $name })
            if ($files.Count -ne 1 -or $files[0].Length -le 0 -or $files[0].Length -gt 128MB) {
                throw "Unexpected $name in package."
            }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($files[0], (Join-Path $CheckDir $name))
        }
    } finally { $zip.Dispose() }

    $engine = Join-Path $CheckDir 'vodka-continued.exe'
    $launcher = Join-Path $CheckDir 'vodka-continued-launcher.exe'
    # Require the paired launcher version and matching binary build IDs.
    $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($launcher)
    $current = "vodka-continued-$($info.FileMajorPart).$($info.FileMinorPart).$($info.FileBuildPart)"
    $id = Get-OverlayBuildId $engine
    if ($current -cne $ReleaseTag -or $info.FilePrivatePart -ne 0 -or
        (Get-OverlayBuildId $launcher) -cne $id -or $id -cnotmatch '\A([0-9a-f]{12})-[0-9]{14}\z') {
        throw 'Official package version or build id is invalid.'
    }
    # If the official binaries predate the release tag, use only their verified ancestor.
    $buildPrefix = $Matches[1]
    if (!$commit.StartsWith($buildPrefix)) {
        git -C $Source fetch --deepen=100 origin
        $buildCommit = (git -C $Source rev-parse $buildPrefix).Trim()
        git -C $Source merge-base --is-ancestor $buildCommit $commit
        if ($LASTEXITCODE -ne 0) { throw 'Official build commit is not an ancestor of the release tag.' }
        git -C $Source checkout --quiet --detach $buildCommit
        $manifest = Get-Content -LiteralPath (Join-Path $Source 'launcher/package.json') -Raw | ConvertFrom-Json
        if ("vodka-continued-$($manifest.version)" -cne $ReleaseTag) {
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
    // The first-run dialog and countdown used to match only partial templates.
    assert_eq!(localized("Before you play for the first time"), "首次启动游戏");
    assert_eq!(localized("Open the game"), "启动游戏");
    assert_eq!(localized("DLSS Quality + FSR FG 2×"), "DLSS 质量模式 + FSR 2× 帧生成");
    assert_eq!(
        localized("The game cannot start: the native pack contains no usable programs."),
        "游戏无法启动。原生渲染包中没有可用的程序。"
    );
    assert_eq!(localized("about 1 minute left"), "预计还需 1 分钟");
    assert_eq!(localized("about 6 minutes left"), "预计还需 6 分钟");
    assert_eq!(localized("1:07, this can take over a minute"), "已用时 1:07，检查可能需要一分钟以上");
    assert_eq!(localized("The game is starting…"), "正在启动游戏…");
    let new_label = "An unknown setting from the next upstream release";
    assert_eq!(localized(new_label).as_ref(), new_label);
    // A translation that fits must not suppress the following figure or tip.
    let width = |figure: Option<&str>, tip: Option<&str>| {
        larp_overlay::Notice::Limiter(larp_overlay::Limiter {
            headline: "GPU is the limit".into(), figure: figure.map(str::to_owned),
            tip: tip.map(str::to_owned), urgent: false,
        }).size(1280.0).width
    };
    let figure = Some("97% busy");
    let tip = Some("Turn on frame generation or lower the upscaling mode");
    assert!(width(figure, None) > width(None, None));
    assert!(width(figure, tip) > width(figure, None));
}
'@
    Set-Content -LiteralPath (Join-Path $tests 'launcher_dictionary.rs') -Value $test -Encoding utf8NoBOM
}

function Get-OverlaySdk([string]$Source, [string]$Destination) {
    # A regular cargo build silently omits upstream's FSR 3.1 fixes without these inputs.
    # Pin every file to the source release and also let larp-gpu validate it at build time.
    $build = [IO.File]::ReadAllText((Join-Path $Source 'crates/larp-gpu/build.rs'))
    $sdk = [regex]::Match($build, 'const SDK: &str = "([0-9a-f]{40})";').Groups[1].Value
    $files = [regex]::Matches($build, '// sha256: ([0-9a-f]{64})\s*\(\s*"([^"]+)"')
    if (!$sdk -or !$files.Count) { throw 'Cannot identify the required FidelityFX SDK.' }
    foreach ($item in $files) {
        $hash = $item.Groups[1].Value
        $name = $item.Groups[2].Value
        if ($name -cnotmatch '\AKits/[A-Za-z0-9_./-]+\.h(?:lsl)?\z' -or $name.Contains('..')) {
            throw 'Unsafe FidelityFX SDK path.'
        }
        $file = Join-Path $Destination $name
        $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file))
        if ($env:LARP_FFX_DIR) {
            [IO.File]::Copy((Join-Path $env:LARP_FFX_DIR $name), $file)
        } else {
            $url = "https://raw.githubusercontent.com/GPUOpen-LibrariesAndSDKs/FidelityFX-SDK/$sdk/$name"
            Invoke-WebRequest -Uri $url -OutFile $file -MaximumRetryCount 2 -RetryIntervalSec 3 -OperationTimeoutSeconds 60
        }
        $text = [Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes($file)).Replace("`r`n", "`n")
        $sha = [Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($text))
        if ([Convert]::ToHexString($sha) -ne $hash) { throw "Incorrect FidelityFX SDK hash for $name" }
        [IO.File]::WriteAllText($file, $text.Replace("`n", "`r`n"), [Text.UTF8Encoding]::new($false))
    }
    Write-Host "$($files.Count) FidelityFX SDK files verified for $sdk"
}

function New-OverlaySourceArchive([string]$Source, [string]$Path, [string]$Instructions, [string]$Sdk) {
    # Include the exact patched tree and integration tests, excluding .git, build outputs and caches.
    git -C $Source add -f -- crates/larp-overlay/tests/launcher_dictionary.rs crates/larp-overlay/tests/launcher-zh.tsv
    $tree = git -C $Source write-tree
    git -C $Source archive --format=zip --prefix=source/ "--output=$Path" $tree
    $zip = [IO.Compression.ZipFile]::Open($Path, [IO.Compression.ZipArchiveMode]::Update)
    try {
        $scripts = @($patch, $promptPatch, $dictionary, $PSCommandPath)
        if ($Native) { $scripts += Join-Path $PSScriptRoot 'native-overlay.ps1' }
        foreach ($file in $scripts) {
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file, 'overlay/' + [IO.Path]::GetFileName($file))
        }
        $headers = if ($Sdk) { Get-ChildItem -LiteralPath $Sdk -Recurse -File }
        foreach ($file in $headers) {
            $name = [IO.Path]::GetRelativePath($Sdk, $file.FullName).Replace('\', '/')
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, "fidelityfx/$name")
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
$name = "vodka-continued-zh-$version-$($official.Sha)"
$buildId = $official.Commit.Substring(0,12) + '-' + [DateTime]::UtcNow.ToString('yyyyMMddHHmmss')
Write-Host "$Tag $($official.Commit) official $($official.BuildId) localized $buildId"

git -C $source apply --index --check $patch
git -C $source apply --index $patch
# Legacy and Native both draw the limiter. The optional Windows dialog is Native-only.
$parts = @('--include=crates/larp-overlay/src/notice.rs', '--include=crates/larp-overlay/src/settings/draw.rs')
if ($Native) { $parts += '--include=native/crates/hustler-pc/src/start.rs' }
git -C $source apply --index --check @parts $promptPatch
git -C $source apply --index @parts $promptPatch
Add-OverlayTests $source $dictionary
if ($Native) {
    . (Join-Path $PSScriptRoot 'native-overlay.ps1')
    $name = "vodka-continued-native-zh-$version-$($official.Sha)"
    $files = Get-NativeOverlayHashes (Join-Path $work 'vodka-continued-win64.zip')
    $instructions = @"
$Tag Native with a Simplified Chinese overlay by A-FEI- / GBTGame
Upstream https://git.gtahub.st/ClemEsBot1/vodka-continued @ $($official.Commit)
Official Windows build $($official.BuildId), vodka-continued.exe SHA-256 $($official.Sha)
Official native/hustler_game.dll SHA-256 $($files['hustler_game.dll'])
License and credits in source/LICENSE, source/native/LICENSE and source/native/NOTICE.md.

source/ already contains the patch and the dictionary tests.
Use Windows x64 with Visual Studio C++, Windows SDK including DXC, Git and PowerShell 7.4+.
Run from this directory after extracting the complete source archive.

rustup toolchain install $toolchain --profile minimal
. ./overlay/native-overlay.ps1
`$ErrorActionPreference = 'Stop'
`$PSNativeCommandUseErrorActionPreference = `$true
Invoke-NativeOverlayBuild (Resolve-Path ./source).Path (Get-Location).Path '$toolchain'

The launcher uses native-target/x86_64-pc-windows-msvc/release/hustler_game.dll in a separate
copy of the official Native files. It points LARP_ZH_OVERLAY at its merged zh-CN.tsv dictionary.
Leave the official native/ directory intact.
"@
    New-OverlaySourceArchive $source (Join-Path $out "$name-source.zip") $instructions ''
    $binary = Invoke-NativeOverlayBuild $source $work $toolchain
    New-NativeOverlayPackage (Join-Path $out "$name.zip") $binary $version $official.Sha $files
    Get-ChildItem -LiteralPath $out -File | Get-FileHash -Algorithm SHA256
    return
}
$sdkPath = Join-Path $work "fidelityfx"
Get-OverlaySdk $source $sdkPath
$instructions = @"
$Tag with a Simplified Chinese overlay by A-FEI- / GBTGame
Upstream https://git.gtahub.st/ClemEsBot1/vodka-continued @ $($official.Commit)
Official Windows build $($official.BuildId), vodka-continued.exe SHA-256 $($official.Sha)
License and upstream credits are in source/LICENSE and source/README.md.

source/ contains the complete patched code. Do not apply the patch twice.
overlay/ contains the original launcher dictionary, patch and automation script.
fidelityfx/ contains the matching AMD MIT-licensed SDK headers and shaders, with their notices.
Use Windows x64 with Visual Studio C++ and the Windows SDK including DXC.
From the extracted directory in PowerShell, run

Set-Location source
`$env:LARP_FFX_DIR = (Resolve-Path ../fidelityfx).Path
rustup toolchain install $toolchain --profile minimal
`$env:VODKA_BUILD_ID = '$buildId'
`$env:RUSTFLAGS = '-C target-cpu=x86-64-v3'
cargo +$toolchain test --locked -p larp-overlay
cargo +$toolchain build --release --locked -p larp --bin vodka

The launcher uses the resulting target/release/vodka.exe as a separate vodka-continued-zh.exe
and points LARP_ZH_OVERLAY at zh-CN.tsv. Leave the official vodka-continued.exe intact.
"@
$archivePath = Join-Path $work "$name-source.zip"
New-OverlaySourceArchive $source $archivePath $instructions $sdkPath

$before = $env:CARGO_TARGET_DIR, $env:CARGO_ENCODED_RUSTFLAGS, $env:VODKA_BUILD_ID, $env:LARP_FFX_DIR
Push-Location -LiteralPath $source
try {
    $env:CARGO_TARGET_DIR = Join-Path $work 'target'
    $cargoHome = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { Join-Path $HOME '.cargo' }
    $env:CARGO_ENCODED_RUSTFLAGS = @('-C', 'target-cpu=x86-64-v3', "--remap-path-prefix=$work=/build",
        "--remap-path-prefix=$cargoHome=/cargo", "--remap-path-prefix=$HOME=/home") -join [char]31
    $env:VODKA_BUILD_ID = $buildId
    $env:LARP_FFX_DIR = $sdkPath
    cargo "+$toolchain" test --locked -p larp-overlay
    cargo "+$toolchain" build --release --locked -p larp --bin vodka
    $binary = Join-Path $env:CARGO_TARGET_DIR 'release/vodka.exe'
    if ((Get-OverlayBuildId $binary) -cne $buildId) { throw 'Incorrect build ID in localized runtime.' }
    if ((Get-OverlaySha256 $binary) -ceq $official.Sha) { throw 'The overlay was not applied.' }
    [IO.File]::Copy($archivePath, (Join-Path $out "$name-source.zip"))
    [IO.File]::Copy($binary, (Join-Path $out "$name.exe"))
    Get-ChildItem -LiteralPath $out -File | Get-FileHash -Algorithm SHA256
} finally {
    Pop-Location
    $env:CARGO_TARGET_DIR, $env:CARGO_ENCODED_RUSTFLAGS, $env:VODKA_BUILD_ID, $env:LARP_FFX_DIR = $before
}
