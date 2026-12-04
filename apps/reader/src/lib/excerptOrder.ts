import type { Excerpt } from '../api'

export type ExcerptSortOrder = 'book' | 'newest' | 'oldest'

export type CfiStep = readonly [index: number, offset: number]
export type CfiPoint = readonly (readonly CfiStep[])[]
export type CfiPosition = {
  readonly start: CfiPoint
  readonly end: CfiPoint
}

export const excerptTimestamp = (value: string): number => {
  const date = /^\d{10}$/.test(value) ? new Date(Number(value) * 1000) : new Date(value)
  const time = date.valueOf()
  return Number.isNaN(time) ? 0 : time
}

function parsePoint(path: string): CfiPoint | null {
  const parts = path.split('!')
  const result: CfiStep[][] = []
  for (const part of parts) {
    if (!part.startsWith('/')) return null
    const rawSteps = part.slice(1).split('/')
    const steps: CfiStep[] = []
    for (const rawStep of rawSteps) {
      if (!rawStep) return null
      const colon = rawStep.indexOf(':')
      const indexText = colon >= 0 ? rawStep.slice(0, colon) : rawStep
      const rawOffset = colon >= 0 ? rawStep.slice(colon + 1) : '0'
      const offsetText = rawOffset.split(/[~@;]/, 1)[0] ?? ''
      if (!/^\d+$/.test(indexText) || !/^\d+$/.test(offsetText)) return null
      steps.push([Number(indexText), Number(offsetText)])
    }
    result.push(steps)
  }
  return result
}

/**
 * Parses an EPUB CFI (point or range) into a comparable book position.
 * Matches the backend `cfi::position` and `foliate-js/epubcfi.js` ordering:
 * assertions `[...]` are stripped while respecting `^` escapes, then start
 * and end paths are compared lexicographically by indirection, step index,
 * and character offset.
 */
export function parseCfiPosition(locator: string): CfiPosition | null {
  if (!locator.startsWith('epubcfi(') || !locator.endsWith(')')) return null
  const inner = locator.slice(8, -1)
  let path = ''
  let assertion = false
  let escaped = false
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (escaped) {
      escaped = false
    } else if (ch === '^') {
      escaped = true
    } else if (ch === '[') {
      assertion = true
    } else if (ch === ']') {
      assertion = false
    } else if (!assertion) {
      path += ch
    }
  }
  if (assertion || escaped) return null

  const segments = path.split(',')
  if (segments.length === 1) {
    const point = parsePoint(segments[0])
    return point ? { start: point, end: point } : null
  }
  if (segments.length === 3) {
    const [parent, startSuffix, endSuffix] = segments
    const start = parsePoint(`${parent}${startSuffix}`)
    const end = parsePoint(`${parent}${endSuffix}`)
    return start && end ? { start, end } : null
  }
  return null
}

function comparePoints(left: CfiPoint, right: CfiPoint): number {
  const partCount = Math.min(left.length, right.length)
  for (let i = 0; i < partCount; i += 1) {
    const leftSteps = left[i]
    const rightSteps = right[i]
    const stepCount = Math.min(leftSteps.length, rightSteps.length)
    for (let j = 0; j < stepCount; j += 1) {
      const indexDelta = leftSteps[j][0] - rightSteps[j][0]
      if (indexDelta !== 0) return indexDelta
      const offsetDelta = leftSteps[j][1] - rightSteps[j][1]
      if (offsetDelta !== 0) return offsetDelta
    }
    if (leftSteps.length !== rightSteps.length) {
      return leftSteps.length - rightSteps.length
    }
  }
  return left.length - right.length
}

export function compareCfiPositions(left: CfiPosition, right: CfiPosition): number {
  return comparePoints(left.start, right.start) || comparePoints(left.end, right.end)
}

export function compareExcerptsByTime(
  left: Pick<Excerpt, 'id' | 'createdAt'>,
  right: Pick<Excerpt, 'id' | 'createdAt'>,
  order: 'newest' | 'oldest',
): number {
  const delta = excerptTimestamp(left.createdAt) - excerptTimestamp(right.createdAt)
  if (delta !== 0) return order === 'newest' ? -delta : delta
  const createdCmp = left.createdAt.localeCompare(right.createdAt)
  if (createdCmp !== 0) return order === 'newest' ? -createdCmp : createdCmp
  return left.id.localeCompare(right.id)
}

export function compareExcerptsByBookOrder(
  left: Pick<Excerpt, 'id' | 'locator' | 'createdAt'>,
  right: Pick<Excerpt, 'id' | 'locator' | 'createdAt'>,
): number {
  const leftPos = parseCfiPosition(left.locator)
  const rightPos = parseCfiPosition(right.locator)
  if (leftPos && rightPos) {
    const posCmp = compareCfiPositions(leftPos, rightPos)
    if (posCmp !== 0) return posCmp
  } else if (leftPos) {
    return -1
  } else if (rightPos) {
    return 1
  }
  return compareExcerptsByTime(left, right, 'oldest')
}

export function sortExcerptsByBookOrder<T extends Pick<Excerpt, 'id' | 'locator' | 'createdAt'>>(
  excerpts: readonly T[],
): T[] {
  return [...excerpts].sort(compareExcerptsByBookOrder)
}

export function excerptChapterTitle(excerpt: Pick<Excerpt, 'chapter'>): string {
  return excerpt.chapter?.title?.replace(/\s+/g, ' ').trim() ?? ''
}

export function excerptChapterGroupKey(excerpt: Pick<Excerpt, 'chapter'>): string {
  const title = excerptChapterTitle(excerpt)
  if (!title) return ''
  return excerpt.chapter?.key?.trim() || title
}
