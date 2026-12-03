import { useState } from 'react'
import type { Unidad } from '../types'
import { productImageUrl } from '../services/odooApi'
import { formatQty } from '../utils/retiro'
import { IconAlert, IconBox } from './icons'

export function PickingStatePill({ state }: { state: string }) {
  if (state === 'assigned') {
    return (
      <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
        Listo
      </span>
    )
  }
  return (
    <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-sm font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-400">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
      Esperando
    </span>
  )
}

export function LineQtyPill({
  qty,
  demandedQty,
  disponible,
  unidad,
  sinStockLibre,
}: {
  qty: number
  demandedQty: number
  /** lo que Odoo tiene reservado para esta línea, más lo que se haya sumado eligiendo lote */
  disponible: number
  unidad: Unidad
  /** true si esta cantidad depende de un lote que Odoo no ve con stock libre — nada de esto es seguro hasta confirmar. */
  sinStockLibre?: boolean
}) {
  const label = `${formatQty(qty, unidad)} / ${formatQty(demandedQty, unidad)} ${unidad}`

  // sin nada reservado no hay qué capturar, y eso manda sobre cualquier otro estado
  if (disponible <= 0) {
    return (
      <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-1 text-sm font-bold text-red-700 dark:bg-red-950 dark:text-red-400">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
        sin Stock
      </span>
    )
  }

  // las líneas arrancan en cero: esto es "todavía no la capturo", no "no hay"
  if (qty <= 0) {
    return (
      <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-sm font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
        Sin capturar · hay {formatQty(disponible, unidad)} de {formatQty(demandedQty, unidad)} {unidad}
      </span>
    )
  }
  if (sinStockLibre) {
    return (
      <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-sm font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-400">
        <IconAlert className="h-3.5 w-3.5 shrink-0" />
        Sin confirmar en Odoo · {label}
      </span>
    )
  }
  if (qty < demandedQty) {
    return (
      <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-sm font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-400">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
        Parcial · {label}
      </span>
    )
  }
  return (
    <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
      Completo · {label}
    </span>
  )
}

export function ProductThumb({
  productId,
  className,
  onZoom,
}: {
  productId: number
  className?: string
  onZoom?: () => void
}) {
  const [errored, setErrored] = useState(false)

  if (errored) {
    return (
      <span
        className={`flex shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-50 to-indigo-100 text-indigo-600 dark:from-indigo-950 dark:to-indigo-900 dark:text-indigo-300 ${className ?? ''}`}
      >
        <IconBox className="h-6 w-6" />
      </span>
    )
  }

  const img = (
    <img
      src={productImageUrl(productId)}
      alt=""
      onError={() => setErrored(true)}
      className={`shrink-0 rounded-xl bg-slate-100 object-cover dark:bg-slate-900 ${className ?? ''}`}
    />
  )

  if (!onZoom) return img

  return (
    <button type="button" onClick={onZoom} aria-label="Ver imagen en grande" className="shrink-0">
      {img}
    </button>
  )
}
