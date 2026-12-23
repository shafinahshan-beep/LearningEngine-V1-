import { model, Schema, type InferSchemaType } from "mongoose"

/** "skipped": no transcript for this lesson, so no notes are written (nothing would be invented). */
export const NOTES_STATUSES = ["pending", "written", "failed", "skipped"] as const
/** Whether the AI is working on this lesson's quiz. "queued" covers waiting and writing. */
export const QUIZ_JOBS = ["idle", "queued", "failed"] as const
export const SOURCE_QUALITIES = ["transcript", "metadata-only"] as const

const notesSchema = new Schema(
  {
    overview: { type: String, default: "" },
    sections: {
      type: [
        new Schema(
          {
            heading: { type: String, required: true },
            bullets: { type: [String], default: [] },
            code: { type: String, default: null },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    keyTerms: {
      type: [
        new Schema(
          { term: { type: String, required: true }, definition: { type: String, required: true } },
          { _id: false }
        ),
      ],
      default: [],
    },
    takeaways: { type: [String], default: [] },
  },
  { _id: false }
)

const quizQuestionSchema = new Schema(
  {
    question: { type: String, required: true },
    choices: { type: [String], required: true },
    /** Index of the right choice. */
    answer: { type: Number, required: true, min: 0 },
    explanation: { type: String, default: "" },
  },
  { _id: false }
)

/** One short lesson: a slice [startSeconds, endSeconds) of one YouTube video. */
const lessonSchema = new Schema(
  {
    courseId: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    moduleId: { type: Schema.Types.ObjectId, ref: "CourseModule", default: null },
    /** Order across the whole course, 1..N. */
    position: { type: Number, required: true, min: 1 },
    videoId: { type: String, required: true },
    startSeconds: { type: Number, required: true, min: 0 },
    endSeconds: { type: Number, required: true, min: 0 },
    title: { type: String, required: true },
    summary: { type: String, default: "" },
    notes: { type: notesSchema, default: null },
    notesStatus: { type: String, enum: NOTES_STATUSES, default: "pending" },
    quiz: { type: [quizQuestionSchema], default: [] },
    /** Learners only see a quiz an admin has approved. A quiz the AI just wrote never is. */
    quizApproved: { type: Boolean, default: false },
    quizJob: { type: String, enum: QUIZ_JOBS, default: "idle" },
    sourceQuality: { type: String, enum: SOURCE_QUALITIES, default: "transcript" },
  },
  { timestamps: true }
)

lessonSchema.index({ courseId: 1, position: 1 }, { unique: true })
lessonSchema.index({ moduleId: 1 })

lessonSchema.pre("validate", function () {
  if (this.endSeconds <= this.startSeconds) {
    this.invalidate("endSeconds", "endSeconds must be greater than startSeconds")
  }
})

export type LessonDoc = InferSchemaType<typeof lessonSchema>
export const Lesson = model("Lesson", lessonSchema)
