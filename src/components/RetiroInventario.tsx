import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AvailableLot, Employee, PickingLine, PickingMode, PickingSummary, Unidad, WithdrawalRecord } from '../types'
import { PICKING_MODE_ACCENT, PICKING_MODE_INFO } from '../types'
import {
  cancelPicking,
  checkAvailability,
  confirmPicking,
  fetchAvailableLots,
  fetchPendingPickings,
  fetchPickingLines,
  logout as logoutRequest,
  resolveBackorder,
  saveSignature,
  setUnauthorizedHandler,
} from '../services/odooApi'
import {
  IDLE_LOGOUT_MS,
  downloadDailyReport,
  formatQty,
  friendlyConfirmError,
  initials,
  isSameDay,
  lineAccentBorder,
  lineCeiling,
  loadHistory,
  loadStoredEmployee,
  parseLocalDate,
  round1,
  saveHistory,
  saveStoredEmployee,
  stampSignature,
  stepFor,
  toDateInputValue,
} from '../utils/retiro'
import {
  IconAlert,
  IconArrowLeft,
  IconCheck,
  IconChevronRight,
  IconFileText,
  IconLoader,
  IconLogout,
  IconMapPin,
  IconMinus,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconX,
  IconXCircle,
} from './icons'
import { AuthGate } from './AuthGate'
import { ModeSelector } from './ModeSelector'
import { MODE_ICONS } from './modeIcons'
import { StockLookup } from './StockLookup'
import { LineQtyPill, PickingStatePill, ProductThumb } from './PickingDisplay'
import { SignaturePad } from './SignaturePad'
import { ZoomedProductModal } from './ZoomedProductModal'

// con una sola línea no hay nada que filtrar; de dos en adelante el buscador ya sirve
const LINE_SEARCH_THRESHOLD = 1

type ToastState = {
  visible: boolean
  status: 'success' | 'error'
  pickingName: string
  lines: string[]
  skipped: string[]
  message: string | null
}

