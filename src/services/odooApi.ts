import type { AvailableLot, PickingLine, PickingMode, PickingSummary, ProductSearchResult, ProductStock } from '../types'

// sin VITE_API_URL, se deduce del host de la página — funciona igual en la tablet sin IP fija
const API_URL = import.meta.env.VITE_API_URL ?? `${window.location.protocol}//${window.location.hostname}:3001`

const TOKEN_KEY = 'retiro-inventario:token'

// sessionStorage, no localStorage: sobrevive un refresh pero se olvida al cerrar la pestaña
let authToken: string | null = (() => {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
})()

let onUnauthorized: (() => void) | null = null

export function setAuthToken(token: string | null) {
  authToken = token
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // sin almacenamiento disponible: la sesión solo dura mientras la pestaña siga abierta
  }
}

/** Se llama cuando el backend rechaza la sesión (expiró o el servidor se reinició) para regresar al login. */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler
}

function authHeaders(): Record<string, string> {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {}
}

async function parseErrorOrThrow(res: Response, fallback: string): Promise<never> {
  if (res.status === 401 && onUnauthorized) onUnauthorized()
  const body = await res.json().catch(() => null)
  throw new Error(body?.error ?? fallback)
}

export async function loginWithPin(pin: string): Promise<{ id: number; nombre: string }> {
  const res = await fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo iniciar sesión')
  const data = await res.json()
  setAuthToken(data.token)
  return { id: data.id, nombre: data.nombre }
}

export async function logout(): Promise<void> {
  const token = authToken
  setAuthToken(null)
  if (!token) return
  try {
    await fetch(`${API_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
  } catch {
    // no importa si falla — la sesión ya se borró localmente
  }
}

export async function verifyMasterPin(masterPin: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/auth/verify-master`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ masterPin }),
  })
  if (!res.ok) return parseErrorOrThrow(res, 'PIN maestro incorrecto')
}

export async function resetPin(masterPin: string, newPin: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/auth/reset-pin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ masterPin, newPin }),
  })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo cambiar el PIN')
}

export async function fetchPendingPickings(mode: PickingMode): Promise<PickingSummary[]> {
  const res = await fetch(`${API_URL}/api/pickings?mode=${mode}`, { headers: authHeaders() })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo cargar la lista de pickings')
  return res.json()
}

export async function fetchPickingLines(pickingId: number): Promise<PickingLine[]> {
  const res = await fetch(`${API_URL}/api/pickings/${pickingId}/lines`, { headers: authHeaders() })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo cargar el detalle del picking')
  const data = await res.json()
  return data.map((line: Omit<PickingLine, 'extraLot'>) => ({ ...line, extraLot: null }))
}

export async function fetchAvailableLots(pickingId: number, moveId: number): Promise<AvailableLot[]> {
  const res = await fetch(`${API_URL}/api/pickings/${pickingId}/lines/${moveId}/available-lots`, { headers: authHeaders() })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudieron obtener los lotes disponibles')
  return res.json()
}

export function productImageUrl(productId: number, size: 'thumb' | 'large' = 'thumb'): string {
  return `${API_URL}/api/products/${productId}/image${size === 'large' ? '?size=large' : ''}`
}

export async function searchProducts(query: string): Promise<ProductSearchResult[]> {
  const res = await fetch(`${API_URL}/api/products/search?q=${encodeURIComponent(query)}`, { headers: authHeaders() })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo buscar el producto')
  return res.json()
}

export async function fetchProductStock(productId: number): Promise<ProductStock> {
  const res = await fetch(`${API_URL}/api/products/${productId}/stock`, { headers: authHeaders() })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo consultar el stock del producto')
  return res.json()
}

export async function cancelPicking(pickingId: number): Promise<void> {
  const res = await fetch(`${API_URL}/api/pickings/${pickingId}/cancel`, {
    method: 'POST',
    headers: authHeaders(),
  })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo cancelar el picking en Odoo')
}

/** Mismo botón "Verificar disponibilidad" de Odoo — reintenta reservar stock para este picking. */
export async function checkAvailability(pickingId: number): Promise<void> {
  const res = await fetch(`${API_URL}/api/pickings/${pickingId}/check-availability`, {
    method: 'POST',
    headers: authHeaders(),
  })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo verificar disponibilidad en Odoo')
}

/** Guarda la firma de conformidad de quien recibe los componentes en el campo nativo de Odoo. */
export async function saveSignature(pickingId: number, receiverName: string, signaturePng: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/pickings/${pickingId}/signature`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ receiverName, signaturePng }),
  })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo guardar la firma en Odoo')
}

export async function confirmPicking(
  pickingId: number,
  employeeNombre: string,
  lines: { moveId: number; qty: number; extraLot?: { lotId: number; qty: number } }[],
): Promise<{ skipped: string[]; needsBackorderDecision: boolean; wizardId: number | null }> {
  const res = await fetch(`${API_URL}/api/pickings/${pickingId}/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ employeeNombre, lines }),
  })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo confirmar el surtido en Odoo')
  const body = await res.json().catch(() => ({}))
  return {
    skipped: Array.isArray(body?.skipped) ? body.skipped : [],
    needsBackorderDecision: body?.needsBackorderDecision === true,
    wizardId: typeof body?.wizardId === 'number' ? body.wizardId : null,
  }
}

/** Misma decisión que el wizard de Odoo al validar con menos de lo pedido: crear contrapedido o no. */
export async function resolveBackorder(pickingId: number, wizardId: number, createBackorder: boolean): Promise<void> {
  const res = await fetch(`${API_URL}/api/pickings/${pickingId}/validate/backorder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ wizardId, createBackorder }),
  })
  if (!res.ok) return parseErrorOrThrow(res, 'No se pudo confirmar el picking en Odoo')
}
