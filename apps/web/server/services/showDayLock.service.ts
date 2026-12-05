import { Prisma, ShowDayStatus } from "@prisma/client";

/**
 * A locked ShowDay state is valid only while the supplied transaction remains
 * open. Callers must acquire it before their eventual ShowDay-scoped writes
 * and must not carry it outside that transaction callback.
 */
export type LockedShowDayState =
  | {
      /** Existing but not RESULTS_PUBLISHED; callers retain the exact status. */
      kind: "UNFINISHED";
      showDayId: string;
      status: Exclude<ShowDayStatus, "RESULTS_PUBLISHED">;
    }
  | {
      kind: "RESULTS_PUBLISHED";
      showDayId: string;
      status: "RESULTS_PUBLISHED";
    }
  | {
      kind: "MISSING";
      showDayId: string;
    };

type LockedShowDayRow = {
  id: string;
  status: ShowDayStatus;
};

/**
 * Normalizes a requested ShowDay set to the global ShowDay lock order.
 *
 * When an operation needs multiple ShowDay rows, every caller must acquire
 * their deduplicated IDs in ascending lexical order. Within a transaction,
 * acquire these rows before locking or mutating ShowDay descendants (blocks,
 * entries, results, or awards). The relative order with existing non-ShowDay
 * locks has not yet been established; production writers are intentionally not
 * integrated in this primitive-only stage.
 */
export function normalizeShowDayIdsForLocking(showDayIds: readonly string[]): string[] {
  const normalized = new Set<string>();

  for (const showDayId of showDayIds) {
    if (typeof showDayId !== "string" || !showDayId.trim()) {
      throw new Error("Each ShowDay lock ID must be a non-empty string.");
    }

    normalized.add(showDayId.trim());
  }

  return [...normalized].sort((left, right) => left.localeCompare(right));
}

/**
 * Acquires PostgreSQL row locks for existing ShowDay rows through the caller's
 * Prisma transaction and returns the authoritative status read under those
 * locks. `UNFINISHED` means existing and not `RESULTS_PUBLISHED`; callers must
 * still use the exact status for business decisions such as cancellation.
 * Missing IDs intentionally have no row lock and are reported so the owning
 * writer can apply its own business rule.
 */
export async function lockShowDaysInTransaction(
  tx: Prisma.TransactionClient,
  showDayIds: readonly string[]
): Promise<LockedShowDayState[]> {
  const orderedShowDayIds = normalizeShowDayIdsForLocking(showDayIds);

  if (orderedShowDayIds.length === 0) {
    return [];
  }

  const rows = await tx.$queryRaw<LockedShowDayRow[]>(
    Prisma.sql`
      SELECT "id", "status"
      FROM "ShowDay"
      WHERE "id" IN (${Prisma.join(orderedShowDayIds)})
      ORDER BY "id"
      FOR UPDATE
    `
  );
  const rowsById = new Map(rows.map((row) => [row.id, row]));

  return orderedShowDayIds.map((showDayId): LockedShowDayState => {
    const row = rowsById.get(showDayId);

    if (!row) {
      return { kind: "MISSING", showDayId };
    }

    if (row.status === ShowDayStatus.RESULTS_PUBLISHED) {
      return {
        kind: "RESULTS_PUBLISHED",
        showDayId,
        status: ShowDayStatus.RESULTS_PUBLISHED,
      };
    }

    return {
      kind: "UNFINISHED",
      showDayId,
      status: row.status,
    };
  });
}
