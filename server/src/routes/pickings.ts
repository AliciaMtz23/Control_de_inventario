import { Router } from 'express'
import { executeKw } from '../odooClient.js'
import { PICKING_MODES, isPickingMode } from '../pickingModes.js'
import { isMeters } from '../uom.js'
import { round1, formatUbicacion } from '../format.js'
import { deleteCreatedLine, extraLotKey, getCreatedLine, setCreatedLine } from '../extraLotStore.js'

const router = Router()

type OdooPickingSummary = { id: number; name: string; origin: string | false; state: string }
type OdooPicking = { id: number; move_ids: number[] }
type OdooMove = {
  id: number
  product_id: [number, string] | false
  product_uom_qty: number
  quantity: number
  product_uom: [number, string] | false
  location_id: [number, string] | false
  location_dest_id: [number, string] | false
  move_line_ids: number[]
}
type OdooMoveLine = { id: number; move_id: [number, string] | false; lot_id: [number, string] | false; quantity: number }
type OdooProduct = { id: number; name: string; default_code: string | false }
type OdooQuant = { id: number; lot_id: [number, string] | false; quantity: number }
type OdooLocationQuant = { product_id: [number, string] | false; location_id: [number, string] | false; quantity: number; reserved_quantity: number }

// picking de ~27 líneas mandando todo junto tiró un 429 de Odoo, de ahí las tandas
const ODOO_CONCURRENCY_LIMIT = 5

async function runLimited<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let nextIndex = 0
  async function worker() {
    while (nextIndex < items.length) {
      const current = nextIndex++
      results[current] = await fn(items[current])
    }
  }
  await Promise.all(Array.from({ length: Math.min(ODOO_CONCURRENCY_LIMIT, items.length) }, worker))
  return results
}

const ALLOWED_PICKING_TYPE_IDS = new Set(Object.values(PICKING_MODES).map((m) => m.pickingTypeId))

// bloquea cancelar/validar/firmar un picking que no sea de esta app (recepciones, fabricación, etc)
router.param('id', async (req, res, next, idParam) => {
  const pickingId = Number(idParam)
  if (!Number.isFinite(pickingId)) {
    res.status(400).json({ error: 'Id de picking inválido' })
    return
  }
  try {
    const [picking] = await executeKw<{ id: number; picking_type_id: [number, string] | false }[]>(
      'stock.picking',
      'read',
      [[pickingId]],
      { fields: ['picking_type_id'] },
    )
    if (!picking) {
      res.status(404).json({ error: 'Picking no encontrado' })
      return
    }
    if (!picking.picking_type_id || !ALLOWED_PICKING_TYPE_IDS.has(picking.picking_type_id[0])) {
      res.status(403).json({ error: 'Este picking no es de un tipo que esta app maneja (Componentes o Salida de Producto Terminado).' })
      return
    }
    next()
  } catch (err) {
    console.error('Error verificando el tipo de picking en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo verificar el picking en Odoo' })
  }
})

router.get('/', async (req, res) => {
  const mode = req.query.mode
  if (!isPickingMode(mode)) {
    res.status(400).json({ error: 'Modo inválido. Usa: componentes, salida_pt' })
    return
  }
  const config = PICKING_MODES[mode]

  try {
    const domain = [
      ['picking_type_id', '=', config.pickingTypeId],
      ['state', 'in', config.pendingStates],
    ]
    const pickings = await executeKw<OdooPickingSummary[]>(
      'stock.picking',
      'search_read',
      [domain],
      { fields: ['name', 'origin', 'state'], order: 'id desc', limit: 200 },
    )
    res.json(
      pickings.map((p) => ({ id: p.id, name: p.name, origin: p.origin || '', state: p.state })),
    )
  } catch (err) {
    console.error('Error consultando pickings pendientes en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo obtener los pickings de Odoo' })
  }
})

