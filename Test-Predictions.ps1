# Touchline Prediction Diagnostic — run locally to see WHY predictions are not placed.
# Usage: powershell -ExecutionPolicy Bypass -File Test-Predictions.ps1
# Saves output to Touchline-Prediction-Diagnostic.txt and opens it in Notepad.

$prod = "https://touchline.mgyf97n49t.workers.dev"
$out  = "C:\Users\Mbaza\Downloads\Touchline-Prediction-Diagnostic.txt"

"=== TOUCHLINE PREDICTION DIAGNOSTIC ===" | Tee-Object -FilePath $out
"Date: $(Get-Date -Format o)" | Tee-Object -FilePath $out -Append
"" | Tee-Object -FilePath $out -Append

# --- 1. Check /health ---
"--- 1. PRODUCTION HEALTH ---" | Tee-Object -FilePath $out -Append
try {
    $health = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 15 "$prod/health").Content | ConvertFrom-Json
    "Feed state: $($health.feedState)" | Tee-Object -FilePath $out -Append
    "Providers: $($health.providerCount) ($($health.providerHealth.Count) leagues)" | Tee-Object -FilePath $out -Append
    "Watchdog: $($health.watchdog)" | Tee-Object -FilePath $out -Append
} catch {
    "Health check FAILED: $($_.Exception.Message)" | Tee-Object -FilePath $out -Append
}
"" | Tee-Object -FilePath $out -Append

# --- 2. Check /schedule — what predictionReason does each match have? ---
"--- 2. MATCH PREDICTION STATUS (from /schedule) ---" | Tee-Object -FilePath $out -Append
try {
    $sched = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 15 "$prod/schedule").Content | ConvertFrom-Json
    $upcoming = $sched.matches | Where-Object { $_.status -eq 'upcoming' -or $_.analysisPending -eq $true }
    "Total matches in schedule: $($sched.matches.Count)" | Tee-Object -FilePath $out -Append
    "Upcoming matches: $($upcoming.Count)" | Tee-Object -FilePath $out -Append
    "" | Tee-Object -FilePath $out -Append

    $byReason = @{}
    $byLeague = @{}
    foreach ($m in $upcoming) {
        $reason = if ($m.predictionReason) { $m.predictionReason } elseif ($m.analysisPending) { "analysisPending (no reason)" } else { "HAS PREDICTION" }
        if (-not $byReason.ContainsKey($reason)) { $byReason[$reason] = 0 }
        $byReason[$reason]++

        $league = $m.league
        if (-not $byLeague.ContainsKey($league)) { $byLeague[$league] = @{total=0; pending=0; predicted=0} }
        $byLeague[$league].total++
        if ($m.analysisPending -or $m.predictionReason) { $byLeague[$league].pending++ } else { $byLeague[$league].predicted++ }
    }

    "PREDICTION REASONS (why predictions are missing):" | Tee-Object -FilePath $out -Append
    $byReason.GetEnumerator() | Sort-Object Value -Descending | ForEach-Object {
        "  $($_.Value) matches: $($_.Key)" | Tee-Object -FilePath $out -Append
    }
    "" | Tee-Object -FilePath $out -Append

    "BY LEAGUE:" | Tee-Object -FilePath $out -Append
    $byLeague.GetEnumerator() | Sort-Object Name | ForEach-Object {
        $v = $_.Value
        $status = if ($v.pending -eq $v.total) { "ALL PENDING" } elseif ($v.predicted -eq $v.total) { "ALL PREDICTED" } else { "MIXED" }
        "  {0,-30} {1,3} total / {2,3} pending / {3,3} predicted  [{4}]" -f $_.Key, $v.total, $v.pending, $v.predicted, $status | Tee-Object -FilePath $out -Append
    }
    "" | Tee-Object -FilePath $out -Append

    "SAMPLE MATCHES (first 10 upcoming):" | Tee-Object -FilePath $out -Append
    $upcoming | Select-Object -First 10 | ForEach-Object {
        $reason = if ($_.predictionReason) { $_.predictionReason } elseif ($_.analysisPending) { "analysisPending" } else { "HAS PREDICTION (model=$($_.model))" }
        $pick = if ($_.recommendation -and $_.recommendation.team) { $_.recommendation.team } else { "none" }
        "  {0,-25} {1} vs {2} | {3}" -f $_.league, $_.home, $_.away, $reason | Tee-Object -FilePath $out -Append
        if ($_.recommendation -and $_.recommendation.team) {
            "    Pick: $pick | Probs: $($_.probs -join ', ') | Verified: $($_.verification.passed)" | Tee-Object -FilePath $out -Append
        }
    }
} catch {
    "Schedule fetch FAILED: $($_.Exception.Message)" | Tee-Object -FilePath $out -Append
}
"" | Tee-Object -FilePath $out -Append

