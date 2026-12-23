# Learning Engine: Course Service

Turns long YouTube tutorials into sequential courses of short, timestamped lessons. An admin generates and publishes courses from a dashboard; other services read published courses from a public REST API.

The full specification is in [course-service-prompt.md](course-service-prompt.md).

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Foundation: monorepo, API skeleton, config, MongoDB + Redis, models, admin auth, errors, tests | ✅ Done |
| 2 | YouTube metadata, chapters, transcripts, manual upload | ✅ Done (playlist check needs a YouTube API key) |
| 3 | Lesson planning (windows, plan repair), modules | ✅ Done (verified with local qwen3.5:9b on a 4.5 h tutorial) |
| 4 | Lesson notes + BullMQ pipeline | ✅ Done (real 10-video course built in 7.5 min with local qwen3.5:9b) |
| 5 | Public + admin REST API | ✅ Done (verified over HTTP on the real course) |
| 6 | Admin dashboard | ✅ Done (verified in the browser against the real API) |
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
      services/writing/   lesson notes and course details
      services/generation.service.ts  start / rebuild / status of course builds
      jobs/               BullMQ queue, worker and the build pipeline (buildCourse.ts)
      scripts/seedAdmin.ts
    tests/                Vitest + Supertest
  dashboard/              admin app: React + Vite + Tailwind (src/pages, src/components, src/lib/api.ts)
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

## How a course is built

`startGeneration(url)` creates a draft course and queues a BullMQ job. The worker runs these steps, each saved to MongoDB and shown in the build log (`GenerationLog`):

| Step | Progress | What happens |
|---|---|---|
| metadata | 0–5 % | Playlist/video metadata from the YouTube API |
| captions:<video> | 5–15 % | Transcript per video (cached; "no captions" is fine as long as one video has them) |
| plan:<video> | 15–30 % | Lesson plan per video (see above) |
| lessons | | Lessons saved in course order |
| modules | 30–35 % | Lessons grouped into modules |
| lesson:<n> | 35–95 % | Study notes per lesson, written only from that lesson's transcript; the title is checked against the content |
| details | 95–100 % | Course title, description, audience, level, prerequisites, objectives |

- **Resume:** a finished step is never run again. A retry (3 attempts, exponential backoff) or a rebuild continues from the first unfinished step.
- **Failures:** a broken link, an oversized source or no captions anywhere fail at once with a clear message. A lesson whose notes fail is marked `failed` and the build goes on; a warning tells the admin to rebuild.
- **One build per course:** the same link returns the existing course. A course that says it is building with no job behind it is reported as `stalled` and can be rebuilt.
- Generated courses are **drafts**; nothing is public until an admin publishes it.

The worker runs inside the API process by default (`RUN_WORKER=true`). In production, set `RUN_WORKER=false` and run `npm run worker` separately.

## Dashboard

`apps/dashboard` is the admin app (React, Vite, TypeScript, Tailwind, React Router, TanStack Query).

```powershell
npm run dev:api
npm run dev:dashboard
```

Open http://localhost:5173 and sign in with the seeded admin. In development Vite proxies `/api` to the API on port 4000 (set `API_URL` to point it elsewhere), so the browser never needs CORS or any key.

- **Overview**: what's published, waiting for review, building or failed, and the latest builds.
- **New course**: paste a YouTube link (and optional title, category, level, language). The same link opens the existing course instead of building it twice.
- **Build screen**: follows a build live, step by step, with resume for failed or stalled builds.
- **Courses**: search and filter by status and build state.
- **Course editor**: the whole course drawn as one strip cut into lessons; modules and lessons with times, lengths and notes status; a player limited to the selected lesson's slice; notes; editing of lessons (times are checked), module titles and course details; rewriting a lesson's notes; publish, unpublish and delete.

The admin token is kept in the browser's localStorage and sent as a Bearer token; it expires after `JWT_EXPIRES_IN`. `npm run build` builds the API and the dashboard (`apps/dashboard/dist`, static files to serve from any web server, with `/api` routed to the API).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev:api` | API with reload |
| `npm test` | Tests (needs `npm run services:up`; uses the `course-service-test` database) |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Compile the API to `apps/api/dist` |
| `npm run inspect:source -- "<url>"` | Fetch a video or playlist and its transcripts, and print a summary |
| `npm run plan:source -- "<url>" [--no-llm]` | Plan a course from a URL without saving it; prints lessons and modules and checks the rules |
| `npm run build:course -- "<url>" [--regenerate]` | Build a course end to end through the real queue, printing the build log live |
| `npm run worker -w apps/api` | Run the course worker on its own |
| `npm run seed:admin` | Create the admin from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (`-- --reset-password` to change it) |

## API

Full reference: [docs/API.md](docs/API.md). Everything is under `/api/v1`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | none | MongoDB and Redis status |
| GET | `/courses`, `/courses/:slug`, `/courses/:slug/lessons/:position` | none | Published courses only, cacheable |
| POST | `/auth/login` | none | Admin JWT |
| POST | `/admin/courses/generate` | admin | Build a course from a YouTube link |
| GET | `/admin/courses`, `/admin/courses/:id`, `/admin/courses/:id/build-log`, `/admin/stats` | admin | Review drafts, follow builds |
| POST | `/admin/courses/:id/rebuild`, `/admin/courses/:id/lessons/:lessonId/rewrite` | admin | Resume a build, retry one lesson |
| PATCH | `/admin/courses/:id` (and `/modules/:moduleId`, `/lessons/:lessonId`, `/publish`, `/unpublish`) | admin | Edit and publish |
| DELETE | `/admin/courses/:id` | admin | Delete a course (cached videos are kept) |
| POST | `/admin/videos/:youtubeId/transcript` | admin | Upload captions for a video without them |
