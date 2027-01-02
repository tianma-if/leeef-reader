import type { Book, Shelf } from '../api'
import { defaultSortDirection, type SortDirection, type SortKey } from './librarySortPreferences'
import { compareNaturalStrings } from './naturalSort'
import { hasPinyinQueryChars, matchesPinyinTokens, matchesTextQuery } from './pinyinSearch'

export type { SortDirection, SortKey }
export type ReadingStatusFilter = 'all' | 'unread' | 'reading' | 'finished'

export type FolderSummary = {
  shelf: Shelf
  directBooks: Book[]
  books: Book[]
  childFolderCount: number
  previewBooks: Book[]
}

export type ShelfTreeOption = {
  shelf: Shelf
  depth: number
  pathLabel: string
}

export function matchesReadingStatus(progress: number, status: ReadingStatusFilter): boolean {
  if (status === 'all') return true
  if (status === 'finished') return progress >= 0.999
  if (status === 'unread') return progress <= 0.001
  return progress > 0.001 && progress < 0.999
}

export function primaryShelfId(book: Book, validShelfIds: ReadonlySet<string>): string | null {
  for (const shelfId of book.shelfIds) {
    if (validShelfIds.has(shelfId)) return shelfId
  }
  return null
}

function buildNormalizedParentMap(shelves: readonly Shelf[]): Map<string, string | null> {
  const byId = new Map(shelves.map((shelf) => [shelf.id, shelf]))
  const normalized = new Map<string, string | null>()

  for (const shelf of shelves) {
    const rawParent = shelf.parentId ?? null
    if (!rawParent || rawParent === shelf.id || !byId.has(rawParent)) {
      normalized.set(shelf.id, null)
      continue
    }
    // Guard against corrupted cycles from sync by walking up to root.
    const seen = new Set<string>([shelf.id])
    let cursor: string | null = rawParent
    let cyclic = false
    while (cursor) {
      if (seen.has(cursor)) {
        cyclic = true
        break
      }
      seen.add(cursor)
      const parentShelf = byId.get(cursor)
      cursor = parentShelf?.parentId ?? null
      if (cursor && !byId.has(cursor)) cursor = null
    }
    normalized.set(shelf.id, cyclic ? null : rawParent)
  }

  return normalized
}

export function normalizedShelfParentId(shelves: readonly Shelf[], shelfId: string): string | null {
  return buildNormalizedParentMap(shelves).get(shelfId) ?? null
}

export function getShelfAncestors(shelves: readonly Shelf[], shelfId: string): Shelf[] {
  const byId = new Map(shelves.map((shelf) => [shelf.id, shelf]))
  const parentMap = buildNormalizedParentMap(shelves)
  const chain: Shelf[] = []
  const seen = new Set<string>()
  let cursor: string | null = shelfId
  while (cursor && !seen.has(cursor)) {
    const shelf = byId.get(cursor)
    if (!shelf) break
    seen.add(cursor)
    chain.push(shelf)
    cursor = parentMap.get(cursor) ?? null
  }
  return chain.reverse()
}

export function getShelfPathLabel(
  shelves: readonly Shelf[],
  shelfId: string,
  separator = ' / ',
): string {
  return getShelfAncestors(shelves, shelfId)
    .map((shelf) => shelf.name)
    .join(separator)
}

export function getDescendantShelfIds(shelves: readonly Shelf[], rootShelfId: string): Set<string> {
  const parentMap = buildNormalizedParentMap(shelves)
  const childrenByParent = new Map<string | null, string[]>()
  for (const shelf of shelves) {
    const parentId = parentMap.get(shelf.id) ?? null
    const list = childrenByParent.get(parentId) ?? []
    list.push(shelf.id)
    childrenByParent.set(parentId, list)
  }
  const result = new Set<string>()
  const queue: string[] = [rootShelfId]
  while (queue.length > 0) {
    const current = queue.shift()!
    if (result.has(current)) continue
    result.add(current)
    for (const childId of childrenByParent.get(current) ?? []) {
      if (!result.has(childId)) queue.push(childId)
    }
  }
  return result
}

