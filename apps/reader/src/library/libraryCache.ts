import { api, type Book, type Shelf, type Tag } from '../api'

export const LIBRARY_SNAPSHOT_STORAGE_KEY = 'leeef_library_snapshot_v1'
const SNAPSHOT_VERSION = 1

export type LibrarySnapshot = {
  books: Book[]
  tags: Tag[]
  shelves: Shelf[]
}

export type LibraryViewState = 'loading' | 'empty' | 'no-matches' | 'ready'

type StorageReader = Pick<Storage, 'getItem'>
type StorageWriter = Pick<Storage, 'setItem' | 'removeItem'>

type PersistedLibrarySnapshot = {
  version: number
  books: Book[]
  tags: Tag[]
  shelves: Shelf[]
}

let memorySnapshot: LibrarySnapshot | null = null
let inflightBooks: Promise<Book[]> | null = null
let inflightSnapshot: Promise<LibrarySnapshot> | null = null
let booksSeq = 0
let snapshotSeq = 0

function defaultStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    const storage = window.localStorage
    return storage && typeof storage.getItem === 'function' ? storage : null
  } catch {
    return null
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isValidBook(value: unknown): value is Book {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    typeof record.sha256 === 'string' &&
    typeof record.title === 'string' &&
    typeof record.mediaType === 'string' &&
    typeof record.isAvailableLocally === 'boolean' &&
    typeof record.createdAt === 'string' &&
    typeof record.updatedAt === 'string' &&
    typeof record.progress === 'number' &&
    Number.isFinite(record.progress) &&
    isStringArray(record.tags) &&
    isStringArray(record.shelfIds)
  )
}

function isValidTag(value: unknown): value is Tag {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.color === 'number' &&
    Number.isFinite(record.color)
  )
}

function isValidShelf(value: unknown): value is Shelf {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.sortOrder === 'number' &&
    Number.isFinite(record.sortOrder)
  )
}

function compactBookForStorage(book: Book): Book {
  return {
    ...book,
    description: null,
  }
}

export function readLibrarySnapshot(storage?: StorageReader | null): LibrarySnapshot | null {
  const usingDefault = storage === undefined
  if (usingDefault && memorySnapshot !== null) {
    return memorySnapshot
  }

  const target = usingDefault ? defaultStorage() : storage
  if (!target) return null

  try {
    const raw = target.getItem(LIBRARY_SNAPSHOT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersistedLibrarySnapshot> | null
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.version !== SNAPSHOT_VERSION ||
      !Array.isArray(parsed.books) ||
      !Array.isArray(parsed.tags) ||
      !Array.isArray(parsed.shelves)
    ) {
      return null
    }
    if (
      !parsed.books.every(isValidBook) ||
      !parsed.tags.every(isValidTag) ||
      !parsed.shelves.every(isValidShelf)
    ) {
      return null
    }
    const snapshot: LibrarySnapshot = {
      books: parsed.books,
      tags: parsed.tags,
      shelves: parsed.shelves,
    }
    if (usingDefault) {
      memorySnapshot = snapshot
    }
    return snapshot
  } catch {
    return null
  }
}

export function writeLibrarySnapshot(
  snapshot: LibrarySnapshot,
  storage?: StorageWriter | null,
): void {
  const usingDefault = storage === undefined
  if (usingDefault) {
    memorySnapshot = snapshot
  }

  const target = usingDefault ? defaultStorage() : storage
  if (!target) return

  const payload: PersistedLibrarySnapshot = {
    version: SNAPSHOT_VERSION,
    books: snapshot.books.map(compactBookForStorage),
    tags: snapshot.tags,
    shelves: snapshot.shelves,
  }

  try {
    target.setItem(LIBRARY_SNAPSHOT_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Avoid keeping a stale snapshot if storage quota is exceeded.
    try {
      target.removeItem(LIBRARY_SNAPSHOT_STORAGE_KEY)
    } catch {
      // Ignore storage errors in restricted environments.
    }
  }
}

export function resolveLibraryViewState(input: {
  loaded: boolean
  hasSnapshot: boolean
  bookCount: number
  visibleCount: number
}): LibraryViewState {
  if (input.visibleCount > 0) return 'ready'
  if (input.bookCount > 0) return 'no-matches'
  if (!input.loaded && !input.hasSnapshot) return 'loading'
  return 'empty'
}

export function fetchBooks(options?: { force?: boolean }): Promise<Book[]> {
  const force = options?.force ?? false
  if (!force && inflightBooks) return inflightBooks

  const seq = ++booksSeq
  const promise = api.listBooks().then(
    (books) => {
      if (inflightBooks === promise) inflightBooks = null
      if (seq === booksSeq && memorySnapshot) {
        writeLibrarySnapshot({ ...memorySnapshot, books })
      }
      return books
    },
    (error) => {
      if (inflightBooks === promise) inflightBooks = null
      throw error
    },
  )

  inflightBooks = promise
  return promise
}

export function fetchLibrarySnapshot(options?: { force?: boolean }): Promise<LibrarySnapshot> {
  const force = options?.force ?? false
  if (!force && inflightSnapshot) return inflightSnapshot

  const seq = ++snapshotSeq
  const booksPromise = fetchBooks({ force })
  const promise = Promise.all([booksPromise, api.listTags(), api.listShelves()]).then(
    ([books, tags, shelves]) => {
      if (inflightSnapshot === promise) inflightSnapshot = null
      const snapshot: LibrarySnapshot = { books, tags, shelves }
      if (seq === snapshotSeq) {
        writeLibrarySnapshot(snapshot)
      }
      return snapshot
    },
    (error) => {
      if (inflightSnapshot === promise) inflightSnapshot = null
      throw error
    },
  )

  inflightSnapshot = promise
  return promise
}

export function resetLibraryCacheForTest(): void {
  memorySnapshot = null
  inflightBooks = null
  inflightSnapshot = null
  booksSeq = 0
  snapshotSeq = 0
}
