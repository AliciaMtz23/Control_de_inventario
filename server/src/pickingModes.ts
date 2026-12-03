export type PickingMode = 'componentes' | 'salida_pt'

type PickingModeConfig = {
  label: string
  pickingTypeId: number
  pendingStates: string[]
}

function tipoId(envVar: string, nombre: string): number {
  const raw = process.env[envVar]
  const id = Number(raw)
  if (!raw || !Number.isInteger(id) || id <= 0) {
    throw new Error(`Falta ${envVar}: el id del picking type de "${nombre}" en tu Odoo. Revisa server/.env`)
  }
  return id
}

export const PICKING_MODES: Record<PickingMode, PickingModeConfig> = {
  componentes: {
    label: 'Retiro de Componentes',
    pickingTypeId: tipoId('ODOO_PICKING_TYPE_COMPONENTES', 'Retiro de Componentes'),
    pendingStates: ['confirmed', 'assigned'],
  },
  salida_pt: {
    label: 'Salida de Producto Terminado',
    pickingTypeId: tipoId('ODOO_PICKING_TYPE_SALIDA_PT', 'Salida de Producto Terminado'),
    pendingStates: ['confirmed', 'assigned'],
  },
}

export function isPickingMode(value: unknown): value is PickingMode {
  return typeof value === 'string' && value in PICKING_MODES
}
