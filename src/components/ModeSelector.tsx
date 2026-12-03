import type { PickingMode } from '../types'
import { PICKING_MODE_ACCENT, PICKING_MODE_INFO } from '../types'
import { IconChevronRight, IconLayers, IconLogout } from './icons'
import { MODE_ICONS } from './modeIcons'

export function ModeSelector({
  employeeName,
  onSelect,
  onLogout,
  onOpenStock,
}: {
  employeeName: string
  onSelect: (mode: PickingMode) => void
  onLogout: () => void
  onOpenStock: () => void
}) {
  const modes = Object.keys(PICKING_MODE_INFO) as PickingMode[]
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-linear-to-b from-indigo-50 via-slate-50 to-amber-50 p-4 sm:p-6 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <div className="pointer-events-none absolute -left-28 -top-28 h-80 w-80 rounded-full bg-indigo-300/40 blur-3xl dark:bg-indigo-700/20" />
      <div className="pointer-events-none absolute -bottom-28 -right-28 h-80 w-80 rounded-full bg-amber-300/35 blur-3xl dark:bg-amber-700/15" />
      <div className="relative w-full max-w-2xl rounded-4xl border border-white/60 bg-white/90 p-6 shadow-2xl shadow-indigo-950/10 backdrop-blur-sm sm:p-10 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mb-6 text-center sm:mb-8">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-800 sm:text-3xl dark:text-slate-100">
            Bienvenido, {employeeName.split(' ')[0]}
          </h1>
          <p className="mt-1 text-base font-medium text-slate-500 dark:text-slate-400">¿Qué vamos a hacer hoy?</p>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Cerrar sesión"
            className="mx-auto mt-3 flex select-none items-center gap-1.5 rounded-full border-2 border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-bold text-slate-600 transition active:scale-95 active:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            <IconLogout className="h-4 w-4" />
            Cerrar sesión
          </button>
        </div>
        <button
          type="button"
          onClick={onOpenStock}
          className="relative mb-3 flex w-full items-center gap-3 overflow-hidden rounded-3xl border-2 border-slate-200 bg-slate-50 p-4 text-left shadow-sm transition active:scale-[0.98] active:border-violet-600 active:bg-violet-50 dark:border-slate-700 dark:bg-slate-800 dark:active:bg-violet-950/40 sm:mb-4"
        >
          <span className="absolute inset-y-0 left-0 w-1.5 bg-linear-to-b from-violet-500 to-violet-600" />
          <span className="flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-violet-500 to-violet-600 text-white shadow-md shadow-violet-600/30">
            <IconLayers className="h-6.5 w-6.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold text-slate-800 dark:text-slate-100">Consultar Stock</span>
            <span className="block text-sm font-medium text-slate-500 dark:text-slate-400">
              Cuánto hay libre de un producto ahora mismo, sin abrir un picking
            </span>
          </span>
          <IconChevronRight className="icon-chevron" />
        </button>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          {modes.map((mode) => {
            const info = PICKING_MODE_INFO[mode]
            const accent = PICKING_MODE_ACCENT[mode]
            const Icon = MODE_ICONS[mode]
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onSelect(mode)}
                className={`group relative flex flex-col items-center gap-3 overflow-hidden rounded-3xl border-2 border-slate-200 bg-slate-50 p-5 text-center shadow-sm transition active:scale-95 sm:p-7 dark:border-slate-700 dark:bg-slate-800 ${accent.activeBorder} ${accent.activeBg}`}
              >
                <span className={`absolute inset-x-0 top-0 h-1.5 bg-linear-to-r ${accent.gradient}`} />
                <span
                  className={`flex h-18 w-18 items-center justify-center rounded-full bg-linear-to-br text-white shadow-lg ${accent.gradient} ${accent.shadow}`}
                >
                  <Icon className="h-9 w-9" />
                </span>
                <span className="text-lg font-extrabold text-slate-800 dark:text-slate-100">{info.label}</span>
                <span className="text-sm font-medium text-slate-500 dark:text-slate-400">{info.descripcion}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
