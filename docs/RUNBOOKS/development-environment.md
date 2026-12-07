# Development environment execution

## Scope and authority

This is the canonical workflow for development execution. ShowRing is an active alpha; the owner authorizes focused, owner-directed development and validation against the configured production dataset. A separate database is not required. Inspect a script's effects before running it: this authorization does not grant unrestricted writes. Preserve historical facts, transaction boundaries, authorization, and privacy. The owner alone performs commits, pushes, merges, deployments, production configuration changes, and production database migrations.

## Working directories and tools

- The repository root contains the workspace package manifest and `node_modules`; the web application is `apps/web`. Commands below specify their working directory and use Windows PowerShell.
- The root manifest declares `pnpm@8.15.6`. The web manifest lists focused scripts. A package-manager invocation may attempt dependency changes; do not permit an unexpected purge or reinstall. The direct local `tsx` method below was successfully used for the Community regression.
- The commands below are examples for the named scripts, not blanket authorization to run other scripts. Review their database and external side effects first.

## Verified focused validation

From the repository root, the web TypeScript check has succeeded:

```powershell
node_modules\.bin\tsc.cmd --noEmit -p apps\web\tsconfig.json --incremental false
```

For the recent database-backed Community regression, the following succeeded from `apps/web` with network access outside the sandbox:

```powershell
$env:DOTENV_CONFIG_PATH='.env.local'; node -r dotenv/config ../../node_modules/tsx/dist/cli.mjs scripts/testCommunityReadPerformance.ts
```

The recent Community prestige diagnostic succeeded from `apps/web` using the same environment-loading and permission method:

```powershell
$env:DOTENV_CONFIG_PATH='.env.local'; node -r dotenv/config ../../node_modules/tsx/dist/cli.mjs scripts/measureCommunityPrestige.ts
```

The diagnostic script was present in the local working tree when verified; its availability in another checkout is unverified. These are read-oriented diagnostics, but they can issue expensive queries against live data. Choose focused workloads and avoid unnecessary concurrent runs. The script and dataset can change, so inspect their current behavior before reuse.

## Configuration and Neon connections

The successful commands loaded the web application's local `.env.local` through `dotenv`; a root `.env` was also present in the inspected environment. Existing process environment variables can affect dotenv loading. Never print or record their values, connection strings, credentials, or tokens.

Prisma Client and application scripts use `DATABASE_URL`; Prisma CLI direct operations use `DIRECT_URL`. The schema and connection deployment procedure distinguish pooled runtime and direct migration endpoints. See [Database connection deployment](database-connections.md) for connection requirements and owner-operated configuration. Whether another script loads these files automatically, or needs a direct connection, is unverified until inspected and tested.

## Build and deployment

The minimal Send Feedback feature requires the owner to set server-only `FEEDBACK_OWNER_KENNEL_ID` to the designated owner's existing active, messageable kennel ID in each intended deployment environment. It is not an arbitrary administrator selection and must not be exposed to the browser. Without it, submissions fail closed with a temporary-unavailable response. Existing messaging block and moderation rules still apply; changing production configuration and deploying remain owner operations.

For the separately authorized Color population procedure and activation prerequisites, see [Color population initialization and activation](color-population-initialization.md). That runbook does not authorize deployment, population initialization, or activation by itself.

The web package defines `pnpm run build` from `apps/web` as `prisma migrate deploy`, then `prisma generate`, then `next build`. It can apply pending migrations. A successful build procedure has not been verified here. Codex must not execute this build against production because production migration execution is owner-only; the owner may use the package build as part of an authorized release after reviewing its effects. Do not replace it with a direct migration command to evade this boundary. Deployments and Vercel configuration are owner operations.

## Failures and maintenance

The sandboxed Community diagnostic could not reach Neon; the same diagnostic and regression succeeded with approved outside-sandbox execution and the web `.env.local`. An outside-sandbox attempt that passed the dotenv path as a trailing script argument reached Neon but failed authentication; the source of its effective credentials was not verified. Running the diagnostic from the repository root without the web TypeScript path configuration failed to resolve the `@/` alias. Do not repeat these approaches unless the relevant environment changes. These observations do not establish that every failure has the same cause.

Use the established method first and respect platform approval requirements. If it fails, make one proportionate recovery attempt; if that fails, report the failure and provide the owner the exact command, working directory, and required environment-file name without exposing secrets. Continue independent implementation when possible. Do not start a broad environment investigation, retry known failures without changed conditions, or create alternative infrastructure solely for routine validation.

When a method is successfully verified, add it here with its working directory, scope, and side effects. Record confirmed incompatibilities and relevant conditions. When the environment materially changes, revise the affected procedure rather than rediscovering the entire environment. Mark unverified methods explicitly and never include secret values.
