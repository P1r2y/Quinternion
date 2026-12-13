param([switch]$Initialize, [string]$Payload, [string]$OutputFile)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $root '.local/release-signing'
$protected = Join-Path $dir 'key.dpapi'
$public = Join-Path $root 'server/update-public.hex'
$scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
$signer = [Security.Cryptography.ECDsa]::Create([Security.Cryptography.ECCurve+NamedCurves]::nistP256)
try {
    if ($Initialize) {
        if ((Test-Path -LiteralPath $protected) -or (Test-Path -LiteralPath $public)) {throw 'Signing identity already present'}
        [void][IO.Directory]::CreateDirectory($dir)
        $secret=$signer.ExportPkcs8PrivateKey()
        try {
            [IO.File]::WriteAllBytes($protected, [Security.Cryptography.ProtectedData]::Protect($secret,$null,$scope))
        } finally { [Array]::Clear($secret,0,$secret.Length) }
        $q=$signer.ExportParameters($false).Q
        [IO.File]::WriteAllText($public, [Convert]::ToHexString([byte[]]($q.X + $q.Y)).ToLowerInvariant()+[Environment]::NewLine)
        Write-Output 'Update signing identity initialized. Only the public key belongs in the repository.'
        return
    }
    if (!$Payload -or !$OutputFile) {throw 'Supply a release payload and output path'}
    $secret = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($protected),$null,$scope)
    try { $read=0; $signer.ImportPkcs8PrivateKey($secret,[ref]$read) } finally { [Array]::Clear($secret,0,$secret.Length) }
    $q=$signer.ExportParameters($false).Q
    if ([Convert]::ToHexString([byte[]]($q.X+$q.Y)) -ne [IO.File]::ReadAllText($public).Trim()) {throw 'Wrong public key'}
    $json = [IO.File]::ReadAllText($Payload)
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $sig = $signer.SignData($bytes,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.DSASignatureFormat]::IeeeP1363FixedFieldConcatenation)
    $envelope = [ordered]@{payload=$json;signature=[Convert]::ToHexString($sig).ToLowerInvariant()} | ConvertTo-Json -Compress
    [IO.File]::WriteAllText($OutputFile,$envelope)
} finally { $signer.Dispose() }
