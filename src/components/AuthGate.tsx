import { useEffect, useState } from 'react'
import type { Employee } from '../types'
import { loginWithPin, resetPin, verifyMasterPin } from '../services/odooApi'
import { colorForEmployee, greeting } from '../utils/retiro'
import { IconArrowLeft, IconBackspace, IconBox, IconCheck, IconLock } from './icons'
const ORG_NAME = import.meta.env.VITE_ORG_NAME ?? ''
const ORG_LOGO = import.meta.env.VITE_ORG_LOGO ?? ''

function PinDots({ length, filled }: { length: number; filled: number }) {
  return (
    <div className="flex items-center justify-center gap-3">
      {Array.from({ length }).map((_, i) => (
        <span
          key={i}
          className={`h-4 w-4 rounded-full border-2 transition ${
            i < filled ? 'border-indigo-600 bg-indigo-600' : 'border-slate-300 dark:border-slate-600'
          }`}
        />
      ))}
    </div>
  )
}

function NumPad({ onDigit, onBackspace, disabled }: { onDigit: (d: string) => void; onBackspace: () => void; disabled?: boolean }) {
  return (
    <div className="mx-auto grid w-full max-w-xs grid-cols-3 gap-3">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => (
        <button
          key={k}
          type="button"
          disabled={disabled}
          onClick={() => onDigit(k)}
          className="rounded-2xl border-2 border-slate-200 bg-slate-50 py-4 text-2xl font-extrabold text-slate-700 transition active:scale-95 active:bg-slate-100 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          {k}
        </button>
      ))}
      <span />
      <button
        type="button"
        disabled={disabled}
        onClick={() => onDigit('0')}
        className="rounded-2xl border-2 border-slate-200 bg-slate-50 py-4 text-2xl font-extrabold text-slate-700 transition active:scale-95 active:bg-slate-100 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
      >
        0
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={onBackspace}
        aria-label="Borrar"
        className="flex items-center justify-center rounded-2xl border-2 border-slate-200 bg-slate-50 py-4 text-slate-500 transition active:scale-95 active:bg-slate-100 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
      >
        <IconBackspace className="h-5 w-5" />
      </button>
    </div>
  )
}

type AuthStep =
  | { kind: 'pin' }
  | { kind: 'forgot-master' }
  | { kind: 'forgot-new'; masterPin: string }
  | { kind: 'forgot-confirm'; masterPin: string; newPin: string }
  | { kind: 'forgot-done' }

