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
| 7 | Hardening | ✅ Done (failure drills run against the real stack) |
| 8 | Student website | ✅ Done (checked in the browser on a copy of the real course) |
| 9 | Student accounts | ✅ Done (checked in the browser on a copy of the real course) |
| 10 | Ready to go online: production setup, HTTPS, backups, CI | ✅ Done (full setup run locally on a copy of the real course; not yet on a real server) |
| 11 | Password reset and email confirmation for learners | ✅ Done (checked in the browser with a local mailbox; not yet with a real email provider) |
| 12 | Learner insights in the dashboard: who starts, who finishes, where they stop | ✅ Done (checked in the browser with example learners) |
| 13 | Lesson quizzes: written by the AI, approved by an admin, answered by learners | ✅ Done (all 19 lessons of a copy of the real course, with local qwen3.5:9b) |
| 14 | Certificates for learners who finish a course, with a public link to check them | ✅ Done (checked in the browser and as a PDF on a copy of the real course) |
| 15 | The course generator as its own package: a course as JSON, without the server or databases | ✅ Done (real videos with local qwen3.5:9b, and a build interrupted and resumed) |
| 16 | Every topic as its own short video: lessons of 2–5 minutes, and a player that shows only the lesson | ✅ Done (a real 18-minute video with local qwen3.5:9b, played in the browser; full screen not checked) |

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
      generator.ts        the course generator's settings, from the environment
      utils/              logging, slugs, HTTP errors and responses
      services/generation.service.ts  start / rebuild / status of course builds
      jobs/               BullMQ queue, worker and the build pipeline (buildCourse.ts)
      scripts/seedAdmin.ts
    tests/                Vitest + Supertest
  dashboard/              admin app: React + Vite + Tailwind (src/pages, src/components, src/lib/api.ts)
  student/                student website: React + Vite + Tailwind, with optional student accounts
packages/
  course-generator/       course generation without a server or database; apps/api runs the same steps
    src/
      CourseGenerator.ts  generate({ url }): a whole course as JSON, all in memory
      youtube/            YouTube Data API client (metadata, playlists, chapters, limits)
      transcript/         caption providers: youtube (free), supadata (paid fallback)
      llm/                LLM adapters: Ollama (local) and any OpenAI-compatible API, fallback chain
      planning/           lesson planning: windows, plan repair, chapter fallback, modules
      writing/            lesson notes, quizzes and course details
      rules.ts            which lessons get notes, and the warnings on a finished course
      utils/              YouTube links, durations, chapters, transcript lines, SRT/VTT
    tests/                Vitest, no database needed; fakes.ts is shared with the API's tests
  lesson-player/          plays one lesson as its own video; used by both websites