router.get('/:id/lines', async (req, res) => {
  const pickingId = Number(req.params.id)
  if (!Number.isFinite(pickingId)) {
    res.status(400).json({ error: 'Id de picking inválido' })
    return
  }

  try {
    const [picking] = await executeKw<OdooPicking[]>('stock.picking', 'read', [[pickingId]], {
      fields: ['move_ids'],
    })
    if (!picking) {
      res.status(404).json({ error: 'Picking no encontrado' })
      return
    }
    if (picking.move_ids.length === 0) {
      res.json([])
      return
    }

    const moves = await executeKw<OdooMove[]>('stock.move', 'read', [picking.move_ids], {
      fields: ['product_id', 'product_uom_qty', 'quantity', 'product_uom', 'location_id', 'location_dest_id', 'move_line_ids'],
    })

    const productIds = [...new Set(moves.map((m) => (m.product_id ? m.product_id[0] : null)).filter((id): id is number => id !== null))]
    const allMoveLineIds = moves.flatMap((m) => m.move_line_ids)
    const sourceLocationIds = [...new Set(moves.map((m) => (m.location_id ? m.location_id[0] : null)).filter((id): id is number => id !== null))]

    const [products, moveLines, locationQuants] = await Promise.all([
      productIds.length > 0
        ? executeKw<OdooProduct[]>('product.product', 'read', [productIds], { fields: ['name', 'default_code'] })
        : Promise.resolve([] as OdooProduct[]),
      allMoveLineIds.length > 0
        ? executeKw<OdooMoveLine[]>('stock.move.line', 'read', [allMoveLineIds], { fields: ['move_id', 'lot_id', 'quantity'] })
        : Promise.resolve([] as OdooMoveLine[]),
      // sin filtrar quantity>0: el reservado también cuenta como ubicación válida; se excluye la
      // raíz porque child_of la incluye a sí misma
      productIds.length > 0 && sourceLocationIds.length > 0
        ? executeKw<OdooLocationQuant[]>(
            'stock.quant',
            'search_read',
            [[
              ['product_id', 'in', productIds],
              ['location_id', 'child_of', sourceLocationIds],
              ['location_id', 'not in', sourceLocationIds],
              '|', ['quantity', '!=', 0], ['reserved_quantity', '!=', 0],
            ]],
            { fields: ['product_id', 'location_id', 'quantity', 'reserved_quantity'] },
          )
        : Promise.resolve([] as OdooLocationQuant[]),
    ])
    const productById = new Map(products.map((p) => [p.id, p]))
    const linesByMoveId = new Map<number, OdooMoveLine[]>()
    for (const line of moveLines) {
      if (!line.move_id) continue
      const moveId = line.move_id[0]
      const existing = linesByMoveId.get(moveId) ?? []
      existing.push(line)
      linesByMoveId.set(moveId, existing)
    }

    // si hay varias ubicaciones por producto, se queda con la de más actividad
    const bestLocationByProductId = new Map<number, { name: string; activity: number }>()
    for (const q of locationQuants) {
      if (!q.product_id || !q.location_id) continue
      const productId = q.product_id[0]
      const activity = q.quantity + q.reserved_quantity
      const current = bestLocationByProductId.get(productId)
      if (!current || activity > current.activity) {
        bestLocationByProductId.set(productId, { name: q.location_id[1], activity })
      }
    }

    const lines = moves.map((m) => {
      const productId = m.product_id ? m.product_id[0] : 0
      const product = productById.get(productId)
      const bestLocation = bestLocationByProductId.get(productId)
      return {
        moveId: m.id,
        productId,
        nombre: product?.name ?? (m.product_id ? m.product_id[1] : 'Producto desconocido'),
        interna: product?.default_code || '',
        unidad: m.product_uom && isMeters(m.product_uom[1]) ? 'm' : 'ud',
        demandedQty: m.product_uom_qty,
        qty: m.quantity,
        ubicacion: bestLocation ? formatUbicacion(bestLocation.name) : null,
        lots: (linesByMoveId.get(m.id) ?? [])
          .filter((l) => l.lot_id && l.quantity > 0)
          .map((l) => ({ lotId: (l.lot_id as [number, string])[0], lotName: (l.lot_id as [number, string])[1], qty: l.quantity })),
      }
    })

    res.json(lines)
  } catch (err) {
    console.error('Error consultando líneas del picking en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo obtener el detalle del picking' })
  }
})

