# Local GNU release recipe for hosts with WinLibs GCC 16 and LLVM-MinGW.
# Run from project root after building dist and preparing tools as in README.md.
param([Parameter(Mandatory=$true)][string]$GccBin,[Parameter(Mandatory=$true)][string]$LlvmBin,[switch]$Smoke)
$ErrorActionPreference='Stop'
$env:RUSTUP_TOOLCHAIN='stable-x86_64-pc-windows-gnu'
$env:CARGO_TARGET_DIR="$(Convert-Path tools)\target"
$env:RC=(Resolve-Path "$LlvmBin\windres.exe").Path
$env:Path="$(Convert-Path tools);$GccBin;$env:Path"
# GNU windres cannot preprocess include directories with spaces in their names.
rustc scripts/windres.rs -o tools/windres.exe
if($LASTEXITCODE){throw 'Windres adapter failed'}
# Use only the manifest emitted by Tauri. WinLibs GCC 16 injects another by default.
[IO.File]::WriteAllText("$PWD\tools\starframe.specs","*endfile:" + [char]10 + "crtend.o%s" + [char]10 + [char]10)
$features=if($Smoke){'custom-protocol,smoke'}else{'custom-protocol'}
cargo rustc --features $features --release --target x86_64-pc-windows-gnu --manifest-path src-tauri/Cargo.toml -- -C "link-arg=-specs=$(Convert-Path tools/starframe.specs)"
if($LASTEXITCODE){throw 'Build failed'}
if($Smoke){
 New-Item -ItemType Directory -Force test-data | Out-Null
 & ./scripts/smoke.ps1 -Executable tools/target/x86_64-pc-windows-gnu/release/starframe.exe
}else{
 node node_modules/@tauri-apps/cli/tauri.js bundle --target x86_64-pc-windows-gnu -b nsis --no-binary-patching
 if($LASTEXITCODE){throw 'Installer build failed'}
}
