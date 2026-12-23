# Build: Tutorial-to-Course Service

You are a senior backend engineer. Build a standalone **Course Service** that takes long YouTube tutorials (single videos or playlists, up to ~20 hours) and breaks them into **sequential courses**: an ordered series of short lessons, each one playing its exact slice of the original video, with study notes. An admin generates, reviews and publishes courses from a dashboard; other services read published courses through a public REST API.

This is one module of a larger education platform. Build only this service and its admin dashboard. No student accounts, no learner dashboards, no quizzes.

---

## 1. Scope

**In scope**
- Admin pastes a YouTube video or playlist URL → a course is generated in the background.
- Long tutorials are split into lessons of one topic each, usually 2–5 minutes, cut on topic boundaries, in the original teaching order.
- Lessons are grouped into modules (sections) so a 10-hour tutorial reads as a structured course, not a flat list of 50 items.
- Each lesson stores `videoId`, `startSeconds`, `endSeconds`, title, summary and study notes. The video is never downloaded or re-hosted; the frontend streams the slice from YouTube and shows it as a separate short video, with its own title, length and timeline.
- Admin reviews, edits, publishes or unpublishes courses.
- Public read API for published courses.

**Out of scope (do not build)**
- Quizzes, assignments, practical exercises, assessments, placement tests, exams.
- Student-facing pages, progress tracking, streaks.
- Downloading video files or audio.

---

## 2. Tech stack

Monorepo with two independent apps:

```
/apps/api        Node.js + Express + TypeScript
/apps/dashboard  React + Vite + TypeScript + Tailwind CSS + React Router
```

- **Database:** MongoDB with Mongoose
- **Queue:** Redis + BullMQ for course generation (the API never waits for generation to finish)
- **Validation:** Zod for request bodies and for every LLM response
- **Auth:** JWT for admins, bcrypt (or argon2) password hashing, role check on admin routes
- **YouTube metadata:** YouTube Data API v3 (API key only; public data)
- **Transcripts:** behind a `TranscriptProvider` interface (see §4)
- **LLM:** behind an `LlmProvider` interface, chosen by environment variables. Support at least one local option (Ollama) and one hosted OpenAI-compatible endpoint. Do not hardcode a vendor.

All keys come from environment variables. Provide `.env.example`. Never send any key to the dashboard.

---

## 3. Data model (Mongoose)

**Admin**: email, passwordHash, role, createdAt

**Video** (cache of YouTube data, shared across courses)
- `youtubeId` (unique), title, description, channelTitle, thumbnailUrl, durationSeconds
- `chapters`: `[{ title, startSeconds }]`, parsed from the description (see §4.2)
- `transcript`: `{ status: "available" | "unavailable" | "manual", language, lines: string }`, where `lines` is the timestamped format in §4.3
- fetchedAt

**Course**
- title, slug (unique), description, overview, targetAudience, level, language, category, thumbnailUrl
- prerequisites[], learningObjectives[]
- source: `{ type: "video" | "playlist", url, youtubeId }`
- videoIds[] (in playlist order)
- totalSeconds, lessonCount
- status: `draft | published | unpublished`
- generation: `{ jobId, state, progress (0–100), stage, error }`
- createdAt, updatedAt, publishedAt

**Module**: courseId, position, title, description, learningObjectives[]

**Lesson**
- courseId, moduleId, position (global order across the course, 1..N)
- videoId (YouTube id), startSeconds, endSeconds
- title, summary
- notes: `{ overview, sections: [{ heading, bullets[] , code? }], keyTerms: [{ term, definition }], takeaways[] }`
- notesStatus: `pending | written | failed`
- sourceQuality: `"transcript" | "metadata-only"`, so lessons built without a transcript are flagged

**GenerationLog**: courseId, step key, label, state (`running | done | failed`), detail, startedAt, finishedAt. One row per pipeline step, so the dashboard can show a live build log.

Index slug, status, category, `courseId + position`, and `Video.youtubeId`.

---

## 4. The generation pipeline (the core of this service)

Run it as a BullMQ job. Break it into **small, idempotent steps** that each save their result to MongoDB before moving on, so a retry or crash resumes where it stopped instead of starting over. Each step writes a `GenerationLog` row and updates `Course.generation.progress`.

Progress bands: metadata 0–5, transcripts 5–15, planning 15–30, modules 30–35, lesson notes 35–95, finish 95–100.

### 4.1 Validate the URL
- Accept only YouTube video and playlist URLs (`youtube.com/watch`, `youtu.be`, `youtube.com/playlist`, `/shorts`, `/live`). Extract the ID. Reject everything else; never fetch arbitrary URLs (SSRF).
- If the same source is already a course, return the existing course instead of generating a duplicate (unless the admin explicitly asks to regenerate).

