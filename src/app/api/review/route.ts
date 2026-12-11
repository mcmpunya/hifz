import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { getVerse } from "@/lib/quran";
import { schedule, localDateKey, type Rating } from "@/lib/srs";
import type { ReviewVerse } from "@/lib/quran-client";

export const dynamic = "force-dynamic";

// GET /api/review -> verses due for review (oldest due first, grouped per surah)
export async function GET(req: Request) {
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get("limit") ?? "20", 10)));

  const [rows, total] = await db.$transaction([
    db.verseProgress.findMany({
      where: { userId, status: "memorized", nextReviewAt: { lte: new Date() } },
      // oldest due first, then grouped per surah/verse so consecutive cards
      // tend to be adjacent verses the user memorized together
      orderBy: [{ nextReviewAt: "asc" }, { surah: "asc" }, { verse: "asc" }],
      take: limit,
    }),
    db.verseProgress.count({ where: { userId, status: "memorized", nextReviewAt: { lte: new Date() } } }),
  ]);

  // join rows to verse text by surah/verse key (never by array position:
  // a skipped verse must not desynchronize the queue)
  const verses: (ReviewVerse & { surah: number })[] = [];
  for (const r of rows) {
    const v = getVerse(r.surah, r.verse);
    if (v) {
      verses.push({
        ...v,
        surah: r.surah,
        intervalDays: r.intervalDays,
        repetitions: r.repetitions,
        lapses: r.lapses,
      });
    }
  }

  return NextResponse.json({ verses, total });
}

// POST /api/review -> submit a rating for a verse
export async function POST(req: Request) {
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { surah: number; verse: number; rating: Rating; tzOffset?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { surah, verse, rating } = body;
  const tzRaw = body.tzOffset;
  const tzOffset =
    typeof tzRaw === "number" && Number.isInteger(tzRaw)
      ? Math.max(-14 * 60, Math.min(14 * 60, tzRaw))
      : 0;
  const valid: Rating[] = ["again", "hard", "good", "easy"];
  if (!Number.isInteger(surah) || !Number.isInteger(verse) || !valid.includes(rating)) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const existing = await db.verseProgress.findUnique({
    where: { userId_surah_verse: { userId, surah, verse } },
  });
  if (!existing) {
    return NextResponse.json({ error: "Verse not tracked" }, { status: 404 });
  }

  const next = schedule(
    {
      status: existing.status,
      repetitions: existing.repetitions,
      intervalDays: existing.intervalDays,
      lapses: existing.lapses,
      ease: existing.ease,
    },
    rating
  );

  await db.verseProgress.update({
    where: { userId_surah_verse: { userId, surah, verse } },
    data: {
      status: next.status,
      repetitions: next.repetitions,
      intervalDays: next.intervalDays,
      lapses: next.lapses,
      ease: next.ease,
      nextReviewAt: next.nextReviewAt,
      lastReviewedAt: new Date(),
      memorizedAt: next.memorizedAt ?? existing.memorizedAt,
    },
  });

  await db.activityLog.upsert({
    where: { userId_date: { userId, date: localDateKey(Date.now(), tzOffset) } },
    create: { userId, date: localDateKey(Date.now(), tzOffset), reviewed: 1 },
    update: { reviewed: { increment: 1 } },
  });

  return NextResponse.json({
    ok: true,
    status: next.status,
    intervalDays: next.intervalDays,
    nextReviewAt: next.nextReviewAt.toISOString(),
  });
}
