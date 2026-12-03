import type { NextFunction, Request, Response } from 'express'
import { getSession } from './sessionStore.js'

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null
  const session = token ? getSession(token) : null
  if (!session) {
    res.status(401).json({ error: 'Sesión inválida o expirada. Vuelve a entrar con tu PIN.' })
    return
  }
  next()
}
