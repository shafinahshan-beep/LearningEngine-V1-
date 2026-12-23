import { vi } from "vitest"
import { clock } from "@learning-engine/course-generator"

import { LlmError, type LlmModel } from "../src/providers/llm/index.js"
import type { TranscriptProvider } from "../src/providers/transcript/index.js"
import type { SourceMeta, VideoMeta } from "../src/providers/youtube/youtubeApi.js"

export const MIN = 60

export const fakeVideo = (youtubeId: string, minutes: number, chapters: VideoMeta["chapters"] = []): VideoMeta => ({
  youtubeId,
  title: `Video ${youtubeId}`,
  description: "",
  channelTitle: "Chan",
  thumbnailUrl: `https://i.ytimg.com/${youtubeId}.jpg`,
  durationSeconds: minutes * MIN,
  chapters,
  audioLanguage: "en",
})

export function fakeSource(videos: VideoMeta[], title = "Express from zero"): SourceMeta {
  return {
    type: videos.length > 1 ? "playlist" : "video",
    youtubeId: "PLfake00001",
    title,
    description: "A long tutorial",
    channelTitle: "Chan",
    thumbnailUrl: videos[0]!.thumbnailUrl,
    videos,
    totalSeconds: videos.reduce((s, v) => s + v.durationSeconds, 0),
    skipped: 0,
  }
}

/** Captions every 30 s for the listed videos; "no captions" for the rest. */
export function fakeCaptions(withCaptions: Record<string, number>): TranscriptProvider & { fetch: ReturnType<typeof vi.fn> } {
  return {
    name: "fake",
    fetch: vi.fn(async (videoId: string) => {
      const minutes = withCaptions[videoId]
      if (!minutes) return null
      return {
        language: "en",
        kind: "manual" as const,
        chunks: Array.from({ length: minutes * 2 }, (_, i) => ({ text: `${videoId} line ${i}`, offsetMs: i * 30_000 })),
      }
    }),
  }
}

const secs = (hms: string) => hms.split(":").reduce((t, n) => t * 60 + Number(n), 0)

type Hooks = { notes?: (planned: string) => void; modules?: () => void; quiz?: (lessonTitle: string) => void }

/** One fake model that answers every kind of prompt the pipeline sends. */
export function fakeLlm(hooks: Hooks = {}): LlmModel & { calls: Record<string, number> } {
  const calls: Record<string, number> = {}
  return {
    id: "fake:llm",
    calls,
    async chat(req) {
      calls[req.schemaName] = (calls[req.schemaName] ?? 0) + 1
      switch (req.schemaName) {
        case "lesson_plan": {
          const part = /from (\d\d:\d\d:\d\d) to (\d\d:\d\d:\d\d)/.exec(req.user)
          const whole = /whole video \((\d\d:\d\d:\d\d) long\)/.exec(req.user)
          const from = part ? secs(part[1]!) : 0
          const to = part ? secs(part[2]!) : secs(whole![1]!)
          const lessons = []
          for (let s = from; s < to; s += 10 * MIN) lessons.push({ title: `Topic ${clock(s)}`, summary: `About ${clock(s)}`, start: clock(s), firstWords: "" })
          return { text: JSON.stringify({ lessons }) }
        }
        case "course_modules": {
          hooks.modules?.()
          const n = Number(/(\d+) lessons:/.exec(req.user)![1])
          const modules = [{ startsAtLessonPosition: 1, title: "Getting started", description: "d", learningObjectives: ["Set up"] }]
          if (n >= 6) modules.push({ startsAtLessonPosition: Math.ceil(n / 2) + 1, title: "Going further", description: "d", learningObjectives: ["Build"] })
          return { text: JSON.stringify({ modules }) }
        }
        case "lesson_notes": {
          const planned = /Planned lesson title: (.*)/.exec(req.user)![1]!
          hooks.notes?.(planned)
          return {
            text: JSON.stringify({
              title: `Clean ${planned}`,
              overview: "What this covers.",
              sections: [{ heading: "Idea", bullets: ["one", "two"], code: "" }],
              keyTerms: [{ term: "route", definition: "a path" }],
              takeaways: ["remember this"],
            }),
          }
        }
        case "lesson_quiz": {
          hooks.quiz?.(/Lesson title: (.*)/.exec(req.user)![1]!)
          return {
            text: JSON.stringify({
              questions: [1, 2, 3].map((n) => ({ question: `Question ${n}?`, correct: `right ${n}`, wrong: ["wrong a", "wrong b", "wrong c"], explanation: "Because." })),
            }),
          }
        }
        case "course_details":
          return {
            text: JSON.stringify({
              title: "Express From Zero To Deployed",
              description: "Learn Express.",
              overview: "Overview.",
              targetAudience: "Beginners.",
              level: "beginner",
              prerequisites: ["JavaScript"],
              learningObjectives: ["Build an API"],
            }),
          }
        default:
          throw new LlmError(`unexpected schema ${req.schemaName}`, false)
      }
    },
  }
}
