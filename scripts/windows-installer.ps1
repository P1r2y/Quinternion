# Build a per-user Windows setup from the same x64 executable used by the updater.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output,
    [Parameter(Mandatory)][ValidatePattern('^(0|[1-9]\d?)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$')][string]$Version,
    [switch]$Private,
    [ValidatePattern('^[\p{L}\p{N}][\p{L}\p{N} _-]{0,49}$')][string]$ProductName,
    [string]$MakeNsis = $env:QUINTERNION_MAKENSIS
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$script = Join-Path $root 'Windows/installer/setup.nsi'
if (!$ProductName) { $ProductName = if ($Private) { '五纸帖' } else { 'Quinternion' } }
if ($ProductName.EndsWith(' ') -or $ProductName -match '^(CON|PRN|AUX|NUL|COM\d|LPT\d)$') {
    throw 'Invalid Windows product directory name'
}
$source = Get-Item -LiteralPath $Executable
$target = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
if ($source.Extension -ne '.exe' -or [IO.Path]::GetExtension($target) -ne '.exe' -or $source.FullName -eq $target) {
    throw 'Provide separate executable and installer .exe paths'
}
if ($source.VersionInfo.FileVersion -ne $Version -or $source.VersionInfo.FileDescription -like '* Setup') {
    throw "Expected a Windows application with file version $Version"
}
$reader = [IO.BinaryReader]::new($source.OpenRead())
try {
    $reader.BaseStream.Position = 0x3c
    $reader.BaseStream.Position = $reader.ReadUInt32()
    if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) {
        throw 'Expected an x64 Windows PE executable'
    }
} finally { $reader.Dispose() }

if (!$MakeNsis) {
    $MakeNsis = (Get-Command makensis.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
}
if (!$MakeNsis) { throw 'Specify -MakeNsis <NSIS 3 Bin\makensis.exe> or set QUINTERNION_MAKENSIS' }
$compiler = (Get-Item -LiteralPath $MakeNsis).FullName
if ((& $compiler /VERSION) -notmatch '^v3\.') { throw 'NSIS 3 is required' }
$dir = Split-Path -Parent $target
[void][IO.Directory]::CreateDirectory($dir)
$temp = Join-Path $dir ("setup-" + [guid]::NewGuid().ToString('N') + '.exe')
$options = @(
    '/NOCONFIG', '/WX', '/V2', '/INPUTCHARSET', 'UTF8',
    "/DPRODUCT=$ProductName", "/DVERSION=$Version", "/DPAYLOAD=$($source.FullName)",
    "/DSIZE_KB=$([math]::Ceiling($source.Length / 1KB))", "/DOUTPUT=$temp"
)
$note = Join-Path $root "Windows/versions/$Version/notes.json"
if ((Test-Path -LiteralPath $note) -and (Get-Content -Raw -LiteralPath $note | ConvertFrom-Json).stage -eq 'Beta') {
    $options += '/DBETA'
}
& $compiler @options $script
if ($LASTEXITCODE -or !(Test-Path -LiteralPath $temp -PathType Leaf)) { throw 'NSIS build failed' }
[IO.File]::Move($temp, $target, $true)
Write-Output $target
