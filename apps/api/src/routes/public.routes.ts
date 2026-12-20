import { Router } from "express"

import { publicLimiter } from "../middleware/rateLimit.js"

/** Public, read-only routes for published courses. Filled in Phase 5. */
export const publicRoutes = Router()

publicRoutes.use(publicLimiter)
