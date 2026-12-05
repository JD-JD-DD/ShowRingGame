import Link from "next/link";

import { ShowCountdownText } from "@/components/shows/ShowCountdownText";
import { db } from "@/lib/db";
import { epochToDate, getCurrentEpoch } from "@/lib/gameClock";
import { formatUtcDateTime } from "@/lib/gameTimeFormat";
import { estimateJsonSizeBytes } from "@/lib/perf";
import { getShowCalendarDisplay, getShowCalendarResultLabel } from "@/lib/showCalendarDisplay";
import { getSessionUserId } from "@/lib/session";
import {
  getAnnualShowCalendarTemplatesForYear,
  getGeneratedRegularTemplateId,
  isArchivedYear13LegacyRepairCluster,
  type RuntimeShowClusterTemplate,
} from "@/server/services/annualShowSchedule.service";
import type { ShowDisplayStatus } from "@/server/services/showAvailability.service";
import { getClubStewardingClaimedClusterIds } from "@/server/services/kennelService.service";
import { getRepresentedShowClusterIds } from "@/server/services/showCalendarBadge.service";
import { getHybridCalendarCounts } from "@/server/services/showCalendarHybridCounts.service";
import { visibleShowResultWhere } from "@/server/services/showResultsVisibility";
import {
  getShowDistrictRegionName,
  SHOW_INSTANCE_GENERATION_HORIZON_HOURS,
  SHOW_WEEK_HOURS,
  SHOW_YEAR_HOURS,
} from "@showring/rules";
import { JumpToCurrentWeekButton } from "./JumpToCurrentWeekButton";

export const dynamic = "force-dynamic";

function firstQueryValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function formatShowDate(epoch: number): string {
  return epochToDate(epoch).toLocaleDateString("en-US", {
    month: "numeric",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function statusTone(status: ShowDisplayStatus): string {
  switch (status) {
    case "JUDGED":
      return "theme-status-info";
    case "OPEN":
      return "theme-status-success";
    case "PAUSED":
      return "theme-status-warning";
    case "SCHEDULED":
      return "theme-neutral-badge";
    case "AWAITING JUDGING":
    case "JUDGING":
      return "theme-status-warning";
    case "CLOSED":
      return "theme-neutral-badge opacity-75";
    case "CANCELLED":
      return "theme-status-danger";
  }
}

function derivedStatusTone(
  status: "CURRENT_WEEK" | "JUDGING_OPENS"
): string {
  switch (status) {
    case "CURRENT_WEEK":
      return "theme-pill";
    case "JUDGING_OPENS":
      return "theme-neutral-badge";
  }
}

type EntryActivityLevel = "NONE" | "LOW" | "MODERATE" | "HEAVY";

type EntryActivity = {
  level: EntryActivityLevel;
};

function getEntryActivity(entryCount: number): EntryActivity {
  if (entryCount <= 0) {
    return { level: "NONE" };
  }

  if (entryCount <= 100) {
    return { level: "LOW" };
  }

  if (entryCount <= 999) {
    return { level: "MODERATE" };
  }

  return { level: "HEAVY" };
}

function entryActivityButtonTone(level: EntryActivityLevel): string {
  switch (level) {
    case "NONE":
      return "theme-secondary-button";
    case "LOW":
      return "theme-secondary-button";
    case "MODERATE":
      return "theme-status-info hover:opacity-90";
    case "HEAVY":
      return "theme-primary-button";
  }
}

function formatShowDayNames(dayNames: string[]): string {
  const displayOrder = ["Friday", "Saturday", "Sunday", "Monday"];

  return [...dayNames]
    .sort((a, b) => displayOrder.indexOf(a) - displayOrder.indexOf(b))
    .join(", ");
}

function getCurrentCalendarPosition(currentEpoch: number): {
  year: number;
  weekInYear: number;
} {
  const hourInYear = currentEpoch % SHOW_YEAR_HOURS;
  const showCalendarHourInYear = Math.min(hourInYear, SHOW_YEAR_HOURS - 2);

  return {
    year: Math.floor(currentEpoch / SHOW_YEAR_HOURS) + 1,
    weekInYear: Math.floor(showCalendarHourInYear / SHOW_WEEK_HOURS) + 1,
  };
}

export default async function ShowsPage({
  searchParams,
}: {
  searchParams?: Promise<{
    dogIds?: string | string[];
    generated?: string | string[];
    generateError?: string | string[];
  }>;
}) {
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const selectedDogIdsQuery = firstQueryValue(resolvedSearchParams.dogIds) ?? "";
  const generated = firstQueryValue(resolvedSearchParams.generated);
  const generateError = firstQueryValue(resolvedSearchParams.generateError);
  const pageStartedAtMs = Date.now();
  const phaseDurationsMs = {
    coverageCheckMs: 0,
    repairCheckMs: 0,
    ensureScheduleMs: 0,
    clusterQueryMs: 0,
    badgeQueryMs: 0,
    representedBadgeQueryMs: 0,
    stewardingBadgeQueryMs: 0,
    resultAvailabilityQueryMs: 0,
    entryAvailabilityQueryMs: 0,
  };
  const runPhase = async <T,>(
    phaseName: keyof typeof phaseDurationsMs,
    action: () => Promise<T>
  ): Promise<T> => {
    const startedAtMs = Date.now();

    try {
      return await action();
    } finally {
      phaseDurationsMs[phaseName] += Date.now() - startedAtMs;
    }
  };
  const showDetailQuery = selectedDogIdsQuery
    ? `?dogIds=${encodeURIComponent(selectedDogIdsQuery)}`
    : "";
  const currentEpoch = getCurrentEpoch();
  const summaryReadEnabled = process.env.SHOW_CALENDAR_SUMMARY_READ_ENABLED === "true";
  const currentCalendarPosition = getCurrentCalendarPosition(currentEpoch);
  const calendarDisplayStartEpoch =
    (currentCalendarPosition.year - 1) * SHOW_YEAR_HOURS;
  const calendarDisplayEndEpoch =
    currentEpoch + SHOW_INSTANCE_GENERATION_HORIZON_HOURS + SHOW_WEEK_HOURS;
  const templates: RuntimeShowClusterTemplate[] =
    getAnnualShowCalendarTemplatesForYear(currentCalendarPosition.year);

  const userId = await getSessionUserId();
  const currentKennel = userId
    ? await db.kennel.findUnique({
        where: { userId },
        select: { id: true },
      })
    : null;

  const clusters = (
    await runPhase("clusterQueryMs", () =>
      db.showCluster.findMany({
        where: {
          startEpoch: {
            lte: calendarDisplayEndEpoch,
          },
          endEpoch: {
            gte: calendarDisplayStartEpoch,
          },
        },
        orderBy: [{ year: "desc" }, { startEpoch: "desc" }],
        include: {
          showDays: {
            orderBy: [{ dayIndex: "asc" }],
            include: {
              _count: !summaryReadEnabled && {
                select: {
                  showEntries: {
                    where: {
                      entryStatus: {
                        in: ["ENTERED", "JUDGED"],
                      },
                    },
                  },
                  showResults: { where: visibleShowResultWhere },
                },
              },
            },
          },
        },
      })
    )
  ).filter((cluster) => !isArchivedYear13LegacyRepairCluster(cluster));
  const displayedClusterIds = clusters.map((cluster) => cluster.id);
  const displayedShowDayIds = clusters.flatMap((cluster) => cluster.showDays.map((day) => day.id));
  const hybrid = summaryReadEnabled ? await getHybridCalendarCounts({
    client: db, currentEpoch,
    days: clusters.flatMap((cluster) => cluster.showDays.map((day) => ({ ...day, cluster }))),
  }) : null;
  const countsByDay = hybrid?.counts ?? new Map(clusters.flatMap((cluster) => cluster.showDays.map((day) => [day.id, day._count] as const)));
  const countForDay = (id: string) => {
    const counts = countsByDay.get(id);
    if (!counts) throw new Error("Missing displayed ShowDay calendar counts.");
    return counts;
  };
  const clusterEntryCount = (cluster: { showDays: { id: string }[] }) => cluster.showDays.reduce((total, day) => total + countForDay(day.id).showEntries, 0);
  const clusterResultCount = (cluster: { showDays: { id: string }[] }) => cluster.showDays.reduce((total, day) => total + countForDay(day.id).showResults, 0);
  const entryAvailability = summaryReadEnabled && displayedShowDayIds.length
    ? runPhase("entryAvailabilityQueryMs", () => db.showDay.findMany({ where: { id: { in: displayedShowDayIds }, showEntries: { some: { entryStatus: { in: ["ENTERED", "JUDGED"] } } } }, select: { id: true } }))
    : Promise.resolve([]);
  const resultAvailability = runPhase("resultAvailabilityQueryMs", () => displayedShowDayIds.length
    ? db.showDay.findMany({
        where: { id: { in: displayedShowDayIds }, showResults: { some: visibleShowResultWhere } },
        select: { id: true },
      })
    : Promise.resolve([]));
  const [badgeSets, availableResultDays, availableEntryDays] = await Promise.all([runPhase(
    "badgeQueryMs",
    () =>
      currentKennel
        ? Promise.all([
            runPhase("representedBadgeQueryMs", () => getRepresentedShowClusterIds({
              client: db,
              kennelId: currentKennel.id,
              clusters,
            })),
            runPhase("stewardingBadgeQueryMs", () => getClubStewardingClaimedClusterIds({
              kennelId: currentKennel.id,
              showClusterIds: displayedClusterIds,
            })),
          ])
        : Promise.resolve([new Set<string>(), new Set<string>()])
  ), resultAvailability, entryAvailability]);
  const [enteredClusterIds, stewardedClusterIds] = badgeSets;
  const visibleResultDayIds = new Set(availableResultDays.map((day) => day.id));
  const entryDayIds = new Set(availableEntryDays.map((day) => day.id));
  const totalMs = Date.now() - pageStartedAtMs;

  console.info("shows page timing", {
    route: "/shows",
    userContextPresent: Boolean(userId),
    kennelContextPresent: Boolean(currentKennel),
    currentEpoch,
    displayedClusterCount: clusters.length,
    displayedShowDayCount: clusters.reduce(
      (total, cluster) => total + cluster.showDays.length,
      0
    ),
    displayedEntryCount: clusters.reduce(
      (total, cluster) => total + clusterEntryCount(cluster),
      0
    ),
    displayedResultCount: clusters.reduce(
      (total, cluster) => total + clusterResultCount(cluster),
      0
    ),
    coverageCheckMs: phaseDurationsMs.coverageCheckMs,
    repairCheckMs: phaseDurationsMs.repairCheckMs,
    ensureScheduleMs: phaseDurationsMs.ensureScheduleMs,
    clusterQueryMs: phaseDurationsMs.clusterQueryMs,
    badgeQueryMs: phaseDurationsMs.badgeQueryMs,
    representedBadgeQueryMs: phaseDurationsMs.representedBadgeQueryMs,
    stewardingBadgeQueryMs: phaseDurationsMs.stewardingBadgeQueryMs,
    resultAvailabilityQueryMs: phaseDurationsMs.resultAvailabilityQueryMs,
    entryAvailabilityQueryMs: phaseDurationsMs.entryAvailabilityQueryMs,
    summaryReadEnabled,
    ...(hybrid?.metrics ?? { summaryHits: 0, liveFallbackDays: 0, missingSummaries: 0, expiredSummaries: 0, invalidSummaries: 0, visibilityFallbackDays: 0, summaryRetrievalMs: 0, liveFallbackQueryMs: 0, summaryRetrievalFailed: false }),
    payloadSizeBytes: estimateJsonSizeBytes(clusters),
    totalMs,
  });
  const clusterDisplayById = new Map(
    clusters.map((cluster) => {
      const resultCount = clusterResultCount(cluster);
      const entryCount = clusterEntryCount(cluster);
      const display = getShowCalendarDisplay({
        cluster, currentEpoch, showDetailQuery,
        current: {
          hasEntries: cluster.showDays.some((day) => summaryReadEnabled ? entryDayIds.has(day.id) : countForDay(day.id).showEntries > 0),
          hasResults: cluster.showDays.some((day) => visibleResultDayIds.has(day.id)),
        },
        informational: { entryCount, resultCount },
      });
      const entryActivity = getEntryActivity(entryCount);

      return [
        cluster.id,
        {
          ...display,
          entryActivity,
        },
      ] as const;
    })
  );
  const regularClusterDisplays = clusters
    .filter((cluster) => !cluster.id.startsWith("invitational-year-"))
    .flatMap((cluster) => {
      const display = clusterDisplayById.get(cluster.id);

      return display ? [{ cluster, display }] : [];
    });
  const allClusterDisplays = clusters.flatMap((cluster) => {
    const display = clusterDisplayById.get(cluster.id);

    return display ? [{ cluster, display }] : [];
  });
  const upcomingEntryClosings = regularClusterDisplays
    .filter(
      ({ cluster, display }) =>
        display.playerStatus === "OPEN" && cluster.entryCloseEpoch > currentEpoch
    )
    .sort((a, b) => a.cluster.entryCloseEpoch - b.cluster.entryCloseEpoch)
    .slice(0, 3);
  const upcomingJudging = allClusterDisplays
    .filter(
      ({ display }) =>
        display.countdowns.judging.targetEpoch !== null &&
        display.countdowns.judging.targetEpoch > currentEpoch
    )
    .sort(
      (a, b) =>
        (a.display.countdowns.judging.targetEpoch ?? 0) -
        (b.display.countdowns.judging.targetEpoch ?? 0)
    )
    .slice(0, 3);
  const clustersByTemplate = new Map<string, typeof clusters>();
  const invitationalClusters = clusters.filter((cluster) =>
    cluster.id.startsWith("invitational-year-")
  );
  const currentWeekTemplateIndex = templates.findIndex(
    (template) =>
      template.weekInYear === currentCalendarPosition.weekInYear
  );

  for (const cluster of clusters) {
    const templateId = getGeneratedRegularTemplateId(cluster.id);

    if (!templateId) {
      continue;
    }

    const templateClusters = clustersByTemplate.get(templateId) ?? [];
    templateClusters.push(cluster);
    clustersByTemplate.set(templateId, templateClusters);
  }

  return (
    <main className="shows-page mx-auto max-w-7xl px-6 pb-8 pt-4">
      <nav
        aria-label="Shows navigation"
        className="theme-panel mb-4 flex flex-wrap items-center gap-2 rounded-2xl px-4 py-3"
      >
        <JumpToCurrentWeekButton />
        <Link
          href="/shows/invitationals"
          className="theme-secondary-button rounded-xl px-4 py-2 text-sm font-semibold"
        >
          Invitationals
        </Link>
        <Link
          href="/shows/history"
          className="theme-secondary-button rounded-xl px-4 py-2 text-sm font-semibold"
        >
          Historical Results
        </Link>
        <Link
          href="/shows/top-ten"
          className="theme-secondary-button rounded-xl px-4 py-2 text-sm font-semibold"
        >
          Top Ten Dogs
        </Link>
        <Link
          href="/travel-map"
          className="theme-secondary-button rounded-xl px-4 py-2 text-sm font-semibold"
        >
          District Map
        </Link>
      </nav>

      <section className="theme-panel mb-4 rounded-[24px] px-5 py-4">
        <h1 className="theme-heading text-3xl font-bold tracking-tight">
          Annual Show Calendar
        </h1>
        <p className="theme-copy mt-2 max-w-3xl text-sm leading-6">
          Week 52 is reserved for the invitational show.
        </p>
        <div className="theme-card theme-copy mt-3 rounded-xl px-3 py-2 text-xs">
          Entry activity is shown by Enter button color intensity.
        </div>
      </section>

      {selectedDogIdsQuery ? (
        <div className="theme-notice mb-4 px-4 py-3 text-sm">
          Carrying selected kennel dogs into show entry planning.
        </div>
      ) : null}

      {generated ? (
        <div className="theme-notice theme-notice--success mb-4 px-4 py-3 text-sm">
          Shows refreshed.
        </div>
      ) : null}

      {generateError ? (
        <div className="theme-notice theme-notice--danger mb-4 px-4 py-3 text-sm">
          {generateError}
        </div>
      ) : null}

      <section className="theme-panel mb-8 rounded-[28px] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="theme-label text-xs uppercase tracking-[0.18em]">
              Show Clock
            </p>
            <h2 className="theme-heading mt-1 text-xl font-semibold">
              Upcoming Windows
            </h2>
          </div>

          <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2 lg:max-w-3xl">
            <div className="theme-card rounded-2xl px-4 py-3">
              <div className="theme-label text-[11px] uppercase tracking-[0.16em]">
                Upcoming Entry Closings
              </div>
              {upcomingEntryClosings.length > 0 ? (
                <div className="mt-2 grid gap-2">
                  {upcomingEntryClosings.map(({ cluster, display }) => (
                    <Link
                      key={cluster.id}
                      href={display.clusterHref}
                      className="theme-card-interactive block min-w-0 rounded-xl px-3 py-2"
                    >
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="theme-heading truncate text-sm font-semibold">
                            {cluster.name}
                          </div>
                          <div className="theme-copy mt-0.5 truncate text-[11px]">
                            Year {cluster.year} ·{" "}
                            {getShowDistrictRegionName(cluster.district)}
                          </div>
                        </div>
                        <div className="shrink-0 text-right text-xs font-semibold text-[var(--color-warning-text)]">
                          <ShowCountdownText
                            targetEpoch={display.countdowns.entryClose.targetEpoch}
                            initialCurrentEpoch={currentEpoch}
                            fallbackLabel={display.countdowns.entryClose.shortValue}
                            prefix="closes in "
                          />
                          {display.countdowns.entryClose.targetEpoch !== null ? <div className="theme-copy mt-1 text-[10px]">{formatUtcDateTime(display.countdowns.entryClose.targetEpoch)}</div> : null}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="theme-copy mt-1 text-sm">No open entries.</div>
              )}
            </div>

            <div className="theme-card rounded-2xl px-4 py-3">
              <div className="theme-label text-[11px] uppercase tracking-[0.16em]">
                Upcoming Judging
              </div>
              {upcomingJudging.length > 0 ? (
                <div className="mt-2 grid gap-2">
                  {upcomingJudging.map(({ cluster, display }) => (
                    <Link
                      key={cluster.id}
                      href={display.clusterHref}
                      className="theme-card-interactive block min-w-0 rounded-xl px-3 py-2"
                    >
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="theme-heading truncate text-sm font-semibold">
                            {cluster.name}
                          </div>
                          <div className="theme-copy mt-0.5 truncate text-[11px]">
                            Year {cluster.year} ·{" "}
                            {getShowDistrictRegionName(cluster.district)}
                          </div>
                        </div>
                        <div className="shrink-0 text-right text-xs font-semibold text-[var(--color-text)]">
                          <ShowCountdownText
                            targetEpoch={display.countdowns.judging.targetEpoch}
                            initialCurrentEpoch={currentEpoch}
                            fallbackLabel={display.countdowns.judging.shortValue}
                            prefix="judges in "
                          />
                          {display.countdowns.judging.targetEpoch !== null ? <div className="theme-copy mt-1 text-[10px]">{formatUtcDateTime(display.countdowns.judging.targetEpoch)}</div> : null}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="theme-copy mt-1 text-sm">
                  No upcoming judging.
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="theme-panel rounded-[28px] p-6">
        <div className="grid gap-3">
          {templates.map((template, templateIndex) => {
            const templateId = `week-${template.weekInYear}-slot-${
              template.slotIndex + 1
            }`;
            const templateClusters = clustersByTemplate.get(templateId) ?? [];
            const isCurrentWeek =
              template.weekInYear === currentCalendarPosition.weekInYear;
            const isCurrentWeekAnchor =
              templateIndex === currentWeekTemplateIndex;

            return (
              <div
                key={templateId}
                id={isCurrentWeekAnchor ? "current-week" : undefined}
                className={
                  isCurrentWeek
                    ? "scroll-mt-6 rounded-2xl border border-[var(--color-primary)] bg-[var(--color-surface-raised)] p-4 shadow-[var(--shadow-raised)]"
                    : "theme-card scroll-mt-6 rounded-2xl p-4"
                }
              >
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <div className="theme-label flex flex-wrap items-center gap-2 text-xs uppercase tracking-[0.18em]">
                      <span>
                        Week {template.weekInYear} - Slot{" "}
                        {template.slotIndex + 1}
                      </span>
                      {isCurrentWeek ? (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-[0.12em] ${derivedStatusTone("CURRENT_WEEK")}`}
                        >
                          Current Week
                        </span>
                      ) : null}
                    </div>
                    <h2 className="theme-heading mt-1 text-lg font-semibold">
                      {template.name}
                    </h2>
                    <div className="theme-copy mt-2 text-sm">
                      {formatShowDayNames(template.showDayNames)} -{" "}
                      {getShowDistrictRegionName(template.district)}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-1 flex-wrap justify-start gap-2 lg:justify-end">
                    {templateClusters.length === 0 ? (
                      <span className="theme-neutral-badge rounded-full px-3 py-1 text-xs opacity-70">
                        No generated years yet
                      </span>
                    ) : (
                      templateClusters.map((cluster) => {
                        const clusterDisplay = clusterDisplayById.get(
                          cluster.id
                        );

                        if (!clusterDisplay) {
                          return null;
                        }

                        const {
                          resultCount,
                          hasCurrentResults,
                          hasJudgingActivity,
                          playerStatus,
                          countdowns,
                          entryActivity,
                          canEnterShow,
                          clusterHref,
                        } = clusterDisplay;

                        return (
                          <div
                            key={cluster.id}
                            className="theme-card flex flex-wrap items-center justify-end gap-2 rounded-xl px-3 py-2 text-sm"
                          >
                            <Link
                              href={clusterHref}
                              className="theme-accent-link"
                            >
                              <span className="theme-heading font-semibold">
                                Year {cluster.year}
                              </span>

                              {/*}
                              **no need for the date twice
                              <span className="ml-2 text-[var(--dog-copy)]">
                                {formatShowDate(cluster.startEpoch)}
                              </span>
                              */}

                              <span
                                className={`ml-2 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusTone(playerStatus)}`}
                              >
                                {playerStatus}
                              </span>
                              {countdowns.rowMetaLabel ? (
                                <span className="ml-2 text-[11px] text-[var(--dog-copy)]">
                                  {countdowns.rowMetaLabel}
                                </span>
                              ) : null}
                              {enteredClusterIds.has(cluster.id) ? (
                                <span className="theme-status-success ml-2 rounded-full border px-2 py-0.5 text-[11px] font-semibold">
                                  REPRESENTED
                                </span>
                              ) : null}
                              {stewardedClusterIds.has(cluster.id) ? (
                                <span className="theme-status-info ml-2 rounded-full border px-2 py-0.5 text-[11px] font-semibold">
                                  STEWARDING
                                </span>
                              ) : null}
                              {hasCurrentResults ? (
                                <span className="theme-accent-link ml-2">
                                  {getShowCalendarResultLabel(hasCurrentResults, resultCount)}
                                </span>
                              ) : hasJudgingActivity &&
                                !countdowns.rowMetaLabel ? (
                                <span className="theme-accent-link ml-2">
                                  Judging underway
                                </span>
                              ) : null}
                            </Link>

                            {canEnterShow ? (
                              <Link
                                href={`/shows/${cluster.id}${showDetailQuery}`}
                                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${entryActivityButtonTone(entryActivity.level)}`}
                              >
                                Enter
                              </Link>
                            ) : null}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          <div
            id={
              currentCalendarPosition.weekInYear === 52
                ? "current-week"
                : undefined
            }
            className={
              currentCalendarPosition.weekInYear === 52
                ? "scroll-mt-6 rounded-2xl border border-[var(--color-primary)] bg-[var(--color-surface-raised)] p-4 shadow-[var(--shadow-raised)]"
                : "scroll-mt-6 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
            }
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="theme-label flex flex-wrap items-center gap-2 text-xs uppercase tracking-[0.18em]">
                  <span>Week 52</span>
                  {currentCalendarPosition.weekInYear === 52 ? (
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-[0.12em] ${derivedStatusTone("CURRENT_WEEK")}`}
                    >
                      Current Week
                    </span>
                  ) : null}
                </div>
                <h2 className="theme-heading mt-1 text-lg font-semibold">
                  Invitational Show
                </h2>
                <div className="theme-copy mt-2 text-sm">
                  The Top Ten dogs in every breed are invited after Week 51
                  judging. No regular district shows are scheduled this week.
                </div>
              </div>

              <div className="flex min-w-0 flex-1 flex-wrap justify-start gap-2 lg:justify-end">
                {invitationalClusters.length === 0 ? (
                  <span className="theme-neutral-badge rounded-full px-3 py-1 text-xs">
                    Invitations pending
                  </span>
                ) : (
                  invitationalClusters.map((cluster) => {
                    const clusterDisplay = clusterDisplayById.get(cluster.id);

                    if (!clusterDisplay) {
                      return null;
                    }

                    const {
                      resultCount,
                      hasCurrentResults,
                      entryCount,
                      playerStatus,
                      countdowns,
                    } = clusterDisplay;

                    return (
                      <Link
                        key={cluster.id}
                        href={`/shows/${cluster.id}/results`}
                        className="theme-card-interactive rounded-xl px-3 py-2 text-sm"
                      >
                        <span className="theme-heading font-semibold">
                          Year {cluster.year}
                        </span>
                        <span className="theme-copy ml-2">
                          {formatShowDate(cluster.startEpoch)}
                        </span>
                        <span
                          className={`ml-2 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusTone(playerStatus)}`}
                        >
                          {playerStatus}
                        </span>
                        {countdowns.rowMetaLabel ? (
                          <span className="theme-copy ml-2 text-[11px]">
                            {countdowns.rowMetaLabel}
                          </span>
                        ) : null}
                        {enteredClusterIds.has(cluster.id) ? (
                          <span className="theme-status-success ml-2 rounded-full border px-2 py-0.5 text-[11px] font-semibold">
                            REPRESENTED
                          </span>
                        ) : null}
                        {stewardedClusterIds.has(cluster.id) ? (
                          <span className="theme-status-info ml-2 rounded-full border px-2 py-0.5 text-[11px] font-semibold">
                            STEWARDING
                          </span>
                        ) : null}
                        <span className="theme-copy ml-2">
                          {entryCount} invitation
                          {entryCount === 1 ? "" : "s"}
                        </span>
                        {hasCurrentResults ? (
                          <span className="theme-accent-link ml-2">
                            {getShowCalendarResultLabel(hasCurrentResults, resultCount)}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
