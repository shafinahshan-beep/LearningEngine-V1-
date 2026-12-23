# Course Service API

Base URL: `/api/v1`. All bodies are JSON.

## Responses

```json
{ "success": true, "data": { ... }, "meta": { "page": 1, "limit": 20, "total": 42, "pages": 3 } }
{ "success": false, "error": { "code": "NOT_FOUND", "message": "Course not found", "details": [ ... ] } }
```

`meta` is only on lists. `details` lists the failing fields when a request doesn't pass validation (`VALIDATION_ERROR`).

| Status | When |
|---|---|
| 200 | OK |
| 202 | A build was queued (generate, rebuild, rewrite) |
| 400 | Bad input (`VALIDATION_ERROR`, `BAD_REQUEST`) |
| 401 | Missing, expired or invalid token |
| 403 | Signed in but not an admin |
| 404 | Not found (drafts are 404 on public routes) |
| 409 | Conflict: duplicate slug, publishing an unfinished build, a build already running |
| 413 | Body too large |
| 429 | Rate limited |
| 503 | A dependency is down: `DATABASE_UNAVAILABLE` (MongoDB) or `QUEUE_UNAVAILABLE` (Redis). Requests fail at once instead of hanging; retry shortly |

## Health

`GET /health`: `{ status: "ok" | "degraded", services: { mongo, redis }, uptimeSeconds }`. Returns 503 if MongoDB or Redis is down.

## Public

No auth. Rate limited per IP. Only **published** courses are returned. Responses are sent with `Cache-Control: public, max-age=60, stale-while-revalidate=300` and an ETag, so other services can cache them; a publish or edit shows up within about a minute.

### `GET /courses`

Query: `page` (1), `limit` (20, max 100), `search` (title, description, category), `category`, `level` (`beginner`, `intermediate`, `advanced`, `all-levels`), `language`.

```json
{ "success": true,
  "data": [{ "id": "…", "slug": "from-neural-networks-to-diffusion-models", "title": "…", "description": "…",
             "thumbnailUrl": "…", "category": "AI", "level": "intermediate", "language": "English",
             "totalSeconds": 13054, "lessonCount": 19, "publishedAt": "…" }],
  "meta": { "page": 1, "limit": 20, "total": 1, "pages": 1 } }
```

### `GET /categories`

The categories of published courses, for filters: `[{ "name": "AI", "courseCount": 1 }]`. Letter case is ignored, as in the `category` filter.

### `GET /courses/:slugOrId`

The course card fields plus `overview`, `targetAudience`, `prerequisites`, `learningObjectives`, `source { type, url }` and `modules[]`. Each module has `id, position, title, description, learningObjectives, lessons[]`. Each lesson has `id, position, title, summary, videoId, startSeconds, endSeconds, durationSeconds, hasNotes`. Notes are not included here.

### `GET /courses/:slugOrId/lessons/:position`

One lesson with its notes:

```json
{ "id": "…", "position": 3, "title": "…", "summary": "…",
  "course": { "id": "…", "slug": "…", "title": "…", "lessonCount": 19 },
  "module": { "id": "…", "position": 1, "title": "…" },
  "videoId": "IHZwWFHWa-w", "startSeconds": 0, "endSeconds": 781, "durationSeconds": 781,
  "embedUrl": "https://www.youtube-nocookie.com/embed/IHZwWFHWa-w?start=0&end=781&rel=0",
  "watchUrl": "https://www.youtube.com/watch?v=IHZwWFHWa-w&t=0s",
  "notes": { "overview": "…", "sections": [{ "heading": "…", "bullets": ["…"], "code": null }],
             "keyTerms": [{ "term": "…", "definition": "…" }], "takeaways": ["…"] },
  "sourceQuality": "transcript", "previousPosition": 2, "nextPosition": 4 }
```

`notes` is `null` for lessons built without captions (`sourceQuality: "metadata-only"`) or whose notes failed. `previousPosition`/`nextPosition` are `null` at the ends.

`quiz` is a list of `{ question, choices: string[], answer, explanation }`, where `answer` is the index of the right choice. It is empty unless an admin approved the lesson's quiz. The answers are public: it is a self-check, not a test.

### `GET /certificates/:code`

The certificate behind a public link: `{ code, courseId, name, courseTitle, lessonSeconds, issuedAt, courseSlug }`. `lessonSeconds` is the length of every lesson; `courseSlug` is `null` when the course isn't published. 404 if there is none, or its owner deleted their account. Never cached.

