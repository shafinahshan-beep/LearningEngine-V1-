import { Router } from "express"

import { health } from "../controllers/health.controller.js"
import { adminRoutes } from "./admin.routes.js"
import { authRoutes } from "./auth.routes.js"
import { publicRoutes } from "./public.routes.js"
import { studentRoutes } from "./student.routes.js"

export const apiRouter = Router()

apiRouter.get("/health", health)
apiRouter.use("/auth", authRoutes)
apiRouter.use("/admin", adminRoutes)
apiRouter.use("/student", studentRoutes)
apiRouter.use("/", publicRoutes)
