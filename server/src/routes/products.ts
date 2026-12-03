import { Router } from 'express'
import { executeKw } from '../odooClient.js'
import { requireAuth } from '../requireAuth.js'
import { round1, formatUbicacion } from '../format.js'
import { isMeters } from '../uom.js'

const router = Router()

router.get('/search', requireAuth, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
  if (q.length < 2) {
    res.json([])
    return
  }

  try {
    const products = await executeKw<{ id: number; name: string; default_code: string | false }[]>(
      'product.product',
      'search_read',
      [['|', ['name', 'ilike', q], ['default_code', 'ilike', q]]],
      { fields: ['name', 'default_code'], limit: 30, order: 'name asc' },
    )
    res.json(products.map((p) => ({ id: p.id, nombre: p.name, interna: p.default_code || '' })))
  } catch (err) {
    console.error('Error buscando productos en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo buscar el producto en Odoo' })
  }
})

router.get('/:id/stock', requireAuth, async (req, res) => {
  const productId = Number(req.params.id)
  if (!Number.isFinite(productId)) {
    res.status(400).json({ error: 'Id de producto inválido' })
    return
  }

  try {
    const [product] = await executeKw<{ id: number; name: string; default_code: string | false; uom_id: [number, string] | false }[]>(
      'product.product',
      'read',
      [[productId]],
      { fields: ['name', 'default_code', 'uom_id'] },
    )
    if (!product) {
      res.status(404).json({ error: 'Producto no encontrado' })
      return
    }

    // solo ubicaciones internas, igual que Odoo para calcular "A mano"
    const quants = await executeKw<{ quantity: number; reserved_quantity: number; location_id: [number, string] | false }[]>(
      'stock.quant',
      'search_read',
      [[
        ['product_id', '=', productId],
        ['location_id.usage', '=', 'internal'],
      ]],
      { fields: ['quantity', 'reserved_quantity', 'location_id'] },
    )

    const qtyOnHand = round1(quants.reduce((sum, q) => sum + q.quantity, 0))
    const reserved = round1(quants.reduce((sum, q) => sum + q.reserved_quantity, 0))

    const porUbicacionMap = new Map<string, number>()
    for (const q of quants) {
      if (!q.location_id || q.quantity === 0) continue
      const nombre = formatUbicacion(q.location_id[1])
      porUbicacionMap.set(nombre, (porUbicacionMap.get(nombre) ?? 0) + q.quantity)
    }
    const porUbicacion = [...porUbicacionMap.entries()]
      .map(([ubicacion, qty]) => ({ ubicacion, qty: round1(qty) }))
      .sort((a, b) => b.qty - a.qty)

    res.json({
      productId: product.id,
      nombre: product.name,
      interna: product.default_code || '',
      unidad: product.uom_id && isMeters(product.uom_id[1]) ? 'm' : 'ud',
      // libre = a mano menos lo ya reservado por otros pickings, aunque no estén validados todavía
      qtyOnHand,
      reserved,
      free: round1(qtyOnHand - reserved),
      porUbicacion,
    })
  } catch (err) {
    console.error('Error consultando stock de producto en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo consultar el stock en Odoo' })
  }
})

function sniffMimeType(buffer: Buffer): string {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png'
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg'
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp'
  }
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'GIF8') {
    return 'image/gif'
  }
  return 'application/octet-stream'
}

router.get('/:id/image', async (req, res) => {
  const productId = Number(req.params.id)
  if (!Number.isFinite(productId)) {
    res.status(400).end()
    return
  }
  const field: 'image_128' | 'image_1024' = req.query.size === 'large' ? 'image_1024' : 'image_128'

  try {
    const [product] = await executeKw<Record<string, string | false>[]>(
      'product.product',
      'read',
      [[productId]],
      { fields: [field] },
    )
    const image = product?.[field]
    if (!image || typeof image !== 'string') {
      res.status(404).end()
      return
    }
    const buffer = Buffer.from(image, 'base64')
    res.set('Content-Type', sniffMimeType(buffer))
    res.set('Cache-Control', 'public, max-age=3600')
    res.send(buffer)
  } catch (err) {
    console.error('Error obteniendo imagen de producto en Odoo:', err)
    res.status(502).end()
  }
})

export default router
