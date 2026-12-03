import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { Employee, PickingLine, PickingMode, Unidad, WithdrawalRecord } from '../types'
import { PICKING_MODE_INFO } from '../types'

// mismos acentos que PICKING_MODE_ACCENT en types.ts
const BRAND_INDIGO: [number, number, number] = [79, 70, 229]
const BRAND_AMBER: [number, number, number] = [180, 83, 9]
const MODE_TEXT_COLOR: Record<PickingMode, [number, number, number]> = {
  componentes: BRAND_INDIGO,
  salida_pt: BRAND_AMBER,
}

const HISTORY_KEY = 'retiro-inventario:historial'
export const IDLE_LOGOUT_MS = 5 * 60 * 1000
const AUTH_EMPLOYEE_KEY = 'retiro-inventario:auth-employee'

export function loadStoredEmployee(): Employee | null {
  try {
    const raw = sessionStorage.getItem(AUTH_EMPLOYEE_KEY)
    return raw ? (JSON.parse(raw) as Employee) : null
  } catch {
    return null
  }
}

export function saveStoredEmployee(employee: Employee | null) {
  try {
    if (employee) sessionStorage.setItem(AUTH_EMPLOYEE_KEY, JSON.stringify(employee))
    else sessionStorage.removeItem(AUTH_EMPLOYEE_KEY)
  } catch {
    // sin almacenamiento disponible: si se recarga la página, tocará volver a meter el PIN
  }
}

export function loadHistory(): WithdrawalRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    return raw ? (JSON.parse(raw) as WithdrawalRecord[]) : []
  } catch {
    return []
  }
}

export function saveHistory(history: WithdrawalRecord[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history))
  } catch {
    // almacenamiento no disponible: el reporte de hoy simplemente no persistirá
  }
}