## Auth

### `POST /auth/login`

Body `{ email, password }` → `{ token, expiresIn, admin { id, email, role } }`. Rate limited (10 tries per 15 minutes per IP). Public routes allow 120 requests a minute per IP. Send the token as `Authorization: Bearer <token>` on admin routes.

### `GET /auth/me`

The signed-in admin.

## Student

Learner accounts, used by the student site. Sign-up and sign-in set the `learning-session` cookie (`HttpOnly`, `SameSite=Lax`, 30 days, `Secure` in production); there is no token to handle. An admin token doesn't work here, and a student session doesn't work on admin routes. Changes sent from another site are refused with 403. Responses are never cached.

Limits per IP: 120 requests a minute, 10 failed password attempts per 15 minutes, 10 requests that send an email per 15 minutes, 40 sign-ups an hour.

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/student/signup` | `{ name, email, password }` | 201 student; 409 if the email has an account |
| POST | `/student/signin` | `{ email, password }` | Student; 401 if either is wrong |
| POST | `/student/signout` | | `null` |
| GET | `/student/me` | | Student, or `null` when signed out |
| POST | `/student/password` | `{ currentPassword, newPassword }` | `null`; ends the student's other sessions |
| POST | `/student/password/forgot` | `{ email }` | `null`, whether or not the address has an account |
| POST | `/student/password/reset` | `{ token, password }` | Student; signs this browser in and every other one out |
| POST | `/student/email` | `{ email, password }` | `null`; emails a link to the new address, which counts once it is opened |
| POST | `/student/email/resend` | | `null`; a new link for the current address |
| POST | `/student/email/confirm` | `{ token }` | `{ email }`; no session needed |
| DELETE | `/student/account` | `{ password }` | `null`; deletes the account, its progress and its certificates |
| GET | `/student/progress` | | `{ [courseId]: { done: lessonId[], last: lessonId \| null, at } }` (`at` in ms) |
| PATCH | `/student/progress/:courseId` | `{ lessonId, done? }` | `null`; without `done` the lesson was only opened |
| POST | `/student/progress/merge` | the same shape as `GET /student/progress` | The combined progress |
| GET | `/student/certificates` | | The student's certificates, newest first |
| POST | `/student/certificates/:courseId` | `{ name }` | The certificate; 409 `NOT_FINISHED` until every current lesson is finished. Asking again returns the first one unchanged |

A student is `{ id, name, email, unconfirmed }`; `unconfirmed` means the site should ask them to confirm their address.

Tokens come from the links in emails (`/reset-password#<token>`, `/confirm-email#<token>`). They work once: a reset for one hour, a confirmation for 7 days. A used, expired or unknown one answers 400 `LINK_INVALID`. An account gets at most three links of each kind an hour. In production without `SMTP_HOST`, the routes that send email answer 409 `EMAIL_OFF`.

New passwords need at least 8 characters and at most 72 bytes. A wrong current password answers 403 `WRONG_PASSWORD`. Merging adds finished lessons, never removes them, ignores ids that aren't lessons of the course, and can be repeated safely.

## Admin

Every route needs an admin token.

### `GET /admin/stats`

`{ total, published, drafts, unpublished, building, failed, recentBuilds[] }` for the dashboard overview.

### `POST /admin/courses/generate`

Body: `{ url, title?, category?, level?, language?, regenerate? }`. `url` is a YouTube video or playlist link.

| Result | Status | `data.status` |
|---|---|---|
| New course, build queued | 202 | `queued` |
| This link already has a course | 200 | `exists` (no new build; pass `regenerate: true` to build again from scratch) |
| This link's course is building right now | 200 | `already-building` |

`data` is `{ courseId, jobId, status }`. A `title` or `level` you give is kept; the AI won't replace it. Regenerating a published course is refused (409): unpublish it first.

### `GET /admin/courses`

Query: `page`, `limit`, `search`, `category`, `status` (`draft`, `published`, `unpublished`), `state` (a generation state). Includes drafts, with `status`, `source`, `generation`, and `learners` and `finished`: how many learners with an account opened the course, and how many of them finished every lesson.

### `GET /admin/courses/:id`

Everything for the review screen: all course fields, `generation` (state, progress, stage, error, warnings, attempts), `videos[]` (with transcript status), `modules[]` each with full `lessons[]` (notes included), and `unassignedLessons[]`.

