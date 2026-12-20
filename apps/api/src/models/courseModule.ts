import { model, Schema, type InferSchemaType } from "mongoose"

/** A section of a course: a contiguous run of lessons. Named CourseModule to avoid clashing with JS modules. */
const courseModuleSchema = new Schema(
  {
    courseId: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    position: { type: Number, required: true, min: 1 },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    learningObjectives: { type: [String], default: [] },
  },
  { timestamps: true }
)

courseModuleSchema.index({ courseId: 1, position: 1 }, { unique: true })

export type CourseModuleDoc = InferSchemaType<typeof courseModuleSchema>
export const CourseModule = model("CourseModule", courseModuleSchema)
