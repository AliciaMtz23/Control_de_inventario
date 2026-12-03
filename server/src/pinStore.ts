import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pinsPath = path.join(__dirname, '..', 'data', 'pins.json')

// nunca en texto plano, solo "sal:hash" (scrypt)
type PinData = { almacen: string; master: string }

function readPins(): PinData {
  const raw = fs.readFileSync(pinsPath, 'utf-8')
  return JSON.parse(raw) as PinData
}

function writePins(data: PinData) {
  fs.writeFileSync(pinsPath, JSON.stringify(data, null, 2))
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16)
  const hash = crypto.scryptSync(pin, salt, 64)
  return `${salt.toString('hex')}:${hash.toString('hex')}`
}

function verifyHash(pin: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':')
  if (!saltHex || !hashHex) return false
  const salt = Buffer.from(saltHex, 'hex')
  const expected = Buffer.from(hashHex, 'hex')
  const actual = crypto.scryptSync(pin, salt, expected.length)
  // timingSafeEqual truena si los buffers no miden igual
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}

export function verifyPin(pin: string): boolean {
  return verifyHash(pin, readPins().almacen)
}

export function verifyMasterPin(pin: string): boolean {
  return verifyHash(pin, readPins().master)
}

export function setPin(newPin: string) {
  const data = readPins()
  data.almacen = hashPin(newPin)
  writePins(data)
}

// Bloqueo simple en memoria contra fuerza bruta: 5 intentos fallidos -> 30s de espera.
const MAX_ATTEMPTS = 5
const LOCKOUT_MS = 30_000
const failedAttempts = new Map<string, { count: number; lockedUntil: number }>()

export function getLockout(key: string): number {
  const entry = failedAttempts.get(key)
  if (!entry) return 0
  const remaining = entry.lockedUntil - Date.now()
  return remaining > 0 ? remaining : 0
}

export function registerFailure(key: string) {
  const entry = failedAttempts.get(key) ?? { count: 0, lockedUntil: 0 }
  entry.count += 1
  if (entry.count >= MAX_ATTEMPTS) {
    entry.lockedUntil = Date.now() + LOCKOUT_MS
    entry.count = 0
  }
  failedAttempts.set(key, entry)
}

export function clearFailures(key: string) {
  failedAttempts.delete(key)
}
