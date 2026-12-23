# Phase 15: the course generator as its own package

Status: **in progress**. Steps 1 and 2 are done.
Branch: `phase-15`, from `origin/main` (which already contains Phase 14).

## Goal

Any TypeScript program can turn a YouTube link into a course, with no database, queue or web server:

```ts
import { CourseGenerator, ollamaModel } from "@learning-engine/course-generator"

const generator = new CourseGenerator({
  youtubeApiKey: process.env.YOUTUBE_API_KEY!,
  models: [ollamaModel("qwen3.5:9b", "http://localhost:11434", 180_000, 16_384)],
})
const course = await generator.generate({ url: "https://www.youtube.com/playlist?list=..." })
```

The existing server uses the same generation code from the same package.

**Done when**

1. `generate()` builds a real course with MongoDB and Redis stopped.
2. The server builds courses as it does today. The assertions in its existing tests are not changed.
3. The package imports nothing from `apps/`, and never reads environment variables.

**Not in this phase:** new learner or admin features, publishing to npm, new AI providers, quizzes inside
`generate()`, resuming inside `generate()`, database changes.

## Approach

**Chosen: share the generation steps.** The package owns every step (read the source, read captions, plan
lessons, group modules, write notes, write details). There are two thin callers:

- `generate()` runs the steps in memory and returns JSON.
- `apps/api/src/jobs/buildCourse.ts` stays, and runs the same steps with its save-and-resume logic.

**Rejected: the server calls `generate()` itself.** That needs `generate()` to resume, and two things in the
current design get in the way:

- Finished steps save only small results (`lesson:12` saves a title, a section count and a model name, not the
  notes). Existing courses could not be resumed or have a lesson rewritten from those.
- Admins can edit lesson times and notes. A resumed build reads the lessons from the database for that reason;
  replaying saved steps could overwrite the edits.

**Rejected: one pipeline with swappable storage** (MongoDB or memory). It keeps a single flow, but needs a
storage interface of about ten methods and a rewrite of the riskiest file in the project.

**The cost of the chosen approach** is two callers that could drift apart. Two things limit that: decisions they
share live in the package (below), and a parity test runs both on the same input and compares the results.

## Public API

```ts
type GeneratorConfig = {
  youtubeApiKey: string
  models: LlmModel[]                          // tried in order
  transcriptProviders?: TranscriptProvider[]  // default: YouTube captions
  transcriptLanguage?: string                 // default: the video's spoken language
  transcriptTimeoutMs?: number                // default: 60 000
  concurrency?: number                        // AI calls at once, default 2
  logger?: { debug(o: object, msg: string): void; warn(o: object, msg: string): void } // default: silent
}

type GenerateInput = { url: string; title?: string; level?: CourseLevel }
type GenerateOptions = { onProgress?: (p: { stage: string; percent: number }) => void }

type GeneratedCourse = {
  title: string
  description: string
  overview: string
  targetAudience: string
  level: CourseLevel
  prerequisites: string[]
  learningObjectives: string[]
  thumbnailUrl: string
  totalSeconds: number
  source: { type: "video" | "playlist"; youtubeId: string; url: string; channelTitle: string }
  modules: {
    position: number
    title: string
    description: string
    learningObjectives: string[]
    lessons: {
      position: number                        // across the whole course, 1..N
      videoId: string
      startSeconds: number
      endSeconds: number
      title: string
      summary: string
      sourceQuality: "transcript" | "metadata-only"
      notesStatus: "written" | "failed" | "skipped"
      notes: LessonNotes | null
    }[]
  }[]
  warnings: string[]
}
```

Database ids, the unique slug, category and publish status are left out: they belong to whoever stores the course.

**When things go wrong**

| Problem | `generate()` |
|---|---|
| Not a YouTube link | throws before any network call |
| Private, missing, empty or oversized source; quota used up | throws `SourceError`, as today |
| Captions can't be read for a video (provider failure) | throws, naming the video; no AI call has been made yet |
| No video has captions | throws |
| Some videos have no captions | lessons follow chapters, no notes, plus a warning |
| Notes fail for one lesson | that lesson is `failed`, the rest continue, plus a warning |
| The AI is down for planning, modules or details | the existing fallbacks are used |

## What moves

About 1,800 lines move with `git mv`, so history is kept.

| From `apps/api/src` | To `packages/course-generator/src` | Change |
|---|---|---|
| `providers/llm/*` | `llm/` | `generateJson` takes `models` and an optional `logger`; no default from env |
| `providers/transcript/*` | `transcript/` | `supadata(apiKey)` becomes a factory; timeout and logger are passed in |
| `providers/youtube/youtubeApi.ts` | `youtube/` | the API key is passed in |
| `services/planning/*` | `planning/` | concurrency and logger are passed in |
| `services/writing/*` | `writing/` | `COURSE_LEVELS` comes from the package, not the database models |
| `utils/{time,chapters,transcriptLines,youtubeUrl}.ts` | `utils/` | none |

