// Genera server/data/pins.json con los PIN hasheados (scrypt + sal aleatoria).
// Uso: node server/scripts/gen-pins.mjs <pinAlmacen> <pinMaestro>
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const [pin, master] = process.argv.slice(2)
if (!/^\d{4}$/.test(pin ?? '') || !/^\d{4}$/.test(master ?? '')) {
  console.error('Uso: node server/scripts/gen-pins.mjs <pinAlmacen 4 dígitos> <pinMaestro 4 dígitos>')
  process.exit(1)
}

const hashPin = (p) => {
  const salt = crypto.randomBytes(16)
  return `${salt.toString('hex')}:${crypto.scryptSync(p, salt, 64).toString('hex')}`
}

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data')
fs.mkdirSync(dir, { recursive: true })
const out = path.join(dir, 'pins.json')
fs.writeFileSync(out, JSON.stringify({ almacen: hashPin(pin), master: hashPin(master) }, null, 2))
console.log(`Escrito ${out}`)