router.get('/:id/lines/:moveId/available-lots', async (req, res) => {
  const moveId = Number(req.params.moveId)
  if (!Number.isFinite(moveId)) {
    res.status(400).json({ error: 'Id de movimiento inválido' })
    return
  }

  try {
    const [move] = await executeKw<OdooMove[]>('stock.move', 'read', [[moveId]], {
      fields: ['product_id', 'location_id'],
    })
    if (!move || !move.product_id || !move.location_id) {
      res.json([])
      return
    }
    const productId = move.product_id[0]
    const locationId = move.location_id[0]

    // se listan todos los lotes del producto, no solo los con stock libre aquí (igual que el
    // selector manual de Odoo) — la cantidad libre es solo referencia
    const [lots, quants] = await Promise.all([
      executeKw<{ id: number; name: string }[]>('stock.lot', 'search_read', [[['product_id', '=', productId]]], {
        fields: ['name'],
      }),
      executeKw<(OdooQuant & { reserved_quantity: number })[]>(
        'stock.quant',
        'search_read',
        [[
          ['product_id', '=', productId],
          ['location_id', '=', locationId],
        ]],
        { fields: ['lot_id', 'quantity', 'reserved_quantity'] },
      ),
    ])

    const freeByLotId = new Map<number, number>()
    const onHandByLotId = new Map<number, number>()
    for (const q of quants) {
      if (!q.lot_id) continue
      const lotId = q.lot_id[0]
      const free = q.quantity - q.reserved_quantity
      freeByLotId.set(lotId, (freeByLotId.get(lotId) ?? 0) + free)
      onHandByLotId.set(lotId, (onHandByLotId.get(lotId) ?? 0) + q.quantity)
    }

    const result = lots
      .map((lot) => ({
        lotId: lot.id,
        lotName: lot.name,
        quantity: round1(freeByLotId.get(lot.id) ?? 0),
        onHand: round1(onHandByLotId.get(lot.id) ?? 0), // sin restar reservas; en 0 = lote vacío de verdad
      }))
      .sort((a, b) => b.quantity - a.quantity || b.onHand - a.onHand)

    res.json(result)
  } catch (err) {
    console.error('Error consultando lotes disponibles en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudieron obtener los lotes disponibles' })
  }
})

type ValidateLine = { moveId: number; qty: number; extraLot?: { lotId: number; qty: number } }

function isValidBody(body: unknown): body is { employeeNombre: unknown; lines: unknown } {
  return typeof body === 'object' && body !== null
}

const LOT_ERROR_PATTERN = /número de serie o lote/i
// Odoo reporta el de stock un producto a la vez (a diferencia del de lote), por eso el reintento en bucle
const NEGATIVE_STOCK_PATTERN = /would become negative|negative stock is not allowed|quedar[ií]a en negativo/i
const PRODUCT_CODE_PATTERN = /\[([^\]]+)\]/g
const MAX_BLOCK_ROUNDS = 20 // tope de seguridad contra un bucle infinito

type ValidateOutcome = { status: 'done' } | { status: 'backorder'; wizardId: number }

// contexto del wizard de contrapedido, de cuando se crea a cuando el operador decide
const backorderContexts = new Map<number, Record<string, unknown>>()

async function attemptValidate(pickingId: number): Promise<ValidateOutcome> {
  const validateResult = await executeKw<true | { res_model?: string; context?: Record<string, unknown> }>(
    'stock.picking',
    'button_validate',
    [[pickingId]],
  )
  if (validateResult !== true && validateResult?.res_model === 'stock.backorder.confirmation') {
    const wizardContext = validateResult.context ?? {}
    const wizardId = await executeKw<number>('stock.backorder.confirmation', 'create', [{}], {
      context: wizardContext,
    })
    backorderContexts.set(wizardId, wizardContext)
    return { status: 'backorder', wizardId }
  }
  return { status: 'done' }
}

