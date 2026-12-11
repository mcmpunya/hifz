# Hifz — Quran Memorization Companion

A Quran memorization (hifz) web app: browse surahs, memorize verse ranges with
listen-and-repeat sessions, progressive word hiding, fill-in-blank tests, and
spaced-repetition reviews (1 → 3 → 7 → 14 → 30 → 60 → 120 → 180 day ladder).

Quran text (Uthmani script), Saheeh International translation and
transliteration from [Tanzil.net](https://tanzil.net) (attribution is rendered
in the app footer). Recitations are streamed from
[everyayah.com](https://everyayah.com).

## Stack

- Next.js 16 (App Router, standalone output) + React 19 + Tailwind CSS 4
- Prisma 6 + PostgreSQL (`prisma/schema.prisma`)
- Auth.js (next-auth v5) with the Prisma adapter: OAuth + local sign-in
- TanStack Query for client caching, next-themes for dark mode
- shadcn/ui (Radix primitives) components

## Authentication

All memorization data (verse progress, review schedule, daily activity) is
stored **per user**. Every API route requires a session; unauthenticated
requests get `401`. Pre-auth rows (`userId` null) are claimed automatically by
the first user who signs in.

Providers:

- **Google / GitHub OAuth** — enabled automatically when
  `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` or `AUTH_GITHUB_ID`/`AUTH_GITHUB_SECRET`
  are set in the environment.
- **Local** — a passwordless demo provider, always available so the app works
  without any OAuth credentials (creates a single "Local" account).

### Setting up Google sign-in

1. Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs &
   Services** → **OAuth consent screen**. Configure it (External, app name
   "Hifz", your contact email) and add yourself as a test user while the app
   is in testing mode.
2. Go to **Credentials** → **Create credentials** → **OAuth client ID**, type
   *Web application*.
3. Under **Authorized redirect URIs** add:
   - dev: `http://localhost:3013/api/auth/callback/google`
   - production: `https://your-domain/api/auth/callback/google`
4. Copy the Client ID and Client secret into `.env`:

   ```
   AUTH_GOOGLE_ID=<client-id>.apps.googleusercontent.com
   AUTH_GOOGLE_SECRET=<client-secret>
   ```

5. Restart `bun run dev` — the "Continue with Google" button appears in the
   sign-in dialog automatically. New users get a `User` + `Account` row on
   first sign-in, and all memorization data is stored under that account.

**"Redirect URI mismatch" from Google?** The `redirect_uri` Auth.js sends
must match the registered URI character by character — including the scheme.
If the app is reached through a proxy that forwards
`X-Forwarded-Proto: https` (the bundled `Caddyfile` does), the callback URL
becomes `https://localhost:3013/...` while the registered one is `http://...`,
and Google shows an error page like
`redirect_uri=https://localhost:3013/api/auth/callback/google`. Fix it by
pinning the origin in `.env`:

```
AUTH_TRUST_HOST=true
AUTH_URL=http://localhost:3013   # must exactly match the registered scheme+host+port
```

In production the same applies: `AUTH_URL=https://your-domain` and the
registered redirect URI `https://your-domain/api/auth/callback/google`.

In production, set `AUTH_SECRET` (e.g. `openssl rand -base64 32`) and
`AUTH_TRUST_HOST=true` behind a proxy. On first deploy run
`bunx prisma db push` to create the `User`/`Account`/`Session` tables.

## Getting started

```bash
bun install                 # install dependencies
cp .env.example .env        # then set DATABASE_URL and AUTH_SECRET
bunx prisma generate        # generate the Prisma client
bunx prisma db push          # create the schema in your database
bun run dev                 # dev server on http://localhost:3013
```

`DATABASE_URL` must point to a PostgreSQL database, e.g.
`postgresql://user:pass@localhost:5432/hifz`.

Optional OAuth environment variables:

```
AUTH_SECRET=<random base64>
AUTH_TRUST_HOST=true            # behind a proxy
AUTH_URL=http://localhost:3013  # pins scheme+host+port of the callback URL
AUTH_GOOGLE_ID=...
AUTH_GOOGLE_SECRET=...
AUTH_GITHUB_ID=...
AUTH_GITHUB_SECRET=...
```

### Building the data

`data/quran.json` (the consolidated verse bundle the app reads) is a build
artifact generated from the raw Tanzil sources. To regenerate it:

```bash
bun scripts/build-quran-data.mjs
```

The raw sources (`data/tanzil-*.txt`, `data/quran-data.js/xml`) are build
inputs, gitignored, and not needed at runtime — only `data/quran.json` is.

## Scripts

| Command | Purpose |
| --- | --- |
| `bun run dev` | Dev server on port 3013 |
| `bun run build` | Production build (standalone output) |
| `bun run start` | Run the production server |
| `bun run lint` | ESLint |
| `bun run typecheck` | TypeScript, no emit |
| `bun run db:push` | Push the Prisma schema (destructive-ish; use migrations once deployed) |

## API surface

All routes except the auth endpoints require a signed-in session (`401`
otherwise) and operate only on the current user's data.

| Route | Purpose |
| --- | --- |
| `GET /api/auth/[...nextauth]` | Auth.js endpoints (session, providers, sign-in/out) |
| `GET /api/surahs` | Surah list with memorization aggregates (grouped) |
| `GET /api/surah/[num]` | Verses + per-verse progress |
| `GET /api/review?limit=20` | Due review queue (oldest first, grouped per surah) |
| `POST /api/review` | Submit a rating (again/hard/good/easy) |
| `POST /api/progress` | markLearning / markMemorized / reset |
| `POST /api/progress/reset-all` | Wipe the current user's data (destructive) |
| `GET /api/stats?tzOffset=-120` | Dashboard stats; `tzOffset` in minutes from the client |

`POST` routes accept an optional `tzOffset` (minutes from UTC, the client's
`-new Date().getTimezoneOffset()`) so daily activity buckets follow the user's
local day rather than the server clock.