export default function RetiroInventario() {
  const [authEmployee, setAuthEmployee] = useState<Employee | null>(() => loadStoredEmployee())
  const [mode, setMode] = useState<PickingMode | null>(null)
  const [stockLookupOpen, setStockLookupOpen] = useState(false)

  const [pickings, setPickings] = useState<PickingSummary[]>([])
  const [pickingsLoading, setPickingsLoading] = useState(false)
  const [pickingsError, setPickingsError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  // filtro dentro de un picking: con 40 líneas, encontrar una a mano es imposible
  const [lineQuery, setLineQuery] = useState('')

  const [selectedPicking, setSelectedPicking] = useState<PickingSummary | null>(null)
  const [lines, setLines] = useState<PickingLine[]>([])
  const [linesLoading, setLinesLoading] = useState(false)
  const [linesError, setLinesError] = useState<string | null>(null)

  const [editingLine, setEditingLine] = useState<PickingLine | null>(null)
  const [qtyDraft, setQtyDraft] = useState<string | null>(null)
  const qtyInputRef = useRef<HTMLInputElement>(null)

  const [zoomedProduct, setZoomedProduct] = useState<{ productId: number; nombre: string } | null>(null)

  const [lotPickerLine, setLotPickerLine] = useState<PickingLine | null>(null)
  const [availableLots, setAvailableLots] = useState<AvailableLot[]>([])
  const [lotsLoading, setLotsLoading] = useState(false)
  const [lotsError, setLotsError] = useState<string | null>(null)

  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false)
  const [cancelSubmitting, setCancelSubmitting] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  const [checkingAvailability, setCheckingAvailability] = useState(false)
  const [availabilityMessage, setAvailabilityMessage] = useState<string | null>(null)

  const [backorderPrompt, setBackorderPrompt] = useState<{ wizardId: number; record: WithdrawalRecord; skipped: string[] } | null>(null)
  const [backorderSubmitting, setBackorderSubmitting] = useState(false)

  // firma de quien recibe; se pide en los dos modos antes de mandar nada a Odoo
  const [signatureModalOpen, setSignatureModalOpen] = useState(false)
  const [receiverName, setReceiverName] = useState('')
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState<ToastState>({
    visible: false,
    status: 'success',
    pickingName: '',
    lines: [],
    skipped: [],
    message: null,
  })
  const [history, setHistory] = useState<WithdrawalRecord[]>(() => loadHistory())

  const todayRecords = useMemo(() => {
    const now = new Date()
    return history.filter((record) => isSameDay(record.timestamp, now))
  }, [history])

  const [reportModalOpen, setReportModalOpen] = useState(false)
  const [reportDate, setReportDate] = useState(() => toDateInputValue(new Date()))
  const reportRecords = useMemo(() => {
    const target = parseLocalDate(reportDate)
    return history.filter((record) => isSameDay(record.timestamp, target))
  }, [history, reportDate])

  const loadPickings = useCallback(async (activeMode: PickingMode) => {
    setPickingsLoading(true)
    setPickingsError(null)
    try {
      const data = await fetchPendingPickings(activeMode)
      setPickings(data)
    } catch (err) {
      setPickingsError(err instanceof Error ? err.message : 'No se pudo cargar la lista de pickings')
    } finally {
      setPickingsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!mode) return
    queueMicrotask(() => loadPickings(mode))
  }, [mode, loadPickings])

  const loadLines = useCallback(async (pickingId: number) => {
    setLinesLoading(true)
    setLinesError(null)
    try {
      const data = await fetchPickingLines(pickingId)
      // se arranca en cero a propósito: casi ningún picking se entrega completo, y es más seguro
      // capturar lo que sí se dio que tener que acordarse de bajarle a 40 líneas prellenadas.
      // reservedQty guarda lo que Odoo tiene reservado — de ahí salen la disponibilidad y el tope.
      setLines(data.map((line) => ({ ...line, reservedQty: line.qty, qty: 0 })))
    } catch (err) {
      setLinesError(err instanceof Error ? err.message : 'No se pudo cargar el detalle del picking')
    } finally {
      setLinesLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!selectedPicking) return
    queueMicrotask(() => loadLines(selectedPicking.id))
  }, [selectedPicking, loadLines])

  // soporte al botón "atrás" del sistema: profundidad 0 = selector de modo, 1 = modo elegido,
  // 2 = picking abierto. pushedDepthRef lleva cuántas entradas de historial hay pendientes;
  // suppressPopCountRef evita reaccionar dos veces cuando cerramos la pantalla nosotros mismos
  const pushedDepthRef = useRef(0)
  const suppressPopCountRef = useRef(0)

  useEffect(() => {
    function handlePopState() {
      if (suppressPopCountRef.current > 0) {
        suppressPopCountRef.current -= 1
        return
      }
      pushedDepthRef.current = Math.max(0, pushedDepthRef.current - 1)
      if (selectedPicking !== null) {
        setSelectedPicking(null)
        setLines([])
        setEditingLine(null)
        setQtyDraft(null)
        setQuery('')
      } else if (mode !== null) {
        setMode(null)
        setQuery('')
      } else if (stockLookupOpen) {
        setStockLookupOpen(false)
      }
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [selectedPicking, mode, stockLookupOpen])

  useEffect(() => {
    const targetDepth = selectedPicking ? 2 : mode ? 1 : stockLookupOpen ? 1 : 0
    const diff = targetDepth - pushedDepthRef.current
    if (diff > 0) {
      for (let i = 0; i < diff; i++) window.history.pushState({}, '')
      pushedDepthRef.current = targetDepth
    } else if (diff < 0) {
      // history.go(-N) dispara un solo popstate sin importar N, solo hay que ignorar uno
      suppressPopCountRef.current += 1
      pushedDepthRef.current = targetDepth
      window.history.go(diff)
    }
  }, [mode, selectedPicking, stockLookupOpen])

  useEffect(() => {
    if (editingLine) qtyInputRef.current?.focus()
  }, [editingLine])

  const filteredPickings = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return pickings
    return pickings.filter((p) => p.name.toLowerCase().includes(q) || p.origin.toLowerCase().includes(q))
  }, [pickings, query])

  /**
   * Los contadores hablan de lo que Odoo tiene reservado, no de lo que lleve capturado el
   * operador — por eso miran `reservedQty` y no `qty`. Son la foto de qué tan surtible está
   * el picking, y no cambian conforme se va capturando. El avance va aparte, en `capturadas`.
   */
  const lineSummary = useMemo(() => {
    let completas = 0
    let parciales = 0
    let sinStock = 0
    let capturadas = 0
    for (const l of lines) {
      const disponible = l.reservedQty + (l.extraLot?.qty ?? 0)
      if (disponible <= 0) sinStock += 1
      else if (disponible < l.demandedQty) parciales += 1
      else completas += 1
      if (l.qty > 0) capturadas += 1
    }
    return { completas, parciales, sinStock, capturadas, total: lines.length }
  }, [lines])

  /**
   * Solo para mostrar. Confirmar sigue mandando `lines` completo, así que esconder una línea
   * con el filtro nunca la saca del picking.
   */
  const filteredLines = useMemo(() => {
    const q = lineQuery.trim().toLowerCase()
    if (!q) return lines
    return lines.filter((l) => l.nombre.toLowerCase().includes(q) || l.interna.toLowerCase().includes(q))
  }, [lines, lineQuery])

  const unidad: Unidad = editingLine?.unidad ?? 'ud'
  const mainStep = unidad === 'm' ? 0.5 : 1
  // editingLine es la foto de cuando se abrió el modal; esto trae el valor actual (qty/extraLot cambian)
  const liveEditingLine = editingLine ? (lines.find((l) => l.moveId === editingLine.moveId) ?? editingLine) : null
  const currentDraftQty = liveEditingLine?.qty ?? 0
  const atReservedCeiling = liveEditingLine !== null && currentDraftQty >= lineCeiling(liveEditingLine)
  const canConfirm =
    authEmployee !== null && selectedPicking !== null && lines.some((l) => l.qty > 0) && !submitting

  function setLineQty(moveId: number, next: number) {
    setLines((current) => current.map((l) => (l.moveId === moveId ? { ...l, qty: next } : l)))
  }

  function adjustLineQty(line: PickingLine, delta: number) {
    setQtyDraft(null)
    setLineQty(line.moveId, round1(Math.min(lineCeiling(line), Math.max(0, line.qty + delta))))
  }

  function openQtyEditor(line: PickingLine) {
    setEditingLine(line)
    setQtyDraft(null)
  }

  function closeQtyEditor() {
    setEditingLine(null)
    setQtyDraft(null)
  }

  function handleQtyInputChange(raw: string) {
    const sanitized = unidad === 'm' ? raw.replace(',', '.').replace(/[^\d.]/g, '') : raw.replace(/[^\d]/g, '')
    setQtyDraft(sanitized)
  }

  function commitQtyDraft() {
    if (qtyDraft === null || !liveEditingLine) return
    const max = lineCeiling(liveEditingLine)
    const parsed = Number.parseFloat(qtyDraft)
    const safe = Number.isFinite(parsed) ? parsed : 0
    const clamped = Math.max(0, Math.min(max, safe))
    setLineQty(liveEditingLine.moveId, unidad === 'm' ? round1(clamped) : Math.round(clamped))
    setQtyDraft(null)
  }

  async function openLotPicker(line: PickingLine) {
    if (!selectedPicking) return
    setLotPickerLine(line)
    setAvailableLots([])
    setLotsLoading(true)
    setLotsError(null)
    try {
      const lots = await fetchAvailableLots(selectedPicking.id, line.moveId)
      setAvailableLots(lots)
    } catch (err) {
      setLotsError(err instanceof Error ? err.message : 'No se pudieron obtener los lotes disponibles')
    } finally {
      setLotsLoading(false)
    }
  }

  function closeLotPicker() {
    setLotPickerLine(null)
    setAvailableLots([])
    setLotsError(null)
  }

  function selectLot(line: PickingLine, lot: AvailableLot) {
    const remainingDemand = Math.max(0, line.demandedQty - line.reservedQty)
    // sin stock libre reportado, se confía en el conteo físico y se sugiere toda la demanda restante
    const extraQty = lot.quantity > 0 ? round1(Math.min(lot.quantity, remainingDemand)) : remainingDemand
    setLines((current) =>
      current.map((l) =>
        l.moveId === line.moveId
          ? {
              ...l,
              extraLot: { lotId: lot.lotId, lotName: lot.lotName, qty: extraQty, sinStockLibre: lot.quantity <= 0 },
              qty: l.reservedQty + extraQty,
            }
          : l,
      ),
    )
    closeLotPicker()
  }

  function removeExtraLot(line: PickingLine) {
    setLines((current) =>
      current.map((l) => (l.moveId === line.moveId ? { ...l, extraLot: null, qty: Math.min(l.qty, l.reservedQty) } : l)),
    )
  }

  function handleConfirmButtonPress() {
    if (!canConfirm) return
    // se pide la firma antes de mandar nada a Odoo, no después
    setReceiverName('')
    setSignatureDataUrl(null)
    setSignatureModalOpen(true)
  }

  async function handleConfirmPicking() {
    if (!canConfirm || !authEmployee || !mode || !selectedPicking) return
    if (!receiverName.trim() || !signatureDataUrl) return

    const pickedLines = lines.filter((l) => l.qty > 0)
    const record: WithdrawalRecord = {
      id: `${Date.now()}`,
      timestamp: Date.now(),
      employeeNombre: authEmployee.nombre,
      mode,
      pickingId: selectedPicking.id,
      pickingName: selectedPicking.name,
      lines: pickedLines.map((l) => ({ nombre: l.nombre, interna: l.interna, qty: l.qty, unidad: l.unidad })),
      receiverName: receiverName.trim(),
      signatureDataUrl,
    }

    setSubmitting(true)
    try {
      const { skipped, needsBackorderDecision, wizardId } = await confirmPicking(
        selectedPicking.id,
        authEmployee.nombre,
        lines.map((l) => {
          const baseQty = Math.min(l.qty, l.reservedQty)
          const extraQty = round1(Math.max(0, l.qty - l.reservedQty))
          return {
            moveId: l.moveId,
            qty: baseQty,
            ...(l.extraLot && extraQty > 0 ? { extraLot: { lotId: l.extraLot.lotId, qty: extraQty } } : {}),
          }
        }),
      )
      if (needsBackorderDecision && wizardId !== null) {
        setBackorderPrompt({ wizardId, record, skipped })
        return
      }
      finishConfirmedPicking(record, skipped)
    } catch (err) {
      setToast({
        visible: true,
        status: 'error',
        pickingName: selectedPicking.name,
        lines: [],
        skipped: [],
        message: err instanceof Error ? err.message : 'No se pudo confirmar el surtido en Odoo',
      })
      // sin cierre automático, que lo lea con calma
    } finally {
      setSubmitting(false)
    }
  }

  function finishConfirmedPicking(record: WithdrawalRecord, skipped: string[]) {
    setHistory((current) => {
      const next = [...current, record]
      saveHistory(next)
      return next
    })
    const lineLabels = record.lines.map((l) => `${formatQty(l.qty, l.unidad)} ${l.unidad} × ${l.nombre}`)
    setToast({
      visible: true,
      status: 'success',
      pickingName: record.pickingName,
      lines: lineLabels,
      skipped,
      message: null,
    })
    setTimeout(
      () => {
        setToast((t) => ({ ...t, visible: false }))
        setSelectedPicking(null)
        setLines([])
        setQuery('')
      },
      skipped.length > 0 ? 4500 : 2200,
    )
    if (mode) loadPickings(mode)

    // se guarda aparte, sin bloquear el aviso de éxito (ya se entregó aunque esto falle).
    // va estampada con el nombre porque el comprobante de Odoo solo imprime la imagen.
    const firmante = record.receiverName?.trim()
    if (firmante && record.signatureDataUrl) {
      stampSignature(record.signatureDataUrl, firmante)
        .then((firmaConNombre) => saveSignature(record.pickingId, firmante, firmaConNombre))
        .catch((err) => {
          console.error('No se pudo guardar la firma en Odoo:', err)
        })
    }
    setSignatureModalOpen(false)
    setReceiverName('')
    setSignatureDataUrl(null)
  }

  async function handleBackorderDecision(createBackorder: boolean) {
    if (!backorderPrompt || !selectedPicking) return
    const { wizardId, record, skipped } = backorderPrompt
    setBackorderSubmitting(true)
    try {
      await resolveBackorder(selectedPicking.id, wizardId, createBackorder)
      setBackorderPrompt(null)
      finishConfirmedPicking(record, skipped)
    } catch (err) {
      setBackorderPrompt(null)
      setToast({
        visible: true,
        status: 'error',
        pickingName: record.pickingName,
        lines: [],
        skipped: [],
        message: err instanceof Error ? err.message : 'No se pudo confirmar el picking en Odoo',
      })
    } finally {
      setBackorderSubmitting(false)
    }
  }

  function resetWorkspace() {
    setSelectedPicking(null)
    setLines([])
    setEditingLine(null)
    setQtyDraft(null)
    setQuery('')
    setCancelConfirmOpen(false)
    setCancelError(null)
    setBackorderPrompt(null)
    setAvailabilityMessage(null)
    setSignatureModalOpen(false)
    setReceiverName('')
    setSignatureDataUrl(null)
  }

  async function handleCancelPicking() {
    if (!selectedPicking || !mode) return
    setCancelSubmitting(true)
    setCancelError(null)
    try {
      await cancelPicking(selectedPicking.id)
      resetWorkspace()
      loadPickings(mode)
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'No se pudo cancelar el picking en Odoo')
    } finally {
      setCancelSubmitting(false)
    }
  }

  async function handleCheckAvailability() {
    if (!selectedPicking || !mode) return
    setCheckingAvailability(true)
    setAvailabilityMessage(null)
    try {
      await checkAvailability(selectedPicking.id)
      await loadLines(selectedPicking.id)
      loadPickings(mode) // pudo pasar de confirmed a assigned
      setAvailabilityMessage('Listo, se volvió a intentar reservar contra Odoo.')
    } catch (err) {
      setAvailabilityMessage(err instanceof Error ? err.message : 'No se pudo verificar disponibilidad en Odoo')
    } finally {
      setCheckingAvailability(false)
    }
  }

  function handleChangeMode() {
    setMode(null)
    resetWorkspace()
  }

  const handleLogout = useCallback(() => {
    logoutRequest()
    setAuthEmployee(null)
    saveStoredEmployee(null)
    setMode(null)
    setStockLookupOpen(false)
    resetWorkspace()
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(handleLogout)
    return () => setUnauthorizedHandler(null)
  }, [handleLogout])

  // tablet compartida en un lugar visible, no debe quedarse abierta si alguien se aleja
  useEffect(() => {
    if (!authEmployee) return

    let timeoutId: ReturnType<typeof setTimeout>
    function resetTimer() {
      clearTimeout(timeoutId)
      timeoutId = setTimeout(handleLogout, IDLE_LOGOUT_MS)
    }

    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const
    activityEvents.forEach((event) => window.addEventListener(event, resetTimer))
    resetTimer()

    return () => {
      clearTimeout(timeoutId)
      activityEvents.forEach((event) => window.removeEventListener(event, resetTimer))
    }
  }, [authEmployee, handleLogout])

  function handleLogin(employee: Employee) {
    setAuthEmployee(employee)
    saveStoredEmployee(employee)
  }

  if (!authEmployee) {
    return <AuthGate onLogin={handleLogin} />
  }

  if (stockLookupOpen) {
    return <StockLookup employeeName={authEmployee.nombre} onClose={() => setStockLookupOpen(false)} onLogout={handleLogout} />
  }

  if (!mode) {
    return (
      <ModeSelector
        employeeName={authEmployee.nombre}
        onSelect={setMode}
        onLogout={handleLogout}
        onOpenStock={() => setStockLookupOpen(true)}
      />
    )
  }

  const modeInfo = PICKING_MODE_INFO[mode]
  const modeAccent = PICKING_MODE_ACCENT[mode]
  const ModeIcon = MODE_ICONS[mode]

  return (
    <div className="relative flex h-dvh flex-col gap-3 overflow-hidden bg-linear-to-br from-slate-100 via-slate-50 to-slate-100 p-3 sm:gap-5 sm:p-6 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <div
        className={`pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-linear-to-br opacity-20 blur-3xl ${modeAccent.gradient}`}
      />
      <div
        className={`pointer-events-none absolute -right-24 top-1/3 h-64 w-64 rounded-full bg-linear-to-br opacity-10 blur-3xl ${modeAccent.gradient}`}
      />

      {/* Empleado autenticado + modo activo */}
      <div
        className={`relative flex shrink-0 flex-wrap items-center justify-between gap-3 overflow-hidden rounded-3xl border border-white/60 bg-white/90 p-3 shadow-xl shadow-slate-900/5 backdrop-blur-sm sm:p-5 dark:border-slate-800 dark:bg-slate-900/90`}
      >
        <span className={`absolute inset-x-0 top-0 h-1.5 bg-linear-to-r ${modeAccent.gradient}`} />
        <div className="flex items-center gap-3 sm:gap-4">
          <span
            className={`hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br text-white shadow-lg sm:flex ${modeAccent.gradient} ${modeAccent.shadow}`}
          >
            <ModeIcon className="h-6.5 w-6.5" />
          </span>
          <span className="hidden h-9 w-px bg-slate-200 dark:bg-slate-700 sm:block" />
          <div className="flex items-center gap-3">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white shadow-lg ring-2 ring-white sm:h-12 sm:w-12 dark:ring-slate-900"
              style={{ background: authEmployee.color }}
            >
              {initials(authEmployee.nombre)}
            </span>
            <div>
              <p className="text-lg font-extrabold leading-tight text-slate-800 dark:text-slate-100">
                {authEmployee.nombre}
              </p>
              <span
                className={`mt-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-bold ${modeAccent.iconBg} ${modeAccent.iconText}`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {modeInfo.label}
              </span>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={handleChangeMode}
            aria-label="Cambiar modo"
            className="flex select-none items-center gap-2 rounded-full border-2 border-slate-200 bg-slate-50 px-3 py-2.5 text-base font-bold text-slate-600 transition active:scale-95 active:bg-slate-100 sm:px-4 sm:py-3 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            <ModeIcon className="h-5 w-5" />
            <span className="hidden sm:inline">Cambiar modo</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setReportDate(toDateInputValue(new Date()))
              setReportModalOpen(true)
            }}
            aria-label="Reporte de movimientos"
            className="flex select-none items-center gap-2 rounded-full border-2 border-slate-200 bg-slate-50 px-3 py-2.5 text-base font-bold text-slate-600 transition active:scale-95 active:bg-slate-100 sm:px-4 sm:py-3 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            <IconFileText className="h-5 w-5" />
            <span className="hidden sm:inline">Reporte</span>
            {todayRecords.length > 0 ? ` · ${todayRecords.length}` : ''}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Cerrar sesión"
            className="flex select-none items-center gap-2 rounded-full border-2 border-red-100 bg-red-50 px-3 py-2.5 text-base font-bold text-red-600 transition active:scale-95 active:bg-red-100 sm:px-4 sm:py-3 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400"
          >
            <IconLogout className="h-5 w-5" />
            <span className="hidden sm:inline">Cerrar sesión</span>
          </button>
        </div>
      </div>

      {!selectedPicking ? (
        /* ================= Selector de picking ================= */
        <section className="panel-glass">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${modeAccent.iconBg} ${modeAccent.iconText}`}>
                <IconSearch className="h-4 w-4" />
              </span>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">
                ¿Qué picking vas a surtir?
              </h2>
            </span>
            <span className="text-sm font-bold text-slate-400 dark:text-slate-500">
              {filteredPickings.length} {filteredPickings.length === 1 ? 'pendiente' : 'pendientes'}
            </span>
          </div>
          <p className="mb-4 text-base font-medium text-slate-500 sm:mb-6 dark:text-slate-400">
            Búscalo, escanéalo o elígelo de la lista.
          </p>

          <div className="relative mb-4 sm:mb-5">
            <IconSearch className="pointer-events-none absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ej. AG/PICKCOM/00171 o el número de orden"
              className={`w-full rounded-2xl border-2 border-slate-200 bg-slate-50 py-3.5 pl-14 pr-4 font-mono text-lg sm:py-4 sm:text-xl font-medium text-slate-800 placeholder:font-sans placeholder:text-slate-400 transition focus:bg-white focus:outline-none focus:ring-4 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-800 ${modeAccent.focusBorder} ${modeAccent.ring}`}
            />
          </div>

          <div className="min-h-0 sm:min-h-96 flex-1 space-y-3 sm:space-y-4 overflow-y-auto">
            {pickingsLoading ? (
              <div className="empty-state">
                <IconLoader className="h-8 w-8 animate-spin" />
                <p className="text-base font-medium">Cargando pickings pendientes desde Odoo…</p>
              </div>
            ) : pickingsError ? (
              <div className="error-state">
                <IconAlert className="h-8 w-8" />
                <p className="text-base font-medium">{pickingsError}</p>
                <button
                  type="button"
                  onClick={() => loadPickings(mode)}
                  className="btn-retry"
                >
                  Reintentar
                </button>
              </div>
            ) : filteredPickings.length === 0 ? (
              <div className="empty-state">
                {query ? <IconSearch className="h-8 w-8" /> : <IconCheck className="h-8 w-8" />}
                <p className="text-base font-medium">
                  {query ? `No se encontraron resultados para "${query}"` : 'No hay pickings pendientes'}
                </p>
              </div>
            ) : (
              filteredPickings.map((picking) => (
                <button
                  key={picking.id}
                  type="button"
                  onClick={() => {
                    // nunca entrar a un picking con el filtro del anterior puesto
                    setLineQuery('')
                    setSelectedPicking(picking)
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl border-2 border-transparent bg-slate-50 p-3.5 text-left shadow-sm transition active:scale-[0.98] active:border-slate-300 sm:gap-4 sm:p-5 dark:bg-slate-800/70"
                >
                  <span
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br text-white shadow-sm sm:h-14 sm:w-14 ${modeAccent.gradient}`}
                  >
                    <ModeIcon className="h-6 w-6 sm:h-7 sm:w-7" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-lg font-bold text-slate-800 dark:text-slate-100">{picking.name}</span>
                    <span className="mt-1 block truncate text-sm text-slate-500 dark:text-slate-400">
                      Origen: {picking.origin || '—'}
                    </span>
                  </span>
                  <PickingStatePill state={picking.state} />
                  <IconChevronRight className="icon-chevron" />
                </button>
              ))
            )}
          </div>
        </section>
      ) : (
        /* ================= Detalle del picking ================= */
        <section className="panel-glass">
          <div className="mb-4 flex items-center justify-between gap-2 sm:mb-5">
            <button
              type="button"
              onClick={resetWorkspace}
              className="flex shrink-0 select-none items-center gap-2 rounded-full border-2 border-slate-200 bg-slate-50 px-3 py-2.5 text-base font-bold text-slate-600 transition active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <IconArrowLeft className="h-4 w-4" />
              Volver
            </button>
            <div className="min-w-0 flex-1 px-1 text-center sm:px-4">
              <p className="truncate font-mono text-lg sm:text-xl font-bold text-slate-800 dark:text-slate-100">{selectedPicking.name}</p>
              <p className="truncate text-sm text-slate-500 dark:text-slate-400">Origen: {selectedPicking.origin || '—'}</p>
            </div>
            <button
              type="button"
              onClick={() => setCancelConfirmOpen(true)}
              aria-label="Cancelar picking"
              className="flex shrink-0 select-none items-center gap-2 rounded-full border-2 border-red-200 bg-red-50 px-3 py-2.5 text-base font-bold text-red-600 transition active:scale-95 dark:border-red-900 dark:bg-red-950 dark:text-red-400"
            >
              <IconXCircle className="h-4 w-4" />
              <span className="hidden sm:inline">Cancelar</span>
            </button>
          </div>

          {!linesLoading && !linesError && (
            <div className="mb-4 flex flex-wrap items-center gap-2 sm:mb-5">
              <button
                type="button"
                onClick={handleCheckAvailability}
                disabled={checkingAvailability}
                className="flex shrink-0 select-none items-center gap-2 rounded-full border-2 border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-600 transition active:scale-95 disabled:pointer-events-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <IconRefresh className={checkingAvailability ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
                {checkingAvailability ? 'Verificando en Odoo…' : 'Verificar disponibilidad'}
              </button>
              {availabilityMessage && (
                <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">{availabilityMessage}</span>
              )}
            </div>
          )}

          {!linesLoading && !linesError && lineSummary.total > 0 && (
            <p className="mb-2 shrink-0 text-sm font-bold text-slate-500 dark:text-slate-400">
              Según Odoo · Capturadas {lineSummary.capturadas} de {lineSummary.total} líneas
            </p>
          )}

          {!linesLoading && !linesError && lineSummary.total > 0 && (
            <div className="mb-4 grid shrink-0 grid-cols-3 gap-2 sm:mb-5 sm:gap-3">
              <div className="flex items-center gap-2.5 overflow-hidden rounded-2xl bg-linear-to-br from-emerald-500 to-emerald-600 px-3 py-3 shadow-md shadow-emerald-600/25 sm:gap-3 sm:px-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/20 text-white sm:h-9 sm:w-9">
                  <IconCheck className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-mono text-xl font-extrabold tabular-nums leading-none text-white sm:text-2xl">
                    {lineSummary.completas}
                  </span>
                  <span className="mt-1 block truncate text-xs font-bold text-emerald-50 sm:text-sm">Disponibles</span>
                </span>
              </div>
              <div className="flex items-center gap-2.5 overflow-hidden rounded-2xl bg-linear-to-br from-amber-500 to-amber-600 px-3 py-3 shadow-md shadow-amber-600/25 sm:gap-3 sm:px-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/20 text-white sm:h-9 sm:w-9">
                  <IconAlert className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-mono text-xl font-extrabold tabular-nums leading-none text-white sm:text-2xl">
                    {lineSummary.parciales}
                  </span>
                  <span className="mt-1 block truncate text-xs font-bold text-amber-50 sm:text-sm">Parciales</span>
                </span>
              </div>
              <div className="flex items-center gap-2.5 overflow-hidden rounded-2xl bg-linear-to-br from-red-500 to-red-600 px-3 py-3 shadow-md shadow-red-600/25 sm:gap-3 sm:px-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/20 text-white sm:h-9 sm:w-9">
                  <IconXCircle className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-mono text-xl font-extrabold tabular-nums leading-none text-white sm:text-2xl">
                    {lineSummary.sinStock}
                  </span>
                  <span className="mt-1 block truncate text-xs font-bold text-red-50 sm:text-sm">Sin stock</span>
                </span>
              </div>
            </div>
          )}

          {!linesLoading && !linesError && lines.length > LINE_SEARCH_THRESHOLD && (
            <div className="relative mb-3 shrink-0 sm:mb-4">
              <IconSearch className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={lineQuery}
                onChange={(e) => setLineQuery(e.target.value)}
                placeholder="Buscar componente por nombre o código"
                className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 py-3 pl-12 pr-11 text-base font-medium text-slate-800 transition focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800 dark:focus:ring-indigo-950"
              />
              {lineQuery && (
                <button
                  type="button"
                  aria-label="Quitar filtro"
                  onClick={() => setLineQuery('')}
                  className="absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-slate-200 text-slate-600 active:scale-95 dark:bg-slate-700 dark:text-slate-300"
                >
                  <IconX className="h-4 w-4" />
                </button>
              )}
            </div>
          )}

          {/* aviso de que hay líneas escondidas: el operador no debe creer que el picking es más chico */}
          {!linesLoading && !linesError && lineQuery.trim() !== '' && (
            <p className="mb-3 shrink-0 rounded-2xl bg-indigo-50 px-3 py-2 text-sm font-bold text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
              Mostrando {filteredLines.length} de {lines.length} — el filtro solo esconde líneas, al confirmar se surte
              el picking completo.
            </p>
          )}

          <div className="flex-1 space-y-3 sm:space-y-4 overflow-y-auto">
            {linesLoading ? (
              <div className="empty-state">
                <IconLoader className="h-8 w-8 animate-spin" />
                <p className="text-base font-medium">Un momento, buscando los detalles…</p>
              </div>
            ) : linesError ? (
              <div className="error-state">
                <IconAlert className="h-8 w-8" />
                <p className="text-base font-medium">{linesError}</p>
                <button
                  type="button"
                  onClick={() => loadLines(selectedPicking.id)}
                  className="btn-retry"
                >
                  Reintentar
                </button>
              </div>
            ) : filteredLines.length === 0 ? (
              <div className="empty-state">
                <IconSearch className="h-8 w-8" />
                <p className="text-base font-medium">No hay componentes que coincidan con "{lineQuery.trim()}"</p>
                <button type="button" onClick={() => setLineQuery('')} className="btn-retry">
                  Ver todos
                </button>
              </div>
            ) : (
              filteredLines.map((line) => (
                <div
                  key={line.moveId}
                  className={`flex w-full flex-col gap-3 rounded-2xl border-l-4 bg-slate-50 p-3.5 shadow-sm sm:flex-row sm:items-center sm:gap-4 sm:p-5 dark:bg-slate-800/70 ${lineAccentBorder(line)}`}
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <ProductThumb
                      productId={line.productId}
                      className="h-14 w-14 shadow-sm sm:h-16 sm:w-16"
                      onZoom={() => setZoomedProduct({ productId: line.productId, nombre: line.nombre })}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-lg font-bold text-slate-800 dark:text-slate-100">{line.nombre}</span>
                      <span className="mt-1 block truncate font-mono text-sm text-slate-500 dark:text-slate-400">
                        {line.interna || 'Sin código'} · Pide {formatQty(line.demandedQty, line.unidad)} {line.unidad}
                      </span>
                      {mode === 'componentes' && (
                        <span
                          className={`mt-1 flex items-center gap-1 truncate text-sm font-semibold ${
                            line.ubicacion ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          <IconMapPin className="h-3.5 w-3.5 shrink-0" />
                          {line.ubicacion ?? (line.qty <= 0 ? 'Sin stock en almacén' : 'Sin ubicación específica')}
                        </span>
                      )}
                      <span className="mt-1 block">
                        <LineQtyPill
                          qty={line.qty}
                          demandedQty={line.demandedQty}
                          disponible={lineCeiling(line)}
                          unidad={line.unidad}
                          sinStockLibre={line.extraLot?.sinStockLibre}
                        />
                      </span>
                      {(line.lots.length > 0 || line.extraLot) && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {line.lots.map((lot) => (
                            <span
                              key={lot.lotId}
                              className="inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 font-mono text-xs font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                            >
                              Lote {lot.lotName}
                            </span>
                          ))}
                          {line.extraLot && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs font-bold ${
                                line.extraLot.sinStockLibre
                                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                  : 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'
                              }`}
                            >
                              Lote {line.extraLot.lotName} (+{formatQty(line.extraLot.qty, line.unidad)})
                              <button
                                type="button"
                                aria-label="Quitar lote elegido"
                                onClick={() => removeExtraLot(line)}
                                className="flex h-3 w-3 items-center justify-center"
                              >
                                <IconX className="h-2.5 w-2.5" />
                              </button>
                            </span>
                          )}
                        </span>
                      )}
                      {line.reservedQty < line.demandedQty && (
                        <button
                          type="button"
                          onClick={() => openLotPicker(line)}
                          className="mt-1 inline-block text-sm font-bold text-indigo-600 underline-offset-2 active:underline dark:text-indigo-300"
                        >
                          {line.extraLot ? 'Cambiar lote' : 'Elegir lote para completar'}
                        </button>
                      )}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center justify-end gap-2.5 sm:justify-normal">
                    <button
                      type="button"
                      aria-label={`Restar de ${line.nombre}`}
                      onClick={() => adjustLineQty(line, -stepFor(line.unidad))}
                      disabled={line.qty <= 0}
                      className="flex h-11 w-11 select-none items-center justify-center rounded-full border-2 border-slate-200 bg-white text-slate-700 shadow-sm transition active:scale-90 active:border-red-500 active:bg-red-50 active:text-red-600 disabled:pointer-events-none disabled:opacity-30 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <IconMinus className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openQtyEditor(line)}
                      className="min-w-20 rounded-2xl border-2 border-slate-200 bg-white px-3 py-2.5 text-center font-mono text-2xl font-extrabold tabular-nums text-slate-800 shadow-sm transition active:scale-95 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {formatQty(line.qty, line.unidad)}
                    </button>
                    <button
                      type="button"
                      aria-label={`Sumar a ${line.nombre}`}
                      onClick={() => adjustLineQty(line, stepFor(line.unidad))}
                      disabled={line.qty >= lineCeiling(line)}
                      className="flex h-11 w-11 select-none items-center justify-center rounded-full border-2 border-slate-200 bg-white text-slate-700 shadow-sm transition active:scale-90 active:border-emerald-500 active:bg-emerald-50 active:text-emerald-600 disabled:pointer-events-none disabled:opacity-30 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <IconPlus className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirmButtonPress}
            className="mt-5 flex w-full shrink-0 select-none items-center justify-center gap-2.5 rounded-full bg-linear-to-b from-emerald-500 to-emerald-600 py-5 text-2xl font-extrabold text-white shadow-lg shadow-emerald-600/30 transition active:scale-95 disabled:pointer-events-none disabled:bg-slate-300 disabled:bg-none disabled:text-slate-500 disabled:shadow-none dark:disabled:bg-slate-700 dark:disabled:text-slate-400"
          >
            {submitting ? <IconLoader className="h-6.5 w-6.5 animate-spin" /> : <IconCheck className="h-6.5 w-6.5" />}
            {submitting ? 'Enviando a Odoo…' : modeInfo.verbo}
          </button>
        </section>
      )}

      {/* Ventana de cantidad: aparece al tocar el número de una línea */}
      {liveEditingLine && (
        <div className="modal-backdrop" onClick={closeQtyEditor}>
          <div
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-2xl font-bold tracking-tight text-slate-800 dark:text-slate-100">¿Cuánto vas a surtir?</h2>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={closeQtyEditor}
                className="btn-close"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-6 flex items-center gap-3">
              <ProductThumb
                productId={liveEditingLine.productId}
                className="h-14 w-14"
                onZoom={() => setZoomedProduct({ productId: liveEditingLine.productId, nombre: liveEditingLine.nombre })}
              />
              <div className="min-w-0">
                <p className="truncate text-xl font-bold text-slate-800 dark:text-slate-100">{liveEditingLine.nombre}</p>
                <p className="mt-1 font-mono text-base text-slate-500 dark:text-slate-400">
                  Pide {formatQty(liveEditingLine.demandedQty, liveEditingLine.unidad)} {liveEditingLine.unidad} · Disponible{' '}
                  {formatQty(lineCeiling(liveEditingLine), liveEditingLine.unidad)} {liveEditingLine.unidad}
                </p>
              </div>
            </div>

            <div className="mb-3 flex items-center justify-center gap-3 sm:gap-8">
              <button
                type="button"
                aria-label={`Restar ${mainStep} ${unidad}`}
                onClick={() => adjustLineQty(liveEditingLine, -mainStep)}
                disabled={currentDraftQty <= 0}
                className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full border-2 border-slate-300 bg-slate-50 text-slate-700 transition active:scale-90 active:border-red-500 active:bg-red-50 active:text-red-600 disabled:pointer-events-none disabled:opacity-30 sm:h-16 sm:w-16 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:active:bg-red-950"
              >
                <IconMinus className="h-6 w-6 sm:h-7 sm:w-7" />
              </button>
              <div className="flex min-w-0 items-baseline justify-center gap-1.5 text-center">
                <input
                  ref={qtyInputRef}
                  type="text"
                  inputMode={unidad === 'm' ? 'decimal' : 'numeric'}
                  pattern={unidad === 'm' ? '[0-9]*[.,]?[0-9]*' : '[0-9]*'}
                  autoComplete="off"
                  aria-label={`Cantidad en ${unidad}`}
                  value={qtyDraft ?? formatQty(currentDraftQty, unidad)}
                  onFocus={(e) => {
                    setQtyDraft(String(currentDraftQty))
                    e.target.select()
                  }}
                  onChange={(e) => handleQtyInputChange(e.target.value)}
                  onBlur={commitQtyDraft}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                  }}
                  className="w-28 rounded-xl bg-transparent text-center font-mono text-5xl font-extrabold tabular-nums text-slate-800 transition focus:bg-indigo-50 focus:outline-none focus:ring-4 focus:ring-indigo-100 sm:w-40 sm:text-7xl dark:text-slate-100 dark:focus:bg-indigo-950 dark:focus:ring-indigo-950"
                />
                <span className="text-xl font-semibold text-slate-400 dark:text-slate-500">{unidad}</span>
              </div>
              <button
                type="button"
                aria-label={`Sumar ${mainStep} ${unidad}`}
                onClick={() => adjustLineQty(liveEditingLine, mainStep)}
                disabled={atReservedCeiling}
                className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full border-2 border-slate-300 bg-slate-50 text-slate-700 transition active:scale-90 active:border-emerald-500 active:bg-emerald-50 active:text-emerald-600 disabled:pointer-events-none disabled:opacity-30 sm:h-16 sm:w-16 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:active:bg-emerald-950"
              >
                <IconPlus className="h-6 w-6 sm:h-7 sm:w-7" />
              </button>
            </div>
            <p className="mb-6 text-center text-sm text-slate-400 dark:text-slate-500">Toca el número para escribirlo con el teclado</p>

            {lineCeiling(liveEditingLine) < liveEditingLine.demandedQty && (
              <div className="mb-4 flex flex-col gap-2 rounded-2xl bg-amber-50 p-3 text-base font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                <span className="flex items-center gap-2">
                  <IconAlert className="h-4.5 w-4.5 shrink-0" />
                  Faltan {formatQty(liveEditingLine.demandedQty - lineCeiling(liveEditingLine), unidad)} {unidad} por cubrir
                </span>
                <button
                  type="button"
                  onClick={() => openLotPicker(liveEditingLine)}
                  className="self-start rounded-full bg-amber-100 px-3.5 py-1.5 text-sm font-bold text-amber-800 transition active:scale-95 dark:bg-amber-900 dark:text-amber-200"
                >
                  {liveEditingLine.extraLot ? 'Cambiar lote elegido' : 'Elegir lote'}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={closeQtyEditor}
              className="flex w-full select-none items-center justify-center gap-2.5 rounded-full bg-linear-to-b from-indigo-500 to-indigo-600 py-4 text-xl font-extrabold text-white shadow-lg shadow-indigo-600/30 transition active:scale-95"
            >
              <IconCheck className="h-6 w-6" />
              Listo
            </button>
          </div>
        </div>
      )}

      {/* Selector de lote */}
      {lotPickerLine && (
        <div className="modal-backdrop" onClick={closeLotPicker}>
          <div
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-2xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">Elegir lote</h2>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={closeLotPicker}
                className="btn-close"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-4 truncate text-base font-semibold text-slate-600 dark:text-slate-300">{lotPickerLine.nombre}</p>

            <div className="max-h-80 space-y-2 overflow-y-auto">
              {lotsLoading ? (
                <div className="empty-state-sm">
                  <IconLoader className="h-7 w-7 animate-spin" />
                  <p className="text-base font-medium">Buscando lotes disponibles…</p>
                </div>
              ) : lotsError ? (
                <div className="flex flex-col items-center justify-center gap-3 py-8 text-center text-red-500 dark:text-red-400">
                  <IconAlert className="h-7 w-7" />
                  <p className="text-base font-medium">{lotsError}</p>
                  <button
                    type="button"
                    onClick={() => openLotPicker(lotPickerLine)}
                    className="btn-retry"
                  >
                    Reintentar
                  </button>
                </div>
              ) : availableLots.length === 0 ? (
                <div className="empty-state-sm">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800">
                    <IconAlert className="h-6 w-6" />
                  </span>
                  <p className="text-base font-medium">Este producto no tiene ningún lote registrado en Odoo</p>
                </div>
              ) : (
                availableLots.map((lot) => {
                  const trulyEmpty = lot.onHand <= 0 // no solo apartado, vacío de verdad
                  return (
                    <button
                      key={lot.lotId}
                      type="button"
                      onClick={() => selectLot(lotPickerLine, lot)}
                      className={`flex w-full items-center justify-between rounded-2xl border-2 border-transparent p-4 text-left transition active:scale-[0.98] active:border-indigo-600 ${
                        trulyEmpty ? 'bg-slate-100/60 dark:bg-slate-800/40' : 'bg-slate-50 dark:bg-slate-800'
                      }`}
                    >
                      <span
                        className={`font-mono font-bold ${trulyEmpty ? 'text-slate-400 dark:text-slate-500' : 'text-slate-800 dark:text-slate-100'}`}
                      >
                        Lote {lot.lotName}
                      </span>
                      {lot.quantity > 0 ? (
                        <span className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                          {formatQty(lot.quantity, lotPickerLine.unidad)} {lotPickerLine.unidad}
                        </span>
                      ) : trulyEmpty ? (
                        <span className="text-sm font-semibold text-red-400 dark:text-red-500">Vacío en Odoo · probable error</span>
                      ) : (
                        <span className="text-sm font-semibold text-amber-500 dark:text-amber-400">Reservado por otro movimiento</span>
                      )}
                    </button>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reporte de movimientos — elige cualquier día con historial, no solo hoy */}
      {reportModalOpen && (
        <div className="modal-backdrop" onClick={() => setReportModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-2xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">Reporte de movimientos</h2>
              <button type="button" aria-label="Cerrar" onClick={() => setReportModalOpen(false)} className="btn-close">
                <IconX className="h-5 w-5" />
              </button>
            </div>
            <label className="mb-1 block text-sm font-bold text-slate-600 dark:text-slate-300">Fecha</label>
            <input
              type="date"
              value={reportDate}
              max={toDateInputValue(new Date())}
              onChange={(e) => setReportDate(e.target.value)}
              className="mb-4 w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-3 text-lg font-medium text-slate-800 transition focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800 dark:focus:ring-indigo-950"
            />
            <p className="mb-5 text-base font-medium text-slate-500 dark:text-slate-400">
              {reportRecords.length > 0
                ? `${reportRecords.length} picking(s) surtido(s) ese día.`
                : 'No hay movimientos guardados en esta tablet para ese día.'}
            </p>
            <button
              type="button"
              disabled={reportRecords.length === 0}
              onClick={() => {
                downloadDailyReport(reportRecords, parseLocalDate(reportDate))
                setReportModalOpen(false)
              }}
              className="flex w-full select-none items-center justify-center gap-2.5 rounded-full bg-linear-to-b from-indigo-500 to-indigo-600 py-4 text-xl font-extrabold text-white shadow-lg shadow-indigo-600/30 transition active:scale-95 disabled:pointer-events-none disabled:bg-slate-300 disabled:bg-none disabled:text-slate-500 disabled:shadow-none dark:disabled:bg-slate-700 dark:disabled:text-slate-400"
            >
              <IconFileText className="h-6 w-6" />
              Descargar PDF
            </button>
          </div>
        </div>
      )}

      {/* Confirmación para cancelar el picking */}
      {cancelConfirmOpen && selectedPicking && (
        <div
          className="modal-backdrop"
          onClick={() => !cancelSubmitting && setCancelConfirmOpen(false)}
        >
          <div
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col items-center text-center">
              <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950 dark:text-red-400">
                <IconXCircle className="h-7 w-7" />
              </span>
              <h2 className="mb-1 text-xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">Cancelar picking</h2>
              <p className="mb-1 font-mono text-base font-bold text-slate-600 dark:text-slate-300">{selectedPicking.name}</p>
              <p className="modal-subtitle-lg">
                Se cancela en Odoo, igual que si lo cancelaras ahí manualmente. Esta acción no se puede deshacer desde la tablet.
              </p>
              {cancelError && (
                <p className="mb-4 flex items-center gap-2 text-base font-bold text-red-500 dark:text-red-400">
                  <IconAlert className="h-4.5 w-4.5 shrink-0" />
                  {cancelError}
                </p>
              )}
              <div className="flex w-full gap-3">
                <button
                  type="button"
                  disabled={cancelSubmitting}
                  onClick={() => setCancelConfirmOpen(false)}
                  className="flex flex-1 select-none items-center justify-center rounded-full border-2 border-slate-200 bg-slate-50 py-3.5 font-bold text-slate-600 transition active:scale-95 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  No, mantenerlo
                </button>
                <button
                  type="button"
                  disabled={cancelSubmitting}
                  onClick={handleCancelPicking}
                  className="flex flex-1 select-none items-center justify-center gap-2 rounded-full bg-red-600 py-3.5 font-bold text-white transition active:scale-95 disabled:pointer-events-none disabled:opacity-60"
                >
                  {cancelSubmitting ? <IconLoader className="h-5 w-5 animate-spin" /> : <IconXCircle className="h-5 w-5" />}
                  Sí, cancelar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Decisión de contrapedido — misma pregunta que el wizard de Odoo al validar con menos de lo pedido */}
      {backorderPrompt && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="flex flex-col items-center text-center">
              <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-400">
                <IconAlert className="h-7 w-7" />
              </span>
              <h2 className="mb-1 text-xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">Faltó surtir algo</h2>
              <p className="mb-1 font-mono text-base font-bold text-slate-600 dark:text-slate-300">{backorderPrompt.record.pickingName}</p>
              <p className="modal-subtitle-lg">
                No se cubrió toda la cantidad pedida. ¿Lo que falta queda pendiente como un picking nuevo (contrapedido), o se da por
                cerrado?
              </p>
              <div className="flex w-full flex-col gap-3">
                <button
                  type="button"
                  disabled={backorderSubmitting}
                  onClick={() => handleBackorderDecision(true)}
                  className="flex w-full select-none items-center justify-center gap-2 rounded-full bg-linear-to-b from-indigo-500 to-indigo-600 py-3.5 font-bold text-white shadow-lg shadow-indigo-600/30 transition active:scale-95 disabled:pointer-events-none disabled:opacity-60"
                >
                  {backorderSubmitting ? <IconLoader className="h-5 w-5 animate-spin" /> : <IconCheck className="h-5 w-5" />}
                  Sí, crear contrapedido
                </button>
                <button
                  type="button"
                  disabled={backorderSubmitting}
                  onClick={() => handleBackorderDecision(false)}
                  className="flex w-full select-none items-center justify-center rounded-full border-2 border-slate-200 bg-slate-50 py-3.5 font-bold text-slate-600 transition active:scale-95 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  No, cerrar sin contrapedido
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Firma de conformidad de quien recibe — obligatoria antes de confirmar, en los dos modos */}
      {signatureModalOpen && (
        <div className="modal-backdrop" onClick={() => !submitting && setSignatureModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-2xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">Firma de recepción</h2>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setSignatureModalOpen(false)}
                className="btn-close"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-4 text-base font-medium text-slate-500 dark:text-slate-400">
              Quien recibe {mode === 'salida_pt' ? 'el producto terminado' : 'los componentes'} escribe su nombre y firma
              aquí antes de confirmar.
            </p>
            <label className="mb-1 block text-sm font-bold text-slate-600 dark:text-slate-300">Nombre de quien recibe</label>
            <input
              type="text"
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
              placeholder="Nombre completo"
              autoFocus
              className="mb-4 w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-3 text-lg font-medium text-slate-800 transition focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800 dark:focus:ring-indigo-950"
            />
            <label className="mb-1 block text-sm font-bold text-slate-600 dark:text-slate-300">Firma</label>
            <SignaturePad hasSignature={signatureDataUrl !== null} onChange={setSignatureDataUrl} />
            <button
              type="button"
              disabled={!receiverName.trim() || !signatureDataUrl || submitting}
              onClick={() => {
                setSignatureModalOpen(false)
                handleConfirmPicking()
              }}
              className="mt-5 flex w-full select-none items-center justify-center gap-2.5 rounded-full bg-linear-to-b from-emerald-500 to-emerald-600 py-4 text-xl font-extrabold text-white shadow-lg shadow-emerald-600/30 transition active:scale-95 disabled:pointer-events-none disabled:bg-slate-300 disabled:bg-none disabled:text-slate-500 disabled:shadow-none dark:disabled:bg-slate-700 dark:disabled:text-slate-400"
            >
              {submitting ? <IconLoader className="h-6 w-6 animate-spin" /> : <IconCheck className="h-6 w-6" />}
              {submitting ? 'Enviando a Odoo…' : 'Confirmar entrega'}
            </button>
          </div>
        </div>
      )}

      {/* Imagen del producto en grande */}
      {zoomedProduct && (
        <ZoomedProductModal
          productId={zoomedProduct.productId}
          nombre={zoomedProduct.nombre}
          onClose={() => setZoomedProduct(null)}
        />
      )}

      {/* Confirmación / error */}
      <div
        className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 transition-opacity sm:p-6 ${
          toast.visible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div
          className={`relative flex w-full max-w-sm flex-col items-center gap-3.5 overflow-hidden rounded-4xl border border-slate-200/70 bg-white p-6 shadow-2xl transition-transform sm:p-9 dark:border-slate-800 dark:bg-slate-900 ${
            toast.visible ? 'scale-100' : 'scale-90'
          }`}
        >
          {toast.status === 'success' ? (
            <>
              <span className="pointer-events-none absolute -left-6 -top-6 h-24 w-24 rounded-full bg-emerald-300/25 blur-2xl dark:bg-emerald-600/15" />
              <span className="pointer-events-none absolute -bottom-8 -right-6 h-28 w-28 rounded-full bg-sky-300/25 blur-2xl dark:bg-sky-600/15" />
              <span className="relative flex h-18 w-18 items-center justify-center rounded-full bg-linear-to-br from-emerald-400 to-emerald-600 text-white shadow-lg shadow-emerald-600/30">
                <IconCheck className="h-8 w-8" />
              </span>
              <p className="relative text-2xl font-extrabold text-slate-800 dark:text-slate-100">
                Surtido confirmado
              </p>
              <p className="relative -mt-2 font-mono text-base font-medium text-slate-500 dark:text-slate-400">
                {toast.pickingName} confirmado en Odoo
              </p>
              <div className="relative max-h-40 w-full space-y-1 overflow-y-auto text-left">
                {toast.lines.map((line) => (
                  <p key={line} className="truncate text-base text-slate-500 dark:text-slate-400">
                    {line}
                  </p>
                ))}
              </div>
              {toast.skipped.length > 0 && (
                <div className="relative w-full rounded-2xl bg-amber-50 p-3 text-left dark:bg-amber-950/40">
                  <p className="flex items-center gap-1.5 text-sm font-bold text-amber-700 dark:text-amber-400">
                    <IconAlert className="h-3.5 w-3.5 shrink-0" />
                    Sin lote o sin stock disponible, quedaron pendientes:
                  </p>
                  {toast.skipped.map((name) => (
                    <p key={name} className="mt-1 truncate text-sm text-amber-700 dark:text-amber-400">
                      {name}
                    </p>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setToast((t) => ({ ...t, visible: false }))}
                className="absolute right-4 top-4 flex h-8 w-8 select-none items-center justify-center rounded-full text-slate-400 transition active:scale-90 active:bg-slate-100 dark:active:bg-slate-800"
              >
                <IconX className="h-4.5 w-4.5" />
              </button>
              <span className="flex h-18 w-18 items-center justify-center rounded-full bg-linear-to-br from-red-400 to-red-600 text-white shadow-lg shadow-red-600/30">
                <IconAlert className="h-8 w-8" />
              </span>
              {(() => {
                const { headline, detail } = friendlyConfirmError(toast.message ?? '')
                return (
                  <>
                    <p className="text-lg font-extrabold leading-snug text-slate-800 dark:text-slate-100">{headline}</p>
                    {detail && detail !== headline && (
                      <p className="-mt-1 max-h-24 overflow-y-auto text-center text-sm font-medium text-slate-400 dark:text-slate-500">
                        {detail}
                      </p>
                    )}
                  </>
                )
              })()}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
