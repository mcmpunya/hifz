import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

// POST /api/progress/reset-all -> wipe the current user's memorization data
export async function POST() {
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await db.$transaction([
    db.verseProgress.deleteMany({ where: { userId } }),
    db.activityLog.deleteMany({ where: { userId } }),
  ]);
  return NextResponse.json({ ok: true });
}
