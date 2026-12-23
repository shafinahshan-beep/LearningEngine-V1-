import { model, Schema, type InferSchemaType } from "mongoose"

export const COURSE_STATUSES = ["draft", "published", "unpublished"] as const
export const COURSE_LEVELS = ["beginner", "intermediate", "advanced", "all-levels"] as const
export const GENERATION_STATES = [
  "queued",
  "extracting",
  "transcribing",
  "planning",
  "grouping",
  "writing",
  "finalizing",
  "completed",
  "failed",
] as const
export const SOURCE_TYPES = ["video", "playlist"] as const

const courseSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    description: { type: String, default: "" },
    overview: { type: String, default: "" },
    targetAudience: { type: String, default: "" },
    level: { type: String, enum: COURSE_LEVELS, default: "all-levels" },
    language: { type: String, default: "English" },
    category: { type: String, default: "General", index: true },
    thumbnailUrl: { type: String, default: "" },
    prerequisites: { type: [String], default: [] },
    learningObjectives: { type: [String], default: [] },
    source: {
      type: { type: String, enum: SOURCE_TYPES, required: true },
      url: { type: String, required: true },
      youtubeId: { type: String, required: true },
    },
    /** YouTube ids, in playlist order. */
    videoIds: { type: [String], default: [] },
    totalSeconds: { type: Number, default: 0 },
    lessonCount: { type: Number, default: 0 },
    status: { type: String, enum: COURSE_STATUSES, default: "draft", index: true },
    generation: {
      jobId: { type: String, default: null },
      state: { type: String, enum: GENERATION_STATES, default: "queued" },
      progress: { type: Number, default: 0, min: 0, max: 100 },
      stage: { type: String, default: "" },
      error: { type: String, default: null },
      /** How many times a build was started (used to give every build a fresh queue job id). */
      attempts: { type: Number, default: 0 },
      /** The admin gave a title, so generation must not replace it. */
      titleProvided: { type: Boolean, default: false },
      /** The admin chose the level, so generation must not replace it. */
      levelProvided: { type: Boolean, default: false },
      startedAt: { type: Date, default: null },
      finishedAt: { type: Date, default: null },
      /** Things the admin should know about a finished build (videos without captions, lessons without notes...). */
      warnings: { type: [String], default: [] },
    },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

// One course per source (a playlist or a video), so the same link is never built twice.
courseSchema.index({ "source.type": 1, "source.youtubeId": 1 }, { unique: true })
courseSchema.index({ title: "text", description: "text" })

export type CourseDoc = InferSchemaType<typeof courseSchema>
export const Course = model("Course", courseSchema)
