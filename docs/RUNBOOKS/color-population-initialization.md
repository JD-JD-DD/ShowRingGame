# Color population initialization and activation

## Purpose and scope

This owner-operated procedure initializes one or more explicitly selected breeds and separately activates one complete breed. It does not authorize a pilot or deployment by itself. Follow [Development environment](development-environment.md), [Database connection deployment](database-connections.md), and the [Color architecture](../ARCHITECTURE/breed-color-evidence.md). Do not run the migration-deploying web build or any production migration as part of this procedure.

## Preconditions

- Confirm the target environment and approved explicit breed list and dataset revision. Never print connection strings or genetic payloads. Production mutations, deployment, and activation remain owner-operated.
- Before initialization, validate each selected profile and confirm the deployed initialization-aware foundation and reproductive writers, the pinned reference revision, and the applicable historical revisions are available. Confirm existing attempts remain grandfathered and the live database is reachable. Confirm owner approval for the pilot and a monitoring and stop plan.
- Before activation, use available deployment controls to verify the activation-aware writers, pinned and recorded historical reference revisions, deployed files and worker-cache freshness. Local CSV validation and `--confirm-deployment-ready` do not prove deployed readiness, and the command does not attest the fleet. The owner accepts remaining Alpha verification limitations based on the completed pilots; document what is actually verified and monitor deployment and runtime errors.
- PostgreSQL lock and rollback checks have been performed under the approved live-development protocol; committed cross-session foundation and whelping visibility and complete writer coordination remain incompletely tested. The owner accepts these Alpha limitations for controlled activation, without treating them as verified. The protected scan can hold the Breed row lock for a substantial time; choose an appropriate operational window, stop on unexpected contention, and never claim that an unprotected preview authorizes activation.
- Preserve hidden genetics and all historical data. Missing ancestors, partial tuples, inconsistent parentage or missing reference revisions block affected work; do not fabricate or replace records.

## Working directory and reference validation

Use PowerShell in this checkout. The environment variable names a local file; do not display its contents.

```powershell
Set-Location C:\Users\tangl\showringgame\apps\web
$env:DOTENV_CONFIG_PATH = '.env.local'
node ../../node_modules/tsx/dist/cli.mjs scripts/validateBreedColorReferenceData.ts authoring
node ../../node_modules/tsx/dist/cli.mjs scripts/validateBreedColorReferenceData.ts readiness release-1b-initial-v1 showring-color-v1 showring-color-phenotype-v1 AU
```

For an explicit batch, append breed codes to the readiness command. For a recorded historical revision, substitute that exact revision and validate only breeds it supports. Successful output reports the selected profile count. Validate the actual deployed copies and worker freshness separately as described above.

## Inspect and initialize

Inspect a single breed or explicit batch. Inspection is read-only and does not pin, initialize, or activate a breed.

```powershell
node -r dotenv/config ../../node_modules/tsx/dist/cli.mjs scripts/initializeHistoricalColor.ts --inspect --breeds=AU --revision=release-1b-initial-v1 --unit-size=5
node -r dotenv/config ../../node_modules/tsx/dist/cli.mjs scripts/initializeHistoricalColor.ts --inspect --breeds=AU,AS --revision=release-1b-initial-v1 --unit-size=5
```

After approval, initialize AU sequentially with five targets per unit. `--unit-size` accepts 1 through 100; five is the conservative first-pilot setting, not a proven universal optimum.

```powershell
node -r dotenv/config ../../node_modules/tsx/dist/cli.mjs scripts/initializeHistoricalColor.ts --execute --breeds=AU --revision=release-1b-initial-v1 --unit-size=5
```

The command pins a PENDING breed as INITIALIZING, or resumes an INITIALIZING breed only at its pinned revision. Each committed work unit is durable; an interruption or exhausted retry stops work without undoing previously committed units. To resume, rerun the **same command and revision**. The command rescans after its planned units; if new dogs appear or `remainingUninitialized` is nonzero, rerun and investigate any `invalidOrBlocked` count. A graph error can stop the command without a complete blocked-record count. Do not change the revision or repair records merely to force progress. Each output line contains aggregate counts, batch count, elapsed time and retry metrics; it does not establish activation readiness.

