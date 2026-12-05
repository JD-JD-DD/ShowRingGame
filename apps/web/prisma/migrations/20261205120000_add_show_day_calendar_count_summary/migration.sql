-- Replaceable derived data only; no historical records are modified or populated.
CREATE TABLE "ShowDayCalendarCountSummary" (
    "showDayId" TEXT NOT NULL,
    "qualifyingEntryCount" INTEGER NOT NULL,
    "resultCount" INTEGER NOT NULL,
    "calculatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "ShowDayCalendarCountSummary_pkey" PRIMARY KEY ("showDayId"),
    CONSTRAINT "ShowDayCalendarCountSummary_entry_count_check" CHECK ("qualifyingEntryCount" >= 0),
    CONSTRAINT "ShowDayCalendarCountSummary_result_count_check" CHECK ("resultCount" >= 0),
    CONSTRAINT "ShowDayCalendarCountSummary_showDayId_fkey" FOREIGN KEY ("showDayId") REFERENCES "ShowDay"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
