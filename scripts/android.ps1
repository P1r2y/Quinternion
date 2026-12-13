param([switch]$TestBuild,[switch]$UiPreview)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$sdk = Join-Path $root 'Tclear_/tooling/android'
if($env:ANDROID_HOME -and (Test-Path -LiteralPath (Join-Path $env:ANDROID_HOME 'build-tools_r35_windows/android-15/aapt2.exe'))) {
    $sdk=$env:ANDROID_HOME
}
$tools = Join-Path $sdk 'build-tools_r35_windows/android-15'
$platform = Join-Path $sdk 'platform-35_r02/android-35/android.jar'
if (!(Test-Path -LiteralPath $platform) -or !(Test-Path -LiteralPath "$tools/aapt2.exe")) {
    $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { $env:ANDROID_SDK_ROOT }
    $tools = Join-Path $sdk 'build-tools/35.0.0'
    $platform = Join-Path $sdk 'platforms/android-35/android.jar'
}
$jdk = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { 'C:\Program Files\Java\jdk-17' }
$env:JAVA_HOME=$jdk
$env:PATH="$jdk\bin;$env:PATH"
$work=Join-Path $root ('Tclear_/android-build/'+[guid]::NewGuid().ToString('N'))
$web=Join-Path $work 'assets/app'
$secret=Join-Path $root '.local/android-release'
$keyAlias='quinternion'
$key=Join-Path $secret "$keyAlias.p12"
$password=Join-Path $secret 'key.dpapi'
$env:TMP=$env:TEMP=Join-Path $work 'temp'
foreach($dir in @($env:TMP,$web,"$work/classes","$work/dex",$secret)) {
    [IO.Directory]::CreateDirectory($dir) | Out-Null
}
function Invoke-QuinternionBuildStep {
    $program=$args[0]
    $parameters=$args[1..($args.Length-1)]
    & $program @parameters
    if($LASTEXITCODE -ne 0) {throw "Build failed at $program ($LASTEXITCODE)"}
}
Push-Location -LiteralPath $root
try {
    if($UiPreview){
        Invoke-QuinternionBuildStep node scripts/frontend.cjs --ui-preview --phone
    }else{
        Invoke-QuinternionBuildStep node scripts/frontend.cjs --phone
    }
    $source=Join-Path $root 'Tclear_/phone-dist'
    $files='styles.css','ui.css','workspace.css','locale.js','core.js','ui.js','store.js','calendar.js','graph.js','graph-renderer.js','maps.js','dock.js','app.js'
    foreach ($name in $files) { Copy-Item -LiteralPath (Join-Path $source $name) -Destination $web }
    if($UiPreview){foreach($name in @('preview.css','preview.js')){Copy-Item -LiteralPath (Join-Path $source $name) -Destination $web}}
    Copy-Item -LiteralPath "$source/assets" -Destination "$web/assets" -Recurse
    foreach ($name in @('phone.css','phone.js','phone-bridge.js','phone-backup.js')) {
        Copy-Item -LiteralPath (Join-Path $source $name) -Destination $web
    }
    $html=Get-Content -Raw -LiteralPath "$source/index.html" -Encoding utf8
    $html=$html.Replace('desktop-bridge.js','phone-bridge.js').Replace('</head>','<link rel="stylesheet" href="phone.css"><script defer src="phone.js"></script></head>')
    $html=$html.Replace('width=device-width,initial-scale=1','width=device-width,initial-scale=1,maximum-scale=1,interactive-widget=resizes-content')
    Set-Content -LiteralPath "$web/index.html" -Value $html -Encoding utf8NoBOM
    $manifest=Get-Content -Raw -LiteralPath android/AndroidManifest.xml -Encoding utf8
    $language=if($env:QUINTERNION_LANG -eq 'zh-CN'){'zh-CN'}else{'en'}
    Set-Content -LiteralPath "$work/assets/language.txt" -Value $language -Encoding ascii -NoNewline
    Copy-Item -LiteralPath 'server/update-public.hex' -Destination "$work/assets/update-public.hex"
    if($UiPreview){$manifest=$manifest.Replace('io.github.p1r2y.quinternion.updates','io.github.p1r2y.quinternion.preview.updates')}
    if($UiPreview){
        $manifest=$manifest.Replace('package="io.github.p1r2y.quinternion"','package="io.github.p1r2y.quinternion.preview"').Replace('android:name=".MainActivity"','android:name="io.github.p1r2y.quinternion.MainActivity"').Replace('android:label="五纸帖"','android:label="五纸帖预览"')
    }
    if ($language -eq 'en') { $manifest=$manifest.Replace('五纸帖预览','Quinternion Preview').Replace('五纸帖','Quinternion') }
    $version=([xml]$manifest).manifest.versionName
    if($TestBuild){ $manifest=$manifest.Replace('<application android:label','<application android:debuggable="true" android:label') }
    Set-Content -LiteralPath "$work/AndroidManifest.xml" -Value $manifest -Encoding utf8NoBOM
    Invoke-QuinternionBuildStep "$tools/aapt2.exe" compile --dir android/res -o "$work/res.zip"
    Invoke-QuinternionBuildStep "$tools/aapt2.exe" link -I $platform --manifest "$work/AndroidManifest.xml" -o "$work/raw.apk" "$work/res.zip"
    $sources=Get-ChildItem 'android/src' -Filter '*.java' | Select-Object -ExpandProperty FullName
    Invoke-QuinternionBuildStep javac.exe -encoding UTF-8 --release 8 -classpath $platform -d "$work/classes" @sources
    Invoke-QuinternionBuildStep jar.exe --create --file "$work/mobile.jar" -C "$work/classes" .
    Invoke-QuinternionBuildStep java.exe -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib $platform --output "$work/dex" "$work/mobile.jar"
    # jar normalizes nested asset paths to Android's '/' separator on Windows.
    Invoke-QuinternionBuildStep jar.exe --update --file "$work/raw.apk" -C "$work/dex" classes.dex -C $work assets
    Invoke-QuinternionBuildStep "$tools/zipalign.exe" -p 4 "$work/raw.apk" "$work/aligned.apk"

    # Keep the signing identity for subsequent in-place updates, outside the release files.
    if (!(Test-Path -LiteralPath $key) -and !(Test-Path -LiteralPath $password)) {
        $random=[Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
        $env:QUINTERNION_APK_PASS=[Convert]::ToBase64String($random)
        Invoke-QuinternionBuildStep keytool.exe -genkeypair -keystore $key -storetype PKCS12 '-storepass:env' QUINTERNION_APK_PASS -alias $keyAlias -keyalg RSA -keysize 3072 -sigalg SHA256withRSA -validity 10000 -dname 'CN=Quinternion, O=Quinternion'
        ConvertTo-SecureString $env:QUINTERNION_APK_PASS -AsPlainText -Force | ConvertFrom-SecureString |
            Set-Content -LiteralPath $password -Encoding ascii
    } else {
        if (!(Test-Path -LiteralPath $key) -or !(Test-Path -LiteralPath $password)) {throw 'Restore the existing signing identity before building'}
        $secure=Get-Content -LiteralPath $password -Raw | ForEach-Object {ConvertTo-SecureString $_.Trim()}
        $env:QUINTERNION_APK_PASS=[Net.NetworkCredential]::new('', $secure).Password
    }
    Invoke-QuinternionBuildStep java.exe -jar "$tools/lib/apksigner.jar" sign --ks $key --ks-key-alias $keyAlias --ks-pass env:QUINTERNION_APK_PASS --v4-signing-enabled false --out "$work/signed.apk" "$work/aligned.apk"
    Invoke-QuinternionBuildStep java.exe -jar "$tools/lib/apksigner.jar" verify --verbose "$work/signed.apk"
    Invoke-QuinternionBuildStep "$tools/zipalign.exe" -c -p 4 "$work/signed.apk"
    $out=if ($TestBuild) { Join-Path $root 'Tclear_/qa/r090/phone/debug.apk' } else { Join-Path $root "release/Quinternion-$version-Android.apk" }
    if ($UiPreview -and !$TestBuild) { $out=Join-Path $root "release/Quinternion-$version-Preview.apk" }
    [IO.Directory]::CreateDirectory((Split-Path -Parent $out)) | Out-Null
    Copy-Item -LiteralPath "$work/signed.apk" -Destination $out
    Write-Output $out
} finally {
    $env:QUINTERNION_APK_PASS=$null
    Pop-Location
}