export function buildShelfTreeOptions(
  shelves: readonly Shelf[],
  excludeIds?: ReadonlySet<string>,
): ShelfTreeOption[] {
  const parentMap = buildNormalizedParentMap(shelves)
  const childrenByParent = new Map<string | null, Shelf[]>()
  for (const shelf of shelves) {
    const parentId = parentMap.get(shelf.id) ?? null
    const list = childrenByParent.get(parentId) ?? []
    list.push(shelf)
    childrenByParent.set(parentId, list)
  }

  const options: ShelfTreeOption[] = []
  const visit = (parentId: string | null, depth: number, prefix: string[]) => {
    for (const shelf of childrenByParent.get(parentId) ?? []) {
      if (excludeIds?.has(shelf.id)) continue
      const path = [...prefix, shelf.name]
      options.push({
        shelf,
        depth,
        pathLabel: path.join(' / '),
      })
      visit(shelf.id, depth + 1, path)
    }
  }
  visit(null, 0, [])
  return options
}

export function findShelfByName(
  shelves: readonly Shelf[],
  rawName: string,
  parentId: string | null = null,
): Shelf | null {
  const normalized = rawName.trim()
  if (!normalized) return null
  const parentMap = buildNormalizedParentMap(shelves)
  return (
    shelves.find(
      (shelf) =>
        shelf.name.trim() === normalized && (parentMap.get(shelf.id) ?? null) === parentId,
    ) ?? null
  )
}

export async function ensureShelfByName(
  folderName: string,
  shelves: Shelf[],
  createShelf: (name: string, parentId?: string) => Promise<string>,
  parentId: string | null = null,
): Promise<{ id: string; name: string; created: boolean } | null> {
  const trimmed = folderName.trim()
  if (!trimmed) return null
  const existing = findShelfByName(shelves, trimmed, parentId)
  if (existing) {
    return { id: existing.id, name: existing.name, created: false }
  }
  const id = await createShelf(trimmed, parentId ?? undefined)
  shelves.push({ id, parentId, name: trimmed, sortOrder: shelves.length })
  return { id, name: trimmed, created: true }
}

export async function ensureShelfPath(
  segments: readonly string[],
  parentId: string | null,
  shelves: Shelf[],
  createShelf: (name: string, parentId?: string) => Promise<string>,
): Promise<{ id: string; name: string; pathLabel: string; createdCount: number } | null> {
  const cleaned = segments.map((segment) => segment.trim()).filter(Boolean)
  if (cleaned.length === 0) return null

  let currentParentId = parentId
  let lastId = ''
  let lastName = ''
  let createdCount = 0
  const resolvedNames: string[] = []

  for (const segment of cleaned) {
    const ensured = await ensureShelfByName(segment, shelves, createShelf, currentParentId)
    if (!ensured) continue
    if (ensured.created) createdCount += 1
    currentParentId = ensured.id
    lastId = ensured.id
    lastName = ensured.name
    resolvedNames.push(ensured.name)
  }

  if (!lastId) return null
  return {
    id: lastId,
    name: lastName,
    pathLabel: resolvedNames.join(' / '),
    createdCount,
  }
}

function parseTimestampMs(raw: string): number {
  const trimmed = raw.trim()
  if (!trimmed) return Number.NEGATIVE_INFINITY
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const numeric = Number(trimmed)
    if (!Number.isFinite(numeric)) return Number.NEGATIVE_INFINITY
    return Math.abs(numeric) < 1e11 ? numeric * 1000 : numeric
  }
  const parsed = Date.parse(trimmed)
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed
}

