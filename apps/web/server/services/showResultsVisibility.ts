import { Prisma } from "@prisma/client";

// Finalized days also cover legacy results without a judging block.
export const visibleShowResultWhere = Prisma.validator<Prisma.ShowResultWhereInput>()({
  OR: [
    { showDay: { status: "RESULTS_PUBLISHED" } },
    { judgingBlock: { is: { status: "RESULTS_PUBLISHED" } } },
  ],
});

export const visibleShowBlockWhere = Prisma.validator<Prisma.ShowJudgingBlockWhereInput>()({
  OR: [
    { status: "RESULTS_PUBLISHED" },
    { showDay: { status: "RESULTS_PUBLISHED" } },
  ],
});

export const visibleShowAwardWhere = Prisma.validator<Prisma.ShowAwardWhereInput>()({
  OR: [
    { showDay: { status: "RESULTS_PUBLISHED" } },
    {
      awardGroup: { notIn: ["GROUP", "BEST_IN_SHOW"] },
      judgingBlock: { is: { status: "RESULTS_PUBLISHED" } },
    },
  ],
});
