# Course generator

Turns a YouTube video or playlist into a complete course, as plain JSON. It needs a YouTube Data API key and an AI model. It needs no database, queue or server.

To try it without writing code, run this in the project's main folder. It uses the settings in `apps/api/.env`:

```
npm run generate:json -- "<youtube url>" --out course.json
```

## Use it in code

```ts
import { CourseGenerator, ollamaModel } from "@learning-engine/course-generator"

const generator = new CourseGenerator({
  youtubeApiKey: process.env.YOUTUBE_API_KEY!,
  // Model, address, longest wait (ms), context size (tokens)
  models: [ollamaModel("qwen3.5:9b", "http://localhost:11434", 180_000, 16_384)],
})

const course = await generator.generate(
  { url: "https://www.youtube.com/watch?v=..." },
  { onProgress: ({ stage, percent }) => console.log(`${percent}% ${stage}`) }
)
```

The package is private to this repository. Run `npm run build` first if you use it from plain Node.

### Settings

| Setting | Default | What it is |
|---|---|---|
| `youtubeApiKey` | required | YouTube Data API v3 key |
| `models` | required, at least one | AI models, tried in order: `ollamaModel(...)` or `openAiCompatibleModel(...)` |
| `transcriptProviders` | `[youtubeCaptions]` | Where captions come from, tried in order. `supadata(apiKey)` is a paid fallback |
| `transcriptLanguage` | the language spoken in the video | Preferred caption language, such as `"en"` |
| `transcriptTimeoutMs` | 60 000 | Longest wait for one caption provider |
| `concurrency` | 2 | AI requests at once. Keep it low for a local model |
| `logger` | silent | An object with `debug` and `warn`, such as a pino logger |

The package never reads environment variables: everything comes in through these settings.

### Input

| Field | What it is |
|---|---|
| `url` | A YouTube video or playlist link |
| `title` | Optional. Kept as it is, instead of a title from the AI |
| `level` | Optional: `beginner`, `intermediate`, `advanced` or `all-levels`. Kept as it is |

## What you get

```
{
  title, description, overview, targetAudience, level,
  prerequisites: [], learningObjectives: [],
  thumbnailUrl, totalSeconds,
  source: { type, youtubeId, url, channelTitle },
  modules: [{
    position, title, description, learningObjectives: [],
    lessons: [{
      position, videoId, startSeconds, endSeconds, title, summary,
      sourceQuality,          "transcript", or "metadata-only" if the video has no captions
      notesStatus,            "written", "failed" or "skipped"
      notes                   null unless written
    }]
  }],
  warnings: []                what to check before using the course
}
```

The exact types are `GeneratedCourse`, `GeneratedModule` and `GeneratedLesson` in [src/CourseGenerator.ts](src/CourseGenerator.ts).

## When something goes wrong

Smaller problems don't stop a course. A lesson whose notes fail is marked `failed`, a video without captions is split by its chapters, and `warnings` says so. If the AI doesn't answer at all, you still get lessons, without notes.

If one part of a long video is too long for the AI model, that part is split by the video's chapters, or evenly if it has none. Only the `logger` reports this, not `warnings`. A larger context size for the model avoids it: fast speech can need more than 16 384 tokens.

These stop it, with an error that has a `code`:

| Error | Code | Why |
|---|---|---|
| `GenerateError` | `BAD_URL` | Not a YouTube video or playlist link |
| `GenerateError` | `NO_CAPTIONS` | None of the videos have captions |
| `GenerateError` | `CAPTIONS_FAILED` | YouTube refused or didn't answer. Try again later |
| `SourceError` | see [src/youtube/youtubeApi.ts](src/youtube/youtubeApi.ts) | The video or playlist is private, missing or too large, or the YouTube key or its daily quota is the problem |

Nothing is saved on the way, so a run that fails starts from the beginning. The server's build job (`apps/api/src/jobs/buildCourse.ts`) runs the same steps and saves each one, so it can resume. If you change the order or the rules of the steps, change both: `apps/api/tests/parity.test.ts` checks that they make the same course.

## Tests

`npm test -w @learning-engine/course-generator` needs no database, internet or AI.
