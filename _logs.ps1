$ErrorActionPreference = "Continue"
$credText = ("protocol=https`nhost=github.com`n`n" | git credential-manager get 2>$null)
$token = $null
foreach ($line in ($credText -split "`n")) { if ($line -like "password=*") { $token = $line.Substring(9).Trim() } }
$headers = @{ Authorization = "Bearer $token"; "User-Agent" = "lumora-check"; Accept = "application/vnd.github+json" }
$repo = "5456SoDa/iris-rust-power-window-11"
$runId = 49131382316
$jobs = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$repo/actions/runs/$runId/jobs?per_page=20"
foreach ($j in $jobs.jobs) {
  "JOB $($j.id) $($j.name): $($j.conclusion)"
  foreach ($s in $j.steps) {
    if ($s.conclusion -eq "failure") { "  FAILED STEP: $($s.name) number=$($s.number)" }
  }
}
$testJob = $jobs.jobs | Where-Object { $_.name -eq "Test" } | Select-Object -First 1
$logFile = Join-Path $env:TEMP "lumora-ci-test.log"
Invoke-WebRequest -Headers $headers -Uri "https://api.github.com/repos/$repo/actions/jobs/$($testJob.id)/logs" -OutFile $logFile
"LOG saved $logFile size=$((Get-Item $logFile).Length)"
