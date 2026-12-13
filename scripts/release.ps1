param(
    [ValidateSet('all','windows','android','server')][string]$Component='all',
    [switch]$BuildOnly, [switch]$PackOnly, [switch]$ServerZipOnly
)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$metadata=Get-Content -LiteralPath (Join-Path $root 'package.json') -Encoding utf8 -Raw | ConvertFrom-Json
$version=$metadata.version
$prefix="Quinternion-$version"
$dir=Join-Path $root "release/$version"
function Invoke-ReleaseStep {
    $cmd=$args[0]
    $rest=$args[1..($args.Length-1)]
    & $cmd @rest
    if($LASTEXITCODE){throw "Build step failed ($cmd)"}
}
function Add-ZipEntry {
    param($Zip,[string]$Path,[string]$Name)
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($Zip,$Path,$Name,[IO.Compression.CompressionLevel]::SmallestSize) | Out-Null
}
function Add-Language {
    param($Zip,[string]$Language)
    $entry=$Zip.CreateEntry('Quinternion-Server/language.txt')
    $stream=$entry.Open()
    try {
        $bytes=[Text.Encoding]::ASCII.GetBytes($Language+"`n")
        $stream.Write($bytes,0,$bytes.Length)
    } finally { $stream.Dispose() }
}
function New-Distribution {
    param([string]$ZipPath,[scriptblock]$Write)
    $temp=Join-Path $root ('Tclear_/temp/'+[guid]::NewGuid().ToString('N')+'.zip')
    $zip=[IO.Compression.ZipFile]::Open($temp,[IO.Compression.ZipArchiveMode]::Create)
    try { & $Write $zip } finally { $zip.Dispose() }
    [IO.File]::Move($temp,$ZipPath,$true)
}
if($PackOnly -and $BuildOnly){throw 'Choose only one build phase'}
if($ServerZipOnly){$Component='server';$PackOnly=$true}
Push-Location -LiteralPath $root
try {
    [void][IO.Directory]::CreateDirectory($dir)
    [void][IO.Directory]::CreateDirectory((Join-Path $root 'Tclear_/temp'))
    if(!$PackOnly){
        if ($Component -in 'all','windows'){
            Invoke-ReleaseStep node scripts/package.cjs
            Copy-Item -LiteralPath "release/$prefix.exe" -Destination "$dir/$prefix.exe"
        }
        if ($Component -in 'all','android'){
            Invoke-ReleaseStep pwsh -NoProfile -File scripts/android.ps1
            Copy-Item -LiteralPath "release/$prefix.apk" -Destination "$dir/$prefix.apk"
        }
        if ($Component -ne 'server'){
            Invoke-ReleaseStep node scripts/handbook.cjs
            Copy-Item -LiteralPath "release/$prefix-Widgets.html" -Destination "$dir/$prefix-Widgets.html"
        }
    }
    if($BuildOnly){return}
    if($Component -in 'all','server'){
        foreach($lang in 'en','zh-CN'){
          New-Distribution "$dir/$prefix-Server-$lang.zip" {
            param($zip)
            $files=@('server.mjs','book.mjs','library.mjs','admin.mjs','admin.html','admin.css','admin.js',
              'runtime.mjs','start.mjs','Start.cmd','keygen.mjs','presence.mjs','images.mjs','validate.mjs','wire.mjs',
              'backup.mjs','restore.mjs','updates.mjs','update-public.hex','version.json','deploy.sh','Dockerfile',
              'Caddyfile','compose.yaml','.dockerignore')
            foreach($file in $files){Add-ZipEntry $zip "$root/server/$file" "Quinternion-Server/$file"}
            $guide=if($lang -eq 'zh-CN'){'QUICKSTART.zh-CN.md'}else{'README.md'}
            Add-ZipEntry $zip "$root/server/$guide" 'Quinternion-Server/README.md'
            Add-Language $zip $lang
            foreach($file in 'Heading.woff2','Interface.woff2','Xiaolai-OFL.txt','ChillRound-OFL.txt'){
                Add-ZipEntry $zip "$root/assets/type/$file" "Quinternion-Server/type/$file"
            }
            Add-ZipEntry $zip "$root/LICENSE" 'Quinternion-Server/LICENSE'
          }
        }
    }
    if($ServerZipOnly){return}
    if($Component -eq 'all'){
        New-Distribution "$dir/$prefix.zip" {
            param($zip)
            foreach($name in "$prefix.exe","$prefix.apk","$prefix-Widgets.html"){
                Add-ZipEntry $zip "$dir/$name" "$prefix/$name"
            }
            foreach($lang in 'en','zh-CN'){
                Add-ZipEntry $zip "$dir/$prefix-Server-$lang.zip" "$prefix/Server/$prefix-Server-$lang.zip"
            }
            Add-ZipEntry $zip "$root/docs/start.md" "$prefix/README.md"
            Add-ZipEntry $zip "$root/LICENSE" "$prefix/LICENSE"
        }
    }
    Invoke-ReleaseStep node scripts/release.mjs $Component
} finally {
    Pop-Location
}
