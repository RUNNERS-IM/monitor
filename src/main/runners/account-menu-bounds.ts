type Bounds = { x: number; y: number; width: number; height: number }

export const MENU_ACCOUNT_SUBMENU_WIDTH = 244
export const MENU_ACCOUNT_SUBMENU_GAP = 8

/** 패널의 고정 폭을 유지하고 서브메뉴가 들어갈 화면 쪽으로 창을 늘린다. */
export function accountMenuBounds(panel: Bounds, workArea: Bounds) {
  const rightSpace = workArea.x + workArea.width - panel.x - panel.width
  const leftSpace = panel.x - workArea.x
  const wanted = MENU_ACCOUNT_SUBMENU_WIDTH + MENU_ACCOUNT_SUBMENU_GAP
  const side = rightSpace >= wanted || rightSpace >= leftSpace ? 'right' : 'left'
  const added = Math.max(0, Math.min(wanted, side === 'right' ? rightSpace : leftSpace))
  const offset = side === 'left' ? added : 0
  return {
    side,
    offset,
    submenuWidth: Math.max(0, added - MENU_ACCOUNT_SUBMENU_GAP),
    bounds: { ...panel, x: panel.x - offset, width: panel.width + added }
  } as const
}
