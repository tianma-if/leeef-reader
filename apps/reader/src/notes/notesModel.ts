import type { Book, Excerpt } from '../api'
import { compareLocaleStrings, t } from '../i18n'
import { excerptDate, excerptTimestamp, type BookExcerptDocument } from './exportExcerpts'

export type BookSortOrder = 'recent' | 'count' | 'title'

export type BookSummary = {
  bookId: string
  title: string
  author?: string | null
  book?: Book
  totalCount: number
  noteCount: number
  latestAt: number
  latestDate: string
}

export type SlicedBookExcerptDocument = {
  document: BookExcerptDocument
  visibleExcerpts: Excerpt[]
}

export type SlicedDocumentsResult = {
  items: SlicedBookExcerptDocument[]
  totalCount: number
  shownCount: number
  remainingCount: number
}

export function compareBookSummaries(
  left: BookSummary,
  right: BookSummary,
  sortOrder: BookSortOrder,
): number {
  if (sortOrder === 'count') {
    return (
      right.totalCount - left.totalCount ||
      right.latestAt - left.latestAt ||
      compareLocaleStrings(left.title, right.title)
    )
  }
  if (sortOrder === 'title') {
    return compareLocaleStrings(left.title, right.title) || right.latestAt - left.latestAt
  }
  return right.latestAt - left.latestAt || compareLocaleStrings(left.title, right.title)
}

export function buildBookSummaries(
  excerpts: readonly Excerpt[],
  booksById: ReadonlyMap<string, Book>,
  sortOrder: BookSortOrder = 'recent',
): BookSummary[] {
  const grouped = new Map<string, Excerpt[]>()
  for (const item of excerpts) {
    const list = grouped.get(item.bookId)
    if (list) list.push(item)
    else grouped.set(item.bookId, [item])
  }

  return [...grouped.entries()]
    .map(([bookId, list]) => {
      const book = booksById.get(bookId)
      let noteCount = 0
      let latestAt = 0
      let latestRawCreatedAt = ''

      for (const excerpt of list) {
        if (excerpt.note?.trim()) noteCount += 1
        const ts = excerptTimestamp(excerpt.createdAt)
        if (ts >= latestAt) {
          latestAt = ts
          latestRawCreatedAt = excerpt.createdAt
        }
      }

      return {
        bookId,
        title: book?.title ?? list[0]?.bookTitle ?? t('library.untitledBook'),
        author: book?.author,
        book,
        totalCount: list.length,
        noteCount,
        latestAt,
        latestDate: latestAt > 0 && latestRawCreatedAt ? excerptDate(latestRawCreatedAt) : '',
      }
    })
    .sort((left, right) => compareBookSummaries(left, right, sortOrder))
}

export function filterBookSummaries(
  summaries: readonly BookSummary[],
  query: string,
): BookSummary[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return [...summaries]
  return summaries.filter((summary) => {
    const haystack = `${summary.title} ${summary.author ?? ''}`.toLowerCase()
    return haystack.includes(normalized)
  })
}

export function matchesExcerptContent(item: Excerpt, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true
  const haystack = [item.quote, item.note ?? '', item.chapter?.title ?? ''].join(' ').toLowerCase()
  return haystack.includes(normalizedQuery)
}

export function sliceDocumentsByLimit(
  documents: readonly BookExcerptDocument[],
  limit: number,
): SlicedDocumentsResult {
  const safeLimit = Math.max(0, limit)
  let totalCount = 0
  let shownCount = 0
  const items: SlicedBookExcerptDocument[] = []

  for (const document of documents) {
    totalCount += document.excerpts.length
    const budget = safeLimit - shownCount
    if (budget <= 0) continue
    const visibleExcerpts =
      document.excerpts.length <= budget ? document.excerpts : document.excerpts.slice(0, budget)
    if (visibleExcerpts.length > 0) {
      items.push({ document, visibleExcerpts })
      shownCount += visibleExcerpts.length
    }
  }

  return {
    items,
    totalCount,
    shownCount,
    remainingCount: Math.max(0, totalCount - shownCount),
  }
}