### `GET /admin/courses/:id/insights`

How far learners got. Works for unpublished courses too. Counts only, never names.

```json
{ "learners": 8, "finished": 2, "active": 3, "stopped": 3, "stoppedAfterDays": 14,
  "lessons": [{ "id": "…", "position": 1, "title": "…", "finished": 7, "active": 0, "stopped": 1 }] }
```

- Only learners with an account count; progress kept in a signed-out browser never reaches the API.
- Every learner is in one group: `finished` (all current lessons), `stopped` (unfinished, no activity for more than `stoppedAfterDays` days) or `active`.
- A lesson's `active` and `stopped` count the learners whose Continue button leads to it. Its `finished` counts everyone who marked it as finished.

### `GET /admin/courses/:id/build-log`

Poll this while a course builds.

```json
{ "courseId": "…", "title": "…", "status": "draft", "running": true, "stalled": false,
  "generation": { "state": "writing", "progress": 61, "stage": "Writing lesson notes", "warnings": [] },
  "log": [{ "step": "metadata", "label": "Reading YouTube metadata", "state": "done",
            "detail": "10 videos, 03:37:34", "startedAt": "…", "finishedAt": "…" }] }
```

Generation states: `queued`, `extracting`, `transcribing`, `planning`, `grouping`, `writing`, `finalizing`, `completed`, `failed`. - `stalled: true`: the course says it is building but no job is queued or running (for example, the worker was killed). Rebuild it.
- `noWorker: true`: a job is waiting but no worker is connected (`workers` is the count). Start one; the build then runs.
- A log row's `state` can also be `interrupted`: the step was running when the build stopped. A rebuild runs it again.

If Redis is down when you generate or rebuild, the request answers 503 and the course is marked `failed` with a message saying to rebuild once Redis is back.

### `POST /admin/courses/:id/rebuild`

Resumes a failed or stalled build from the first unfinished step; finished steps are kept and lessons whose notes failed are retried. 202 with `{ courseId, jobId, status: "queued" }`. 409 if a build is already running.

### `POST /admin/courses/:id/lessons/:lessonId/rewrite`

Writes one lesson's notes again. 202. 400 for a lesson without a transcript.

### `POST /admin/courses/:id/quizzes`

Has the AI write a quiz for every lesson that has a transcript and no quiz yet. Existing quizzes are never touched. 202 with `{ queued: 12 }`. 409 if there is nothing to write or the course is being built.

### `POST /admin/courses/:id/lessons/:lessonId/quiz`

Writes one lesson's quiz, replacing the one it has once the new one is ready. 202. 400 for a lesson without a transcript.

In `GET /admin/courses/:id` each lesson has `quiz`, `quizApproved`, and `quizJob`: `queued` (waiting or being written), `failed`, or `idle`. A quiz the AI wrote is never approved by itself.

### `PATCH /admin/courses/:id`

Any of: `title`, `slug`, `description`, `overview`, `targetAudience`, `level`, `language`, `category`, `thumbnailUrl`, `prerequisites[]`, `learningObjectives[]`. A slug already used by another course is a 409.

### `PATCH /admin/courses/:id/modules/:moduleId`

Any of: `title`, `description`, `learningObjectives[]`.

### `PATCH /admin/courses/:id/lessons/:lessonId`

Any of: `title`, `summary`, `notes` (whole notes object, same shape as above), `quiz` (the whole list, at most 10 questions with 2–6 different choices each), `quizApproved` (show it to learners), `startSeconds`, `endSeconds`. A new time range must end after it starts, stay inside the video, and not overlap another lesson of the same video (400 otherwise). Saving notes marks them written.

### `PATCH /admin/courses/:id/publish` and `/unpublish`

Publish needs a completed build, at least one lesson and a real slug (409 otherwise). Returns `{ id, status, publishedAt }`. Unpublishing hides the course from public routes; it keeps its slug and `publishedAt`.

### `DELETE /admin/courses/:id`

Deletes the course, its modules, lessons and build log. Cached videos and transcripts are kept, so building the same link again is fast. 409 while its build is running.

### `POST /admin/videos/:youtubeId/transcript`

For a video without captions. Body: `{ content, language? }`, where `content` is the text of an `.srt` or `.vtt` file, or `[HH:MM:SS] text` lines (the format is detected). Up to 8 MB. Then rebuild the course.
