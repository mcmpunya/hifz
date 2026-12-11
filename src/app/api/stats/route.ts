import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { getQuran } from "@/lib/quran";
import { localDateKey } from "@/lib/srs";
import type { StatsPayload } from "@/lib/quran-client";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60 * 1000;

// GET /api/stats -> dashboard stats
// tzOffset: minutes from UTC as sent by the client (-new Date().getTimezoneOffset()),
// so activity day buckets match the user's local day, not the server clock.
export async function GET(req: Request) {
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const tzRaw = parseInt(url.searchParams.get("tzOffset") ?? "", 10);
  const tzOffset = Number.isInteger(tzRaw) ? Math.max(-14 * 60, Math.min(14 * 60, tzRaw)) : 0;

  const now = Date.now();
  const todayKey = localDateKey(now, tzOffset);

  const totalVerses = getQuran().meta.verseCount;

  const [memorized, learning, dueNow, surahGroups, activityRows, today] = await Promise.all([
    db.verseProgress.count({ where: { userId, status: "memorized" } }),
    db.verseProgress.count({ where: { userId, status: "learning" } }),
    db.verseProgress.count({ where: { userId, status: "memorized", nextReviewAt: { lte: new Date() } } }),
    // 114-row result regardless of how many verses are memorized
    db.verseProgress.groupBy({ by: ["surah"], where: { userId, status: "memorized" }, _count: { _all: true } }),
    // bounded window instead of scanning the whole table
    db.activityLog.findMany({
      where: { userId, date: { gte: localDateKey(now - 29 * DAY_MS, tzOffset) } },
      orderBy: { date: "asc" },
    }),
    db.activityLog.findUnique({ where: { userId_date: { userId, date: todayKey } } }),
  ]);

  const byDate = new Map(activityRows.map((a) => [a.date, a]));

  // streak: consecutive local days ending today (or yesterday if today has no activity yet)
  let streak = 0;
  let cursor = now;
  if (!byDate.has(localDateKey(cursor, tzOffset))) cursor -= DAY_MS;
  while (byDate.has(localDateKey(cursor, tzOffset))) {
    streak++;
    cursor -= DAY_MS;
  }

  // last 30 local days of activity
  const activity: StatsPayload["activity"] = [];
  for (let i = 29; i >= 0; i--) {
    const key = localDateKey(now - i * DAY_MS, tzOffset);
    const row = byDate.get(key);
    activity.push({ date: key, memorized: row?.memorized ?? 0, reviewed: row?.reviewed ?? 0 });
  }

  // per-surah progress from the grouped counts
  const counts: Record<number, number> = {};
  for (const g of surahGroups) counts[g.surah] = g._count._all;
  const surahProgress = getQuran().surahs.map((s) => ({
    n: s.n,
    tname: s.tname,
    memorized: counts[s.n] ?? 0,
    total: s.ayas,
  }));

  const payload: StatsPayload = {
    memorized,
    learning,
    dueNow,
    totalVerses,
    streak,
    todayMemorized: today?.memorized ?? 0,
    todayReviewed: today?.reviewed ?? 0,
    activity,
    surahProgress,
  };

  return NextResponse.json(payload);
}
