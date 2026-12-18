param([switch]$IncludeServer)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$product = Get-Content -Raw -Encoding utf8 -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json
$version = (Get-Content -Raw -LiteralPath (Join-Path $root 'Windows/tauri.conf.json') | ConvertFrom-Json).version
$productName = $product.productName
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Write-QuinternionArchive {
    param([string]$Name,[string]$Source,[string]$Prefix,[string[]]$Files)
    $tempPath = Join-Path $root ('Tclear_/temp/' + [guid]::NewGuid().ToString() + '.zip')
    $targetPath = Join-Path $root ('release/' + $Name)
    [IO.Directory]::CreateDirectory((Split-Path -Parent $tempPath)) | Out-Null
    $zip = [IO.Compression.ZipFile]::Open($tempPath,[IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach($file in $Files) {
            $sourceFile = Join-Path $root ($Source + '/' + $file)
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$sourceFile,($Prefix + $file),[IO.Compression.CompressionLevel]::SmallestSize) | Out-Null
        }
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $root 'LICENSE'), ($Prefix + 'LICENSE'), [IO.Compression.CompressionLevel]::SmallestSize) | Out-Null
    } finally {
        $zip.Dispose()
    }
    [IO.File]::Move($tempPath,$targetPath,$true)
    Write-Output $targetPath
}

if ($IncludeServer) {
    & (Join-Path $PSScriptRoot 'release.ps1') -ServerZipOnly
    $service = (Get-Content -Raw -LiteralPath (Join-Path $root 'server/version.json') | ConvertFrom-Json).version
    Write-Output (Join-Path $root "release/server/$service/Quinternion-$service-Server.zip")
}
Write-QuinternionArchive -Name "$productName-$version-Windows-x64.zip" -Source 'release' -Prefix '' -Files @(
    "$productName-$version.exe"
)
