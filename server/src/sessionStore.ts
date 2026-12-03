import crypto from 'node:crypto'

export type Session = { employeeId: number; nombre: string; expiresAt: number }

// un turno completo de sobra; no vale la pena persistirlas a disco
const SESSION_TTL_MS = 12 * 60 * 60 * 1000

const sessions = new Map<string, Session>()

export function createSession(employeeId: number, nombre: string): string {
  const token = crypto.randomBytes(24).toString('hex')
  sessions.set(token, { employeeId, nombre, expiresAt: Date.now() + SESSION_TTL_MS })
  return token
}

export function getSession(token: string): Session | null {
  const session = sessions.get(token)
  if (!session) return null
  if (session.expiresAt < Date.now()) {
    sessions.delete(token)
    return null
  }
  return session
}

export function destroySession(token: string) {
  sessions.delete(token)
}
