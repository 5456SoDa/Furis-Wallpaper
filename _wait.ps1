$ErrorActionPreference = "Continue"
$inputLines = @("protocol=https", "host=github.com", "")
$credText = ($inputLines -join "`n") | git credential-manager get 2>$null
$token = $null
foreach ($line in ($credText -split "`n")) {
  if ($line -like "password=*") { $token = $line.Substring(9).Trim() }
}
if (-not $token) { "NO_TOKEN"; exit 1 }
$headers = @{ Authorization = "Bearer $token"; "User-Agent" = "lumora-check" }
$repo = "5456SoDa/iris-rust-power-window-11"
for ($i = 0; $i -lt 40; $i++) {
  try {
    $runs = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$repo/actions/runs?per_page=5"
  } catch { "API_ERR $_"; Start-Sleep 30; continue }
  $run = $runs.workflow_runs | Where-Object { $_.head_branch -eq "v0.1.9" } | Select-Object -First 1
  if (-not $run) { "waiting for run..."; Start-Sleep 30; continue }
  "RUN $($run.id) status=$($run.status) conclusion=$($run.conclusion)"
  if ($run.status -eq "completed") {
    $jobs = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$repo/actions/runs/$($run.id)/jobs?per_page=20"
    foreach ($j in $jobs.jobs) { "JOB $($j.name): $($j.status)/$($j.conclusion)" }
    break
  }
  Start-Sleep 30
}
