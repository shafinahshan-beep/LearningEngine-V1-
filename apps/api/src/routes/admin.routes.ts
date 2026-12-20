import express, { Router } from "express"

import * as videoController from "../controllers/video.controller.js"
import { requireAdmin } from "../middleware/auth.js"
import { validate } from "../middleware/validate.js"
import { manualTranscriptBody, youtubeIdParams } from "../validators/video.js"

/** Everything under /admin requires a valid admin JWT. Course management routes arrive in Phase 5. */
export const adminRoutes = Router()

adminRoutes.use(...requireAdmin)

adminRoutes.post(
  "/videos/:youtubeId/transcript",
  // A long video's subtitle file can be several MB; the global JSON limit is 1 MB.
  express.json({ limit: "10mb" }),
  validate(youtubeIdParams, "params"),
  validate(manualTranscriptBody),
  videoController.uploadTranscript
)