docker-compose.yml        MongoDB, Redis and a test mailbox for local development
Dockerfile                production images: the API and worker, and Caddy with both websites
deploy/                   production setup: compose file, Caddy config, backup and restore
.github/workflows/ci.yml  typecheck, tests, and a start of the full production setup
```

## Setup

Requires Node.js 22+ and Docker.

```powershell
npm install
npm run services:up                                  # MongoDB on 27017, Redis on 6381, test mailbox on 8025
Copy-Item apps/api/.env.example apps/api/.env        # then set JWT_SECRET and SEED_ADMIN_*
npm run seed:admin                                   # creates the first admin
npm run dev:api                                      # http://localhost:4000/api/v1
```

Ports clash with other projects? Set `MONGO_PORT` / `REDIS_PORT` before `npm run services:up` and update `MONGODB_URI` / `REDIS_URL` in `apps/api/.env`.

## Transcripts

The default `youtube` provider reads a video's existing captions for free, with no API key. It uses YouTube's internal player API, which YouTube changes from time to time, so it can stop working without warning. For a backup, set `SUPADATA_API_KEY` and `TRANSCRIPT_PROVIDERS=youtube,supadata`. Videos with no captions can be given a transcript by hand through the upload endpoint.

## How lessons are planned

Each video is split into lessons about one topic each, usually 2–5 minutes long (hard limits 1–8):

1. Long videos are cut into ~15-minute windows, moved onto nearby chapter starts.
2. The LLM gets one window's transcript and proposes only lesson **start times** and titles.
3. Code repairs the plan: sorts, clamps into the window, snaps to chapters within 30 s, merges pieces under 1 min, and derives each end from the next start, so there are never gaps or overlaps.
4. Two kinds of lesson are planned once more on their own: a topic that the edge of a window cut in two, and a lesson over 6 minutes, which probably holds several topics. Anything still over 8 minutes is split evenly.
5. If every model fails, or a video has no transcript, lessons follow the chapters (short neighbours merged) or equal parts. Lessons without a transcript are marked `metadata-only`.
6. Lessons are grouped into modules of about 4–10 by one more LLM call (fallback: one module per playlist video, or sections of ~8).

Courses built before these lengths keep their lessons until they are rebuilt.

## How a lesson is played

Learners see each lesson as a separate video, with its own title, length and timeline from 0:00 to its end, where it stops and offers the next one. No video is downloaded or cut: `packages/lesson-player` streams that part from YouTube with YouTube's own controls turned off, since their timeline shows the full video. For the first few seconds, and usually while paused, YouTube still shows its logo, the full video's title (a link to it) and "More videos"; an embedded player can't turn those off.

The player loads YouTube's IFrame API, so a `Content-Security-Policy` needs `script-src https://www.youtube.com` and `frame-src https://www.youtube-nocookie.com` (`deploy/Caddyfile` has both).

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

**Quizzes** are not part of a build. An admin asks for them in the course editor, for the whole course or one lesson, and the same worker writes them one at a time (course builds go first). Each quiz has 3–5 questions written only from that lesson's transcript.

The worker runs inside the API process by default (`RUN_WORKER=true`). In production, set `RUN_WORKER=false` and run `npm run worker` separately.

## A course without the server

```
npm run generate:json -- "<youtube url>" --out course.json
```

This makes a complete course and saves it as a JSON file. It uses the YouTube, captions and AI settings in `apps/api/.env`, but not MongoDB, Redis or the API, and nothing is added to the dashboard. `--title "..."` and `--level beginner` keep your own title and level. Nothing is saved until the end, so a run that is stopped starts over; for very long sources, build in the dashboard, which can resume.

To use the generator in your own code, see [packages/course-generator/README.md](packages/course-generator/README.md).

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
- **Courses**: search and filter by status and build state; how many learners each course has and how many finished it.
- **Course editor**: the whole course drawn as one strip cut into lessons; modules and lessons with times, lengths and notes status; a player limited to the selected lesson's slice; notes; editing of lessons (times are checked), module titles and course details; rewriting a lesson's notes; publish, unpublish and delete.
- **Quizzes** (in the course editor): have the AI write the missing ones or one again, edit them, or write them by hand. Learners never see a quiz until an admin presses "Show to learners", also on a published course; a quiz written again has to be approved again. Read them before approving: the AI does get a question wrong now and then.
- **Learners** (a tab in the course editor): how many learners finished, are still going or stopped, and the lesson they stopped at. Counts learners with an account only, and nobody is named.

The admin token is kept in the browser's localStorage and sent as a Bearer token; it expires after `JWT_EXPIRES_IN`. `npm run build` builds the API and the dashboard (`apps/dashboard/dist`, static files to serve from any web server, with `/api` routed to the API).

## Student website

`apps/student` is where learners take published courses. Anyone can take a course without an account; signing in keeps their progress on every device.

```powershell
npm run dev:api
npm run dev:student
```

Open http://localhost:5174. **A course appears here once it is published in the dashboard** (drafts and unpublished courses never do); a publish or edit can take a few minutes to show, because the public API's answers are cached.

