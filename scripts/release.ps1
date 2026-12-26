param(
    [ValidateSet('all','windows','android','server')][string]$Component='all',
    [switch]$BuildOnly, [switch]$PackOnly, [switch]$ServerZipOnly,
    [string]$MakeNsis=$env:QUINTERNION_MAKENSIS
)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
if($PackOnly -and $BuildOnly){throw 'Choose only one build phase'}
if($ServerZipOnly){$Component='server';$PackOnly=$true}
if($Component -eq 'all'){
    foreach($name in 'windows','android','server'){
        & $PSCommandPath -Component $name -BuildOnly:$BuildOnly -PackOnly:$PackOnly -MakeNsis $MakeNsis
    }
    return
}
$platform=@{windows='Windows';android='Android';server='server'}[$Component]
$version=& node -p "require(process.argv[1]).version(process.argv[2])" "$root/scripts/platform.cjs" $platform
if($LASTEXITCODE -or $version -notmatch '^(0|[1-9]\d?)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$'){throw 'Invalid component version'}
$prefix="Quinternion-$version"
$dir=Join-Path $root "release/$platform/$version"
if(Test-Path -LiteralPath "$root/$platform/versions/$version/update.json"){
    throw "$platform $version is already signed. Choose a new version."
}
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
Push-Location -LiteralPath $root
try {
    [void][IO.Directory]::CreateDirectory($dir)
    [void][IO.Directory]::CreateDirectory((Join-Path $root 'Tclear_/temp'))
    if(!$PackOnly){
        if ($Component -eq 'windows'){
            Invoke-ReleaseStep node scripts/package.cjs
            Copy-Item -LiteralPath "release/$prefix.exe" -Destination "$dir/$prefix.exe"
        }
        if ($Component -eq 'android'){
            Invoke-ReleaseStep pwsh -NoProfile -File scripts/android.ps1
            Copy-Item -LiteralPath "release/$prefix.apk" -Destination "$dir/$prefix.apk"
        }
    }
    if($Component -eq 'windows' -and $MakeNsis){
        Invoke-ReleaseStep pwsh -NoProfile -File scripts/windows-installer.ps1 -Version $version -MakeNsis $MakeNsis -Executable "$dir/$prefix.exe" -Output "$dir/$prefix-Setup-x64.exe"
    }
    if($BuildOnly){return}
    if($Component -eq 'server'){
        New-Distribution "$dir/$prefix-Server.zip" {
            param($zip)
            $files=@('server.mjs','book.mjs','library.mjs','admin.mjs','admin.html','admin.css','admin.js',
              'runtime.mjs','start.mjs','Start.cmd','keygen.mjs','presence.mjs','images.mjs','validate.mjs','wire.mjs',
              'backup.mjs','restore.mjs','updates.mjs','update-public.hex','version.json','deploy.sh','Dockerfile',
              'Caddyfile','compose.yaml','.dockerignore','language.txt','README.md','QUICKSTART.zh-CN.md')
            foreach($file in $files){Add-ZipEntry $zip "$root/server/$file" "Quinternion-Server/$file"}
            foreach($file in 'Heading.woff2','Interface.woff2','Console.woff2','ConsoleHand.woff2','Xiaolai-OFL.txt','ChillRound-OFL.txt'){
                Add-ZipEntry $zip "$root/assets/type/$file" "Quinternion-Server/type/$file"
            }
            Add-ZipEntry $zip "$root/LICENSE" 'Quinternion-Server/LICENSE'
        }
    }
    if($ServerZipOnly){return}
    Invoke-ReleaseStep node scripts/release.mjs $platform
} finally {
    Pop-Location
}
