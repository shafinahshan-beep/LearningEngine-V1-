# Learning Engine: Course Service

Turns long YouTube tutorials into sequential courses of short, timestamped lessons. An admin generates and publishes courses from a dashboard; other services read published courses from a public REST API.

The full specification is in [course-service-prompt.md](course-service-prompt.md).

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Foundation: monorepo, API skeleton, config, MongoDB + Redis, models, admin auth, errors, tests | ✅ Done |
| 2 | YouTube metadata, chapters, transcripts, manual upload | ✅ Done (playlist check needs a YouTube API key) |
| 3 | Lesson planning (windows, plan repair), modules | ✅ Done (verified with local qwen3.5:9b on a 4.5 h tutorial) |
| 4 | Lesson notes + BullMQ pipeline | ⏳ |
| 5 | Public + admin REST API | ⏳ |
| 6 | Admin dashboard | ⏳ |
| 7 | Hardening | ⏳ |

## Layout

```
apps/
  api/                    Express + TypeScript service
    src/
      config/env.ts       Zod-validated environment
      db/                 MongoDB and Redis connections
      models/             Admin, Video, Course, CourseModule, Lesson, GenerationLog
      middleware/         auth (JWT + role), validation, errors, rate limits
      routes/ controllers/ services/ validators/
      providers/youtube/  YouTube Data API client (metadata, playlists, chapters, limits)
      providers/transcript/  caption providers: youtube (free), supadata (paid fallback)
      utils/              URL parsing, durations, chapters, transcript lines, SRT/VTT
      providers/llm/      LLM adapters: Ollama (local) and any OpenAI-compatible API, fallback chain
      services/planning/  lesson planning: windows, plan repair, chapter fallback, modules
      jobs/               (Phase 4: generation pipeline)
      scripts/seedAdmin.ts
    tests/                Vitest + Supertest
  dashboard/              (Phase 6)
docker-compose.yml        MongoDB + Redis for local development
```

## Setup

Requires Node.js 22+ and Docker.

```powershell
npm install
npm run services:up                                  # MongoDB on 27017, Redis on 6381
Copy-Item apps/api/.env.example apps/api/.env        # then set JWT_SECRET and SEED_ADMIN_*
npm run seed:admin                                   # creates the first admin
npm run dev:api                                      # http://localhost:4000/api/v1
```

Ports clash with other projects? Set `MONGO_PORT` / `REDIS_PORT` before `npm run services:up` and update `MONGODB_URI` / `REDIS_URL` in `apps/api/.env`.

## Transcripts

The default `youtube` provider reads a video's existing captions for free, with no API key. It uses YouTube's internal player API, which YouTube changes from time to time, so it can stop working without warning. For a backup, set `SUPADATA_API_KEY` and `TRANSCRIPT_PROVIDERS=youtube,supadata`. Videos with no captions can be given a transcript by hand through the upload endpoint.

## How lessons are planned

Each video is split into lessons of 8–15 minutes (hard limits 4–18):

1. Long videos are cut into ~30-minute windows, moved onto nearby chapter starts.
2. The LLM gets one window's transcript and proposes only lesson **start times** and titles.
3. Code repairs the plan: sorts, clamps into the window, snaps to chapters within 90 s, merges pieces under 4 min, and derives each end from the next start, so there are never gaps or overlaps.
4. Lessons still over 18 minutes are planned again on their own, then split evenly if needed.
5. If every model fails, or a video has no transcript, lessons follow the chapters (short neighbours merged) or equal parts. Lessons without a transcript are marked `metadata-only`.
6. Lessons are grouped into modules of 3–8 by one more LLM call (fallback: one module per playlist video, or sections of ~6).

Configure models with `LLM_MODELS`, a fallback chain such as `ollama:qwen3.5:9b,openai:gpt-4.1-mini`. A model that fails all its retries is skipped for 60 s.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev:api` | API with reload |
| `npm test` | Tests (needs `npm run services:up`; uses the `course-service-test` database) |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Compile the API to `apps/api/dist` |
| `npm run inspect:source -- "<url>"` | Fetch a video or playlist and its transcripts, and print a summary |
| `npm run plan:source -- "<url>" [--no-llm]` | Plan a course from a URL without saving it; prints lessons and modules and checks the rules |
| `npm run seed:admin` | Create the admin from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (`-- --reset-password` to change it) |

## API so far

All responses use one envelope: `{ success: true, data }` or `{ success: false, error: { code, message, details? } }`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/health` | none | MongoDB and Redis status |
| POST | `/api/v1/auth/login` | none (10 failed tries / 15 min / IP) | `{ email, password }` → `{ token, expiresIn, admin }` |
| GET | `/api/v1/auth/me` | admin JWT | Current admin |
| POST | `/api/v1/admin/videos/:youtubeId/transcript` | admin JWT | `{ content, language? }`: an SRT/VTT file's text or "[HH:MM:SS] text" lines, up to 10 MB |
| * | `/api/v1/admin/*` | admin JWT | Course management (Phase 5) |
