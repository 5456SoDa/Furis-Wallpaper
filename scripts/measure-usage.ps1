# Lumora usage probe
#
# Measures the real cost of the manager and the background engine over a
# window of time. Run it once per scenario from the plan:
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/measure-usage.ps1 -Seconds 60
#
# CPU is reported as a share of the whole machine (all cores), the same
# number Task Manager shows. RAM is the private working set.

param(
  [int]$Seconds = 60,
  [string[]]$Names = @("lumora", "lumora-daemon")
)

$ErrorActionPreference = "Stop"
$cores = [Environment]::ProcessorCount
"cores=$cores seconds=$Seconds"

function Read-Sample {
  param([string]$Name)
  $rows = @()
  foreach ($p in (Get-Process -Name $Name -ErrorAction SilentlyContinue)) {
    $rows += [pscustomobject]@{
      Name      = $p.ProcessName
      Pid       = $p.Id
      Cpu       = $p.TotalProcessorTime.TotalSeconds
      PrivateMB = [math]::Round($p.PrivateMemorySize64 / 1MB, 1)
      WorkSetMB = [math]::Round($p.WorkingSet64 / 1MB, 1)
      Threads   = $p.Threads.Count
    }
  }
  $rows
}

$before = @{}
foreach ($n in $Names) { $before[$n] = Read-Sample -Name $n }

# GPU busy time for these processes, when the counter set exists.
$gpuBefore = @{}
try {
  $samples = (Get-Counter '\GPU Engine(*)\Utilization Percentage' -ErrorAction Stop).CounterSamples
  foreach ($s in $samples) { $gpuBefore[$s.InstanceName] = $s.CookedValue }
} catch { "gpu counters unavailable" }

$start = Get-Date
Start-Sleep -Seconds $Seconds
$elapsed = ((Get-Date) - $start).TotalSeconds

"--- result ---"
foreach ($n in $Names) {
  $after = Read-Sample -Name $n
  foreach ($row in $after) {
    $old = $before[$n] | Where-Object { $_.Pid -eq $row.Pid } | Select-Object -First 1
    if (-not $old) { continue }
    $cpuDelta = $row.Cpu - $old.Cpu
    $pct = [math]::Round(($cpuDelta / $elapsed / $cores) * 100, 2)
    "{0} pid={1} cpu={2}% ram_private={3}MB ram_workset={4}MB threads={5}" -f `
      $row.Name, $row.Pid, $pct, $row.PrivateMB, $row.WorkSetMB, $row.Threads
  }
}

try {
  $samples = (Get-Counter '\GPU Engine(*)\Utilization Percentage' -ErrorAction Stop).CounterSamples
  $byPid = @{}
  foreach ($s in $samples) {
    if ($s.InstanceName -match 'pid_(\d+)') {
      $pidText = $Matches[1]
      $byPid[$pidText] = [math]::Round(($byPid[$pidText] + $s.CookedValue), 2)
    }
  }
  foreach ($p in (Get-Process -Name $Names -ErrorAction SilentlyContinue)) {
    $key = "$($p.Id)"
    if ($byPid.ContainsKey($key)) { "gpu pid=$key engine_sum={0}%" -f $byPid[$key] }
  }
} catch { "gpu counters unavailable" }