### 4.2 Fetch metadata
- Playlist: page through all items in order. Video: one call. Batch `videos.list` calls 50 ids at a time.
- Store title, description, duration (parse ISO 8601), thumbnail, channel.
- **Parse chapters from the description** the way YouTube does: lines that start with a timestamp (`0:00 Intro`, `1:02:15 Routing`). Keep them only if there are at least 3, the first is at 0:00, and they are at least 10 seconds apart; otherwise store none.
- Enforce limits: max 150 videos and max 20 hours total. Fail early with a clear message if exceeded.

### 4.3 Get transcripts
Define:

```ts
interface TranscriptProvider {
  fetch(videoId: string): Promise<{ language: string; chunks: { text: string; offsetMs: number }[] } | null>
}
```

- Implement one provider for YouTube's existing captions (manual or auto-generated), and keep the interface so another provider (e.g. a paid transcript API) can be dropped in later via env config.
- Normalize every transcript to plain lines, one per caption, with an `[HH:MM:SS]` prefix:
  ```
  [00:00:08] so today we're going to build a REST API
  [00:00:12] starting with the Express router
  ```
  These timestamps are what lets the planner choose start times and lets each lesson receive only its own slice.
- Cache transcripts on the `Video` document; never fetch one twice.
- Fetch one video per step, sequentially (respect rate limits).
- No transcript available → mark the video `unavailable` and keep going. If **no** video in the course has a transcript, fail the job with a clear message.
- Admin fallback: allow uploading an `.srt` / `.vtt` file or pasting a transcript for a video (status `manual`), then regenerating.

### 4.4 Plan lessons (split each video)
This is the most important step. Plan **per video**, and for long videos plan in **windows**.

**Rules for a lesson**
- One coherent topic, 2–5 minutes. A video under 4 minutes is one lesson; longer videos have at least `ceil(duration / 5 min)` lessons.
- Cut where the speaker moves to a new topic, never mid-explanation. If the video has chapters, cut on chapter starts.
- Lessons are in order and cover the whole video with no gaps or overlaps.

**Windows for long videos**
- Planning a multi-hour transcript in one LLM call makes titles drift away from their timestamps. So split each video into ~15-minute planning windows, moving each window boundary onto a chapter start if one is within 2 minutes.
- Plan the windows in parallel (max ~6 concurrent LLM calls per video). Each call receives only that window's transcript lines plus any chapters inside it, and is told "the first lesson starts at `<window start>`".

**What the LLM returns:** only `{ lessons: [{ title, summary, startSeconds }] }` as strict JSON, validated with Zod. The model never returns end times.

**Repair the plan in code (do not trust the model):**
1. Sort by `startSeconds`, round to whole seconds, clamp into the window.
2. Snap a start to a chapter start if one is within 30 seconds.
3. Force the first lesson to start at the window start.
4. Derive each `endSeconds` from the next lesson's start (last one ends at window/video end). This guarantees no gaps and no overlaps.
5. Merge any piece shorter than 1 minute into the lesson before it.
6. Where a window ends mid-topic, plan the two halves of that topic again together.
7. Any lesson longer than 6 minutes gets re-planned on its own (one focused LLM call over just its range). If it is still over 8 minutes, split it evenly.
8. If the response is invalid JSON or fails Zod, retry once with the validation error included; then fall back to the next configured model; then fall back to chapter-based or even splitting.

Titles: specific, max ~8 words, in the video's own terms, no "Lesson 1" numbering. Summary: 1–2 sentences on what the learner will understand by the end.

Save all lessons with a global `position` across the whole course (playlist order, then time order). Deleting and re-inserting on retry must not duplicate lessons.

Videos without transcripts: create one lesson per video (or split on chapters if present), mark `sourceQuality: "metadata-only"`, and write no invented content.

### 4.5 Group lessons into modules
- One LLM call over the ordered list of lesson titles + summaries (not transcripts). It returns module boundaries (`startsAtLessonPosition`), module titles, descriptions and learning objectives.
- Modules must keep lesson order (contiguous ranges only); aim for roughly 4–10 lessons per module.
- Repair in code: sort, dedupe, force the first module to start at lesson 1. Fallback: one module per playlist video, or chapter groups, or groups of ~8 lessons.

### 4.6 Write lesson notes
- One step per lesson, run in parallel with a concurrency limit. Skip lessons already `written` (idempotent retries).
- Each call receives **only that lesson's transcript slice** (lines with `startSeconds <= t < endSeconds`), plus the course and lesson title. This keeps calls small, fast and focused.
- Output (Zod-validated): overview, 1–4 sections of short bullets (code blocks allowed for programming tutorials), key terms, takeaways.
- Notes must only contain what the transcript says. No invented facts.
- If every model fails for one lesson, mark it `notesStatus: failed` and continue; the course is still usable and the admin can retry that lesson.

