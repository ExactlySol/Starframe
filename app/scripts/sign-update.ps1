# Create the local signature sidecar for an already signed installer. No network calls.
param([Parameter(Mandatory=$true)][string]$Installer)
$ErrorActionPreference='Stop'
$file=Get-Item -LiteralPath $Installer
if($file.Name -notmatch '^Starframe_(\d+\.\d+\.\d+)_x64-setup\.exe$'){throw 'Use the versioned Starframe setup filename.'}
$tag="v"+$Matches[1]
$sig=Get-AuthenticodeSignature -LiteralPath $file.FullName
if(!$sig.SignerCertificate -or $sig.Status -in 'NotSigned','HashMismatch'){throw 'Sign the installer first.'}
$cert=Get-Item -LiteralPath "Cert:\CurrentUser\My\$($sig.SignerCertificate.Thumbprint)"
$pinned=[IO.File]::ReadAllBytes((Resolve-Path "$PSScriptRoot/../src-tauri/src/update-public.der"))
if([Convert]::ToBase64String($pinned) -cne [Convert]::ToBase64String($cert.GetPublicKey())){throw 'The installer signer does not match the pinned key.'}
$hash=(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
$body=[Text.Encoding]::UTF8.GetBytes("Starframe Windows x64`n$tag`n$hash`n")
$rsa=[Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($cert)
try{
 $algorithm=[Security.Cryptography.HashAlgorithmName]::SHA256
 $padding=[Security.Cryptography.RSASignaturePadding]::Pkcs1
 $signature=$rsa.SignData($body,$algorithm,$padding)
 if(!$rsa.VerifyData($body,$signature,$algorithm,$padding)){throw 'Failed to verify signature.'}
 [IO.File]::WriteAllBytes($file.FullName+'.sig',$signature)
}finally{$rsa.Dispose()}
