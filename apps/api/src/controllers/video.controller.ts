import type { Request, Response } from "express"
import type { z } from "zod"

import * as videos from "../services/video.service.js"
import { ok } from "../utils/response.js"
import type { manualTranscriptBody, youtubeIdParams } from "../validators/video.js"

export async function uploadTranscript(req: Request, res: Response) {
  const { youtubeId } = res.locals.validated.params as z.infer<typeof youtubeIdParams>
  const { content, language } = req.body as z.infer<typeof manualTranscriptBody>
  ok(res, await videos.setManualTranscript(youtubeId, content, language))
}