# --- 3. Check /history-health (admin endpoint) ---
"--- 3. HISTORY CACHE HEALTH (requires admin secret) ---" | Tee-Object -FilePath $out -Append
$secret = Read-Host "Enter your ADMIN_REPORT_SECRET (or press Enter to skip)"
if ($secret) {
    try {
        $headers = @{ Authorization = "Bearer $secret" }
        $histHealth = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 15 -Headers $headers "$prod/history-health").Content | ConvertFrom-Json
        "History cache status per league:" | Tee-Object -FilePath $out -Append
        foreach ($l in $histHealth.leagues) {
            $freshness = if ($l.freshness) { $l.freshness.state } else { "unknown" }
            $matches = if ($l.matches) { $l.matches } else { 0 }
            "  {0,-25} matches={1,4} freshness={2} retrieved={3}" -f $l.league, $matches, $freshness, ($l.retrievedAt -replace 'T.*','') | Tee-Object -FilePath $out -Append
        }
    } catch {
        "History health fetch FAILED (check admin secret): $($_.Exception.Message)" | Tee-Object -FilePath $out -Append
    }
} else {
    "Skipped (no admin secret provided)." | Tee-Object -FilePath $out -Append
}
"" | Tee-Object -FilePath $out -Append

# --- 4. Diagnosis ---
"--- 4. DIAGNOSIS ---" | Tee-Object -FilePath $out -Append
"Based on the prediction reasons above:" | Tee-Object -FilePath $out -Append
"" | Tee-Object -FilePath $out -Append
"If matches show 'Historical cache unavailable':" | Tee-Object -FilePath $out -Append
"  -> The football-data.co.uk history KV cache is empty for that league." | Tee-Object -FilePath $out -Append
"  -> The cron sync runs one league per minute on rotation. Wait 15-30 min." | Tee-Object -FilePath $out -Append
"" | Tee-Object -FilePath $out -Append
"If matches show 'Historical cache expired':" | Tee-Object -FilePath $out -Append
"  -> The KV cache is older than 7 days. The cron will refresh it." | Tee-Object -FilePath $out -Append
"" | Tee-Object -FilePath $out -Append
"If matches show 'Insufficient pooled evidence':" | Tee-Object -FilePath $out -Append
"  -> The ESPN expanded-history backfill hasn't collected enough data yet." | Tee-Object -FilePath $out -Append
"  -> New cup competitions (Copa del Rey, etc.) need time to accumulate." | Tee-Object -FilePath $out -Append
"" | Tee-Object -FilePath $out -Append
"If matches show 'Team identity unresolved':" | Tee-Object -FilePath $out -Append
"  -> The ESPN team ID doesn't match any team in the historical CSV." | Tee-Object -FilePath $out -Append
"  -> This happens for newly promoted teams or name mismatches." | Tee-Object -FilePath $out -Append
"" | Tee-Object -FilePath $out -Append
"If matches show 'Insufficient venue history':" | Tee-Object -FilePath $out -Append
"  -> One or both teams have fewer than 4 home/away matches in the cache." | Tee-Object -FilePath $out -Append
"  -> Wait for more match results to be collected." | Tee-Object -FilePath $out -Append
"" | Tee-Object -FilePath $out -Append
"=== END OF DIAGNOSTIC ===" | Tee-Object -FilePath $out -Append

Write-Host ""
Write-Host "Diagnostic saved to: $out" -ForegroundColor Green
Write-Host "Opening in Notepad..." -ForegroundColor Green
Notepad $out
