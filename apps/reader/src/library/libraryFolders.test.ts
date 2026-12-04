import { describe, expect, it } from 'vitest'
import type { Book, Shelf } from '../api'
import {
  buildFolderSummaries,
  ensureShelfByName,
  findShelfByName,
  matchesReadingStatus,
  primaryShelfId,
  resolveFolderBooks,
  resolveRootContent,
} from './libraryFolders'

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    sha256: 'hash-1',
    title: '三体',
    author: '刘慈欣',
    mediaType: 'application/epub+zip',
    isAvailableLocally: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
    progress: 0,
    tags: [],
    shelfIds: [],
    ...overrides,
  }
}

const shelves: Shelf[] = [
  { id: 'shelf-scifi', name: '科幻', sortOrder: 0 },
  { id: 'shelf-history', name: '历史', sortOrder: 1 },
  { id: 'shelf-empty', name: '待读', sortOrder: 2 },
]

describe('libraryFolders', () => {
  it('classifies reading statuses consistently', () => {
    expect(matchesReadingStatus(0, 'unread')).toBe(true)
    expect(matchesReadingStatus(0.001, 'unread')).toBe(true)
    expect(matchesReadingStatus(0.25, 'unread')).toBe(false)

    expect(matchesReadingStatus(0, 'reading')).toBe(false)
    expect(matchesReadingStatus(0.25, 'reading')).toBe(true)
    expect(matchesReadingStatus(0.999, 'reading')).toBe(false)

    expect(matchesReadingStatus(0.99, 'finished')).toBe(false)
    expect(matchesReadingStatus(0.999, 'finished')).toBe(true)
    expect(matchesReadingStatus(1, 'finished')).toBe(true)
  })

  it('resolves a single primary shelf for legacy multi-shelf books and ignores stale ids', () => {
    const valid = new Set(shelves.map((s) => s.id))
    expect(primaryShelfId(makeBook({ shelfIds: ['deleted-shelf', 'shelf-history', 'shelf-scifi'] }), valid)).toBe(
      'shelf-history',
    )
    expect(primaryShelfId(makeBook({ shelfIds: ['deleted-shelf'] }), valid)).toBeNull()
    expect(primaryShelfId(makeBook({ shelfIds: [] }), valid)).toBeNull()
  })

  it('builds folder summaries including empty folders and caps cover previews to 4', () => {
    const books = Array.from({ length: 6 }, (_, index) =>
      makeBook({
        id: `book-${index}`,
        title: `书 ${index}`,
        shelfIds: ['shelf-scifi'],
      }),
    )
    const summaries = buildFolderSummaries(books, shelves, 'updated')
    expect(summaries.map((item) => item.shelf.id)).toEqual([
      'shelf-scifi',
      'shelf-history',
      'shelf-empty',
    ])
    expect(summaries[0].books).toHaveLength(6)
    expect(summaries[0].previewBooks).toHaveLength(4)
    expect(summaries[2].books).toHaveLength(0)
    expect(summaries[2].previewBooks).toHaveLength(0)
  })

  it('shows folders and only unfiled books at root when unfiltered', () => {
    const books = [
      makeBook({ id: 'b1', title: '三体', shelfIds: ['shelf-scifi'] }),
      makeBook({ id: 'b2', title: '明朝那些事儿', shelfIds: ['shelf-history', 'shelf-scifi'] }),
      makeBook({ id: 'b3', title: '未分类的书', shelfIds: [] }),
    ]
    const root = resolveRootContent({
      books,
      shelves,
      query: '',
      status: 'all',
      sort: 'updated',
    })
    expect(root.isFiltered).toBe(false)
    expect(root.folders).toHaveLength(3)
    expect(root.folders.find((f) => f.shelf.id === 'shelf-scifi')?.books.map((b) => b.id)).toEqual([
      'b1',
    ])
    expect(
      root.folders.find((f) => f.shelf.id === 'shelf-history')?.books.map((b) => b.id),
    ).toEqual(['b2'])
    expect(root.books.map((b) => b.id)).toEqual(['b3'])
  })

  it('searches across all books (including inside folders) and matching folder names at root', () => {
    const books = [
      makeBook({ id: 'b1', title: '三体', progress: 0.5, shelfIds: ['shelf-scifi'] }),
      makeBook({ id: 'b2', title: '球状闪电', progress: 1, shelfIds: ['shelf-scifi'] }),
      makeBook({ id: 'b3', title: '万历十五年', progress: 0, shelfIds: [] }),
    ]

    const byTitle = resolveRootContent({
      books,
      shelves,
      query: '三体',
      status: 'all',
      sort: 'updated',
    })
    expect(byTitle.isFiltered).toBe(true)
    expect(byTitle.folders).toHaveLength(0)
    expect(byTitle.books.map((b) => b.id)).toEqual(['b1'])

    const byFolderName = resolveRootContent({
      books,
      shelves,
      query: '科幻',
      status: 'all',
      sort: 'updated',
    })
    expect(byFolderName.folders.map((f) => f.shelf.id)).toEqual(['shelf-scifi'])

    const byStatus = resolveRootContent({
      books,
      shelves,
      query: '',
      status: 'finished',
      sort: 'updated',
    })
    expect(byStatus.folders).toHaveLength(0)
    expect(byStatus.books.map((b) => b.id)).toEqual(['b2'])
  })

  it('filters and tracks total book count inside a specific folder', () => {
    const books = [
      makeBook({ id: 'b1', title: '三体', progress: 0.4, shelfIds: ['shelf-scifi'] }),
      makeBook({ id: 'b2', title: '黑暗森林', progress: 1, shelfIds: ['shelf-scifi'] }),
      makeBook({ id: 'b3', title: '未分类的书', progress: 0.4, shelfIds: [] }),
    ]

    const inside = resolveFolderBooks({
      books,
      shelves,
      shelfId: 'shelf-scifi',
      query: '',
      status: 'reading',
      sort: 'updated',
    })
    expect(inside.totalInFolder).toBe(2)
    expect(inside.isFiltered).toBe(true)
    expect(inside.books.map((b) => b.id)).toEqual(['b1'])
  })

  it('reuses existing shelves by trimmed name or creates a new shelf when importing a folder', async () => {
    const working: Shelf[] = [{ id: 'shelf-1', name: '科幻小说', sortOrder: 0 }]
    const createdNames: string[] = []
    const createShelf = async (name: string) => {
      createdNames.push(name)
      return `created-${createdNames.length}`
    }

    expect(findShelfByName(working, '  科幻小说  ')?.id).toBe('shelf-1')
    expect(findShelfByName(working, '   ')).toBeNull()

    const reused = await ensureShelfByName(' 科幻小说 ', working, createShelf)
    expect(reused).toEqual({ id: 'shelf-1', name: '科幻小说', created: false })
    expect(createdNames).toEqual([])

    const created = await ensureShelfByName('历史传记', working, createShelf)
    expect(created).toEqual({ id: 'created-1', name: '历史传记', created: true })
    expect(working).toHaveLength(2)

    const reusedSecondTime = await ensureShelfByName('历史传记', working, createShelf)
    expect(reusedSecondTime).toEqual({ id: 'created-1', name: '历史传记', created: false })
    expect(createdNames).toEqual(['历史传记'])
  })
})
