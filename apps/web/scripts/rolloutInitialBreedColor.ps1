param(
    [Parameter(Mandatory = $true)][switch]$Execute,
    [string]$LogPath = (Join-Path $env:TEMP 'showring-color-rollout-1b.jsonl')
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $Execute) { throw 'Explicit -Execute is required.' }
$revision = 'release-1b-initial-v1'
$web = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$manifestPath = Join-Path $web '../../docs/RESEARCH/canine-genetics/dreger-2019/derived/initial_release_readiness.json'
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$codes = @($manifest.breedCodes)
if ($manifest.revision -ne $revision -or $codes.Count -ne 187 -or @($codes | Select-Object -Unique).Count -ne 187 -or @($codes | Where-Object { $_ -cnotmatch '^[A-Z]{2}$' }).Count -ne 0) { throw 'Invalid initial-release readiness manifest.' }
foreach ($pilot in @('AU', 'AS', 'GD')) { if ($pilot -cnotin $codes) { throw 'Pilot missing from initial-release manifest.' } }
$targets = @($codes | Where-Object { $_ -cnotin @('AU', 'AS', 'GD') })
if ($targets.Count -ne 184) { throw 'Unexpected target count.' }
$env:DOTENV_CONFIG_PATH = '.env.local'
$tsx = '../../node_modules/tsx/dist/cli.mjs'
$elapsed = [System.Diagnostics.Stopwatch]::StartNew()
$completed = 0
$newDogs = 0

function Write-Event($event) {
    $event | ConvertTo-Json -Depth 10 -Compress | Add-Content -LiteralPath $LogPath -Encoding UTF8
}
function Invoke-Authority([string]$script, [string[]]$arguments) {
    # Never print or persist untrusted error text or raw command output.
    $output = @(& node -r dotenv/config $tsx $script @arguments 2>$null)
    if ($LASTEXITCODE -ne 0) { throw "Authority failed: $script (exit $LASTEXITCODE)." }
    if ($output.Count -ne 1) { throw "Unexpected authority output: $script." }
    try { return ($output[0] | ConvertFrom-Json -ErrorAction Stop) }
    catch { throw "Invalid authority response: $script." }
}
function Assert-Counts($result, [string]$breed) {
    if ($result.breedCode2 -cne $breed -or $result.datasetRevision -cne $revision -or $result.totalObserved -lt 0 -or $result.initialized -lt 0 -or $result.uninitialized -lt 0 -or $result.invalid -ne 0 -or ($result.initialized + $result.uninitialized + $result.invalid) -ne $result.totalObserved) { throw "Invalid inspection for $breed." }
}
function Inspect([string]$breed) {
    $r = Invoke-Authority 'scripts/activateBreedColor.ts' @('--inspect', "--breed=$breed", "--revision=$revision")
    Assert-Counts $r $breed
    return $r
}

Push-Location $web
try {
    for ($i = 0; $i -lt $targets.Count; $i++) {
        $breed = $targets[$i]
        Write-Host "Breed $($i + 1)/$($targets.Count): $breed (completed $completed)"
        $before = Inspect $breed
        $init = $null
        if ($before.state -eq 'ACTIVE') {
            if ($before.uninitialized -ne 0) { throw "ACTIVE population incomplete for $breed." }
            $outcome = 'already-active'
        } elseif ($before.state -in @('PENDING', 'INITIALIZING')) {
            $init = Invoke-Authority 'scripts/initializeHistoricalColor.ts' @('--execute', "--breeds=$breed", "--revision=$revision", '--unit-size=5')
            if ($init.breedCode2 -cne $breed -or $init.mode -ne 'execute' -or $init.invalidOrBlocked -ne 0 -or $init.remainingUninitialized -ne 0 -or $init.newlyInitialized -lt 0 -or $init.batches -lt 0 -or $null -eq $init.retryMetrics) { throw "Initialization incomplete or invalid for $breed." }
            $newDogs += [int]$init.newlyInitialized
            $ready = Inspect $breed
            if ($ready.state -ne 'INITIALIZING' -or $ready.uninitialized -ne 0 -or -not $ready.eligibleForProtectedCheck) { throw "Population not ready for protected activation: $breed." }
            $activation = Invoke-Authority 'scripts/activateBreedColor.ts' @('--activate', "--breed=$breed", "--revision=$revision", '--confirm-deployment-ready')
            if ($activation.breedCode2 -cne $breed -or $activation.datasetRevision -cne $revision -or $activation.state -ne 'ACTIVE' -or $null -eq $activation.retryMetrics) { throw "Invalid activation response for $breed." }
            $outcome = 'activated'
        } else { throw "Unexpected breed state for $breed." }
        $after = Inspect $breed
        if ($after.state -ne 'ACTIVE' -or $after.uninitialized -ne 0) { throw "Post-activation verification failed for $breed." }
        $completed++
        $remainingSeconds = [math]::Round(($elapsed.Elapsed.TotalSeconds / $completed) * ($targets.Count - $completed), 1)
        $event = @{ timestamp = [DateTime]::UtcNow.ToString('o'); breed = $breed; position = $i + 1; completed = $completed; total = $targets.Count; outcome = $outcome; population = $after.totalObserved; newlyInitialized = if ($null -eq $init) { 0 } else { $init.newlyInitialized }; newlyInitializedTotal = $newDogs; elapsedSeconds = [math]::Round($elapsed.Elapsed.TotalSeconds, 1); estimatedRemainingSeconds = $remainingSeconds; initializationRetries = if ($null -eq $init) { $null } else { $init.retryMetrics }; activationRetries = if ($outcome -eq 'activated') { $activation.retryMetrics } else { $null } }
        Write-Event $event
        Write-Host ($event | ConvertTo-Json -Depth 10 -Compress)
    }
} catch {
    $failure = @{ timestamp = [DateTime]::UtcNow.ToString('o'); event = 'stopped'; completed = $completed; newlyInitializedTotal = $newDogs; elapsedSeconds = [math]::Round($elapsed.Elapsed.TotalSeconds, 1); message = $_.Exception.Message }
    Write-Event $failure
    Write-Error $_
    exit 1
} finally { Pop-Location }
