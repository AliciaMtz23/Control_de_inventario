import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const storePath = path.join(__dirname, '..', 'data', 'extra-lot-lines.json')

// qué move.line creamos nosotros por picking+movimiento+lote, para reusarla en un reintento sin
// duplicar (y sin confundirla con una línea que Odoo ya tenía por la reserva original)
type StoreData = Record<string, number>

function readStore(): StoreData {
  try {
    return JSON.parse(fs.readFileSync(storePath, 'utf-8')) as StoreData
  } catch {
    return {}
  }
}

function writeStore(data: StoreData) {
  fs.writeFileSync(storePath, JSON.stringify(data, null, 2))
}

export function extraLotKey(pickingId: number, moveId: number, lotId: number): string {
  return `${pickingId}:${moveId}:${lotId}`
}

export function getCreatedLine(key: string): number | undefined {
  return readStore()[key]
}

export function setCreatedLine(key: string, lineId: number) {
  const data = readStore()
  data[key] = lineId
  writeStore(data)
}

export function deleteCreatedLine(key: string) {
  const data = readStore()
  if (!(key in data)) return
  delete data[key]
  writeStore(data)
}