router.post('/:id/validate', async (req, res) => {
  const pickingId = Number(req.params.id)
  if (!Number.isFinite(pickingId)) {
    res.status(400).json({ error: 'Id de picking inválido' })
    return
  }
  if (!isValidBody(req.body)) {
    res.status(400).json({ error: 'Cuerpo de solicitud inválido' })
    return
  }
  const { employeeNombre, lines } = req.body
  if (typeof employeeNombre !== 'string' || !employeeNombre.trim()) {
    res.status(400).json({ error: 'Falta el nombre del empleado' })
    return
  }
  if (!Array.isArray(lines) || lines.length === 0) {
    res.status(400).json({ error: 'La lista de componentes está vacía' })
    return
  }
  const parsedLines = lines as ValidateLine[]
  if (
    parsedLines.some(
      (line) =>
        !Number.isFinite(line.moveId) ||
        !Number.isFinite(line.qty) ||
        line.qty < 0 ||
        (line.extraLot && (!Number.isFinite(line.extraLot.lotId) || !Number.isFinite(line.extraLot.qty) || line.extraLot.qty <= 0)),
    )
  ) {
    res.status(400).json({ error: 'Una o más líneas tienen datos inválidos' })
    return
  }

  try {
    await runLimited(parsedLines, (line) => executeKw('stock.move', 'write', [[line.moveId], { quantity: line.qty }]))

    const linesWithExtraLot = parsedLines.filter((l) => l.extraLot)
    if (linesWithExtraLot.length > 0) {
      const movesForLots = await executeKw<
        { id: number; product_id: [number, string] | false; location_id: [number, string] | false; location_dest_id: [number, string] | false }[]
      >('stock.move', 'read', [linesWithExtraLot.map((l) => l.moveId)], {
        fields: ['product_id', 'location_id', 'location_dest_id'],
      })
      const moveById = new Map(movesForLots.map((m) => [m.id, m]))

      // reusa la línea si ya la creamos nosotros en un intento anterior (ver extraLotStore) para
      // no duplicar en un reintento
      await runLimited(linesWithExtraLot, async (line) => {
        const move = moveById.get(line.moveId)
        if (!move || !move.product_id || !move.location_id || !move.location_dest_id) return
        const key = extraLotKey(pickingId, line.moveId, line.extraLot!.lotId)
        const existingId = getCreatedLine(key)
        if (existingId) {
          await executeKw('stock.move.line', 'write', [[existingId], { quantity: line.extraLot!.qty }])
          return
        }
        const newId = await executeKw<number>('stock.move.line', 'create', [
          {
            move_id: line.moveId,
            product_id: move.product_id[0],
            lot_id: line.extraLot!.lotId,
            quantity: line.extraLot!.qty,
            location_id: move.location_id[0],
            location_dest_id: move.location_dest_id[0],
          },
        ])
        setCreatedLine(key, newId)
      })
    }

    const skipped: string[] = []
    const blockedMoveIds = new Set<number>()
    let outcome: ValidateOutcome | null = null

    for (let round = 0; round < MAX_BLOCK_ROUNDS; round++) {
      try {
        outcome = await attemptValidate(pickingId)
        break
      } catch (err) {
        const message = err instanceof Error ? err.message : ''
        if (!LOT_ERROR_PATTERN.test(message) && !NEGATIVE_STOCK_PATTERN.test(message)) throw err

        // el código del producto que truena viene en el mensaje de error; lo ponemos en 0 y reintentamos
        const codes = [...message.matchAll(PRODUCT_CODE_PATTERN)].map((m) => m[1])
        if (codes.length === 0) throw err

        const blockedProducts = await executeKw<{ id: number; name: string }[]>(
          'product.product',
          'search_read',
          [[['default_code', 'in', codes]]],
          { fields: ['name'] },
        )
        if (blockedProducts.length === 0) throw err
        const blockedProductIds = new Set(blockedProducts.map((p) => p.id))

        const movesInfo = await executeKw<{ id: number; product_id: [number, string] | false }[]>(
          'stock.move',
          'read',
          [parsedLines.map((l) => l.moveId)],
          { fields: ['product_id'] },
        )
        const newlyBlockedMoveIds = movesInfo
          .filter((m) => m.product_id && blockedProductIds.has(m.product_id[0]) && !blockedMoveIds.has(m.id))
          .map((m) => m.id)

        if (newlyBlockedMoveIds.length === 0) throw err // ya estaba en 0, no hay nada más que hacer

        await runLimited(newlyBlockedMoveIds, (moveId) => executeKw('stock.move', 'write', [[moveId], { quantity: 0 }]))
        for (const moveId of newlyBlockedMoveIds) blockedMoveIds.add(moveId)
        for (const p of blockedProducts) if (!skipped.includes(p.name)) skipped.push(p.name)

        if (blockedMoveIds.size === parsedLines.length) break // nada que mover, Odoo no valida en cero
      }
    }

    if (!outcome) {
      res.status(502).json({
        error: `Ninguno de estos componentes tiene lote o stock disponible en Odoo, repórtalo ahí: ${skipped.join(', ')}`,
      })
      return
    }

    // ya avanzó, no hace falta seguir recordando estas líneas para reintentos
    for (const line of linesWithExtraLot) deleteCreatedLine(extraLotKey(pickingId, line.moveId, line.extraLot!.lotId))

    if (outcome.status === 'backorder') {
      res.json({ ok: false, needsBackorderDecision: true, wizardId: outcome.wizardId, skipped })
      return
    }

    res.json({ ok: true, skipped })
  } catch (err) {
    console.error('Error validando picking en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo confirmar el surtido en Odoo' })
  }
})