export function sortBooks(
  books: Book[],
  sort: SortKey,
  bookRank?: ReadonlyMap<string, number>,
  direction: SortDirection = defaultSortDirection(sort),
): Book[] {
  const dirSign = direction === 'asc' ? 1 : -1
  if (sort === 'updated') {
    if (!bookRank) return direction === 'asc' ? [...books].reverse() : [...books]
    return [...books].sort((a, b) => {
      const rankDiff =
        (bookRank.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (bookRank.get(b.id) ?? Number.MAX_SAFE_INTEGER)
      return direction === 'desc' ? rankDiff : -rankDiff
    })
  }
  return [...books].sort((a, b) => {
    if (sort === 'title') return dirSign * compareNaturalStrings(a.title, b.title)
    if (sort === 'author') return dirSign * compareNaturalStrings(a.author ?? '', b.author ?? '')
    if (sort === 'progress') return dirSign * (a.progress - b.progress)
    if (sort === 'created') {
      const aTime = parseTimestampMs(a.createdAt)
      const bTime = parseTimestampMs(b.createdAt)
      if (aTime !== bTime) return dirSign * (aTime - bTime)
      return dirSign * a.createdAt.localeCompare(b.createdAt)
    }
    return 0
  })
}

export function sortFolderSummaries(
  folders: readonly FolderSummary[],
  sort: SortKey,
  bookRank: ReadonlyMap<string, number>,
  shelfRank: ReadonlyMap<string, number>,
  direction: SortDirection = defaultSortDirection(sort),
): FolderSummary[] {
  const dirSign = direction === 'asc' ? 1 : -1
  const fallback = (a: FolderSummary, b: FolderSummary) =>
    (shelfRank.get(a.shelf.id) ?? Number.MAX_SAFE_INTEGER) -
    (shelfRank.get(b.shelf.id) ?? Number.MAX_SAFE_INTEGER)

  return [...folders].sort((a, b) => {
    if (sort === 'updated') {
      if ((a.books.length === 0) !== (b.books.length === 0)) {
        return a.books.length === 0 ? 1 : -1
      }
      const rankA =
        a.books.length > 0
          ? (bookRank.get(a.books[0].id) ?? Number.MAX_SAFE_INTEGER)
          : Number.MAX_SAFE_INTEGER
      const rankB =
        b.books.length > 0
          ? (bookRank.get(b.books[0].id) ?? Number.MAX_SAFE_INTEGER)
          : Number.MAX_SAFE_INTEGER
      if (rankA !== rankB) return direction === 'desc' ? rankA - rankB : rankB - rankA
      return fallback(a, b)
    }
    if (sort === 'title') {
      return dirSign * compareNaturalStrings(a.shelf.name, b.shelf.name) || fallback(a, b)
    }
    if (sort === 'progress') {
      if ((a.books.length === 0) !== (b.books.length === 0)) {
        return a.books.length === 0 ? 1 : -1
      }
      const progressA = a.books.length > 0 ? a.books[0].progress : -1
      const progressB = b.books.length > 0 ? b.books[0].progress : -1
      if (progressA !== progressB) return dirSign * (progressA - progressB)
      return fallback(a, b)
    }
    if (sort === 'created') {
      if ((a.books.length === 0) !== (b.books.length === 0)) {
        return a.books.length === 0 ? 1 : -1
      }
      const createdA =
        a.books.length > 0 ? parseTimestampMs(a.books[0].createdAt) : Number.NEGATIVE_INFINITY
      const createdB =
        b.books.length > 0 ? parseTimestampMs(b.books[0].createdAt) : Number.NEGATIVE_INFINITY
      if (createdA !== createdB) return dirSign * (createdA - createdB)
      return fallback(a, b)
    }
    return fallback(a, b)
  })
}

export function matchesBookQuery(book: Book, rawQuery: string): boolean {
  const trimmed = rawQuery.trim()
  if (!trimmed) return true
  const title = book.title ?? ''
  const author = book.author ?? ''
  const combined = author ? `${title} ${author}` : title
  if (combined.toLowerCase().includes(trimmed.toLowerCase())) return true
  if (!hasPinyinQueryChars(trimmed)) return false
  if (matchesPinyinTokens(combined, trimmed)) return true

  const terms = trimmed.split(/\s+/).filter(Boolean)
  if (terms.length > 1) {
    return terms.every((term) => matchesTextQuery(title, term) || matchesTextQuery(author, term))
  }
  return false
}

export function buildAllFolderSummaries(
  books: Book[],
  shelves: Shelf[],
  sort: SortKey,
  direction: SortDirection = defaultSortDirection(sort),
): Map<string, FolderSummary> {
  const validShelfIds = new Set(shelves.map((shelf) => shelf.id))
  const bookRank = new Map(books.map((book, index) => [book.id, index]))
  const parentMap = buildNormalizedParentMap(shelves)
  const childrenByParent = new Map<string | null, Shelf[]>()
  const directBooksByShelf = new Map<string, Book[]>()

  for (const shelf of shelves) {
    directBooksByShelf.set(shelf.id, [])
    const parentId = parentMap.get(shelf.id) ?? null
    const list = childrenByParent.get(parentId) ?? []
    list.push(shelf)
    childrenByParent.set(parentId, list)
  }

  for (const book of books) {
    const shelfId = primaryShelfId(book, validShelfIds)
    if (shelfId) {
      directBooksByShelf.get(shelfId)?.push(book)
    }
  }

  const summaries = new Map<string, FolderSummary>()
  const computing = new Set<string>()

  const compute = (shelf: Shelf): FolderSummary => {
    const cached = summaries.get(shelf.id)
    if (cached) return cached
    if (computing.has(shelf.id)) {
      return {
        shelf,
        directBooks: [],
        books: [],
        childFolderCount: 0,
        previewBooks: [],
      }
    }
    computing.add(shelf.id)
    const directBooks = sortBooks(directBooksByShelf.get(shelf.id) ?? [], sort, bookRank, direction)
    const childShelves = childrenByParent.get(shelf.id) ?? []
    const descendantBooks: Book[] = []
    for (const child of childShelves) {
      descendantBooks.push(...compute(child).books)
    }
    const allBooks = sortBooks([...directBooks, ...descendantBooks], sort, bookRank, direction)
    const previewBooks = allBooks.slice(0, 4)
    const summary: FolderSummary = {
      shelf,
      directBooks,
      books: allBooks,
      childFolderCount: childShelves.length,
      previewBooks,
    }
    computing.delete(shelf.id)
    summaries.set(shelf.id, summary)
    return summary
  }

  for (const shelf of shelves) {
    compute(shelf)
  }

  return summaries
}

export function buildFolderSummaries(
  books: Book[],
  shelves: Shelf[],
  sort: SortKey,
  parentId: string | null = null,
  direction: SortDirection = defaultSortDirection(sort),
): FolderSummary[] {
  const parentMap = buildNormalizedParentMap(shelves)
  const bookRank = new Map(books.map((book, index) => [book.id, index]))
  const shelfRank = new Map(shelves.map((shelf, index) => [shelf.id, index]))
  const all = buildAllFolderSummaries(books, shelves, sort, direction)
  const folders = shelves
    .filter((shelf) => (parentMap.get(shelf.id) ?? null) === parentId)
    .map((shelf) => all.get(shelf.id)!)
  return sortFolderSummaries(folders, sort, bookRank, shelfRank, direction)
}

export function resolveRootContent(input: {
  books: Book[]
  shelves: Shelf[]
  query: string
  status: ReadingStatusFilter
  sort: SortKey
  direction?: SortDirection
}): {
  folders: FolderSummary[]
  books: Book[]
  isFiltered: boolean
} {
  const direction = input.direction ?? defaultSortDirection(input.sort)
  const trimmedQuery = input.query.trim().toLowerCase()
  const isFiltered = trimmedQuery.length > 0 || input.status !== 'all'
  const bookRank = new Map(input.books.map((book, index) => [book.id, index]))
  const shelfRank = new Map(input.shelves.map((shelf, index) => [shelf.id, index]))
  const allSummaries = buildAllFolderSummaries(input.books, input.shelves, input.sort, direction)

  if (isFiltered) {
    const matchingFolders =
      input.status === 'all' && trimmedQuery.length > 0
        ? sortFolderSummaries(
            input.shelves
              .filter((shelf) => matchesTextQuery(shelf.name, input.query))
              .map((shelf) => allSummaries.get(shelf.id)!),
            input.sort,
            bookRank,
            shelfRank,
            direction,
          )
        : []
    const matchingBooks = sortBooks(
      input.books.filter(
        (book) =>
          matchesBookQuery(book, input.query) && matchesReadingStatus(book.progress, input.status),
      ),
      input.sort,
      bookRank,
      direction,
    )
    return {
      folders: matchingFolders,
      books: matchingBooks,
      isFiltered: true,
    }
  }

  const parentMap = buildNormalizedParentMap(input.shelves)
  const validShelfIds = new Set(input.shelves.map((shelf) => shelf.id))
  const rootFolders = sortFolderSummaries(
    input.shelves
      .filter((shelf) => (parentMap.get(shelf.id) ?? null) === null)
      .map((shelf) => allSummaries.get(shelf.id)!),
    input.sort,
    bookRank,
    shelfRank,
    direction,
  )
  const unfiledBooks = sortBooks(
    input.books.filter((book) => primaryShelfId(book, validShelfIds) === null),
    input.sort,
    bookRank,
    direction,
  )
  return {
    folders: rootFolders,
    books: unfiledBooks,
    isFiltered: false,
  }
}

export function resolveFolderBooks(input: {
  books: Book[]
  shelves: Shelf[]
  shelfId: string
  query: string
  status: ReadingStatusFilter
  sort: SortKey
  direction?: SortDirection
}): {
  totalInFolder: number
  directBookCount: number
  childFolderCount: number
  folders: FolderSummary[]
  books: Book[]
  isFiltered: boolean
} {
  const direction = input.direction ?? defaultSortDirection(input.sort)
  const validShelfIds = new Set(input.shelves.map((shelf) => shelf.id))
  const parentMap = buildNormalizedParentMap(input.shelves)
  const bookRank = new Map(input.books.map((book, index) => [book.id, index]))
  const shelfRank = new Map(input.shelves.map((shelf, index) => [shelf.id, index]))
  const allSummaries = buildAllFolderSummaries(input.books, input.shelves, input.sort, direction)
  const subtreeIds = getDescendantShelfIds(input.shelves, input.shelfId)

  const directFolders = sortFolderSummaries(
    input.shelves
      .filter((shelf) => (parentMap.get(shelf.id) ?? null) === input.shelfId)
      .map((shelf) => allSummaries.get(shelf.id)!),
    input.sort,
    bookRank,
    shelfRank,
    direction,
  )

  const directBooks = input.books.filter(
    (book) => primaryShelfId(book, validShelfIds) === input.shelfId,
  )
  const subtreeBooks = input.books.filter((book) => {
    const shelfId = primaryShelfId(book, validShelfIds)
    return shelfId !== null && subtreeIds.has(shelfId)
  })

  const trimmedQuery = input.query.trim().toLowerCase()
  const isFiltered = trimmedQuery.length > 0 || input.status !== 'all'

  if (isFiltered) {
    const matchingFolders =
      input.status === 'all' && trimmedQuery.length > 0
        ? sortFolderSummaries(
            input.shelves
              .filter(
                (shelf) =>
                  shelf.id !== input.shelfId &&
                  subtreeIds.has(shelf.id) &&
                  matchesTextQuery(shelf.name, input.query),
              )
              .map((shelf) => allSummaries.get(shelf.id)!),
            input.sort,
            bookRank,
            shelfRank,
            direction,
          )
        : []
    const visibleBooks = sortBooks(
      subtreeBooks.filter(
        (book) =>
          matchesBookQuery(book, input.query) && matchesReadingStatus(book.progress, input.status),
      ),
      input.sort,
      bookRank,
      direction,
    )
    return {
      totalInFolder: subtreeBooks.length,
      directBookCount: directBooks.length,
      childFolderCount: directFolders.length,
      folders: matchingFolders,
      books: visibleBooks,
      isFiltered: true,
    }
  }

  return {
    totalInFolder: subtreeBooks.length,
    directBookCount: directBooks.length,
    childFolderCount: directFolders.length,
    folders: directFolders,
    books: sortBooks(directBooks, input.sort, bookRank, direction),
    isFiltered: false,
  }
}

export function resolveLibraryContent(input: {
  books: Book[]
  shelves: Shelf[]
  activeShelfId: string | null
  query: string
  status: ReadingStatusFilter
  sort: SortKey
  direction?: SortDirection
}): {
  folders: FolderSummary[]
  books: Book[]
  isFiltered: boolean
  isGlobalSearch: boolean
  folderStats: {
    totalInFolder: number
    directBookCount: number
    childFolderCount: number
  } | null
} {
  const isGlobalSearch = input.query.trim().length > 0

  if (!input.activeShelfId) {
    const root = resolveRootContent({
      books: input.books,
      shelves: input.shelves,
      query: input.query,
      status: input.status,
      sort: input.sort,
      direction: input.direction,
    })
    return {
      folders: root.folders,
      books: root.books,
      isFiltered: root.isFiltered,
      isGlobalSearch,
      folderStats: null,
    }
  }

  const folder = resolveFolderBooks({
    books: input.books,
    shelves: input.shelves,
    shelfId: input.activeShelfId,
    query: '',
    status: isGlobalSearch ? 'all' : input.status,
    sort: input.sort,
    direction: input.direction,
  })
  const folderStats = {
    totalInFolder: folder.totalInFolder,
    directBookCount: folder.directBookCount,
    childFolderCount: folder.childFolderCount,
  }

  if (isGlobalSearch) {
    const globalResult = resolveRootContent({
      books: input.books,
      shelves: input.shelves,
      query: input.query,
      status: input.status,
      sort: input.sort,
      direction: input.direction,
    })
    return {
      folders: globalResult.folders,
      books: globalResult.books,
      isFiltered: true,
      isGlobalSearch: true,
      folderStats,
    }
  }

  return {
    folders: folder.folders,
    books: folder.books,
    isFiltered: folder.isFiltered,
    isGlobalSearch: false,
    folderStats,
  }
}
