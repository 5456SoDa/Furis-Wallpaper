$ErrorActionPreference = "Continue"
$credText = ("protocol=https`nhost=github.com`n`n" | git credential-manager get 2>$null)
$token = $null
foreach ($line in ($credText -split "`n")) { if ($line -like "password=*") { $token = $line.Substring(9).Trim() } }
$headers = @{ Authorization = "Bearer $token"; "User-Agent" = "lumora-check" }
$repo = "5456SoDa/iris-rust-power-window-11"
$seen = @{}
for ($i = 0; $i -lt 60; $i++) {
  try { $runs = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$repo/actions/runs?per_page=6" }
  catch { "API_ERR"; Start-Sleep 30; continue }
  $run = $runs.workflow_runs | Where-Object { $_.head_branch -eq "v0.1.9" -and $_.head_sha -like "3e27f46*" -or $_.id } | Select-Object -First 1
  $target = $runs.workflow_runs | Where-Object { $_.head_branch -eq "v0.1.9" } | Sort-Object created_at -Descending | Select-Object -First 1
  if (-not $target) { "waiting..."; Start-Sleep 30; continue }
  $key = "$($target.id):$($target.status):$($target.conclusion)"
  if (-not $seen.ContainsKey($key)) { $seen[$key] = $true; "RUN $($target.id) sha=$($target.head_sha.Substring(0,7)) status=$($target.status) conclusion=$($target.conclusion)" }
  if ($target.status -eq "completed") {
    $jobs = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$repo/actions/runs/$($target.id)/jobs?per_page=20"
    foreach ($j in $jobs.jobs) { "JOB $($j.name): $($j.status)/$($j.conclusion)" }
    break
  }
  Start-Sleep 30
}