- **Catalog**: search, category and level filters (kept in the address, so they can be shared), and "Continue where you left off".
- **Course page**: the course as a strip cut into lessons, modules, objectives, and a start/continue button.
- **Lesson page**: the video from the lesson's start to its end, notes, key terms, and the lesson list. YouTube's player stops at the lesson's end, but a learner can still drag past it.
- **Quiz** (on the lesson page, if the lesson has an approved one): a self-check with explanations. Answers aren't saved, and a quiz isn't needed to finish a lesson. The right answers are in the public API's reply, so don't use it for graded tests.
- **Certificates**: a signed-in learner who has finished every lesson can create one on the course page. They choose the name on it, which can't be changed later. Its link (`/certificates/<code>`) opens for anyone, so others can check it, and it prints to one page. It stays as issued when the course is edited, rebuilt or deleted, and goes when the learner deletes their account. It shows that this site issued it, not who the learner is or what they know: learners mark lessons as finished themselves, and type their own name.
- **Progress** is saved in the browser (`localStorage`) while signed out, and in the account when signed in. Signing in moves the browser's progress into the account. Regenerating a course resets everyone's progress in it, because its lessons get new ids.
- **Accounts**: sign up with a name, email and password; change the password or the email address; reset a forgotten password by email; delete the account with all its progress and certificates. A session lasts 30 days in an `HttpOnly` cookie that only the student routes receive. Student accounts are stored apart from admins and can never open an admin route.

- **Emails** go through any SMTP server (`SMTP_HOST` and friends in `apps/api/.env`). In development they land in a local mailbox at http://localhost:8025, or in the API's log if `SMTP_HOST` is empty. In production without a mail server everything works except password resets and changes of address.

`npm run build` writes static files to `apps/student/dist`. Serve them from any web server with `/api` routed to the API and unknown paths falling back to `index.html`. The site's own `Referrer-Policy` must not be `no-referrer`: YouTube refuses to play embeds without a referrer.

## Running in production

**To put everything on one server, follow [docs/DEPLOY.md](docs/DEPLOY.md).** It sets up both websites, the API, the worker, the databases, HTTPS and daily backups with one command, and already takes care of the points below. They matter if you host it another way.

- **Processes:** run the API with `RUN_WORKER=false` and one worker with `npm run worker:prod` (after `npm run build`). One worker builds one course at a time; the AI is the bottleneck, so more workers only help with more GPU or a hosted model.
- **Behind a proxy** (nginx, a load balancer): set `TRUST_PROXY=1`, otherwise every visitor shares the proxy's IP for rate limiting. Without a proxy leave it at `0`: the client IP header is then ignored, so it can't be faked to dodge the limits.
- **Secrets:** `JWT_SECRET` (at least 32 characters), the YouTube key and any hosted-LLM key stay in the API's environment. The dashboard never sees them.
- **HTTPS:** with `NODE_ENV=production` the student session cookie is only sent over HTTPS, so sign-in won't work on a plain `http://` address. Serve the student site and `/api` from the same origin; the cookie isn't sent across sites.
- **CORS:** set `CORS_ORIGINS` to the dashboard's origin if it is served from another domain.
- **Restarts and deploys:** stopping the API or worker waits up to 10 s for the current step, then stops. When a worker runs again it picks up the interrupted build within about a minute and resumes it from its last finished step (a build may be interrupted twice before it is marked failed). Tested by killing the API mid-build: only the unfinished lesson notes ran again.
- **Health:** `GET /api/v1/health` answers 503 when MongoDB or Redis is down; use it for load-balancer checks.

## When things go wrong