For the pilot's before-and-after preservation check, fingerprint every AU Dog record in stable Dog ID order, excluding only `colorGenotype`, `colorPhenotype`, `colorDatasetRevision`, and `updatedAt`; include every other Dog field. The baseline hashes each remaining PostgreSQL `to_jsonb(d)` representation with MD5, concatenates those hashes in Dog ID order, and MD5-hashes the result. Use the same method for comparison. Prisma ordinarily updates `updatedAt` when the Color tuple is written, and that modification timestamp change is expected and accepted. Compare population counts as well as fingerprints, and investigate differences: concurrent gameplay or newly created dogs can legitimately change the snapshot, so a mismatch alone does not establish initialization damage. Keep record identities and genetic payloads out of reports.

For subsequent pilots and rollout, capture a private per-record and per-field hash baseline immediately before initialization or resume, then compare afterward. In the web working directory, choose a new file in your user-private temporary directory and verify its Windows access permissions; the file contains linkable pseudonymous record fingerprints and must not be committed, shared, or logged. The diagnostic reads one repeatable-read, read-only database snapshot and prints only aggregate counts, changed field names, and aggregate fingerprints. It refuses to overwrite an existing baseline. Replace the breed and filename explicitly for each operation:

```powershell
$env:DOTENV_CONFIG_PATH = '.env.local'
node -r dotenv/config scripts/colorPreservationDiagnostic.cjs snapshot AS "$env:TEMP\showring-as-color-preservation-14g2.json"
node -r dotenv/config scripts/colorPreservationDiagnostic.cjs compare AS "$env:TEMP\showring-as-color-preservation-14g2.json"
```

Compare reports newly created, missing, and changed records and counts by changed field, without individual identities or values. Investigate differences against authorized gameplay history; hashes alone do not establish cause. The Color fingerprint includes the complete tuple and is reported only as an aggregate. Retain the private baseline through resume verification, then dispose of it according to local data-handling practice.

## Readiness and explicit activation

### Deployment and writer coordination checklist

Before the first activation, the owner should inspect the Vercel Production deployment serving traffic and record its deployment identifier and source commit; compare that commit with the reviewed activation-aware foundation, breeding, ordinary whelping and emergency writers. Confirm scheduled or independently deployed writers use the same reviewed implementation. Where available, inspect deployed artifacts or an authorized private runtime to verify `prisma/data/breeds.csv` and all five `breed_color_*.csv` files and required pinned and historical revisions. The local `next.config.ts` tracing rule and local CSV readiness indicate intended packaging, not proof of a deployed artifact. Record unavailable verification as an accepted Alpha limitation, and stop for actual missing files, incompatible writers or profile errors. Do not expose secrets or genetic payloads.

Identify every active Vercel deployment and independent worker that can write dogs or reproductive records. Confirm new instances use the reviewed artifact and that no older process with stale process-local reference caches remains. Use the owner's existing Vercel and worker operational controls; this runbook does not authorize a deployment, restart or configuration change. Confirm the Neon target matches the intended live environment without printing connection strings.

Observe naturally occurring foundation and whelping events as available without altering pregnancies: check that committed new dogs are included in completeness and that attempts initiated while INITIALIZING retain grandfathered policy. Correlate observations through authorized private access and report aggregates only. These untested cross-session scenarios remain Alpha limitations, not additional activation gates under the owner's decision. Do not hold the Breed barrier while waiting for writer-held Dog, attempt, emergency or contract rows.

### Post-activation monitoring

After an expressly owner-operated activation, inspect the breed's aggregate completeness and application logs. Through authorized private access, verify that new foundation dogs have valid complete Color tuples; new breeding attempts use the policy and revision pinned at initiation; earlier grandfathered attempts retain their policy; delivered offspring have valid inherited tuples; and prospective viability summaries are finalized privately. Watch for unexpected uninitialized or partial dogs, profile or revision errors, failed transactions, lock waits and database contention. Do not expose genotypes or loss summaries in player-facing logs. Escalate unexpected results and pause further breed activations; do not retroactively replace genetic truth. Absence of a natural foundation, breeding or whelping event leaves that path unobserved rather than passing it automatically.

