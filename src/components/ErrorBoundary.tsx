import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { error: Error | null }

/**
 * Sin esto, cualquier excepción no capturada durante el render deja la pantalla completamente
 * en blanco (React desmonta todo el árbol y no queda nada visible ni en consola para el
 * operador) — con esto, en vez de blanco se ve el error real y hay botón para reintentar.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Error no capturado en la app:', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center dark:bg-slate-950">
        <p className="text-2xl font-extrabold text-slate-800 dark:text-slate-100">Algo falló en la app</p>
        <p className="max-w-md text-base font-medium text-slate-500 dark:text-slate-400">
          No se perdió tu sesión ni el picking en Odoo — solo hay que recargar. Si vuelve a pasar, reporta este mensaje:
        </p>
        <p className="max-w-md rounded-2xl bg-slate-100 p-3 font-mono text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-300">
          {error.message}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-full bg-indigo-600 px-6 py-3 text-base font-bold text-white transition active:scale-95"
        >
          Recargar
        </button>
      </div>
    )
  }
}
