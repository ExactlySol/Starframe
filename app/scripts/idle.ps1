param([Parameter(Mandatory=$true)][string]$Executable)
$ErrorActionPreference='Stop'
$path=(Get-Item -LiteralPath $Executable).FullName
$process=Get-Process Starframe | Where-Object Path -eq $path | Select-Object -First 1
if(!$process){throw "Start Starframe first"}
Start-Sleep -Seconds 7
if($process.HasExited){throw "Application exited $($process.ExitCode)"}
$process.Refresh()
"Running $($process.MainWindowTitle)"
$ids=@($process.Id)
$views=Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'"
foreach($level in 1..4){
  $ids+=@($views | Where-Object {$ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId} | Select-Object -ExpandProperty ProcessId)
}
function Measure-StarframeProcesses {
  $tasks=Get-Process -Id $ids -ErrorAction SilentlyContinue
  [PSCustomObject]@{Count=$tasks.Count;Cpu=($tasks | Measure-Object CPU -Sum).Sum;PrivateMB=[math]::Round(($tasks | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB,1);WorkingSetMB=[math]::Round(($tasks | Measure-Object WorkingSet64 -Sum).Sum / 1MB,1)}
}
$before=Measure-StarframeProcesses
$timer=[Diagnostics.Stopwatch]::StartNew()
try{
 $samples=Get-Counter '\GPU Engine(*)\Utilization Percentage' -SampleInterval 1 -MaxSamples 5 -ErrorAction Stop
 $values=foreach($sample in $samples){($sample.CounterSamples | Where-Object { $_.InstanceName -match '^pid_(\d+)_' -and $ids -contains [int]$Matches[1]} | Measure-Object CookedValue -Sum).Sum}
 "GPU summed engines average $([math]::Round(($values|Measure-Object -Average).Average,3))%"
}catch{"GPU counter unavailable"}
Start-Sleep -Seconds 6
$after=Measure-StarframeProcesses
$seconds=$timer.Elapsed.TotalSeconds
$after | Format-List
"CPU $([math]::Round(100*($after.Cpu-$before.Cpu)/$seconds/[Environment]::ProcessorCount,3))% of machine over $([math]::Round($seconds,1)) seconds"