### 4.7 Course-level details
- One call over module + lesson titles/summaries to produce course title (if the admin didn't give one), description, overview, target audience, level, prerequisites and learning objectives.
- Compute totalSeconds and lessonCount. Set status `draft`. A generated course is never public until an admin publishes it.

### 4.8 Failure handling
- BullMQ retries per job; each LLM call also has its own retry with backoff on 429/5xx, then falls back to the next model in a configured chain.
- Detect stalled jobs and let the admin restart a build with one click (it resumes from saved steps).
- Submitting the same URL while a build is running cancels the old build or returns it; never run two builds for one course.

---

## 5. REST API (`/api/v1`)

Consistent response envelope, correct status codes, centralized error handler, request logging.

**Public (no auth, rate limited, published courses only)**

| Method | Path | Purpose |
|---|---|---|
| GET | `/courses` | List published courses. Query: `page`, `limit`, `category`, `level`, `language`, `search` |
| GET | `/courses/:slug` | Course with modules and lesson summaries (no full notes) |
| GET | `/courses/:slug/lessons/:position` | One lesson with notes, `videoId`, `startSeconds`, `endSeconds`, and prev/next positions |

**Auth**

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/login` | Admin login, returns JWT |

**Admin (JWT + admin role)**

| Method | Path | Purpose |
|---|---|---|
| POST | `/admin/courses/generate` | Body: `{ url, title?, category?, level?, language? }`. Returns `{ courseId, jobId, status: "queued" }` immediately |
| GET | `/admin/courses` | All courses incl. drafts, with generation state |
| GET | `/admin/courses/:id` | Full course for review |
| GET | `/admin/courses/:id/build-log` | Generation progress + log rows (dashboard polls this) |
| POST | `/admin/courses/:id/rebuild` | Restart/resume a failed or stalled build |
| POST | `/admin/courses/:id/lessons/:lessonId/rewrite` | Retry notes for one lesson |
| PATCH | `/admin/courses/:id` | Edit course fields |
| PATCH | `/admin/courses/:id/modules/:moduleId` | Edit a module |
| PATCH | `/admin/courses/:id/lessons/:lessonId` | Edit a lesson (title, summary, notes, start/end; re-validate no overlap) |
| POST | `/admin/videos/:youtubeId/transcript` | Upload `.srt`/`.vtt` or paste a transcript |
| PATCH | `/admin/courses/:id/publish` | Publish |
| PATCH | `/admin/courses/:id/unpublish` | Unpublish |
| DELETE | `/admin/courses/:id` | Delete course, modules, lessons (keep cached videos) |

Document all endpoints (OpenAPI or a markdown API reference).

---

## 6. Admin dashboard

Clean, professional React + Tailwind UI.

- **Login**
- **Overview**: totals for published, drafts, building, failed; recent builds.
- **New course**: URL input + optional metadata → Generate. Then a **live build screen** that polls the build log: each step (captions per video, planning, modules, each lesson's notes) with its state and a progress bar.
- **Courses list**: search, filter by status/category, generation state.
- **Course review/editor**:
  - Course details form.
  - Modules with their lessons in order, showing title, time range (`1:02:10 – 1:14:30`), duration, source video, notes status, and a `metadata-only` badge where relevant.
  - Lesson preview: the lesson as learners see it, a separate video limited to its topic, plus the rendered notes.
  - Edit titles, summaries, notes and time ranges; retry failed lessons; publish/unpublish; delete.

---

## 7. Engineering requirements

- Layered structure in the API: `routes / controllers / services / models / middleware / validators / jobs / providers (youtube, transcript, llm) / utils`. The pipeline must not depend on Express.
- Pure, unit-tested helpers for: URL parsing, ISO duration parsing, chapter parsing, transcript line formatting and slicing, planning windows, plan repair (clamp, snap, merge, derive ends, re-plan long lessons), module repair.
- Integration tests for the public and admin endpoints (auth, drafts never leak to public routes).
- Helmet, CORS allowlist, rate limiting, input validation on every route.
- `.env.example`, README with setup, and a `docker-compose.yml` for MongoDB + Redis only.
- An `npm run seed:admin` script to create the first admin from env vars.

---

## 8. How to work

Do not build everything in one go. Work in phases and stop after each one so I can review it:

1. **Foundation**: monorepo, API skeleton, config, Mongo + Redis connections, models, admin auth, error handling, tests running.
2. **YouTube + transcripts**: URL parsing, metadata, chapters, transcript provider, caching, manual upload. Verify with one real playlist.
3. **Planning**: windows, LLM provider adapter, plan repair, modules. Verify on a 3+ hour tutorial that lessons are mostly 2–5 minutes with no gaps/overlaps.
4. **Notes + BullMQ pipeline**: idempotent steps, progress, build log, retries, rebuild.
5. **REST API**: public + admin endpoints, docs, tests.
6. **Dashboard**: login, generate + live build screen, review/editor, publish.
7. **Hardening**: failure cases, stalled builds, README.

Start with Phase 1. First show me the proposed folder structure and dependency list, then implement it and verify it runs.

**The goal in one line:** admin pastes a long tutorial → the service splits it into an ordered course of short, timestamped lessons with notes → admin reviews and publishes → other services fetch it from the public API.
