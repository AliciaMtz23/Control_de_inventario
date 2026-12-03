export type Employee = {
  id: number
  nombre: string
  color: string
}

export type Unidad = 'ud' | 'm'

export type PickingMode = 'componentes' | 'salida_pt'

export const PICKING_MODE_INFO: Record<PickingMode, { label: string; verbo: string; descripcion: string }> = {
  componentes: {
    label: 'Retiro de Componentes',
    verbo: 'Confirmar surtido',
    descripcion: 'Surte los componentes que pide un picking (AG/PICKCOM/…)',
  },
  salida_pt: {
    label: 'Salida de Producto Terminado',
    verbo: 'Confirmar salida',
    descripcion: 'Saca el producto terminado que pide un picking (AG/PICK/…)',
  },
}

/** Paleta por modo (clases estáticas para que Tailwind las detecte) — da identidad visual a cada flujo. */
export const PICKING_MODE_ACCENT: Record<
  PickingMode,
  {
    gradient: string
    shadow: string
    iconBg: string
    iconText: string
    ring: string
    solidBg: string
    activeBorder: string
    activeBg: string
    focusBorder: string
  }
> = {
  componentes: {
    gradient: 'from-indigo-500 to-indigo-600',
    shadow: 'shadow-indigo-600/30',
    iconBg: 'bg-indigo-50 dark:bg-indigo-950',
    iconText: 'text-indigo-600 dark:text-indigo-300',
    ring: 'focus:ring-indigo-100 dark:focus:ring-indigo-950',
    solidBg: 'bg-indigo-600',
    activeBorder: 'active:border-indigo-600',
    activeBg: 'active:bg-indigo-50 dark:active:bg-indigo-950/40',
    focusBorder: 'focus:border-indigo-600',
  },
  salida_pt: {
    gradient: 'from-amber-500 to-amber-600',
    shadow: 'shadow-amber-600/30',
    iconBg: 'bg-amber-50 dark:bg-amber-950',
    iconText: 'text-amber-600 dark:text-amber-300',
    ring: 'focus:ring-amber-100 dark:focus:ring-amber-950',
    solidBg: 'bg-amber-600',
    activeBorder: 'active:border-amber-600',
    activeBg: 'active:bg-amber-50 dark:active:bg-amber-950/40',
    focusBorder: 'focus:border-amber-600',
  },
}

export type PickingSummary = {
  id: number
  name: string
  origin: string
  state: string
}

export type LineLot = {
  lotId: number
  lotName: string
  qty: number
}

export type PickingLine = {
  moveId: number
  productId: number
  nombre: string
  interna: string
  unidad: Unidad
  demandedQty: number
  /** Cantidad que Odoo ya reservó para esta línea — techo real editable sin necesitar elegir lote. */
  reservedQty: number
  qty: number
  /** Ubicación física donde está el producto en el almacén (solo aplica a componentes, no a producto terminado). */
  ubicacion: string | null
  /** Lote(s) que ya respaldan la cantidad reservada. */
  lots: LineLot[]
  /** Lote elegido a mano por el operador para cubrir demanda arriba de reservedQty (aún no confirmado en Odoo). */
  extraLot: { lotId: number; lotName: string; qty: number; sinStockLibre: boolean } | null
}

export type AvailableLot = {
  lotId: number
  lotName: string
  /** Libre de verdad: lo que hay en existencia menos lo ya reservado por otros movimientos. */
  quantity: number
  /** Existencia real registrada en Odoo para este lote, sin restar lo reservado por otros — si esto es 0, el lote está vacío de verdad (no es solo que otro movimiento ya lo apartó). */
  onHand: number
}

export type WithdrawalRecord = {
  id: string
  timestamp: number
  employeeNombre: string
  mode: PickingMode
  pickingId: number
  pickingName: string
  lines: { nombre: string; interna: string; qty: number; unidad: Unidad }[]
  /** Quien recibió, capturado en la firma de conformidad. Opcional por los registros viejos del historial. */
  receiverName?: string
  signatureDataUrl?: string | null
}

export type ProductSearchResult = {
  id: number
  nombre: string
  interna: string
}

export type ProductStock = {
  productId: number
  nombre: string
  interna: string
  unidad: Unidad
  /** "A mano" en Odoo — no baja hasta que se valida la transferencia. */
  qtyOnHand: number
  /** Ya comprometido en otros pickings confirmados, aunque esos pickings no se hayan validado. */
  reserved: number
  /** qtyOnHand - reserved: lo que de verdad queda libre para prometer ahorita. */
  free: number
  porUbicacion: { ubicacion: string; qty: number }[]
}
