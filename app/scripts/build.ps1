param([switch]$Smoke)
$ErrorActionPreference="Stop"
Set-Location "$PSScriptRoot\.."
if(!(Test-Path tools)){New-Item -ItemType Directory tools | Out-Null}
if(!(Test-Path tools/ffmpeg.exe) -or !(Test-Path tools/ffprobe.exe)){
  Invoke-WebRequest 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip' -OutFile tools/ff.zip
  Expand-Archive tools/ff.zip -DestinationPath tools/ff -Force
  Get-ChildItem tools/ff -Recurse -File | Where-Object Name -in 'ffmpeg.exe','ffprobe.exe','LICENSE' | Copy-Item -Destination tools
}
npm ci
if($LASTEXITCODE){throw 'Dependency installation failed'}
npm run build
if($LASTEXITCODE){throw 'UI build failed'}
if($Smoke){
  cargo build --manifest-path src-tauri/Cargo.toml --release --features custom-protocol,smoke
  if($LASTEXITCODE){throw 'Smoke build failed'}
  New-Item -ItemType Directory -Force test-data | Out-Null
  & "$PSScriptRoot\smoke.ps1" -Executable src-tauri/target/release/starframe.exe
}else{
  npm run tauri -- build --bundles nsis
  if($LASTEXITCODE){throw 'Desktop build failed'}
}
