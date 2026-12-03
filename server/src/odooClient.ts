const ODOO_URL = process.env.ODOO_URL
const ODOO_DB = process.env.ODOO_DB
const ODOO_USERNAME = process.env.ODOO_USERNAME
const ODOO_API_KEY = process.env.ODOO_API_KEY

if (!ODOO_URL || !ODOO_DB || !ODOO_USERNAME || !ODOO_API_KEY) {
  throw new Error('Faltan variables de entorno de Odoo (ODOO_URL, ODOO_DB, ODOO_USERNAME, ODOO_API_KEY). Revisa server/.env')
}

type JsonRpcError = { code: number; message: string; data?: { message?: string } }

let cachedUid: number | null = null
let cachedLang: string | null = null

// si por lo que sea no se puede leer el idioma de la cuenta, mejor asumir el de la empresa
// que quedarse en inglés (ver nota en getSession)
const LANG_POR_DEFECTO = 'es_MX'

// los sandbox de dev.odoo.com se duermen y si no hay timeout el fetch se cuelga para siempre
const ODOO_TIMEOUT_MS = 45_000

async function jsonRpc(service: string, method: string, args: unknown[]) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), ODOO_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(`${ODOO_URL}/jsonrpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'call',
        params: { service, method, args },
        id: Math.floor(Math.random() * 1_000_000_000),
      }),
      signal: controller.signal,
    })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Odoo no respondió a tiempo (el sandbox puede estar inactivo). Espera un momento e inténtalo de nuevo.', { cause: err })
    }
    throw err
  } finally {
    clearTimeout(timeout)
  }
  // a veces Odoo regresa HTML en vez de JSON (error de permisos mal atrapado, etc)
  const raw = await res.text()
  let json: { result?: unknown; error?: JsonRpcError }
  try {
    json = JSON.parse(raw)
  } catch {
    throw new Error(
      `Odoo respondió con algo que no se pudo leer (código ${res.status}). Puede ser un error interno de Odoo o de permisos — repórtalo con este código.`,
    )
  }
  if (json.error) {
    throw new Error(json.error.data?.message ?? json.error.message ?? 'Error en Odoo')
  }
  return json.result
}

/**
 * Autentica una vez y se queda con el uid y el idioma de la cuenta.
 *
 * Lo del idioma no es un detalle: los nombres de producto en Odoo son campos traducibles, y si
 * la petición no dice en qué idioma los quiere, Odoo contesta con el idioma original (en_US).
 * En esta base ese original trae nombres viejos o heredados al duplicar productos, así que la
 * tablet terminaba mostrando una descripción distinta — a veces de otra pieza — a la que se ve
 * en Odoo. Pidiendo el idioma de la cuenta se ve exactamente lo mismo que en pantalla.
 */
async function getSession(): Promise<{ uid: number; lang: string }> {
  if (cachedUid !== null && cachedLang !== null) return { uid: cachedUid, lang: cachedLang }

  const uid = await jsonRpc('common', 'authenticate', [ODOO_DB, ODOO_USERNAME, ODOO_API_KEY, {}])
  if (typeof uid !== 'number') {
    throw new Error('Autenticación con Odoo falló: revisa ODOO_DB / ODOO_USERNAME / ODOO_API_KEY en server/.env')
  }
  cachedUid = uid

  let lang = LANG_POR_DEFECTO
  try {
    const users = (await jsonRpc('object', 'execute_kw', [
      ODOO_DB,
      uid,
      ODOO_API_KEY,
      'res.users',
      'read',
      [[uid]],
      { fields: ['lang'] },
    ])) as { lang?: string | false }[]
    if (users?.[0]?.lang) lang = users[0].lang as string
  } catch (err) {
    console.error('No se pudo leer el idioma de la cuenta de Odoo, se usa', LANG_POR_DEFECTO, err)
  }
  cachedLang = lang

  return { uid, lang }
}

export async function executeKw<T = unknown>(
  model: string,
  method: string,
  args: unknown[] = [],
  kwargs: Record<string, unknown> = {},
): Promise<T> {
  const { uid, lang } = await getSession()
  // el contexto que mande quien llama manda sobre el idioma, por si algún día hace falta otro
  const context = { lang, ...((kwargs.context as Record<string, unknown>) ?? {}) }
  return jsonRpc('object', 'execute_kw', [
    ODOO_DB,
    uid,
    ODOO_API_KEY,
    model,
    method,
    args,
    { ...kwargs, context },
  ]) as Promise<T>
}
