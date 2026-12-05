import { NextResponse } from "next/server";

import { getCurrentEpoch } from "@/lib/gameClock";
import { db } from "@/lib/db";
import { peekSessionUserId } from "@/lib/session";
import { judgeShowDay } from "@/server/services/judging.service";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ showId: string }> }
) {
  try {
    const userId = await peekSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { isAdmin: true, moderationStatus: true, kennel: { select: { moderationStatus: true } } },
    });
    if (!user?.isAdmin || user.moderationStatus === "BANNED" || user.kennel?.moderationStatus === "CLOSED") {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }
    const { showId } = await params;
    const result = await judgeShowDay({
      showDayId: showId,
      currentEpoch: getCurrentEpoch(),
    });

    return NextResponse.json({ ok: true, result });
  } catch (error) {
    console.error("POST /api/admin/shows/[showId]/judge failed:", error);

    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Failed to judge show day.",
      },
      { status: 400 }
    );
  }
}
