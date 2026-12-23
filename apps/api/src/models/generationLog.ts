import { model, Schema, type InferSchemaType } from "mongoose"

export const LOG_STATES = ["running", "done", "failed"] as const

/** One row per pipeline step, shown live on the dashboard's build screen. */
const generationLogSchema = new Schema({
  courseId: { type: Schema.Types.ObjectId, ref: "Course", required: true },
  /** Stable key, e.g. "captions:abc123" or "lesson:12", so a retried step updates its row. */
  step: { type: String, required: true },
  label: { type: String, required: true },
  state: { type: String, enum: LOG_STATES, default: "running" },
  detail: { type: String, default: "" },
  startedAt: { type: Date, default: Date.now },
  finishedAt: { type: Date, default: null },
  /** A finished step's small result, so a resumed build can reuse it instead of redoing the work. */
  result: { type: Schema.Types.Mixed, default: null },
})

generationLogSchema.index({ courseId: 1, step: 1 }, { unique: true })
generationLogSchema.index({ courseId: 1, startedAt: 1 })

export type GenerationLogDoc = InferSchemaType<typeof generationLogSchema>
export const GenerationLog = model("GenerationLog", generationLogSchema)
