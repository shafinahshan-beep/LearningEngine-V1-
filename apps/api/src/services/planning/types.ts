import type { Chapter } from "@learning-engine/course-generator"

export type Window = { from: number; to: number }

export type PlanVideo = {
  youtubeId: string
  title: string
  durationSeconds: number
  chapters: Chapter[]
}

/** What the model proposes: only where each lesson starts. Ends are derived in code. */
export type ProposedLesson = { title: string; summary: string; startSeconds: number }

export type PlannedLesson = {
  videoId: string
  startSeconds: number
  endSeconds: number
  title: string
  summary: string
  sourceQuality: "transcript" | "metadata-only"
}
