import { describe, expect, it } from 'vitest'
import type { Book, Shelf } from '../api'
import {
  buildFolderSummaries,
  buildShelfTreeOptions,
  ensureShelfByName,
  ensureShelfPath,
  findShelfByName,
  getDescendantShelfIds,
  getShelfAncestors,
  getShelfPathLabel,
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

  it('supports multi-level nested shelves, breadcrumbs, recursive counts, and tree options', () => {
    const nestedShelves: Shelf[] = [
      { id: 'a', parentId: null, name: 'A', sortOrder: 0 },
      { id: 'b', parentId: 'a', name: '小说', sortOrder: 0 },
      { id: 'c', parentId: 'b', name: '科幻', sortOrder: 0 },
      { id: 'd', parentId: 'a', name: '历史', sortOrder: 1 },
      { id: 'e', parentId: null, name: '技术', sortOrder: 1 },
    ]
    const books = [
      makeBook({ id: 'book-a', title: 'A卷', shelfIds: ['a'] }),
      makeBook({ id: 'book-c', title: '三体', shelfIds: ['c'] }),
      makeBook({ id: 'book-d', title: '史记', shelfIds: ['d'] }),
      makeBook({ id: 'book-root', title: '散落书', shelfIds: [] }),
    ]

    expect(getShelfAncestors(nestedShelves, 'c').map((s) => s.name)).toEqual(['A', '小说', '科幻'])
    expect(getShelfPathLabel(nestedShelves, 'c')).toBe('A / 小说 / 科幻')
    expect([...getDescendantShelfIds(nestedShelves, 'a')].sort()).toEqual(['a', 'b', 'c', 'd'])

    const root = resolveRootContent({
      books,
      shelves: nestedShelves,
      query: '',
      status: 'all',
      sort: 'updated',
    })
    expect(root.folders.map((f) => f.shelf.id)).toEqual(['a', 'e'])
    expect(root.folders[0].books.map((b) => b.id)).toEqual(['book-a', 'book-c', 'book-d'])
    expect(root.folders[0].childFolderCount).toBe(2)
    expect(root.books.map((b) => b.id)).toEqual(['book-root'])

    const insideA = resolveFolderBooks({
      books,
      shelves: nestedShelves,
      shelfId: 'a',
      query: '',
      status: 'all',
      sort: 'updated',
    })
    expect(insideA.folders.map((f) => f.shelf.id)).toEqual(['b', 'd'])
    expect(insideA.books.map((b) => b.id)).toEqual(['book-a'])
    expect(insideA.totalInFolder).toBe(3)
    expect(insideA.childFolderCount).toBe(2)

    const searchInA = resolveFolderBooks({
      books,
      shelves: nestedShelves,
      shelfId: 'a',
      query: '三体',
      status: 'all',
      sort: 'updated',
    })
    expect(searchInA.books.map((b) => b.id)).toEqual(['book-c'])

    const treeOptions = buildShelfTreeOptions(nestedShelves, getDescendantShelfIds(nestedShelves, 'b'))
    expect(treeOptions.map((o) => `${o.depth}:${o.pathLabel}`)).toEqual([
      '0:A',
      '1:A / 历史',
      '0:技术',
    ])
  })

  it('creates and reuses multi-level shelf paths under an optional parent', async () => {
    const working: Shelf[] = [{ id: 'existing-a', parentId: null, name: 'A', sortOrder: 0 }]
    const created: Array<{ name: string; parentId?: string }> = []
    const createShelf = async (name: string, parentId?: string) => {
      created.push({ name, parentId })
      return `s-${created.length}`
    }

    const first = await ensureShelfPath(['A', '小说', '科幻'], null, working, createShelf)
    expect(first).toEqual({
      id: 's-2',
      name: '科幻',
      pathLabel: 'A / 小说 / 科幻',
      createdCount: 2,
    })
    expect(created).toEqual([
      { name: '小说', parentId: 'existing-a' },
      { name: '科幻', parentId: 's-1' },
    ])

    const sibling = await ensureShelfPath(['A', '小说', '武侠'], null, working, createShelf)
    expect(sibling).toEqual({
      id: 's-3',
      name: '武侠',
      pathLabel: 'A / 小说 / 武侠',
      createdCount: 1,
    })
    expect(created[2]).toEqual({ name: '武侠', parentId: 's-1' })

    // Same name under a different parent creates a distinct child shelf
    const sameNameElsewhere = await ensureShelfPath(['B', '小说'], null, working, createShelf)
    expect(sameNameElsewhere?.id).toBe('s-5')
    expect(created[4]).toEqual({ name: '小说', parentId: 's-4' })
  })
})