/** "2026-09-30" -> Date local a medianoche, sin el corrimiento de zona horaria que da `new Date(string)`. */
export function parseLocalDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** Date -> "2026-09-30" en hora local (para <input type="date"> y nombres de archivo). */
export function toDateInputValue(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function isSameDay(timestamp: number, reference: Date) {
  const d = new Date(timestamp)
  return (
    d.getFullYear() === reference.getFullYear() &&
    d.getMonth() === reference.getMonth() &&
    d.getDate() === reference.getDate()
  )
}

export function downloadDailyReport(records: WithdrawalRecord[], forDate: Date = new Date()) {
  const today = forDate
  const generatedAt = new Date()
  const doc = new jsPDF({ orientation: 'landscape' }) // vertical partía los nombres de producto a media palabra
  const pageWidth = doc.internal.pageSize.getWidth()

  doc.setFillColor(...BRAND_INDIGO)
  doc.rect(0, 0, pageWidth, 26, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  const org = import.meta.env.VITE_ORG_NAME ?? ''
  doc.text(org ? `${org.toUpperCase()} · ALMACÉN` : 'ALMACÉN', 14, 10)
  doc.setFontSize(15)
  doc.text('Reporte de Movimientos de Inventario', 14, 19)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  const dateLabel = today.toLocaleDateString('es-ES', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
  doc.text(dateLabel, pageWidth - 14, 19, { align: 'right' })

  const flatRows = records.flatMap((record) => record.lines.map((line) => ({ record, line })))

  const rows = flatRows.map(({ record, line }) => [
    new Date(record.timestamp).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
    record.employeeNombre,
    PICKING_MODE_INFO[record.mode]?.label ?? record.mode,
    record.pickingName,
    line.nombre,
    line.interna || '—',
    `${formatQty(line.qty, line.unidad)} ${line.unidad}`,
    record.receiverName || '—',
    '',
  ])

  const MODE_COL = 2
  const SIGNATURE_COL = 8

  autoTable(doc, {
    startY: 34,
    head: [['Hora', 'Empleado', 'Tipo', 'Picking', 'Producto', 'Código', 'Cantidad', 'Recibió', 'Firma']],
    body: rows,
    styles: { fontSize: 8, cellPadding: 3, minCellHeight: 11, lineColor: [228, 229, 235], lineWidth: 0.1 },
    headStyles: { fillColor: BRAND_INDIGO, textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [247, 247, 252] },
    columnStyles: {
      0: { cellWidth: 14 },
      1: { cellWidth: 20 },
      2: { cellWidth: 28 },
      3: { cellWidth: 26 },
      5: { cellWidth: 24 },
      6: { cellWidth: 20, halign: 'right' },
      7: { cellWidth: 22 },
      [SIGNATURE_COL]: { cellWidth: 26 },
    },
    didParseCell: (data) => {
      if (data.section !== 'body' || data.column.index !== MODE_COL) return
      const mode = flatRows[data.row.index]?.record.mode
      data.cell.styles.textColor = mode ? MODE_TEXT_COLOR[mode] : BRAND_INDIGO
      data.cell.styles.fontStyle = 'bold'
    },
    didDrawCell: (data) => {
      if (data.section !== 'body' || data.column.index !== SIGNATURE_COL) return
      const signature = flatRows[data.row.index]?.record.signatureDataUrl
      if (!signature) return
      const height = Math.min(data.cell.height - 2, 7)
      const width = Math.min(data.cell.width - 2, height * 2.8)
      doc.addImage(signature, 'PNG', data.cell.x + 1, data.cell.y + (data.cell.height - height) / 2, width, height)
    },
  })

  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY
  const totalItems = records.reduce((sum, r) => sum + r.lines.length, 0)
  const uniqueProducts = new Set(flatRows.map((r) => r.line.interna || r.line.nombre)).size

  const boxY = finalY + 8
  const boxHeight = 20
  doc.setFillColor(247, 247, 252)
  doc.setDrawColor(...BRAND_INDIGO)
  doc.setLineWidth(0.4)
  doc.roundedRect(14, boxY, pageWidth - 28, boxHeight, 2, 2, 'FD')

  const stats: [string, string][] = [
    ['Pickings surtidos', String(records.length)],
    ['Líneas totales', String(totalItems)],
    ['Productos distintos', String(uniqueProducts)],
  ]
  const statWidth = (pageWidth - 28) / stats.length
  stats.forEach(([label, value], i) => {
    const x = 14 + statWidth * i + statWidth / 2
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(14)
    doc.setTextColor(...BRAND_INDIGO)
    doc.text(value, x, boxY + 10, { align: 'center' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(110)
    doc.text(label, x, boxY + 16, { align: 'center' })
  })

  const pageCount = doc.getNumberOfPages()
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i)
    const pageHeight = doc.internal.pageSize.getHeight()
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(150)
    doc.text(`Generado el ${generatedAt.toLocaleString('es-ES')}`, 14, pageHeight - 8)
    doc.text(`Página ${i} de ${pageCount}`, pageWidth - 14, pageHeight - 8, { align: 'right' })
  }

  doc.save(`movimientos-${toDateInputValue(today)}.pdf`)
}

/**
 * Devuelve la firma con el nombre de quien recibió y la fecha escritos debajo del trazo.
 *
 * El comprobante que imprime Odoo ("Movimiento interno AG/PICKCOM/…") solo saca la imagen de la
 * firma — el nombre queda en la pestaña Nota del picking, que ese reporte no imprime. Metiéndolo
 * dentro del PNG aparece en el papel sin tener que tocar el reporte de Odoo.
 *
 * Si algo falla al componer, regresa la firma tal cual: vale más entregarla sin el nombre que
 * quedarnos sin firma.
 */
export function stampSignature(signatureDataUrl: string, receiverName: string, when: Date = new Date()): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const FOOTER_HEIGHT = 56
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height + FOOTER_HEIGHT
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(signatureDataUrl)
        return
      }

      // el trazo viene con fondo transparente; sobre blanco se lee igual en pantalla que impreso
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0)

      const margin = 24
      ctx.strokeStyle = '#94a3b8'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(margin, img.height + 0.5)
      ctx.lineTo(canvas.width - margin, img.height + 0.5)
      ctx.stroke()

      ctx.textAlign = 'center'
      ctx.fillStyle = '#1e293b'
      ctx.font = 'bold 20px Helvetica, Arial, sans-serif'
      ctx.fillText(`Recibido por: ${receiverName}`, canvas.width / 2, img.height + 27)

      ctx.fillStyle = '#64748b'
      ctx.font = '16px Helvetica, Arial, sans-serif'
      ctx.fillText(
        when.toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        canvas.width / 2,
        img.height + 48,
      )

      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => resolve(signatureDataUrl)
    img.src = signatureDataUrl
  })
}

