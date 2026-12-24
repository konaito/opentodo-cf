// A pinned note's item in the Notes space (sidebar-favourites D3, menus-one-order): "Pin to
// sidebar" or "Unpin from sidebar", always with the pin, never a check mark. No other menu
// pins (areas-sidebar D5).
import { t } from '../../lib/i18n'
import type { ActionItem } from '../../ui'

export function pinItem(pinned: boolean, onSelect: () => unknown): ActionItem {
  return { kind: 'action', id: 'pin', label: pinned ? t('Unpin from sidebar') : t('Pin to sidebar'), icon: 'pin', onSelect }
}
