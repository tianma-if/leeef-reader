import type { Shelf } from '../api'
import { t } from '../i18n'

export type Rect = {
  left: number
  top: number
  right: number
  bottom: number
}

export type DropCandidate = {
  kind: 'book' | 'shelf'
  id: string
  label: string
  rect: Rect
}

export type DropMatch = DropCandidate & {
  overlap: number
}

export const MOUSE_DRAG_THRESHOLD_PX = 8
export const TOUCH_HOLD_MS = 260
export const TOUCH_SELECT_HOLD_MS = 500
export const TOUCH_CANCEL_MOVE_PX = 10
export const MERGE_OVERLAP_ENTER_RATIO = 0.35
export const MERGE_OVERLAP_STAY_RATIO = 0.25

export function rectArea(rect: Rect): number {
  const width = Math.max(0, rect.right - rect.left)
  const height = Math.max(0, rect.bottom - rect.top)
  return width * height
}

export function computeOverlapRatio(dragged: Rect, target: Rect): number {
  const overlapWidth = Math.max(0, Math.min(dragged.right, target.right) - Math.max(dragged.left, target.left))
  const overlapHeight = Math.max(0, Math.min(dragged.bottom, target.bottom) - Math.max(dragged.top, target.top))
  const intersection = overlapWidth * overlapHeight
  if (intersection <= 0) return 0
  const baseArea = Math.min(rectArea(dragged), rectArea(target))
  if (baseArea <= 0) return 0
  return intersection / baseArea
}

export function findBestDropTarget(
  dragged: Rect,
  candidates: readonly DropCandidate[],
  currentTarget: { kind: 'book' | 'shelf'; id: string } | null = null,
  enterThreshold = MERGE_OVERLAP_ENTER_RATIO,
  stayThreshold = MERGE_OVERLAP_STAY_RATIO,
): DropMatch | null {
  let best: DropMatch | null = null

  for (const candidate of candidates) {
    const overlap = computeOverlapRatio(dragged, candidate.rect)
    const isCurrent =
      currentTarget !== null &&
      currentTarget.kind === candidate.kind &&
      currentTarget.id === candidate.id
    const required = isCurrent ? stayThreshold : enterThreshold
    if (overlap < required) continue
    if (!best || overlap > best.overlap) {
      best = { ...candidate, overlap }
    }
  }

  return best
}

export function nextDefaultShelfName(
  shelves: readonly Shelf[],
  base = t('library.newFolderDefault'),
): string {
  const existing = new Set(shelves.map((shelf) => shelf.name.trim()))
  if (!existing.has(base)) return base
  let index = 2
  while (existing.has(`${base} ${index}`)) {
    index += 1
  }
  return `${base} ${index}`
}
