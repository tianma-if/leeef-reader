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
  resolveLibraryContent,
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

  it('sorts folders by most recently read book including nested subfolders and updates cover previews', () => {
    const libraryShelves: Shelf[] = [
      { id: 'guoxue', parentId: null, name: '国学与修行', sortOrder: 0 },
      { id: 'shici', parentId: null, name: '诗词文史', sortOrder: 1 },
      { id: 'webnovel', parentId: null, name: '网络小说', sortOrder: 2 },
      { id: 'webnovel-xuanhuan', parentId: 'webnovel', name: '玄幻', sortOrder: 0 },
      { id: 'webnovel-wuxian', parentId: 'webnovel', name: '无限流', sortOrder: 1 },
      { id: 'empty', parentId: null, name: '待读', sortOrder: 3 },
    ]
    // Input books are ordered by recency (COALESCE(progress.updated_at, book.updated_at) DESC).
    const books = [
      makeBook({ id: 'wjxm', title: '玩家凶猛', shelfIds: ['webnovel-wuxian'] }),
      makeBook({ id: 'shici-1', title: '唐诗三百首', shelfIds: ['shici'] }),
      makeBook({ id: 'webnovel-direct-1', title: '直接书1', shelfIds: ['webnovel'] }),
      makeBook({ id: 'webnovel-direct-2', title: '直接书2', shelfIds: ['webnovel'] }),
      makeBook({ id: 'webnovel-direct-3', title: '直接书3', shelfIds: ['webnovel'] }),
      makeBook({ id: 'webnovel-direct-4', title: '直接书4', shelfIds: ['webnovel'] }),
      makeBook({ id: 'xuanhuan-1', title: '诡秘之主', shelfIds: ['webnovel-xuanhuan'] }),
      makeBook({ id: 'guoxue-1', title: '道德经', shelfIds: ['guoxue'] }),
    ]

    const root = resolveRootContent({
      books,
      shelves: libraryShelves,
      query: '',
      status: 'all',
      sort: 'updated',
    })
    expect(root.folders.map((folder) => folder.shelf.id)).toEqual([
      'webnovel',
      'shici',
      'guoxue',
      'empty',
    ])
    // Parent folder preview must surface the most recently read book even when it lives in a child folder.
    expect(root.folders[0].previewBooks.map((book) => book.id)).toEqual([
      'wjxm',
      'webnovel-direct-1',
      'webnovel-direct-2',
      'webnovel-direct-3',
    ])

    const insideWebnovel = resolveFolderBooks({
      books,
      shelves: libraryShelves,
      shelfId: 'webnovel',
      query: '',
      status: 'all',
      sort: 'updated',
    })
    expect(insideWebnovel.folders.map((folder) => folder.shelf.id)).toEqual([
      'webnovel-wuxian',
      'webnovel-xuanhuan',
    ])
  })

  it('sorts folders according to title, progress, created time, and preserves order for author', () => {
    const libraryShelves: Shelf[] = [
      { id: 's-z', name: '哲学', sortOrder: 0 },
      { id: 's-a', name: '传记', sortOrder: 1 },
      { id: 's-empty', name: '空目录', sortOrder: 2 },
    ]
    const books = [
      makeBook({
        id: 'b-z',
        title: '理想国',
        progress: 0.2,
        createdAt: '2026-01-01T00:00:00Z',
        shelfIds: ['s-z'],
      }),
      makeBook({
        id: 'b-a',
        title: '史蒂夫·乔布斯传',
        progress: 0.85,
        createdAt: '1796636533',
        shelfIds: ['s-a'],
      }),
    ]

    expect(
      resolveRootContent({ books, shelves: libraryShelves, query: '', status: 'all', sort: 'title' })
        .folders.map((folder) => folder.shelf.id),
    ).toEqual(['s-a', 's-empty', 's-z'])

    expect(
      resolveRootContent({ books, shelves: libraryShelves, query: '', status: 'all', sort: 'progress' })
        .folders.map((folder) => folder.shelf.id),
    ).toEqual(['s-a', 's-z', 's-empty'])

    // Numeric Unix seconds (Dec 2026) sorts newer than RFC3339 Jan 2026.
    expect(
      resolveRootContent({ books, shelves: libraryShelves, query: '', status: 'all', sort: 'created' })
        .folders.map((folder) => folder.shelf.id),
    ).toEqual(['s-a', 's-z', 's-empty'])

    expect(
      resolveRootContent({ books, shelves: libraryShelves, query: '', status: 'all', sort: 'author' })
        .folders.map((folder) => folder.shelf.id),
    ).toEqual(['s-z', 's-a', 's-empty'])
  })

  it('sorts books and folders by title using natural numeric and Chinese numeral order', () => {
    const volumeShelves: Shelf[] = [
      { id: 'v10', name: '第十卷', sortOrder: 0 },
      { id: 'v2', name: '第二卷', sortOrder: 1 },
      { id: 'v8', name: '第八卷', sortOrder: 2 },
      { id: 'v1', name: '第一卷', sortOrder: 3 },
    ]
    const volumeBooks: Book[] = [
      makeBook({ id: 'b10', title: '三体 第10卷' }),
      makeBook({ id: 'b2', title: '三体 第2卷' }),
      makeBook({ id: 'b1', title: '三体 第1卷' }),
      makeBook({ id: 'bc8', title: '三体 第八卷' }),
      makeBook({ id: 'bc1', title: '三体 第一卷' }),
    ]

    const root = resolveRootContent({
      books: volumeBooks,
      shelves: volumeShelves,
      query: '',
      status: 'all',
      sort: 'title',
    })
    expect(root.folders.map((folder) => folder.shelf.id)).toEqual(['v1', 'v2', 'v8', 'v10'])
    expect(root.books.map((book) => book.title)).toEqual([
      '三体 第1卷',
      '三体 第一卷',
      '三体 第2卷',
      '三体 第八卷',
      '三体 第10卷',
    ])

    const descRoot = resolveRootContent({
      books: volumeBooks,
      shelves: volumeShelves,
      query: '',
      status: 'all',
      sort: 'title',
      direction: 'desc',
    })
    expect(descRoot.folders.map((folder) => folder.shelf.id)).toEqual(['v10', 'v8', 'v2', 'v1'])
    expect(descRoot.books.map((book) => book.title)).toEqual([
      '三体 第10卷',
      '三体 第八卷',
      '三体 第2卷',
      '三体 第一卷',
      '三体 第1卷',
    ])
  })

  it('supports ascending and descending directions for all sort keys while keeping empty folders last', () => {
    const libraryShelves: Shelf[] = [
      { id: 's-new', name: '新近', sortOrder: 0 },
      { id: 's-old', name: '早期', sortOrder: 1 },
      { id: 's-empty', name: '空目录', sortOrder: 2 },
    ]
    const books = [
      makeBook({
        id: 'b-recent',
        title: '新书',
        author: '张三',
        progress: 0.9,
        createdAt: '2026-12-01T00:00:00Z',
        shelfIds: ['s-new'],
      }),
      makeBook({
        id: 'b-older',
        title: '旧书',
        author: '李四',
        progress: 0.2,
        createdAt: '2026-01-01T00:00:00Z',
        shelfIds: ['s-old'],
      }),
    ]

    expect(
      resolveRootContent({
        books,
        shelves: libraryShelves,
        query: '',
        status: 'all',
        sort: 'updated',
        direction: 'asc',
      }).folders.map((folder) => folder.shelf.id),
    ).toEqual(['s-old', 's-new', 's-empty'])

    expect(
      resolveRootContent({
        books,
        shelves: libraryShelves,
        query: '',
        status: 'all',
        sort: 'progress',
        direction: 'asc',
      }).folders.map((folder) => folder.shelf.id),
    ).toEqual(['s-old', 's-new', 's-empty'])

    expect(
      resolveRootContent({
        books,
        shelves: libraryShelves,
        query: '',
        status: 'all',
        sort: 'created',
        direction: 'asc',
      }).folders.map((folder) => folder.shelf.id),
    ).toEqual(['s-old', 's-new', 's-empty'])

    expect(
      resolveRootContent({
        books: [makeBook({ id: 'b1', author: 'Alice' }), makeBook({ id: 'b2', author: 'Bob' })],
        shelves: [],
        query: '',
        status: 'all',
        sort: 'author',
        direction: 'desc',
      }).books.map((book) => book.id),
    ).toEqual(['b2', 'b1'])
  })

  it('always searches globally across all books and folders even while inside a folder', () => {
    const books = [
      makeBook({ id: 'b-scifi', title: '三体', progress: 0.5, shelfIds: ['shelf-scifi'] }),
      makeBook({ id: 'b-history', title: '万历十五年', progress: 0.5, shelfIds: ['shelf-history'] }),
      makeBook({ id: 'b-root', title: '三体前传', progress: 0, shelfIds: [] }),
    ]

    // Searching inside shelf-history still matches books in shelf-scifi and at root.
    const globalBookSearch = resolveLibraryContent({
      books,
      shelves,
      activeShelfId: 'shelf-history',
      query: '三体',
      status: 'all',
      sort: 'updated',
    })
    expect(globalBookSearch.isGlobalSearch).toBe(true)
    expect(globalBookSearch.isFiltered).toBe(true)
    expect(globalBookSearch.books.map((book) => book.id)).toEqual(['b-scifi', 'b-root'])
    expect(globalBookSearch.folderStats).toEqual({
      totalInFolder: 1,
      directBookCount: 1,
      childFolderCount: 0,
    })

    // Searching inside an empty folder still finds matching folders and books across the library.
    const fromEmptyFolder = resolveLibraryContent({
      books,
      shelves,
      activeShelfId: 'shelf-empty',
      query: '科幻',
      status: 'all',
      sort: 'updated',
    })
    expect(fromEmptyFolder.isGlobalSearch).toBe(true)
    expect(fromEmptyFolder.folders.map((folder) => folder.shelf.id)).toEqual(['shelf-scifi'])
    expect(fromEmptyFolder.folderStats?.totalInFolder).toBe(0)

    // Combining query with reading status still searches globally across shelves.
    const globalWithStatus = resolveLibraryContent({
      books,
      shelves,
      activeShelfId: 'shelf-history',
      query: '三体',
      status: 'reading',
      sort: 'updated',
    })
    expect(globalWithStatus.isGlobalSearch).toBe(true)
    expect(globalWithStatus.books.map((book) => book.id)).toEqual(['b-scifi'])

    // Status-only filtering without a search query stays scoped to the active folder.
    const folderStatusOnly = resolveLibraryContent({
      books,
      shelves,
      activeShelfId: 'shelf-history',
      query: '   ',
      status: 'reading',
      sort: 'updated',
    })
    expect(folderStatusOnly.isGlobalSearch).toBe(false)
    expect(folderStatusOnly.isFiltered).toBe(true)
    expect(folderStatusOnly.books.map((book) => book.id)).toEqual(['b-history'])
  })

  it('matches books and folders by full pinyin, initials, and multi-term title/author queries', () => {
    const books = [
      makeBook({ id: 'b1', title: '三体', author: '刘慈欣', shelfIds: ['shelf-scifi'] }),
      makeBook({ id: 'b2', title: '红楼梦', author: '曹雪芹', shelfIds: ['shelf-history'] }),
      makeBook({ id: 'b3', title: '水浒传', author: '施耐庵', shelfIds: [] }),
    ]

    expect(
      resolveRootContent({
        books,
        shelves,
        query: 'santi',
        status: 'all',
        sort: 'updated',
      }).books.map((book) => book.id),
    ).toEqual(['b1'])

    expect(
      resolveRootContent({
        books,
        shelves,
        query: 'hlm',
        status: 'all',
        sort: 'updated',
      }).books.map((book) => book.id),
    ).toEqual(['b2'])

    expect(
      resolveRootContent({
        books,
        shelves,
        query: 'lcx st',
        status: 'all',
        sort: 'updated',
      }).books.map((book) => book.id),
    ).toEqual(['b1'])

    expect(
      resolveRootContent({
        books,
        shelves,
        query: 'shuihuzhuan',
        status: 'all',
        sort: 'updated',
      }).books.map((book) => book.id),
    ).toEqual(['b3'])

    expect(
      resolveRootContent({
        books,
        shelves,
        query: 'kh',
        status: 'all',
        sort: 'updated',
      }).folders.map((folder) => folder.shelf.id),
    ).toEqual(['shelf-scifi'])

    expect(
      resolveLibraryContent({
        books,
        shelves,
        activeShelfId: 'shelf-history',
        query: 'yuhua',
        status: 'all',
        sort: 'updated',
      }).books,
    ).toEqual([])
  })
})
