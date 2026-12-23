import { model, Schema, type InferSchemaType } from "mongoose"

/**
 * Proof that a learner finished a course. The name and course details are copied when it is issued,
 * so later edits, a rebuild or a deleted course don't change it.
 */
const certificateSchema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: "Student", required: true },
  courseId: { type: Schema.Types.ObjectId, ref: "Course", required: true },
  /** In the public link. Random, because the page it opens shows a name. */
  code: { type: String, required: true, unique: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  courseTitle: { type: String, required: true },
  /** Length of every lesson, in course order. */
  lessonSeconds: { type: [Number], required: true },
  issuedAt: { type: Date, required: true },
})
certificateSchema.index({ studentId: 1, courseId: 1 }, { unique: true })

export type CertificateDoc = InferSchemaType<typeof certificateSchema>
export const Certificate = model("Certificate", certificateSchema)
