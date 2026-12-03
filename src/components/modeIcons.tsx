import type { PickingMode } from '../types'
import { IconArrowUpFromLine, IconBox } from './icons'

export const MODE_ICONS: Record<PickingMode, (props: { className?: string }) => React.JSX.Element> = {
  componentes: IconBox,
  salida_pt: IconArrowUpFromLine,
}
