# ADR-0008: Prepare Costly Shared Reads

Status: ACCEPTED

## Context

Repeated historical aggregation on player navigation can grow with unrelated history. Current-state freshness, personalized indicators, and hidden or unpublished data still require correct boundaries.

## Decision

Apply the [read scalability principles](../ARCHITECTURE/cross-cutting-patterns.md#approved-read-scalability-principles): calculate on change where practical; prepare costly shared data outside requests when justified; publish and reuse derived information, including immutable history; and separate shared from personalized reads. Persisted summaries and shared caching are available where justified, never as mutation authority. Preserve freshness and visibility contracts.

## Alternatives Considered

- Recalculate all historical information on every request: rejected because cost can grow with accumulated data.
- Mandate a universal cache or read service: rejected because domain freshness, ownership and publication requirements differ.

## Consequences

Prepared data needs explicit freshness, publication, failure and correctness contracts. Domain-specific direct reads, services and read models remain legitimate. This decision selects no specific cache, schema, or coordination mechanism.