| What you see | Why | What to do |
|---|---|---|
| Build failed: "None of these videos have captions" | No video has captions | Upload a transcript for at least one video (`POST /admin/videos/:id/transcript`), then rebuild |
| Build failed: "Couldn't read the captions of …" | YouTube refused or timed out on every caption source (rate limit, network) | Wait and rebuild; add `supadata` to `TRANSCRIPT_PROVIDERS` as a fallback |
| Build failed: "The YouTube API daily quota is used up" | YouTube Data API quota | Wait for the daily reset, then rebuild |
| "This build stopped" (stalled) | The worker died, or Redis lost the job | Resume the build; finished steps are kept |
| "No worker is running" | A build is queued but nothing processes builds | Start the API with `RUN_WORKER=true`, or `npm run worker` |
| Steps marked "interrupted" | The build stopped during that step | Resume the build; that step runs again |
| Lessons with "Notes failed" | The AI failed on those lessons (the build still finished) | Retry failed lessons, or "Write notes again" on one lesson |
| Lessons with "Quiz failed" | The AI failed on that quiz, or its job was lost | "Write quiz" on the lesson, or write it by hand |
| Quizzes stay on "being written" | No worker is running, or a course build is ahead of them | Start the worker; let the build finish |
| Lessons with "Little speech" | That part of the video is music, silence or uncaptioned | Check it; write notes by hand if it needs them |
| Lessons named after chapters with no notes, marked "metadata-only" | That video has no captions | Upload captions and rebuild |
| 503 `QUEUE_UNAVAILABLE` when generating | Redis is down | Start Redis; the course is marked failed so you can rebuild it then |
| 503 `DATABASE_UNAVAILABLE` | MongoDB is down | Start MongoDB |
| Planning is slow or every part falls back to chapters | The model is slow, overloaded or down | Check `ollama ps` (other loaded models compete for GPU memory); the course is still built from chapters, with a warning |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev:api` | API with reload |
| `npm test` | Tests (needs `npm run services:up`; uses the `course-service-test` database) |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Build the course generator, the API and both websites into their `dist` folders |
| `npm run inspect:source -- "<url>"` | Fetch a video or playlist and its transcripts, and print a summary |
| `npm run plan:source -- "<url>" [--no-llm]` | Plan a course from a URL without saving it; prints lessons and modules and checks the rules |
| `npm run build:course -- "<url>" [--regenerate]` | Build a course end to end through the real queue, printing the build log live |
| `npm run generate:json -- "<url>" [--out course.json]` | Make a course and save it as a JSON file, without the server or databases |
| `npm run worker -w apps/api` | Run the course worker on its own |
| `npm run seed:admin` | Create the admin from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (`-- --reset-password` to change it) |

## API

Full reference: [docs/API.md](docs/API.md). Everything is under `/api/v1`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | none | MongoDB and Redis status |
| GET | `/categories` | none | Categories of published courses, for filters |
| GET | `/courses`, `/courses/:slug`, `/courses/:slug/lessons/:position` | none | Published courses only, cacheable |
| POST | `/student/signup`, `/student/signin`, `/student/signout` | none | Student account; sets a session cookie |
| POST | `/student/password/forgot`, `/student/password/reset`, `/student/email/confirm` | none | Links sent by email |
| GET | `/student/me`, `/student/progress` | student | The account and its progress |
| PATCH | `/student/progress/:courseId` | student | Lesson opened, finished or un-finished |
| GET | `/student/certificates` | student | The learner's certificates |
| POST | `/student/certificates/:courseId` | student | Certificate for a finished course |
| GET | `/certificates/:code` | none | Check a certificate |
| POST | `/auth/login` | none | Admin JWT |
| POST | `/admin/courses/generate` | admin | Build a course from a YouTube link |
| GET | `/admin/courses`, `/admin/courses/:id`, `/admin/courses/:id/build-log`, `/admin/stats` | admin | Review drafts, follow builds |
| POST | `/admin/courses/:id/rebuild`, `/admin/courses/:id/lessons/:lessonId/rewrite` | admin | Resume a build, retry one lesson |
| POST | `/admin/courses/:id/quizzes`, `/admin/courses/:id/lessons/:lessonId/quiz` | admin | Write the missing quizzes, or one lesson's |
| PATCH | `/admin/courses/:id` (and `/modules/:moduleId`, `/lessons/:lessonId`, `/publish`, `/unpublish`) | admin | Edit and publish |
| DELETE | `/admin/courses/:id` | admin | Delete a course (cached videos are kept) |
| POST | `/admin/videos/:youtubeId/transcript` | admin | Upload captions for a video without them |
