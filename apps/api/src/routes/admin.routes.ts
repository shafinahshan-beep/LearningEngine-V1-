import { Router } from "express"

import { requireAdmin } from "../middleware/auth.js"

/** Everything under /admin requires a valid admin JWT. Course management routes arrive in Phase 5. */
export const adminRoutes = Router()

adminRoutes.use(...requireAdmin)
