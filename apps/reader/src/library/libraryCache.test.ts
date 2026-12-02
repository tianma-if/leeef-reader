import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type Book, type Shelf, type Tag } from '../api'
import {
  LIBRARY_SNAPSHOT_STORAGE_KEY,
  fetchBooks,
  fetchLibrarySnapshot,
  readLibrarySnapshot,
  resetLibraryCacheForTest,
  resolveLibraryViewState,
  writeLibrarySnapshot,
} from './libraryCache'

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    sha256: 'abc123',
    title: '三体',
    author: '刘慈欣',
    description: '一段很长的简介',
    mediaType: 'application/epub+zip',
    filePath: '/books/book-1.epub',
    coverPath: '/covers/book-1.img',
    rating: null,
    isAvailableLocally: true,
    createdAt: '1700000000',
    updatedAt: '1700000100',
    progress: 0.42,
    locator: 'epubcfi(/6/2)',
    chapterTitle: '第一章',
    tags: ['科幻'],
    shelfIds: ['shelf-1'],
    ...overrides,
  }
}

function makeMemoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
}

afterEach(() => {
  resetLibraryCacheForTest()
  vi.restoreAllMocks()
})

describe('libraryCache snapshot persistence', () => {
  it('round-trips a valid snapshot and strips long book descriptions in storage', () => {
    const storage = makeMemoryStorage()
    const tags: Tag[] = [{ id: 'tag-1', name: '科幻', color: 0x3d4a3c }]
    const shelves: Shelf[] = [{ id: 'shelf-1', parentId: null, name: '在读', sortOrder: 0 }]

    writeLibrarySnapshot({ books: [makeBook()], tags, shelves }, storage)

    const loaded = readLibrarySnapshot(storage)
    expect(loaded).not.toBeNull()
    expect(loaded?.books).toHaveLength(1)
    expect(loaded?.books[0].title).toBe('三体')
    expect(loaded?.books[0].description).toBeNull()
    expect(loaded?.tags).toEqual(tags)
    expect(loaded?.shelves).toEqual(shelves)
  })

  it('returns null when storage contains malformed or mismatched version data', () => {
    const storage = makeMemoryStorage()

    storage.setItem(LIBRARY_SNAPSHOT_STORAGE_KEY, '{not-json')
    expect(readLibrarySnapshot(storage)).toBeNull()

    storage.setItem(
      LIBRARY_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({ version: 99, books: [], tags: [], shelves: [] }),
    )
    expect(readLibrarySnapshot(storage)).toBeNull()

    storage.setItem(
      LIBRARY_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({ version: 1, books: [{ id: 'broken' }], tags: [], shelves: [] }),
    )
    expect(readLibrarySnapshot(storage)).toBeNull()
  })

  it('clears stale snapshot when writing hits storage quota', () => {
    const removeItem = vi.fn()
    const failingStorage = {
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem,
    }

    writeLibrarySnapshot({ books: [makeBook()], tags: [], shelves: [] }, failingStorage)
    expect(removeItem).toHaveBeenCalledWith(LIBRARY_SNAPSHOT_STORAGE_KEY)
  })
})

describe('resolveLibraryViewState', () => {
  it('shows loading skeleton instead of empty state on cold start without cached snapshot', () => {
    expect(
      resolveLibraryViewState({
        loaded: false,
        hasSnapshot: false,
        bookCount: 0,
        visibleCount: 0,
      }),
    ).toBe('loading')
  })

  it('renders books immediately when hydrated from cache before backend reload finishes', () => {
    expect(
      resolveLibraryViewState({
        loaded: false,
        hasSnapshot: true,
        bookCount: 5,
        visibleCount: 5,
      }),
    ).toBe('ready')
  })

  it('shows empty state after initial load completes with zero books', () => {
    expect(
      resolveLibraryViewState({
        loaded: true,
        hasSnapshot: false,
        bookCount: 0,
        visibleCount: 0,
      }),
    ).toBe('empty')
  })

  it('shows no-matches when books exist but filters hide them', () => {
    expect(
      resolveLibraryViewState({
        loaded: true,
        hasSnapshot: true,
        bookCount: 3,
        visibleCount: 0,
      }),
    ).toBe('no-matches')
  })
})

describe('libraryCache request deduplication', () => {
  it('deduplicates concurrent cold-start listBooks calls between App and LibraryScreen', async () => {
    let resolveBooks!: (books: Book[]) => void
    const listBooksSpy = vi.spyOn(api, 'listBooks').mockImplementation(
      () => new Promise<Book[]>((resolve) => {
        resolveBooks = resolve
      }),
    )
    const listTagsSpy = vi.spyOn(api, 'listTags').mockResolvedValue([])
    const listShelvesSpy = vi.spyOn(api, 'listShelves').mockResolvedValue([])

    const appPromise = fetchBooks()
    const screenPromise = fetchLibrarySnapshot()

    expect(listBooksSpy).toHaveBeenCalledTimes(1)
    expect(listTagsSpy).toHaveBeenCalledTimes(1)
    expect(listShelvesSpy).toHaveBeenCalledTimes(1)

    const books = [makeBook()]
    resolveBooks(books)

    const [appBooks, snapshot] = await Promise.all([appPromise, screenPromise])
    expect(appBooks).toEqual(books)
    expect(snapshot.books).toEqual(books)
  })

  it('bypasses inflight deduplication when force is true', async () => {
    let resolveFirst!: (books: Book[]) => void
    let resolveSecond!: (books: Book[]) => void
    const listBooksSpy = vi
      .spyOn(api, 'listBooks')
      .mockImplementationOnce(
        () => new Promise<Book[]>((resolve) => {
          resolveFirst = resolve
        }),
      )
      .mockImplementationOnce(
        () => new Promise<Book[]>((resolve) => {
          resolveSecond = resolve
        }),
      )

    const first = fetchBooks()
    const second = fetchBooks({ force: true })
    expect(listBooksSpy).toHaveBeenCalledTimes(2)

    const latestBooks = [makeBook({ id: 'book-2', title: '黑暗森林' })]
    resolveSecond(latestBooks)
    resolveFirst([makeBook({ id: 'book-1', title: '三体' })])

    expect(await second).toEqual(latestBooks)
    expect(await first).toHaveLength(1)
  })
})
