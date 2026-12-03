import { productImageUrl } from '../services/odooApi'
import { IconX } from './icons'

export function ZoomedProductModal({
  productId,
  nombre,
  onClose,
}: {
  productId: number
  nombre: string
  onClose: () => void
}) {
  return (
    <div
      className="fixed inset-0 z-60 flex items-center justify-center bg-slate-900/80 p-4"
      onClick={onClose}
    >
      <div className="flex max-h-full max-w-lg flex-col items-center gap-4" onClick={(e) => e.stopPropagation()}>
        <div className="relative">
          <img
            src={productImageUrl(productId, 'large')}
            alt={nombre}
            className="max-h-[70vh] max-w-full rounded-2xl bg-white object-contain shadow-2xl"
          />
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className="absolute -right-3 -top-3 flex h-10 w-10 select-none items-center justify-center rounded-full bg-white text-slate-600 shadow-lg transition active:scale-90 dark:bg-slate-800 dark:text-slate-200"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>
        <p className="text-center text-base font-semibold text-white">{nombre}</p>
      </div>
    </div>
  )
}
