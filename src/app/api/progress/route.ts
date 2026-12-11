import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { schedule, localDateKey } from "@/lib/srs";

export const dynamic = "force-dynamic";

interface ProgressBody {
  surah: number;
  verse: number;
  action: "markLearning" | "markMemorized" | "reset";
  tzOffset?: number; // minutes from UTC (client's -new Date().getTimezoneOffset())
}

function clampTz(v: unknown): number {
  const n = typeof v === "number" && Number.isInteger(v) ? v : 0;
  return Math.max(-14 * 60, Math.min(14 * 60, n));
}

async function bumpActivity(userId: string, field: "memorized" | "reviewed", tzOffset: number, amount = 1) {
  const key = localDateKey(Date.now(), tzOffset);
  await db.activityLog.upsert({
    where: { userId_date: { userId, date: key } },
    create: { userId, date: key, [field]: amount },
    update: { [field]: { increment: amount } },
  });
}

// POST /api/progress -> mark / unmark a verse
export async function POST(req: Request) {
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: ProgressBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { surah, verse, action } = body;
  const tzOffset = clampTz(body.tzOffset);
  if (
    !Number.isInteger(surah) || surah < 1 || surah > 114 ||
    !Number.isInteger(verse) || verse < 1 ||
    !["markLearning", "markMemorized", "reset"].includes(action)
  ) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  if (action === "reset") {
    await db.verseProgress.deleteMany({ where: { userId, surah, verse } });
    return NextResponse.json({ ok: true, status: "none" });
  }

  if (action === "markLearning") {
    const existing = await db.verseProgress.findUnique({
      where: { userId_surah_verse: { userId, surah, verse } },
    });
    if (existing?.status === "memorized") {
      return NextResponse.json({ ok: true, status: "memorized" });
    }
    const row = await db.verseProgress.upsert({
      where: { userId_surah_verse: { userId, surah, verse } },
      create: { userId, surah, verse, status: "learning" },
      update: { status: "learning" },
    });
    return NextResponse.json({ ok: true, status: row.status });
  }

  // markMemorized -> graduate through the SRS (single source of truth for the
  // learning -> memorized transition; first success, so a "good" rating)
  const existing = await db.verseProgress.findUnique({
    where: { userId_surah_verse: { userId, surah, verse } },
  });
  const next = schedule(
    {
      status: existing?.status ?? "learning",
      repetitions: existing?.repetitions ?? 0,
      intervalDays: existing?.intervalDays ?? 0,
      lapses: existing?.lapses ?? 0,
      ease: existing?.ease ?? "normal",
    },
    "good"
  );

  const row = await db.verseProgress.upsert({
    where: { userId_surah_verse: { userId, surah, verse } },
    create: {
      userId,
      surah,
      verse,
      status: next.status,
      repetitions: next.repetitions,
      intervalDays: next.intervalDays,
      ease: next.ease,
      memorizedAt: next.memorizedAt ?? null,
      nextReviewAt: next.nextReviewAt,
      lastReviewedAt: new Date(),
    },
    update: {
      status: next.status,
      repetitions: next.repetitions,
      intervalDays: next.intervalDays,
      ease: next.ease,
      memorizedAt: next.memorizedAt ?? existing?.memorizedAt ?? null,
      nextReviewAt: next.nextReviewAt,
      lastReviewedAt: new Date(),
    },
  });
  await bumpActivity(userId, "memorized", tzOffset);
  return NextResponse.json({ ok: true, status: row.status });
}
