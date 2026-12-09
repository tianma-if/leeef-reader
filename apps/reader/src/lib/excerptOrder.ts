import type { Excerpt } from '../api'
import { t } from '../i18n'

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

const LEGACY_CHAPTER_MARKER_RE =
  /(?:第\s*[零〇一二三四五六七八九十百千万两\d]+\s*[章节回]|chapter\s+\d+)/iu

const LEGACY_VOLUME_AFTERWORD_RE =
  /^(?:第\s*[零〇一二三四五六七八九十百千万两\d]+\s*[卷部册辑]|(?:卷|部|册|辑)\s*[零〇一二三四五六七八九十百千万两\d]+)\s*(?:后记|後記|感言|总结|總結|小结|小結|尾声|尾聲|序|前言|引子|说明|說明|番外)/u

const LEGACY_VOLUME_HEADING_RE =
  /^(?:第\s*[零〇一二三四五六七八九十百千万两\d]+\s*[卷部册辑]|(?:卷|部|册|辑)\s*[零〇一二三四五六七八九十百千万两\d]+|(?:第\s*[零〇一二三四五六七八九十百千万两\d]+\s*篇|[上中下]部|(?:book|part|volume|vol\.?|act)\s+(?:[ivxlcdm]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten))(?:$|\s|[:：、，,·.\-—（(【\[]))/iu

function isLegacyVolumeSegment(label: string): boolean {
  const trimmed = label.replace(/\s+/g, ' ').trim()
  if (!trimmed) return false
  if (LEGACY_CHAPTER_MARKER_RE.test(trimmed)) return false
  if (LEGACY_VOLUME_AFTERWORD_RE.test(trimmed)) return false
  return LEGACY_VOLUME_HEADING_RE.test(trimmed)
}

function splitLegacyTitle(title: string): string[] {
  return title
    .split(' · ')
    .map((segment) => segment.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function sharedLegacyPrefixes(excerpts: readonly Pick<Excerpt, 'chapter'>[]): Set<string> {
  const keysByPrefix = new Map<string, Set<string>>()
  for (const excerpt of excerpts) {
    const chapter = excerpt.chapter
    if (!chapter || chapter.path?.some((segment) => segment.trim())) continue
    const title = excerptChapterTitle(excerpt)
    const parts = splitLegacyTitle(title)
    if (parts.length <= 1) continue
    const key = excerptChapterGroupKey(excerpt) || title
    let keys = keysByPrefix.get(parts[0])
    if (!keys) {
      keys = new Set()
      keysByPrefix.set(parts[0], keys)
    }
    keys.add(key)
  }
  const shared = new Set<string>()
  for (const [prefix, keys] of keysByPrefix) {
    if (keys.size > 1) shared.add(prefix)
  }
  return shared
}

export function excerptChapterPath(
  excerpt: Pick<Excerpt, 'chapter'>,
  sharedPrefixes?: ReadonlySet<string>,
): string[] {
  const chapter = excerpt.chapter
  if (!chapter) return []
  const fromPath = chapter.path
    ?.map((segment) => segment.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  if (fromPath?.length) return fromPath
  const title = excerptChapterTitle(excerpt)
  if (!title) return []
  const split = splitLegacyTitle(title)
  if (split.length > 1 && (isLegacyVolumeSegment(split[0]) || sharedPrefixes?.has(split[0]))) {
    return split
  }
  return [title]
}

export function hasNestedExcerptChapters(excerpts: readonly Pick<Excerpt, 'chapter'>[]): boolean {
  const sharedPrefixes = sharedLegacyPrefixes(excerpts)
  return excerpts.some((excerpt) => excerptChapterPath(excerpt, sharedPrefixes).length > 1)
}

export type ExcerptChapterHeading = {
  level: number
  label: string
}

function sameChapterPath(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((segment, index) => segment === right[index])
}

export function excerptChapterHeadings(
  excerpts: readonly Pick<Excerpt, 'chapter'>[],
  index: number,
): ExcerptChapterHeading[] {
  const item = excerpts[index]
  if (!item) return []
  const sharedPrefixes = sharedLegacyPrefixes(excerpts)
  const currentPath = excerptChapterPath(item, sharedPrefixes)
  const currentKey = excerptChapterGroupKey(item)
  if (index === 0) {
    if (!currentPath.length) return [{ level: 0, label: t('common.uncategorizedChapter') }]
    return currentPath.map((label, level) => ({ level, label }))
  }
  const previous = excerpts[index - 1]
  const previousPath = excerptChapterPath(previous, sharedPrefixes)
  const previousKey = excerptChapterGroupKey(previous)
  if (currentKey === previousKey && sameChapterPath(currentPath, previousPath)) {
    return []
  }
  if (!currentPath.length) {
    return previousPath.length ? [{ level: 0, label: t('common.uncategorizedChapter') }] : []
  }
  let common = 0
  while (
    common < previousPath.length &&
    common < currentPath.length &&
    previousPath[common] === currentPath[common]
  ) {
    common += 1
  }
  const start = common === currentPath.length ? currentPath.length - 1 : common
  return currentPath.slice(start).map((label, offset) => ({
    level: start + offset,
    label,
  }))
}
