param([Parameter(Mandatory=$true)][string]$Executable)
$ErrorActionPreference='Stop'
$exe=Get-Item -LiteralPath $Executable
$folder=Join-Path (Resolve-Path "$PSScriptRoot\..\test-data") ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path "$folder\Deadlock" | Out-Null
$clip="$folder\Deadlock\Test clip.mp4"
& "$($exe.DirectoryName)\ffmpeg.exe" -v error -f lavfi -i testsrc2=s=640x360:r=30 -f lavfi -i sine=frequency=440 -f lavfi -i sine=frequency=880 -f lavfi -i sine=frequency=1320 -map 0:v -map 1:a -map 2:a -map 3:a -metadata:s:a:0 handler_name=Reference -t 14 -c:v libx264 -g 30 -c:a aac $clip
if($LASTEXITCODE){throw "Could not generate test media"}
if($env:STARFRAME_SEQUENCE_TEST){
 & "$($exe.DirectoryName)\ffmpeg.exe" -v error -f lavfi -i sine=frequency=1700:duration=3 "$folder\Deadlock\tone.wav"
 if($LASTEXITCODE){throw "Failed sound fixture"}
}
$hash=(Get-FileHash -LiteralPath $clip).Hash
$process=Start-Process -FilePath $exe.FullName -WorkingDirectory $folder -WindowStyle Hidden -PassThru
if(!$process.WaitForExit(150000)){throw "Test timed out in $folder"}
if((Get-FileHash -LiteralPath $clip).Hash -ne $hash){throw "Source changed"}
"Process exit code $($process.ExitCode) | Original SHA-256 intact"
Get-Content -LiteralPath "$folder\report.txt"
if(!(Select-String -LiteralPath "$folder\report.txt" -Pattern '"success":true' -Quiet)){throw "Smoke test failed"}