export function AuthGate({ onLogin }: { onLogin: (employee: Employee) => void }) {
  const [step, setStep] = useState<AuthStep>({ kind: 'pin' })
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  function goPin() {
    setStep({ kind: 'pin' })
    setPin('')
    setError(null)
  }

  useEffect(() => {
    if (step.kind === 'pin' && pin.length === 4 && !loading) {
      queueMicrotask(() => {
        setLoading(true)
        setError(null)
        loginWithPin(pin)
          .then((account) => onLogin({ id: account.id, nombre: account.nombre, color: colorForEmployee(account.id) }))
          .catch((err) => {
            setError(err instanceof Error ? err.message : 'PIN incorrecto')
            setPin('')
          })
          .finally(() => setLoading(false))
      })
    }
  }, [step, pin, loading, onLogin])

  useEffect(() => {
    if (step.kind === 'forgot-new' && pin.length === 4) {
      const { masterPin } = step
      queueMicrotask(() => {
        setStep({ kind: 'forgot-confirm', masterPin, newPin: pin })
        setPin('')
      })
    }
  }, [step, pin])

  useEffect(() => {
    if (step.kind === 'forgot-confirm' && pin.length === 4 && !loading) {
      const { masterPin, newPin } = step
      queueMicrotask(() => {
        if (pin !== newPin) {
          setError('No coincide con el PIN anterior. Intenta de nuevo.')
          setStep({ kind: 'forgot-new', masterPin })
          setPin('')
          return
        }
        setLoading(true)
        setError(null)
        resetPin(masterPin, pin)
          .then(() => setStep({ kind: 'forgot-done' }))
          .catch((err) => {
            setError(err instanceof Error ? err.message : 'No se pudo cambiar el PIN')
            setStep({ kind: 'forgot-master' })
          })
          .finally(() => setLoading(false))
      })
    }
  }, [step, pin, loading])

  function handleDigit(maxLen: number) {
    return (d: string) => {
      if (loading) return
      setError(null)
      setPin((prev) => (prev.length >= maxLen ? prev : prev + d))
    }
  }

  function handleBackspace() {
    if (loading) return
    setError(null)
    setPin((prev) => prev.slice(0, -1))
  }

  return (
    <div className="relative flex h-dvh items-center justify-center overflow-hidden bg-linear-to-b from-indigo-50 via-slate-50 to-sky-50 p-4 sm:p-6 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <div className="pointer-events-none absolute -left-28 -top-28 h-80 w-80 rounded-full bg-indigo-300/40 blur-3xl dark:bg-indigo-700/20" />
      <div className="pointer-events-none absolute -bottom-28 -right-28 h-80 w-80 rounded-full bg-sky-300/40 blur-3xl dark:bg-sky-700/20" />
      <div className="pointer-events-none absolute right-10 top-10 h-32 w-32 rounded-full bg-amber-200/40 blur-3xl dark:bg-amber-700/10" />
      <div
        className="relative flex w-full max-w-lg flex-col rounded-4xl border border-white/60 bg-white/90 p-6 shadow-2xl shadow-indigo-950/10 backdrop-blur-sm sm:p-10 dark:border-slate-800 dark:bg-slate-900/90"
        style={{ maxHeight: '92vh' }}
      >
        <div className="mb-6 flex shrink-0 flex-col items-center text-center">
          <span className="mb-3 flex items-center gap-1.5 rounded-full bg-indigo-100 px-3.5 py-1.5 text-sm font-extrabold uppercase tracking-wider text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
            <IconBox className="h-3.5 w-3.5" />
            {ORG_NAME ? `Almacén ${ORG_NAME}` : 'Almacén'}
          </span>
          <span className="relative mb-4 flex h-20 w-20 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-indigo-400/25 blur-xl" />
            <span className="relative flex h-20 w-20 items-center justify-center rounded-3xl bg-white p-2.5 shadow-lg shadow-indigo-600/20 ring-1 ring-slate-200/70 dark:ring-slate-700">
              {ORG_LOGO
                ? <img src={ORG_LOGO} alt="" className="h-full w-full object-contain" />
                : <IconBox className="h-10 w-10 text-indigo-600" />}
            </span>
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">{greeting()}</h1>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {step.kind === 'pin' && (
            <div className="flex flex-col items-center">
              <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
                <IconLock className="h-6 w-6" />
              </span>
              <p className="modal-subtitle">Ingresa tu PIN de 4 dígitos</p>
              <div className="mb-6">
                <PinDots length={4} filled={pin.length} />
              </div>
              {error && <p className="error-text">{error}</p>}
              <NumPad onDigit={handleDigit(4)} onBackspace={handleBackspace} disabled={loading} />
              <button
                type="button"
                onClick={() => setStep({ kind: 'forgot-master' })}
                className="mt-6 text-base font-bold text-indigo-600 underline-offset-2 active:underline dark:text-indigo-300"
              >
                ¿Olvidaste tu PIN?
              </button>
            </div>
          )}

          {step.kind === 'forgot-master' && (
            <div className="flex flex-col items-center">
              <button
                type="button"
                onClick={goPin}
                className="mb-4 flex items-center gap-1.5 self-start text-base font-bold text-slate-500 active:text-slate-700 dark:text-slate-400"
              >
                <IconArrowLeft className="h-4 w-4" />
                Cancelar
              </button>
              <p className="modal-title">PIN maestro</p>
              <p className="modal-subtitle">
                Pídeselo a quien administra el sistema
              </p>
              <div className="mb-6">
                <PinDots length={6} filled={pin.length} />
              </div>
              {error && <p className="error-text">{error}</p>}
              <NumPad onDigit={handleDigit(6)} onBackspace={handleBackspace} disabled={loading} />
              <button
                type="button"
                disabled={pin.length < 4 || loading}
                onClick={() => {
                  const masterPin = pin
                  setLoading(true)
                  setError(null)
                  verifyMasterPin(masterPin)
                    .then(() => {
                      setStep({ kind: 'forgot-new', masterPin })
                      setPin('')
                    })
                    .catch((err) => {
                      setError(err instanceof Error ? err.message : 'PIN maestro incorrecto')
                      setPin('')
                    })
                    .finally(() => setLoading(false))
                }}
                className="mt-6 rounded-full bg-indigo-600 px-6 py-2.5 text-base font-bold text-white transition active:scale-95 disabled:pointer-events-none disabled:opacity-40"
              >
                Continuar
              </button>
            </div>
          )}

          {step.kind === 'forgot-new' && (
            <div className="flex flex-col items-center">
              <p className="modal-title">Nuevo PIN</p>
              <p className="modal-subtitle">Elige 4 dígitos</p>
              <div className="mb-6">
                <PinDots length={4} filled={pin.length} />
              </div>
              <NumPad onDigit={handleDigit(4)} onBackspace={handleBackspace} />
            </div>
          )}

          {step.kind === 'forgot-confirm' && (
            <div className="flex flex-col items-center">
              <p className="modal-title">Confirma el nuevo PIN</p>
              <p className="modal-subtitle">Escríbelo otra vez</p>
              <div className="mb-6">
                <PinDots length={4} filled={pin.length} />
              </div>
              {error && <p className="error-text">{error}</p>}
              <NumPad onDigit={handleDigit(4)} onBackspace={handleBackspace} disabled={loading} />
            </div>
          )}

          {step.kind === 'forgot-done' && (
            <div className="flex flex-col items-center py-6 text-center">
              <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300">
                <IconCheck className="h-7 w-7" />
              </span>
              <p className="mb-1 font-bold text-slate-800 dark:text-slate-100">PIN actualizado</p>
              <p className="modal-subtitle-lg">Tu PIN se cambió. Ya puedes entrar con el nuevo.</p>
              <button
                type="button"
                onClick={goPin}
                className="rounded-full bg-indigo-600 px-6 py-2.5 text-base font-bold text-white transition active:scale-95"
              >
                Entrar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
