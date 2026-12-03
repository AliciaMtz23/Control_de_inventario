import { useEffect, useState } from 'react'
import type { ProductSearchResult, ProductStock, Unidad } from '../types'
import { fetchProductStock, searchProducts } from '../services/odooApi'
import { formatQty } from '../utils/retiro'
import { IconAlert, IconArrowLeft, IconChevronRight, IconLoader, IconLogout, IconMapPin, IconSearch } from './icons'
import { ProductThumb } from './PickingDisplay'
import { ZoomedProductModal } from './ZoomedProductModal'

function StatTile({
  label,
  value,
  unidad,
  tone,
}: {
  label: string
  value: number
  unidad: Unidad
  tone: 'neutral' | 'warning' | 'highlight'
}) {
  const toneClasses =
    tone === 'highlight'
      ? 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-300'
      : tone === 'warning'
        ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300'
        : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
  return (
    <div className={`flex flex-col items-center gap-1 rounded-2xl border-2 p-3 text-center sm:p-4 ${toneClasses}`}>
      <span className="font-mono text-2xl font-extrabold tabular-nums sm:text-3xl">{formatQty(value, unidad)}</span>
      <span className="text-sm font-bold opacity-80">{label}</span>
    </div>
  )
}

export function StockLookup({
  employeeName,
  onClose,
  onLogout,
}: {
  employeeName: string
  onClose: () => void
  onLogout: () => void
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<ProductSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  const [selected, setSelected] = useState<ProductSearchResult | null>(null)
  const [stock, setStock] = useState<ProductStock | null>(null)
  const [stockLoading, setStockLoading] = useState(false)
  const [stockError, setStockError] = useState<string | null>(null)

  const [zoomedProduct, setZoomedProduct] = useState<{ productId: number; nombre: string } | null>(null)

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) {
      queueMicrotask(() => {
        setResults([])
        setSearchError(null)
        setSearching(false)
      })
      return
    }
    queueMicrotask(() => {
      setSearching(true)
      setSearchError(null)
    })
    // debounce: no mandar una petición por cada tecla
    const handle = setTimeout(() => {
      searchProducts(q)
        .then(setResults)
        .catch((err) => setSearchError(err instanceof Error ? err.message : 'No se pudo buscar el producto'))
        .finally(() => setSearching(false))
    }, 350)
    return () => clearTimeout(handle)
  }, [query])

  function openProduct(product: ProductSearchResult) {
    setSelected(product)
    setStock(null)
    setStockLoading(true)
    setStockError(null)
    fetchProductStock(product.id)
      .then(setStock)
      .catch((err) => setStockError(err instanceof Error ? err.message : 'No se pudo consultar el stock'))
      .finally(() => setStockLoading(false))
  }

  function closeProduct() {
    setSelected(null)
    setStock(null)
    setStockError(null)
  }

  return (
    <div className="flex h-dvh flex-col gap-3 overflow-hidden bg-linear-to-b from-violet-50/60 via-slate-50 to-slate-100 p-3 sm:gap-6 sm:p-6 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200/70 bg-white p-3 shadow-lg sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost"
          >
            <IconArrowLeft className="h-4 w-4" />
            Volver
          </button>
          <span className="hidden h-8 w-px bg-slate-200 dark:bg-slate-700 sm:block" />
          <div className="hidden sm:block">
            <p className="font-extrabold leading-tight text-slate-800 dark:text-slate-100">Consultar Stock</p>
            <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-sm font-bold text-violet-600 dark:bg-violet-950 dark:text-violet-300">
              {employeeName}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          aria-label="Cerrar sesión"
          className="btn-ghost"
        >
          <IconLogout className="h-5 w-5" />
          <span className="hidden sm:inline">Cerrar sesión</span>
        </button>
      </div>

      <section className="panel-glass">
        {!selected ? (
          <>
            <h2 className="mb-4 text-xl font-extrabold tracking-tight text-slate-800 sm:text-2xl dark:text-slate-100">
              ¿Qué producto buscas?
            </h2>
            <div className="relative mb-4 sm:mb-5">
              <IconSearch className="pointer-events-none absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Nombre o código del producto"
                autoFocus
                className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 py-3.5 pl-14 pr-4 text-lg font-medium text-slate-800 transition focus:border-violet-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-violet-100 sm:py-4 sm:text-xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800 dark:focus:ring-violet-950"
              />
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto sm:space-y-4">
              {query.trim().length < 2 ? (
                <div className="empty-state">
                  <IconSearch className="h-8 w-8" />
                  <p className="text-base font-medium">Escribe al menos 2 letras para buscar</p>
                </div>
              ) : searching ? (
                <div className="empty-state">
                  <IconLoader className="h-8 w-8 animate-spin" />
                  <p className="text-base font-medium">Buscando en Odoo…</p>
                </div>
              ) : searchError ? (
                <div className="error-state">
                  <IconAlert className="h-8 w-8" />
                  <p className="text-base font-medium">{searchError}</p>
                </div>
              ) : results.length === 0 ? (
                <div className="empty-state">
                  <IconAlert className="h-8 w-8" />
                  <p className="text-base font-medium">No se encontraron productos para "{query.trim()}"</p>
                </div>
              ) : (
                results.map((product) => (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => openProduct(product)}
                    className="flex w-full items-center gap-3 rounded-2xl border-2 border-transparent bg-slate-50 p-3.5 text-left transition active:scale-[0.98] active:border-violet-600 sm:gap-4 sm:p-5 dark:bg-slate-800"
                  >
                    <ProductThumb productId={product.id} className="h-11 w-11 sm:h-12 sm:w-12" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-slate-800 dark:text-slate-100">{product.nombre}</span>
                      <span className="mt-1 block truncate font-mono text-sm text-slate-500 dark:text-slate-400">
                        {product.interna || 'Sin código'}
                      </span>
                    </span>
                    <IconChevronRight className="icon-chevron" />
                  </button>
                ))
              )}
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={closeProduct}
              className="mb-4 flex select-none items-center gap-1.5 self-start text-base font-bold text-slate-500 active:text-slate-700 dark:text-slate-400"
            >
              <IconArrowLeft className="h-4 w-4" />
              Buscar otro producto
            </button>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto">
              <div className="flex items-center gap-3">
                <ProductThumb
                  productId={selected.id}
                  className="h-14 w-14"
                  onZoom={() => setZoomedProduct({ productId: selected.id, nombre: selected.nombre })}
                />
                <div className="min-w-0">
                  <p className="truncate text-xl font-bold text-slate-800 dark:text-slate-100">{selected.nombre}</p>
                  <p className="mt-1 font-mono text-base text-slate-500 dark:text-slate-400">{selected.interna || 'Sin código'}</p>
                </div>
              </div>

              {stockLoading ? (
                <div className="empty-state">
                  <IconLoader className="h-8 w-8 animate-spin" />
                  <p className="text-base font-medium">Consultando stock en Odoo…</p>
                </div>
              ) : stockError ? (
                <div className="error-state">
                  <IconAlert className="h-8 w-8" />
                  <p className="text-base font-medium">{stockError}</p>
                  <button
                    type="button"
                    onClick={() => openProduct(selected)}
                    className="btn-retry"
                  >
                    Reintentar
                  </button>
                </div>
              ) : stock ? (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <StatTile label="A mano en Odoo" value={stock.qtyOnHand} unidad={stock.unidad} tone="neutral" />
                    <StatTile label="Ya reservado" value={stock.reserved} unidad={stock.unidad} tone="warning" />
                    <StatTile label="Libre de verdad" value={stock.free} unidad={stock.unidad} tone="highlight" />
                  </div>
                  {stock.reserved > 0 && (
                    <p className="flex items-start gap-2 rounded-2xl bg-amber-50 p-3 text-sm font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                      <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />
                      En Odoo va a seguir apareciendo "{formatQty(stock.qtyOnHand, stock.unidad)}" hasta que alguien valide el picking
                      que ya se llevó {formatQty(stock.reserved, stock.unidad)} — pero eso ya no está libre.
                    </p>
                  )}
                  <div>
                    <h3 className="mb-2 text-base font-bold text-slate-700 dark:text-slate-300">Dónde está (a mano)</h3>
                    {stock.porUbicacion.length === 0 ? (
                      <p className="text-base font-medium text-slate-400 dark:text-slate-500">Sin existencia física registrada.</p>
                    ) : (
                      <div className="space-y-2">
                        {stock.porUbicacion.map((u) => (
                          <div
                            key={u.ubicacion}
                            className="flex items-center justify-between gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-slate-800"
                          >
                            <span className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-600 dark:text-slate-300">
                              <IconMapPin className="h-3.5 w-3.5 shrink-0" />
                              {u.ubicacion || 'Sin ubicación específica'}
                            </span>
                            <span className="shrink-0 font-mono text-sm font-bold text-slate-700 dark:text-slate-200">
                              {formatQty(u.qty, stock.unidad)} {stock.unidad}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          </>
        )}
      </section>

      {zoomedProduct && (
        <ZoomedProductModal
          productId={zoomedProduct.productId}
          nombre={zoomedProduct.nombre}
          onClose={() => setZoomedProduct(null)}
        />
      )}
    </div>
  )
}
