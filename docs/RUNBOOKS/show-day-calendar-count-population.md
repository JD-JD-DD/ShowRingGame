# Retired ShowDay calendar count population

The former population tool calculated replaceable ShowDay entry and result summaries in bounded batches. It is retired because the Shows calendar no longer displays numerical competition counts. The calendar uses live entry and publication-aware result existence signals; the publication job does not refresh summaries.

The summary table, Prisma model, relation and original migration remain unchanged for a separate database housekeeping stage. Existing derived rows are not historical competition facts. Older deployments or external tools may still reference the table and must be accounted for before any future table removal. The former reader and refresh environment controls no longer affect current calendar or publication-job behavior.

This retirement does not resolve [ARCH-DEBT-008](../ARCHITECTURE/architecture-debt-register.md#arch-debt-008--finalized-show-publication-integrity-and-read-scale) or change historical permanence.
