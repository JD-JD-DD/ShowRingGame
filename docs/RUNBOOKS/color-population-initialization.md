# Color population initialization and activation

## Purpose and scope

This owner-operated procedure initializes one or more explicitly selected breeds and separately activates one complete breed. It does not authorize a pilot or deployment by itself. Follow [Development environment](development-environment.md), [Database connection deployment](database-connections.md), and the [Color architecture](../ARCHITECTURE/breed-color-evidence.md). Do not run the migration-deploying web build or any production migration as part of this procedure.

## Preconditions

- Confirm the target environment and approved explicit breed list and dataset revision. Never print connection strings or genetic payloads. Production mutations, deployment, and activation remain owner-operated.
- Before initialization, validate each selected profile and confirm the deployed initialization-aware foundation and reproductive writers, the pinned reference revision, and the applicable historical revisions are available. Confirm existing attempts remain grandfathered and the live database is reachable. Confirm owner approval for the pilot and a monitoring and stop plan.
- Before activation, independently verify every running writer uses the activation-aware code and has access to the pinned and all recorded historical reference revisions. Verify reference files in the **deployed artifacts**, and replace or restart every worker so its process-local reference cache is fresh. Local CSV validation and `--confirm-deployment-ready` do not prove deployed readiness. There is no automated fleet-wide cache or deployment attestation in this command: if availability or freshness cannot be verified, do not activate.
- Verify actual PostgreSQL lock ordering, rollback and concurrent-writer behavior under the approved live-development protocol. Committed cross-session visibility of foundation and whelping outputs and the complete activation/writer coordination remain validation gaps; resolve them before activation. The protected scan can hold the Breed row lock for a substantial time; measure and choose an appropriate operational window, abort on unexpected contention, and never claim that an unprotected preview authorizes activation.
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

## Readiness and explicit activation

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

Known transaction conflicts use at most three attempts with short jittered delays; exhausted attempts stop safely and emit aggregate retry metrics. Fix the underlying issue, verify the pinned revision, and rerun initialization. For activation failure, inspect again and revalidate prerequisites; do not use a stale preview or substitute another revision. Do not expose raw genetic data in logs or player communications.

The AU Stage 14G pilot is the first proposed execution: validate and inspect AU, initialize sequentially in five-target units, measure committed progress, interruption/resume, newly arriving dogs, and gameplay impact, then separately review activation prerequisites. Test remaining committed cross-session foundation and whelping visibility and reproductive coordination before activation. Future deferred and newly released breeds use the same explicit validation, initialization, protected completeness and activation procedure, preserving previously assigned genotypes and expression revisions.
