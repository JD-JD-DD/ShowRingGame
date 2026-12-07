# Runbooks

Runbooks document repeatable operational procedures: production build/deploy validation, annual rollover, show-finalization recovery, payment reconciliation, data repair, and incident handling. They describe **how to operate** the system; they do not define gameplay design or canonical business rules.

Future runbooks use this structure:

```md
# [Procedure]
## Purpose
## When to use
## Preconditions
## Commands / steps
## Verification
## Failure handling
## Data safety
## Related architecture/design references
```

See [Development environment](development-environment.md) for the canonical development execution workflow and [Database connection deployment](database-connections.md) for pooled runtime and direct migration configuration.

See [Color population initialization and activation](color-population-initialization.md) for the owner-operated Color procedure and activation prerequisites.

The [former ShowDay calendar count population runbook](show-day-calendar-count-population.md) is retired and retained as historical context.

The Year 13 regular-show repair CLI is inspection-only: its default `--mode=dry-run` retains the historical plan, while `--mode=execute` and the service execute entry point are retired under historical permanence. The plan describes former proposed actions, not permission to modify historical records. External scripts and older deployed versions require separate operational verification.

The Year 11 invitational historical repair script is retired and does not execute its former write routine. The duplicate-breed migration scripts retain read-only planning, but their apply paths mix current configuration with historical competition writes and are not approved for finalized-history changes; their continuing operational use requires a separate scoped decision. Year 15 schedule inspection remains dry-run-only.
