import type { Excerpt } from '../api'

export type ExcerptNavReturn = 'sidebar' | 'close'

export type ExcerptNavItem = Pick<Excerpt, 'id' | 'locator'>

export type ExcerptNavState = {
  items: ExcerptNavItem[]
  index: number
  returnTo: ExcerptNavReturn
}

export function createExcerptNav(
  items: readonly ExcerptNavItem[],
  index: number,
  returnTo: ExcerptNavReturn,
): ExcerptNavState | null {
  if (!items.length) return null
  const clamped = Math.max(0, Math.min(items.length - 1, index))
  return {
    items: items.map(({ id, locator }) => ({ id, locator })),
    index: clamped,
    returnTo,
  }
}

export function stepExcerptNav(
  nav: ExcerptNavState | null,
  delta: -1 | 1,
): { next: ExcerptNavState; target: ExcerptNavItem } | null {
  if (!nav || !nav.items.length) return null
  const nextIndex = nav.index + delta
  if (nextIndex < 0 || nextIndex >= nav.items.length) return null
  const target = nav.items[nextIndex]
  return {
    next: { ...nav, index: nextIndex },
    target,
  }
}

export function reconcileExcerptNav(
  nav: ExcerptNavState | null,
  liveExcerpts: readonly ExcerptNavItem[],
): ExcerptNavState | null {
  if (!nav) return null
  const byId = new Map(liveExcerpts.map((item) => [item.id, item]))
  const currentId = nav.items[nav.index]?.id
  const nextItems: ExcerptNavItem[] = []
  for (const item of nav.items) {
    const live = byId.get(item.id)
    if (live) nextItems.push({ id: live.id, locator: live.locator })
  }
  if (!nextItems.length) return null
  const preservedIndex = currentId ? nextItems.findIndex((item) => item.id === currentId) : -1
  const nextIndex = preservedIndex >= 0
    ? preservedIndex
    : Math.min(nav.index, nextItems.length - 1)
  return {
    ...nav,
    items: nextItems,
    index: nextIndex,
  }
}
