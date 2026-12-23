import type { Request, Response } from "express"

import * as auth from "../services/auth.service.js"
import type { LoginBody } from "../validators/auth.js"
import { ok } from "../utils/response.js"

export async function login(req: Request, res: Response) {
  const { email, password } = req.body as LoginBody
  ok(res, await auth.login(email, password))
}

export function me(req: Request, res: Response) {
  ok(res, { id: req.admin!.sub, email: req.admin!.email, role: req.admin!.role })
}
