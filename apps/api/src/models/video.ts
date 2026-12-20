import { model, Schema, type InferSchemaType } from "mongoose"

export const TRANSCRIPT_STATUSES = ["pending", "available", "unavailable", "manual"] as const

const chapterSchema = new Schema(
  { title: { type: String, required: true }, startSeconds: { type: Number, required: true, min: 0 } },
  { _id: false }
)

/** Cache of one YouTube video's data, shared by every course that uses it. */
const videoSchema = new Schema(
  {
    youtubeId: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    channelTitle: { type: String, default: "" },
    thumbnailUrl: { type: String, default: "" },
    durationSeconds: { type: Number, required: true, min: 0 },
    chapters: { type: [chapterSchema], default: [] },
    /** Spoken language from YouTube metadata, used to pick the right caption track. */
    audioLanguage: { type: String, default: null },
    transcript: {
      status: { type: String, enum: TRANSCRIPT_STATUSES, default: "pending" },
      language: { type: String, default: null },
      kind: { type: String, enum: ["manual", "auto", null], default: null },
      /** Which provider supplied it ("youtube", "supadata", "upload"). */
      provider: { type: String, default: null },
      /** Last provider failure, for retrying later. */
      error: { type: String, default: null },
      updatedAt: { type: Date, default: null },
      /** "[HH:MM:SS] text" lines, one per caption. Large, so excluded from queries by default. */
      lines: { type: String, default: "", select: false },
    },
    fetchedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
)

export type VideoDoc = InferSchemaType<typeof videoSchema>
export const Video = model("Video", videoSchema)
