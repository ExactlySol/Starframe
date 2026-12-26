param([switch]$Smoke)
$ErrorActionPreference="Stop"
Set-Location "$PSScriptRoot\.."
if(!(Test-Path tools)){New-Item -ItemType Directory tools | Out-Null}
if(!(Test-Path tools/ffmpeg.exe) -or !(Test-Path tools/ffprobe.exe)){
  Invoke-WebRequest 'https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip' -OutFile tools/ff.zip
  if ((Get-FileHash tools/ff.zip).Hash -ne 'B9BBBB3ACECE000CBEEC994F856649354E52C773807841E78908374B24D658FD') { throw 'FFmpeg archive checksum mismatch' }
  Expand-Archive tools/ff.zip -DestinationPath tools/ff -Force
  Get-ChildItem tools/ff -Recurse -File | Where-Object Name -in 'ffmpeg.exe','ffprobe.exe','LICENSE' | Copy-Item -Destination tools
}
$expected = @{
  'ffmpeg.exe' = 'ED8F66CB877087A96F5BBB40A2944F0E764F2AD8870D5CB647360D912E62BC07'
  'ffprobe.exe' = 'DF0199F606FAA88E9AD192732A7C3987ACFB647663534C297772E17730611A08'
  'LICENSE' = '8CEB4B9EE5ADEDDE47B31E975C1D90C73AD27B6B165A1DCD80C7C545EB65B903'
}
foreach ($file in $expected.Keys) {
  if ((Get-FileHash -LiteralPath "tools/$file").Hash -ne $expected[$file]) { throw "Unexpected FFmpeg component $file" }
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
