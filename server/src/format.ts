export function round1(value: number) {
  return Math.round(value * 10) / 10
}

/** "AG/Existencias/Zona A/Rack 3 A/Nivel 1" -> "Zona A · Rack 3 A · Nivel 1" (más corto y legible en la tablet). */
export function formatUbicacion(completeName: string): string {
  const parts = completeName.split('/').filter((p) => p && p !== 'AG' && p !== 'Existencias')
  return parts.join(' · ')
}
