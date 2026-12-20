import { model, Schema, type InferSchemaType } from "mongoose"

export const ADMIN_ROLES = ["admin"] as const
export type AdminRole = (typeof ADMIN_ROLES)[number]

const adminSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ADMIN_ROLES, default: "admin", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

export type AdminDoc = InferSchemaType<typeof adminSchema>
export const Admin = model("Admin", adminSchema)
