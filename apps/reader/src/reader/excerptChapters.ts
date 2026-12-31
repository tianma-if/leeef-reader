import { api, type Excerpt, type ExcerptChapter } from '../api'
import { labelOf } from './bookStyles'
import { loadBookSource, loadFoliate } from './bookSource'

const CHAPTER_CACHE_VERSION_KEY = 'leeef_excerpt_chapters_v3_books'

const GENERIC_TOC_WRAPPERS = new Set([
  '目录',
  '總目錄',
  '总目录',
  '正文',
  '全文',
  'contents',
  'table of contents',
])

const CHAPTER_MARKER_RE =
  /(?:第\s*[零〇一二三四五六七八九十百千万两\d]+\s*[章节回]|chapter\s+\d+)/iu

const VOLUME_AFTERWORD_RE =
  /^(?:第\s*[零〇一二三四五六七八九十百千万两\d]+\s*[卷部册辑]|(?:卷|部|册|辑)\s*[零〇一二三四五六七八九十百千万两\d]+)\s*(?:后记|後記|感言|总结|總結|小结|小結|尾声|尾聲|序|前言|引子|说明|說明|番外)/u

const VOLUME_HEADING_RE =
  /^(?:第\s*[零〇一二三四五六七八九十百千万两\d]+\s*[卷部册辑]|(?:卷|部|册|辑)\s*[零〇一二三四五六七八九十百千万两\d]+|(?:第\s*[零〇一二三四五六七八九十百千万两\d]+\s*篇|[上中下]部|(?:book|part|volume|vol\.?|act)\s+(?:[ivxlcdm]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten))(?:$|\s|[:：、，,·.\-—（(【\[]))/iu

const STANDALONE_BOOK_MATTER_RE =
  /^(?:后记|後記|跋|尾声|尾聲|完本感言|全书完|全書完|结语|結語|致谢|致謝|谢辞|謝辭|附录|附錄|参考文献|參考文獻|参考书目|索引|注释|注釋|版权|版權|封底|番外|epilogue|afterword|appendix|acknowledgments?|bibliography|references|index|colophon|copyright)(?:$|\s|[:：、，,·.\-—（(【\[]|\d|[零〇一二三四五六七八九十])/iu

function cleanLabel(value: unknown): string {
  return labelOf(value as string | undefined).replace(/\s+/g, ' ').trim()
}

function normalizeBookTitle(value?: string | null): string {
  return (value ?? '')
    .replace(/[《》<>「」『』【】[\]()（）]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

export function isVolumeHeading(label: string): boolean {
  const trimmed = cleanLabel(label)
  if (!trimmed) return false
  if (CHAPTER_MARKER_RE.test(trimmed)) return false
  if (VOLUME_AFTERWORD_RE.test(trimmed)) return false
  return VOLUME_HEADING_RE.test(trimmed)
}

function tocItemKey(item?: TocItem | null): string {
  const title = cleanLabel(item?.label)
  return title ? item?.href || String(item?.id ?? title) : ''
}

function sameTocItem(candidate: TocItem, target: TocItem): boolean {
  if (candidate === target) return true
  if (candidate.id !== undefined && target.id !== undefined && candidate.id === target.id) {
    return true
  }
  if (candidate.href && target.href && candidate.href === target.href) {
    return cleanLabel(candidate.label) === cleanLabel(target.label)
  }
  return false
}

function findTocPath(items: readonly TocItem[], target: TocItem): TocItem[] | null {
  for (const item of items) {
    if (sameTocItem(item, target)) return [item]
    if (item.subitems?.length) {
      const childPath = findTocPath(item.subitems, target)
      if (childPath) return [item, ...childPath]
    }
  }
  return null
}

function isStandaloneBookMatter(label: string): boolean {
  const trimmed = cleanLabel(label)
  if (!trimmed) return false
  return STANDALONE_BOOK_MATTER_RE.test(trimmed)
}

function flatSiblingsUseVolumes(siblings: readonly TocItem[]): boolean {
  const volumeIndices: number[] = []
  for (let index = 0; index < siblings.length; index += 1) {
    if (isVolumeHeading(cleanLabel(siblings[index].label))) {
      volumeIndices.push(index)
    }
  }
  if (!volumeIndices.length) return false

  // Multiple consecutive volume headings with no chapters between them (e.g. 第一篇, 第二篇, 第三篇)
  // are flat top-level chapters rather than volume dividers.
  if (volumeIndices.length >= 2) {
    const hasChapterBetweenVolumes = volumeIndices.slice(0, -1).some((start, idx) => {
      const end = volumeIndices[idx + 1]
      for (let cursor = start + 1; cursor < end; cursor += 1) {
        const label = cleanLabel(siblings[cursor].label)
        if (label && !isStandaloneBookMatter(label)) return true
      }
      return false
    })
    if (hasChapterBetweenVolumes) return true
    const lastVolume = volumeIndices[volumeIndices.length - 1]
    for (let cursor = lastVolume + 1; cursor < siblings.length; cursor += 1) {
      if (CHAPTER_MARKER_RE.test(cleanLabel(siblings[cursor].label))) return true
    }
    return false
  }

  const onlyVolume = volumeIndices[0]
  for (let cursor = onlyVolume + 1; cursor < siblings.length; cursor += 1) {
    const label = cleanLabel(siblings[cursor].label)
    if (label && !isStandaloneBookMatter(label)) return true
  }
  return false
}

function findPrecedingVolumeLabel(siblings: readonly TocItem[], target: TocItem): string | null {
  const targetLabel = cleanLabel(target.label)
  if (isStandaloneBookMatter(targetLabel)) return null
  if (!flatSiblingsUseVolumes(siblings)) return null
  let latestVolume: string | null = null
  for (const sibling of siblings) {
    if (sameTocItem(sibling, target)) return latestVolume
    const label = cleanLabel(sibling.label)
    if (isVolumeHeading(label)) latestVolume = label
  }
  return null
}

function shouldSkipRootWrapper(root: TocItem, toc: readonly TocItem[], bookTitle?: string | null): boolean {
  if (toc.length !== 1 || !root.subitems?.length) return false
  const label = cleanLabel(root.label)
  if (!label) return true
  if (isVolumeHeading(label)) return false
  if (GENERIC_TOC_WRAPPERS.has(label.toLowerCase())) return true
  const normalizedBook = normalizeBookTitle(bookTitle)
  const normalizedLabel = normalizeBookTitle(label)
  if (
    normalizedBook &&
    normalizedLabel &&
    (normalizedBook === normalizedLabel ||
      normalizedBook.startsWith(normalizedLabel) ||
      normalizedLabel.startsWith(normalizedBook))
  ) {
    return true
  }
  return false
}

export function formatTocChapterPath(
  item?: TocItem | null,
  toc?: readonly TocItem[] | null,
  bookTitle?: string | null,
): string[] {
  const leafTitle = cleanLabel(item?.label)
  if (!item || !leafTitle) return []
  if (!toc?.length) return [leafTitle]

  const path = findTocPath(toc, item)
  if (!path?.length) return [leafTitle]

  const ancestors = path.slice(0, -1)
  const visibleAncestors = ancestors.filter((ancestor, index) => {
    if (index === 0 && shouldSkipRootWrapper(ancestor, toc, bookTitle)) return false
    const label = cleanLabel(ancestor.label)
    if (!label) return false
    if (GENERIC_TOC_WRAPPERS.has(label.toLowerCase())) return false
    return true
  })

  const parts: string[] = []
  for (const ancestor of visibleAncestors) {
    const label = cleanLabel(ancestor.label)
    if (!label) continue
    if (parts.some((existing) => existing === label)) continue
    if (leafTitle.includes(label)) continue
    parts.push(label)
  }

  if (parts.length === 0 && !isVolumeHeading(leafTitle)) {
    const parent = ancestors[ancestors.length - 1]
    const siblings = parent?.subitems ?? toc
    const precedingVolume = findPrecedingVolumeLabel(siblings, item)
    if (precedingVolume && !leafTitle.includes(precedingVolume)) {
      parts.push(precedingVolume)
    }
  }

  parts.push(leafTitle)
  return parts
}

export function formatTocChapterTitle(
  item?: TocItem | null,
  toc?: readonly TocItem[] | null,
  bookTitle?: string | null,
): string {
  return formatTocChapterPath(item, toc, bookTitle).join(' · ')
}

export function excerptChapter(
  item?: TocItem | null,
  toc?: readonly TocItem[] | null,
  bookTitle?: string | null,
): ExcerptChapter {
  const leafTitle = cleanLabel(item?.label)
  if (!leafTitle) return { key: '', title: '' }
  const path = formatTocChapterPath(item, toc, bookTitle)
  const normalizedPath = path.length ? path : [leafTitle]
  return {
    key: tocItemKey(item),
    title: normalizedPath.join(' · '),
    path: normalizedPath,
  }
}

function sameChapterPath(left?: readonly string[], right?: readonly string[]): boolean {
  const a = left ?? []
  const b = right ?? []
  return a.length === b.length && a.every((segment, index) => segment === b[index])
}

function chapterChanged(existing: ExcerptChapter, resolved: ExcerptChapter): boolean {
  return Boolean(
    resolved.title &&
      (resolved.title !== existing.title ||
        resolved.key !== existing.key ||
        !sameChapterPath(resolved.path, existing.path)),
  )
}

function indexTocByKey(toc: readonly TocItem[]): Map<string, TocItem[]> {
  const byKey = new Map<string, TocItem[]>()
  const visit = (items: readonly TocItem[]) => {
    for (const item of items) {
      const key = tocItemKey(item)
      if (key) {
        const list = byKey.get(key)
        if (list) list.push(item)
        else byKey.set(key, [item])
      }
      if (item.subitems?.length) visit(item.subitems)
    }
  }
  visit(toc)
  return byKey
}

function readUpgradedBookIds(): Set<string> {
  try {
    const raw = localStorage.getItem(CHAPTER_CACHE_VERSION_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function markBookChaptersUpgraded(bookId: string): void {
  try {
    const ids = readUpgradedBookIds()
    if (ids.has(bookId)) return
    ids.add(bookId)
    localStorage.setItem(CHAPTER_CACHE_VERSION_KEY, JSON.stringify([...ids]))
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export async function cacheExcerptChapters(
  view: FoliateViewElement,
  bookId: string,
  excerpts: Excerpt[],
  options?: { bookTitle?: string | null; scheduleSync?: boolean },
): Promise<boolean> {
  if (!excerpts.length) return false
  const toc = view.book?.toc ?? []
  const metaTitle = typeof view.book?.metadata?.title === 'string' ? view.book.metadata.title : null
  const bookTitle = options?.bookTitle ?? metaTitle
  const byKey = toc.length ? indexTocByKey(toc) : new Map<string, TocItem[]>()

  const chaptersByLocator = new Map<string, ExcerptChapter>()
  const needsLookup = new Set<string>()
  const seenLocators = new Set<string>()

  for (const excerpt of excerpts) {
    if (seenLocators.has(excerpt.locator)) continue
    seenLocators.add(excerpt.locator)

    if (!excerpt.chapter) {
      needsLookup.add(excerpt.locator)
      continue
    }

    if (!toc.length) continue

    const cachedKey = excerpt.chapter.key.trim()
    const cachedTitle = cleanLabel(excerpt.chapter.title)
    if (!cachedTitle) {
      needsLookup.add(excerpt.locator)
      continue
    }

    const matches = cachedKey ? byKey.get(cachedKey) : undefined
    if (matches?.length === 1) {
      const resolved = excerptChapter(matches[0], toc, bookTitle)
      if (chapterChanged(excerpt.chapter, resolved)) {
        chaptersByLocator.set(excerpt.locator, resolved)
      }
    } else if (matches && matches.length > 1) {
      needsLookup.add(excerpt.locator)
    }
  }

  for (const locator of needsLookup) {
    const item = toc.length ? await view.getTOCItemOf(locator) : undefined
    const resolved = excerptChapter(item, toc, bookTitle)
    const existing = excerpts.find((excerpt) => excerpt.locator === locator)?.chapter
    if (!existing || chapterChanged(existing, resolved)) {
      chaptersByLocator.set(locator, resolved)
    }
  }

  markBookChaptersUpgraded(bookId)

  if (!chaptersByLocator.size) return false
  await api.cacheExcerptChapters(bookId, [...chaptersByLocator.entries()], {
    scheduleSync: options?.scheduleSync,
  })
  return true
}

export async function prepareExcerptChaptersForSync(options?: { scheduleSync?: boolean }) {
  const scheduleSync = options?.scheduleSync ?? false
  const [books, excerpts] = await Promise.all([api.listBooks(), api.listExcerpts()])
  const upgradedBooks = readUpgradedBookIds()
  const excerptsByBook = new Map<string, Excerpt[]>()
  for (const excerpt of excerpts) {
    const list = excerptsByBook.get(excerpt.bookId)
    if (list) list.push(excerpt)
    else excerptsByBook.set(excerpt.bookId, [excerpt])
  }
  for (const book of books) {
    const bookExcerpts = excerptsByBook.get(book.id)
    if (!bookExcerpts?.length || !book.isAvailableLocally) continue
    const hasMissingOrEmpty = bookExcerpts.some(
      (excerpt) => !excerpt.chapter || !cleanLabel(excerpt.chapter.title),
    )
    if (!hasMissingOrEmpty && upgradedBooks.has(book.id)) continue
    const [source] = await Promise.all([loadBookSource(book), loadFoliate()]).catch(() => [])
    if (!source) continue
    const view = document.createElement('foliate-view')
    try {
      await view.open(source)
      await cacheExcerptChapters(view, book.id, bookExcerpts, {
        bookTitle: book.title,
        scheduleSync,
      })
    } catch (error) {
      console.warn('Failed to resolve excerpt chapters', error)
    } finally {
      view.close()
      await view.book?.destroy?.()
    }
  }
}
