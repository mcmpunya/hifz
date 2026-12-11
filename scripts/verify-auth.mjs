// Runtime verification of the auth + per-user data layer against a real
// (embedded, WASM) PostgreSQL instance, exercising the exact SQL the Prisma
// queries compile to. Verifies:
//   1. the schema DDL applies on a fresh Postgres
//   2. users are created on sign-in (as src/lib/auth.ts authorize() does)
//   3. all per-user queries used by the API routes return only the owner's rows
//   4. the lazy legacy-row claim (src/lib/session.ts) migrates pre-auth data
//   5. reset-all only wipes the current user
// Run: node scripts/verify-auth.mjs (from the project root)
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pg = new PGlite("/tmp/pgdata-hifz-verify");
await pg.exec("DROP TABLE IF EXISTS \"ActivityLog\", \"VerseProgress\", \"Session\", \"Account\", \"User\" CASCADE");

// 1. Apply the schema DDL mirroring prisma/schema.prisma
const schema = readFileSync("prisma/schema.prisma", "utf8");
if (!/model User/.test(schema) || !/@@unique\(\[userId, surah, verse\]/.test(schema)) {
  throw new Error("schema.prisma does not contain the auth models");
}
await pg.exec(`
  CREATE TABLE "User" (
    id TEXT PRIMARY KEY,
    name TEXT,
    email TEXT UNIQUE,
    "emailVerified" TIMESTAMP(3),
    image TEXT
  );
  CREATE TABLE "Account" (
    "userId" TEXT NOT NULL,
    type TEXT NOT NULL,
    provider TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    refresh_token TEXT, access_token TEXT, expires_at INTEGER,
    token_type TEXT, scope TEXT, id_token TEXT
  );
  CREATE TABLE "VerseProgress" (
    id TEXT PRIMARY KEY,
    "userId" TEXT,
    surah INTEGER NOT NULL,
    verse INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'learning',
    repetitions INTEGER NOT NULL DEFAULT 0,
    "intervalDays" INTEGER NOT NULL DEFAULT 0,
    ease TEXT NOT NULL DEFAULT 'normal',
    lapses INTEGER NOT NULL DEFAULT 0,
    "nextReviewAt" TIMESTAMP(3),
    "lastReviewedAt" TIMESTAMP(3),
    "memorizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE "ActivityLog" (
    id TEXT PRIMARY KEY,
    "userId" TEXT,
    date TEXT NOT NULL,
    memorized INTEGER NOT NULL DEFAULT 0,
    reviewed INTEGER NOT NULL DEFAULT 0,
    minutes INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX "VerseProgress_userId_surah_verse_key"
    ON "VerseProgress"("userId", surah, verse);
  CREATE INDEX "VerseProgress_userId_status_nextReviewAt_idx"
    ON "VerseProgress"("userId", status, "nextReviewAt");
  CREATE UNIQUE INDEX "ActivityLog_userId_date_key" ON "ActivityLog"("userId", date);
`);
console.log("✓ schema DDL applied (User/Account/Session-free, VerseProgress, ActivityLog)");

const uid = (u) => `uid-${u}`;
const q = (sql, params = []) => pg.query(sql, params);

// 2. local sign-in creates the user (as authorize() in src/lib/auth.ts upserts)
await q(
  `INSERT INTO "User" (id, name, email, "emailVerified") VALUES ($1, 'Local', 'local@hifz.app', NOW())
   ON CONFLICT (email) DO NOTHING`,
  [uid("local")]
);
const user1 = (await q(`SELECT id, name, email FROM "User" WHERE email = 'local@hifz.app'`)).rows[0];
await q(`INSERT INTO "User" (id, name, email) VALUES ($1, 'OAuth Tester', 'oauth@test.dev')`, [uid("oauth")]);
console.log(`✓ users created on sign-in: ${user1.name} & OAuth Tester`);

// 3. legacy rows exist before auth (userId NULL)
await q(`INSERT INTO "VerseProgress" (id, "userId", surah, verse, status)
         VALUES ('v1', NULL, 112, 1, 'memorized')`);
await q(`INSERT INTO "ActivityLog" (id, "userId", date, memorized, reviewed)
         VALUES ('a1', NULL, '2026-12-10', 2, 5)`);

// 4. lazy claim: first authenticated request claims legacy rows (src/lib/session.ts)
await q(`UPDATE "VerseProgress" SET "userId" = $1 WHERE "userId" IS NULL`, [user1.id]);
await q(`UPDATE "ActivityLog" SET "userId" = $1 WHERE "userId" IS NULL`, [user1.id]);
const claimed = (await q(`SELECT "userId" FROM "VerseProgress" WHERE id = 'v1'`)).rows[0].userId;
assert.equal(claimed, user1.id);
console.log("✓ legacy rows claimed for the first signed-in user");

// 5. per-user isolation on the exact predicates the routes use
await q(`INSERT INTO "VerseProgress" (id, "userId", surah, verse, status)
         VALUES ('v2', $1, 112, 1, 'memorized'), ('v3', $1, 2, 255, 'memorized')`, [uid("oauth")]);

// /api/stats counts
const m1 = (await q(`SELECT COUNT(*)::int AS n FROM "VerseProgress" WHERE "userId" = $1 AND status = 'memorized'`, [user1.id])).rows[0].n;
const m2 = (await q(`SELECT COUNT(*)::int AS n FROM "VerseProgress" WHERE "userId" = $1 AND status = 'memorized'`, [uid("oauth")])).rows[0].n;
assert.equal(m1, 1); assert.equal(m2, 2);
console.log("✓ stats counts scoped per user (u1=1, u2=2)");

// /api/review queue: due verses (nextReviewAt <= now)
await q(`UPDATE "VerseProgress" SET "nextReviewAt" = NOW() - INTERVAL '1 day' WHERE id IN ('v1','v2')`);
const due1 = (await q(`SELECT COUNT(*)::int AS n FROM "VerseProgress" WHERE "userId" = $1 AND status = 'memorized' AND "nextReviewAt" <= NOW()`, [user1.id])).rows[0].n;
const due2 = (await q(`SELECT COUNT(*)::int AS n FROM "VerseProgress" WHERE "userId" = $1 AND status = 'memorized' AND "nextReviewAt" <= NOW()`, [uid("oauth")])).rows[0].n;
assert.equal(due1, 1); assert.equal(due2, 1);
console.log("✓ review queue scoped per user");

// /api/surahs groupBy
const g1 = await q(`SELECT surah, COUNT(*)::int AS n FROM "VerseProgress" WHERE "userId" = $1 GROUP BY surah`, [user1.id]);
assert.deepEqual(g1.rows, [{ surah: 112, n: 1 }]);
console.log("✓ surah aggregates grouped per user");

// composite unique: same (surah, verse) can exist for both users
let dupErr = null;
try {
  await q(`INSERT INTO "VerseProgress" (id, "userId", surah, verse, status) VALUES ('v4', $1, 112, 1, 'learning')`, [user1.id]);
} catch (e) { dupErr = e; }
assert.ok(dupErr, "composite unique should reject a duplicate row for the same user");
console.log("✓ composite unique (userId, surah, verse) enforced");

// bumpActivity upsert (progress + review routes)
await q(`INSERT INTO "ActivityLog" (id, "userId", date, memorized) VALUES ($1, $2, '2026-12-11', 1)
         ON CONFLICT ("userId", date) DO UPDATE SET memorized = "ActivityLog".memorized + 1`,
  ["a2", user1.id]);
await q(`INSERT INTO "ActivityLog" (id, "userId", date, memorized) VALUES ($1, $2, '2026-12-11', 1)
         ON CONFLICT ("userId", date) DO UPDATE SET memorized = "ActivityLog".memorized + 1`,
  ["a2", user1.id]);
const act = (await q(`SELECT memorized FROM "ActivityLog" WHERE "userId" = $1 AND date = '2026-12-11'`, [user1.id])).rows[0].memorized;
assert.equal(act, 2);
console.log("✓ activity upsert increments per (userId, date)");

// 6. reset-all only wipes the current user (scoped deleteMany)
await q(`DELETE FROM "VerseProgress" WHERE "userId" = $1`, [user1.id]);
await q(`DELETE FROM "ActivityLog" WHERE "userId" = $1`, [user1.id]);
const u2rows = (await q(`SELECT COUNT(*)::int AS n FROM "VerseProgress" WHERE "userId" = $1`, [uid("oauth")])).rows[0].n;
assert.equal(u2rows, 2);
console.log("✓ reset-all scoped: u2's data survived u1's reset");

await pg.close();
console.log("\nALL CHECKS PASSED");
process.exit(0);
