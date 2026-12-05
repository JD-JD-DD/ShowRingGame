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

See [Database connection deployment](database-connections.md) for the pooled runtime and direct migration configuration.

The Year 13 regular-show repair CLI is inspection-only: its default `--mode=dry-run` retains the historical plan, while `--mode=execute` and the service execute entry point are retired under historical permanence. The plan describes former proposed actions, not permission to modify historical records. External scripts and older deployed versions require separate operational verification.
