import { model, Schema, type InferSchemaType } from "mongoose"

/** A learner. Kept apart from Admin on purpose: nothing about a student account can grant admin access. */
const studentSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    /** When the student proved they can read mail sent to `email`. */
    emailConfirmedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

/** A signed-in browser. Only a hash of its token is stored, so a leaked database can't be used to sign in. */
const studentSessionSchema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: "Student", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  /** MongoDB deletes the session some time after this moment; lookups check it as well. */
  expiresAt: { type: Date, required: true, expires: 0 },
})

/** A link sent by email. Works once, and like a session only a hash of its token is stored. */
const emailTokenSchema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: "Student", required: true, index: true },
  purpose: { type: String, enum: ["reset", "confirm"], required: true },
  /** Where the link was sent. Confirming makes this the account's address. */
  email: { type: String, required: true },
  tokenHash: { type: String, required: true, unique: true },
  createdAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
})

/** What one student has finished in one course. */
const progressSchema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: "Student", required: true },
  courseId: { type: Schema.Types.ObjectId, ref: "Course", required: true, index: true },
  done: { type: [Schema.Types.ObjectId], default: [] },
  /** The lesson opened last, to continue from. */
  last: { type: Schema.Types.ObjectId, default: null },
  at: { type: Date, required: true },
})
progressSchema.index({ studentId: 1, courseId: 1 }, { unique: true })

export type StudentDoc = InferSchemaType<typeof studentSchema>
export const Student = model("Student", studentSchema)
export const StudentSession = model("StudentSession", studentSessionSchema)
export const EmailToken = model("EmailToken", emailTokenSchema)
export const Progress = model("Progress", progressSchema, "progress")
