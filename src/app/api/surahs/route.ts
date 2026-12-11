import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { getSurahList } from "@/lib/quran";

export const dynamic = "force-dynamic";

// GET /api/surahs -> all surahs with memorization aggregates (grouped, so the
// result is 114 rows per status instead of one row per tracked verse)
export async function GET() {
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const surahs = getSurahList();
  const [memorizedGroups, learningGroups, dueGroups] = await Promise.all([
    db.verseProgress.groupBy({ by: ["surah"], where: { userId, status: "memorized" }, _count: { _all: true } }),
    db.verseProgress.groupBy({ by: ["surah"], where: { userId, status: "learning" }, _count: { _all: true } }),
    db.verseProgress.groupBy({
      by: ["surah"],
      where: { userId, status: "memorized", nextReviewAt: { lte: new Date() } },
      _count: { _all: true },
    }),
  ]);

  const agg: Record<number, { memorized: number; learning: number; due: number }> = {};
  for (const g of memorizedGroups) (agg[g.surah] ??= { memorized: 0, learning: 0, due: 0 }).memorized += g._count._all;
  for (const g of learningGroups) (agg[g.surah] ??= { memorized: 0, learning: 0, due: 0 }).learning += g._count._all;
  for (const g of dueGroups) (agg[g.surah] ??= { memorized: 0, learning: 0, due: 0 }).due += g._count._all;

  const payload = surahs.map((s) => ({
    ...s,
    memorized: agg[s.n]?.memorized ?? 0,
    learning: agg[s.n]?.learning ?? 0,
    due: agg[s.n]?.due ?? 0,
  }));

  return NextResponse.json({ surahs: payload });
}
