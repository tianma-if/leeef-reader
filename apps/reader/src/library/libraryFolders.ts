import type { Book, Shelf } from '../api'

export type SortKey = 'updated' | 'title' | 'author' | 'progress' | 'created'
export type ReadingStatusFilter = 'all' | 'unread' | 'reading' | 'finished'

export type FolderSummary = {
  shelf: Shelf
  books: Book[]
  previewBooks: Book[]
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

export function findShelfByName(shelves: readonly Shelf[], rawName: string): Shelf | null {
  const normalized = rawName.trim()
  if (!normalized) return null
  return shelves.find((shelf) => shelf.name.trim() === normalized) ?? null
}

export async function ensureShelfByName(
  folderName: string,
  shelves: Shelf[],
  createShelf: (name: string) => Promise<string>,
): Promise<{ id: string; name: string; created: boolean } | null> {
  const trimmed = folderName.trim()
  if (!trimmed) return null
  const existing = findShelfByName(shelves, trimmed)
  if (existing) {
    return { id: existing.id, name: existing.name, created: false }
  }
  const id = await createShelf(trimmed)
  shelves.push({ id, name: trimmed, sortOrder: shelves.length })
  return { id, name: trimmed, created: true }
}

export function sortBooks(books: Book[], sort: SortKey): Book[] {
  if (sort === 'updated') return [...books]
  return [...books].sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title, 'zh')
    if (sort === 'author') return (a.author ?? '').localeCompare(b.author ?? '', 'zh')
    if (sort === 'progress') return b.progress - a.progress
    if (sort === 'created') return b.createdAt.localeCompare(a.createdAt)
    return 0
  })
}

export function matchesBookQuery(book: Book, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase()
  if (!query) return true
  const haystack = `${book.title} ${book.author ?? ''}`.toLowerCase()
  return haystack.includes(query)
}

export function buildFolderSummaries(books: Book[], shelves: Shelf[], sort: SortKey): FolderSummary[] {
  const validShelfIds = new Set(shelves.map((shelf) => shelf.id))
  const booksByShelf = new Map<string, Book[]>()
  for (const shelf of shelves) {
    booksByShelf.set(shelf.id, [])
  }
  for (const book of books) {
    const shelfId = primaryShelfId(book, validShelfIds)
    if (shelfId) {
      booksByShelf.get(shelfId)?.push(book)
    }
  }
  return shelves.map((shelf) => {
    const shelfBooks = sortBooks(booksByShelf.get(shelf.id) ?? [], sort)
    return {
      shelf,
      books: shelfBooks,
      previewBooks: shelfBooks.slice(0, 4),
    }
  })
}

export function resolveRootContent(input: {
  books: Book[]
  shelves: Shelf[]
  query: string
  status: ReadingStatusFilter
  sort: SortKey
}): {
  folders: FolderSummary[]
  books: Book[]
  isFiltered: boolean
} {
  const trimmedQuery = input.query.trim().toLowerCase()
  const isFiltered = trimmedQuery.length > 0 || input.status !== 'all'
  const allFolders = buildFolderSummaries(input.books, input.shelves, input.sort)

  if (isFiltered) {
    const matchingFolders =
      input.status === 'all' && trimmedQuery.length > 0
        ? allFolders.filter((folder) => folder.shelf.name.toLowerCase().includes(trimmedQuery))
        : []
    const matchingBooks = sortBooks(
      input.books.filter(
        (book) =>
          matchesBookQuery(book, input.query) && matchesReadingStatus(book.progress, input.status),
      ),
      input.sort,
    )
    return {
      folders: matchingFolders,
      books: matchingBooks,
      isFiltered: true,
    }
  }

  const validShelfIds = new Set(input.shelves.map((shelf) => shelf.id))
  const unfiledBooks = sortBooks(
    input.books.filter((book) => primaryShelfId(book, validShelfIds) === null),
    input.sort,
  )
  return {
    folders: allFolders,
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
}): {
  totalInFolder: number
  books: Book[]
  isFiltered: boolean
} {
  const validShelfIds = new Set(input.shelves.map((shelf) => shelf.id))
  const inFolder = input.books.filter(
    (book) => primaryShelfId(book, validShelfIds) === input.shelfId,
  )
  const isFiltered = input.query.trim().length > 0 || input.status !== 'all'
  const visible = sortBooks(
    inFolder.filter(
      (book) =>
        matchesBookQuery(book, input.query) && matchesReadingStatus(book.progress, input.status),
    ),
    input.sort,
  )
  return {
    totalInFolder: inFolder.length,
    books: visible,
    isFiltered,
  }
}