`writeQuiz` moves too, as a separate export, because it shares prompts and helpers with the notes.

**New in the package**

- `CourseGenerator.ts`: the class and the in-memory run.
- `rules.ts`: decisions both callers share. Lessons that get no notes (no captions, or too little speech), the
  one-module title rule, and the warning texts.
- `index.ts`: the only public entry point.

**New in the API:** `src/generator.ts`, the one place that turns environment settings into package settings. It keeps
parsing `LLM_MODELS` and `TRANSCRIPT_PROVIDERS`, and reads them when called, so the current fallback behaviour stays.

**API files that change imports or wiring:** `jobs/buildCourse.ts`, `jobs/worker.ts`, `jobs/writeQuizJob.ts`,
`services/generation.service.ts`, `services/video.service.ts`, `scripts/{buildCourse,inspectSource,planSource}.ts`,
and `models/course.ts` (re-exports `COURSE_LEVELS`, so validators don't change).

**Must stay exactly the same:** step names (`metadata`, `captions:<id>`, `plan:<id>`, `lessons`, `modules`,
`lesson:<n>`, `details`) and their saved results. Then a build that was interrupted before the upgrade can still
resume after it.

## Package setup

Tried in a throwaway workspace with this project's TypeScript 7, tsx and Vitest 5 versions. Type check, tests, `tsx`,
`tsx watch` (reloads when the package is edited), build and a production-only install all worked.

```json
"exports": {
  ".":         { "source": "./src/index.ts", "types": "./dist/index.d.ts", "default": "./dist/index.js" },
  "./testing": { "source": "./tests/fakes.ts" }
}
```

- Development, tests and type checks use the `source` condition, so package edits need no rebuild. Production uses `dist`.
- `apps/api/tsconfig.json`: `customConditions: ["source"]`, and drop `rootDir`. `tsconfig.build.json`: `customConditions: []`.
- `apps/api/vitest.config.ts`: `source` in `ssr.resolve.conditions`.
- All six `tsx` scripts in `apps/api/package.json`: add `--conditions=source`.
- Root `package.json`: add `packages/*` to `workspaces`; build the package first; include it in `test` and `typecheck`.
- `youtubei.js` moves to the package. Both keep the same `zod` range.
- `Dockerfile`: the package manifest in `manifests`, `COPY packages packages` in `build`, and its `dist` in the `api` image.
- `package-lock.json` should change only for the new workspace. Check the diff for unrelated upgrades.

## Order of work

Each step is one commit and ends with type check, tests and build passing. Package tests need no database, so they
can run at the same time as the API tests.

1. **Set up the package and move the four utils.** Workspace, configs, Dockerfile, CI. Move the time, chapters,
   transcript-line and YouTube-link tests.
   *Check:* the production images build, start and answer the health check.
2. **Move the providers.** Settings are passed in; add `apps/api/src/generator.ts`. Move the YouTube API and captions
   tests, and the fakes (exported as `./testing`).
   *Check:* `inspect:source` prints the same table as before for one video.
3. **Move planning and writing.** Move `COURSE_LEVELS` and the planning tests.
   *Check:* nothing in the package mentions `process.env`, `mongoose`, `bullmq`, `express` or `apps/`.
4. **Share the decisions.** Move the no-notes rule, the one-module title rule and the warnings into `rules.ts`, and use
   them from `buildCourse.ts`.
   *Check:* the pipeline, generation, hardening, quiz and video tests pass with their assertions untouched.
5. **Add `generate()`**, tests first. Cover: a full course, a mix of videos with and without captions, one lesson whose
   notes fail, no captions anywhere, a bad link, a given title and level, and progress that only goes up.
   Add the parity test in `apps/api/tests`: same fakes through `buildCourse` and `generate()`, same modules, lessons,
   notes, details and warnings.
6. **Example and docs.** `npm run generate:json -- "<url>" --out course.json`, a package README, and a short section in
   the main README.
   *Check:* a real short video builds with MongoDB and Redis stopped, and one real build through the dashboard
   completes, including interrupting the worker and resuming.

## Risks

| Risk | How it is handled |
|---|---|
| Resuming breaks for existing courses | Step names and saved results are frozen; the crash-and-resume test stays unchanged |
| The production image can't find the package | Checked in step 1, not at the end; CI already starts the real images |
| A setting is silently lost when env access is removed | `models` and `youtubeApiKey` are required, so a missing one is a type error; the rest are mapped in one file |
| The two callers drift apart | Shared `rules.ts` and the parity test |
| A long `generate()` run fails near the end and loses its work | Accepted and documented: use the server for long playlists, since it saves each step |
