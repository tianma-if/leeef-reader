import { api, type Excerpt, type ExcerptChapter } from '../api'
import { labelOf } from './bookStyles'
import { loadBookSource, loadFoliate } from './bookSource'

const CHAPTER_CACHE_VERSION_KEY = 'leeef_excerpt_chapters_v2_books'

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

function findPrecedingVolumeLabel(siblings: readonly TocItem[], target: TocItem): string | null {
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
  if (GENERIC_TOC_WRAPPERS.has(label.toLowerCase())) return true
  const normalizedBook = normalizeBookTitle(bookTitle)
  const normalizedLabel = normalizeBookTitle(label)
  if (normalizedBook && normalizedLabel && (normalizedBook === normalizedLabel || normalizedBook.startsWith(normalizedLabel))) {
    return true
  }
  return false
}

export function formatTocChapterTitle(
  item?: TocItem | null,
  toc?: readonly TocItem[] | null,
  bookTitle?: string | null,
): string {
  const leafTitle = cleanLabel(item?.label)
  if (!item || !leafTitle) return ''
  if (!toc?.length) return leafTitle

  const path = findTocPath(toc, item)
  if (!path?.length) return leafTitle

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
  return parts.join(' · ')
}

export function excerptChapter(
  item?: TocItem | null,
  toc?: readonly TocItem[] | null,
  bookTitle?: string | null,
): ExcerptChapter {
  const leafTitle = cleanLabel(item?.label)
  if (!leafTitle) return { key: '', title: '' }
  const title = formatTocChapterTitle(item, toc, bookTitle) || leafTitle
  return { key: tocItemKey(item), title }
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
      if (resolved.title && (resolved.title !== excerpt.chapter.title || resolved.key !== excerpt.chapter.key)) {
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
    if (!existing || (resolved.title && (resolved.title !== existing.title || resolved.key !== existing.key))) {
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

export async function prepareEdgeEverExcerptChapters() {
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
        scheduleSync: false,
      })
    } catch (error) {
      console.warn('无法读取书摘的章节', error)
    } finally {
      view.close()
      await view.book?.destroy?.()
    }
  }
}
