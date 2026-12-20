import { Router } from "express"

import * as controller from "../controllers/auth.controller.js"
import { requireAdmin } from "../middleware/auth.js"
import { loginLimiter } from "../middleware/rateLimit.js"
import { validate } from "../middleware/validate.js"
import { loginBody } from "../validators/auth.js"

export const authRoutes = Router()

authRoutes.post("/login", loginLimiter, validate(loginBody), controller.login)
authRoutes.get("/me", ...requireAdmin, controller.me)
