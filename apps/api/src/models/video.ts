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
    transcript: {
      status: { type: String, enum: TRANSCRIPT_STATUSES, default: "pending" },
      language: { type: String, default: null },
      /** "[HH:MM:SS] text" lines, one per caption. Large, so excluded from queries by default. */
      lines: { type: String, default: "", select: false },
    },
    fetchedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
)

export type VideoDoc = InferSchemaType<typeof videoSchema>
export const Video = model("Video", videoSchema)