export function round1(value: number) {
  return Math.round(value * 10) / 10
}

export function formatQty(value: number, unidad: Unidad) {
  return unidad === 'm' ? value.toFixed(1) : String(value)
}

export function stepFor(unidad: Unidad) {
  return unidad === 'm' ? 0.5 : 1
}

/**
 * Traduce los errores técnicos que manda Odoo a algo que un operador de piso pueda entender
 * y accionar, sin esconder el detalle real (se muestra abajo, chico, por si hay que reportarlo).
 */
export function friendlyConfirmError(raw: string): { headline: string; detail: string } {
  if (/ninguno de estos componentes tiene lote o stock disponible/i.test(raw)) {
    return {
      headline: 'Ninguno de estos componentes tiene lote o stock disponible en Odoo. Repórtalos para que revisen el inventario.',
      detail: raw,
    }
  }
  if (/would become negative|negative stock is not allowed|quedar[ií]a en negativo/i.test(raw)) {
    return {
      headline: 'Ese producto no tiene stock registrado en Odoo ahí. Repórtalo para que revisen el inventario.',
      detail: raw,
    }
  }
  if (/número de serie o lote|no tiene lote disponible/i.test(raw)) {
    return {
      headline: 'Falta asignar un lote en Odoo para uno o más productos de este picking.',
      detail: raw,
    }
  }
  if (/no respondió a tiempo|sandbox puede estar inactivo/i.test(raw)) {
    return {
      headline: 'Odoo está tardando más de lo normal (puede estar despertando el sandbox). Espera un momento e inténtalo otra vez.',
      detail: raw,
    }
  }
  if (/sesión inválida|expirada/i.test(raw)) {
    return {
      headline: 'Tu sesión expiró. Vuelve a entrar con tu PIN e inténtalo otra vez.',
      detail: raw,
    }
  }
  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    return {
      headline: 'No se pudo conectar con el servidor. Revisa que la tablet tenga Wi-Fi y vuelve a intentar.',
      detail: raw,
    }
  }
  return {
    headline: 'Odoo no dejó confirmar este movimiento.',
    detail: raw,
  }
}

/** Tope real editable para una línea: lo reservado por Odoo más lo que el operador haya agregado eligiendo lote. */
export function lineCeiling(line: PickingLine) {
  return line.reservedQty + (line.extraLot?.qty ?? 0)
}

/** Franja de color a la izquierda de cada línea — el mismo semáforo que ya usa LineQtyPill, para que el estado se vea sin tener que leer nada. */
export function lineAccentBorder(line: PickingLine): string {
  // rojo solo cuando Odoo no tiene nada; gris es "aún no la capturo", que no es lo mismo
  if (lineCeiling(line) <= 0) return 'border-l-red-400 dark:border-l-red-600'
  if (line.qty <= 0) return 'border-l-slate-300 dark:border-l-slate-600'
  if (line.qty < line.demandedQty) return 'border-l-amber-400 dark:border-l-amber-600'
  return 'border-l-emerald-400 dark:border-l-emerald-600'
}

export function greeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Buenos días'
  if (hour < 19) return 'Buenas tardes'
  return 'Buenas noches'
}

const EMPLOYEE_COLORS = ['#4f46e5', '#0ea5e9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6']

export function colorForEmployee(id: number) {
  return EMPLOYEE_COLORS[id % EMPLOYEE_COLORS.length]
}

export function initials(name: string) {
  return name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}