router.post('/:id/validate/backorder', async (req, res) => {
  const body = req.body as { wizardId?: unknown; createBackorder?: unknown }
  const wizardId = Number(body.wizardId)
  if (!Number.isFinite(wizardId) || typeof body.createBackorder !== 'boolean') {
    res.status(400).json({ error: 'Datos inválidos' })
    return
  }
  const context = backorderContexts.get(wizardId)
  if (!context) {
    res.status(400).json({ error: 'Esta confirmación ya expiró. Vuelve a intentar el surtido.' })
    return
  }

  try {
    // process = crear contrapedido, process_cancel_backorder = cerrar sin él (mismos botones que Odoo)
    const method = body.createBackorder ? 'process' : 'process_cancel_backorder'
    await executeKw('stock.backorder.confirmation', method, [[wizardId]], { context })
    backorderContexts.delete(wizardId)
    res.json({ ok: true })
  } catch (err) {
    console.error('Error resolviendo contrapedido en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo confirmar el picking en Odoo' })
  }
})

router.post('/:id/cancel', async (req, res) => {
  const pickingId = Number(req.params.id)
  if (!Number.isFinite(pickingId)) {
    res.status(400).json({ error: 'Id de picking inválido' })
    return
  }

  try {
    await executeKw('stock.picking', 'action_cancel', [[pickingId]])
    res.json({ ok: true })
  } catch (err) {
    console.error('Error cancelando picking en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo cancelar el picking en Odoo' })
  }
})

router.post('/:id/check-availability', async (req, res) => {
  const pickingId = Number(req.params.id)
  if (!Number.isFinite(pickingId)) {
    res.status(400).json({ error: 'Id de picking inválido' })
    return
  }

  try {
    await executeKw('stock.picking', 'action_assign', [[pickingId]])
    res.json({ ok: true })
  } catch (err) {
    console.error('Error verificando disponibilidad en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo verificar disponibilidad en Odoo' })
  }
})

router.post('/:id/signature', async (req, res) => {
  const pickingId = Number(req.params.id)
  if (!Number.isFinite(pickingId)) {
    res.status(400).json({ error: 'Id de picking inválido' })
    return
  }
  const { receiverName, signaturePng } = req.body ?? {}
  if (typeof receiverName !== 'string' || !receiverName.trim()) {
    res.status(400).json({ error: 'Falta el nombre de quien recibe' })
    return
  }
  if (typeof signaturePng !== 'string' || !signaturePng) {
    res.status(400).json({ error: 'Falta la firma' })
    return
  }
  // el navegador manda un data URL completo, Odoo solo quiere el base64
  const base64 = signaturePng.includes(',') ? signaturePng.split(',')[1] : signaturePng

  try {
    await executeKw('stock.picking', 'write', [[pickingId], { signature: base64 }])
  } catch (err) {
    console.error('Error guardando firma en Odoo:', err)
    res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo guardar la firma en Odoo' })
    return
  }

  // no crítico, la firma ya se guardó — si esto falla solo queda en el log
  try {
    const [current] = await executeKw<{ note: string | false }[]>('stock.picking', 'read', [[pickingId]], { fields: ['note'] })
    const stamp = `Recibido y firmado por: ${receiverName.trim()} — ${new Date().toLocaleString('es-MX')}`
    const newNote = current?.note ? `${current.note}\n${stamp}` : stamp
    await executeKw('stock.picking', 'write', [[pickingId], { note: newNote }])
  } catch (err) {
    console.error('No se pudo anotar quién firmó (la firma sí se guardó):', err)
  }

  res.json({ ok: true })
})

export default router
