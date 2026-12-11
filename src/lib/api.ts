// Shared client API layer: typed fetch helpers + query keys so views get
// caching, deduplication and background refetch via TanStack Query instead of
// bare fetch + useState in every component.
import type {
  StatsPayload,
  SurahDetail,
  SurahWithProgress,
} from "./quran-client";

export type ReviewQueue = { verses: (import("./quran-client").ReviewVerse & { surah: number })[]; total: number };

export const qk = {
  stats: (tzOffset: number) => ["stats", tzOffset] as const,
  surahs: ["surahs"] as const,
  surah: (n: number) => ["surah", n] as const,
  review: (limit: number) => ["review", limit] as const,
};

export function tzOffsetMinutes(): number {
  if (typeof window === "undefined") return 0;
  return -new Date().getTimezoneOffset();
}

async function getJSON<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`GET ${url} failed: ${r.status}`);
  return r.json() as Promise<T>;
}

export async function fetchStats(): Promise<StatsPayload> {
  return getJSON<StatsPayload>(`/api/stats?tzOffset=${tzOffsetMinutes()}`);
}

export async function fetchSurahs(): Promise<{ surahs: SurahWithProgress[] }> {
  return getJSON<{ surahs: SurahWithProgress[] }>("/api/surahs");
}

export async function fetchSurah(n: number): Promise<SurahDetail> {
  return getJSON<SurahDetail>(`/api/surah/${n}`);
}

export async function fetchReviewQueue(limit = 20): Promise<ReviewQueue> {
  return getJSON<ReviewQueue>(`/api/review?limit=${limit}`);
}

async function postJSON<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, tzOffset: tzOffsetMinutes() }),
  });
  if (!r.ok) throw new Error(`POST ${url} failed: ${r.status}`);
  return r.json() as Promise<T>;
}

export type ProgressAction = "markLearning" | "markMemorized" | "reset";

export async function postProgress(
  surah: number,
  verse: number,
  action: ProgressAction
): Promise<{ ok: true; status: string }> {
  return postJSON("/api/progress", { surah, verse, action });
}

export type Rating = "again" | "hard" | "good" | "easy";

export async function postReview(
  surah: number,
  verse: number,
  rating: Rating
): Promise<{ ok: true; status: string; intervalDays: number; nextReviewAt: string }> {
  return postJSON("/api/review", { surah, verse, rating });
}