The readiness preview below reads the selected breed and population without an exclusive barrier. `protected: false` means it is informational and can become stale. An INITIALIZING breed with zero uninitialized and invalid records is eligible for the later protected check; ACTIVE on a post-activation inspection reports the current state. A conflicting pinned revision is rejected.

```powershell
node -r dotenv/config ../../node_modules/tsx/dist/cli.mjs scripts/activateBreedColor.ts --inspect --breed=AU --revision=release-1b-initial-v1
```

Only after the owner has verified every activation prerequisite and approved the transition, execute the following **once per explicitly selected breed**. The confirmation flag is the operator's attestation; it does not itself inspect deployments or caches.

```powershell
node -r dotenv/config ../../node_modules/tsx/dist/cli.mjs scripts/activateBreedColor.ts --activate --breed=AU --revision=release-1b-initial-v1 --confirm-deployment-ready
```

The command opens a fresh READ COMMITTED transaction, takes the exclusive Breed barrier, checks current completeness and then conditionally changes that same pinned breed to ACTIVE in the same transaction. It does not lock Dog or attempt rows, take the foundation inventory advisory lock, or change grandfathered attempts. Incomplete, invalid, changed-state or conflicting-revision checks fail without activation. The scan may block same-breed writers while the Breed barrier is held. No automatic activation follows initialization.

Verify the resulting state and aggregate completeness with the same read-only command:

```powershell
node -r dotenv/config ../../node_modules/tsx/dist/cli.mjs scripts/activateBreedColor.ts --inspect --breed=AU --revision=release-1b-initial-v1
```

Expected state is ACTIVE with zero uninitialized and invalid records. Investigate any unexpected state or concurrent-write anomaly without changing historical records. A successful command alone does not establish that every deployed worker was fresh or that every concurrency scenario was tested.

## Failure handling and later releases

For the owner-operated initial rollout after AU, AS and GD are ACTIVE, run the following from the web working directory. This explicitly executes production initialization and activation for the other 184 breeds in the initial-release readiness manifest; it must only be run by the owner after reviewing deployment and monitoring readiness.

```powershell
Set-Location C:\Users\tangl\showringgame\apps\web
pwsh -NoProfile -File scripts/rolloutInitialBreedColor.ps1 -Execute
```

The script processes breeds sequentially, uses five-target work units, validates command exit codes and aggregate responses, skips an already ACTIVE breed only when its pinned revision and population are complete, and performs the protected activation and post-activation inspection for each other breed. It stops on a conflicting revision, failed command, invalid tuple, incomplete population, or unexpected response. Rerun the same command to resume; durable existing Color tuples are preserved by the canonical authorities. Console output shows per-breed progress, counts, timing, retry metrics and an estimated remaining time based on the current run, which is not a completion guarantee. Aggregate JSON lines are appended to `%TEMP%\showring-color-rollout-1b.jsonl`; pass `-LogPath <private-path>` to select another location. The log contains no individual genotypes or connection strings. Treat a logging failure as a stop, inspect the current breed and rerun after correcting it.

Known transaction conflicts use at most three attempts with short jittered delays; exhausted attempts stop safely and emit aggregate retry metrics. Fix the underlying issue, verify the pinned revision, and rerun initialization. For activation failure, inspect again and revalidate prerequisites; do not use a stale preview or substitute another revision. Do not expose raw genetic data in logs or player communications.

The AU, AS and GD initialization pilots are complete. Proceed with owner-operated activation sequentially, monitoring each breed, then initialize the remaining initial-target breeds in explicit batches using five-target units and the same protected activation authority. Future deferred and newly released breeds use the same explicit validation, initialization, protected completeness and activation procedure, preserving previously assigned genotypes and expression revisions.
