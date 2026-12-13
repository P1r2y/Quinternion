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
$original=$env:QUINTERNION_LANG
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
        foreach($lang in 'en','zh-CN'){
            $env:QUINTERNION_LANG=$lang
            if ($Component -in 'all','windows'){
                Invoke-ReleaseStep node scripts/package.cjs
                Copy-Item -LiteralPath "release/$prefix.exe" -Destination "$dir/$prefix-$lang.exe"
            }
            if ($Component -in 'all','android'){
                Invoke-ReleaseStep pwsh -NoProfile -File scripts/android.ps1
                Copy-Item -LiteralPath "release/$prefix-Android.apk" -Destination "$dir/$prefix-$lang.apk"
            }
            if ($Component -ne 'server'){
                Invoke-ReleaseStep node scripts/handbook.cjs
                $suffix=if($lang -eq 'en'){''}else{'-zh-CN'}
                Copy-Item -LiteralPath "release/$prefix-Widgets$suffix.html" -Destination "$dir/$prefix-Widgets-$lang.html"
            }
        }
    }
    if($BuildOnly){return}
    if($Component -in 'all','server'){
        New-Distribution "$dir/$prefix-Server.zip" {
            param($zip)
            $files=@('server.mjs','book.mjs','library.mjs','admin.mjs','admin.html','admin.css','admin.js',
              'runtime.mjs','start.mjs','Start.cmd','keygen.mjs','presence.mjs','images.mjs','validate.mjs','wire.mjs',
              'backup.mjs','restore.mjs','updates.mjs','update-public.hex','version.json','deploy.sh','Dockerfile',
              'Caddyfile','compose.yaml','.dockerignore','README.md','QUICKSTART.zh-CN.md')
            foreach($file in $files){Add-ZipEntry $zip "$root/server/$file" "Quinternion-Server/$file"}
            foreach($file in 'Heading.woff2','Interface.woff2','Xiaolai-OFL.txt','ChillRound-OFL.txt'){
                Add-ZipEntry $zip "$root/assets/type/$file" "Quinternion-Server/type/$file"
            }
            Add-ZipEntry $zip "$root/LICENSE" 'Quinternion-Server/LICENSE'
        }
    }
    if($ServerZipOnly){return}
    if($Component -eq 'all'){
        New-Distribution "$dir/$prefix.zip" {
            param($zip)
            foreach($lang in 'en','zh-CN'){
                foreach($name in "$prefix-$lang.exe","$prefix-$lang.apk","$prefix-Widgets-$lang.html"){
                    Add-ZipEntry $zip "$dir/$name" "$prefix/$lang/$name"
                }
            }
            Add-ZipEntry $zip "$dir/$prefix-Server.zip" "$prefix/$prefix-Server.zip"
            Add-ZipEntry $zip "$root/docs/start.md" "$prefix/README.md"
            Add-ZipEntry $zip "$root/LICENSE" "$prefix/LICENSE"
        }
    }
    Invoke-ReleaseStep node scripts/release.mjs $Component
} finally {
    $env:QUINTERNION_LANG=$original
    Pop-Location
}
