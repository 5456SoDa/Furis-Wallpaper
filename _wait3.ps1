$ErrorActionPreference = "Continue"
$credText = ("protocol=https`nhost=github.com`n`n" | git credential-manager get 2>$null)
$token = $null
foreach ($line in ($credText -split "`n")) { if ($line -like "password=*") { $token = $line.Substring(9).Trim() } }
$headers = @{ Authorization = "Bearer $token"; "User-Agent" = "lumora-check" }
$repo = "5456SoDa/iris-rust-power-window-11"
$wantSha = "3e27f46"
for ($i = 0; $i -lt 80; $i++) {
  try { $runs = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$repo/actions/runs?per_page=8" }
  catch { "API_ERR"; Start-Sleep 30; continue }
  $target = $runs.workflow_runs | Where-Object { $_.head_branch -eq "v0.1.9" -and $_.head_sha -like "$wantSha*" } | Select-Object -First 1
  if (-not $target) { "waiting for new run..."; Start-Sleep 30; continue }
  "RUN $($target.id) $($target.status)/$($target.conclusion)"
  if ($target.status -eq "completed") {
    $jobs = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$repo/actions/runs/$($target.id)/jobs?per_page=20"
    foreach ($j in $jobs.jobs) { "JOB $($j.name): $($j.status)/$($j.conclusion)" }
    if ($target.conclusion -ne "success") {
      $testJob = $jobs.jobs | Where-Object { $_.name -eq "Test" } | Select-Object -First 1
      $logFile = Join-Path $env:TEMP "lumora-ci-test2.log"
      try { Invoke-WebRequest -Headers $headers -Uri "https://api.github.com/repos/$repo/actions/jobs/$($testJob.id)/logs" -OutFile $logFile; "LOG2 $logFile" } catch { "log fetch failed: $_" }
    }
    break
  }
  Start-Sleep 30
}
