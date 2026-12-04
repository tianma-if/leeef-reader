import { describe, expect, it } from 'vitest'
import type { Book, Excerpt } from '../api'
import type { BookExcerptDocument } from './exportExcerpts'
import {
  buildBookSummaries,
  filterBookSummaries,
  matchesExcerptContent,
  sliceDocumentsByLimit,
} from './notesModel'

function makeBook(id: string, title: string, author?: string): Book {
  return {
    id,
    sha256: `sha-${id}`,
    title,
    author: author ?? null,
    filePath: `/books/${id}.epub`,
    mediaType: 'application/epub+zip',
    coverPath: null,
    isAvailableLocally: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    progress: 0,
    locator: null,
    shelfIds: [],
    tags: [],
  }
}

function makeExcerpt(overrides: Partial<Excerpt> & { id: string; bookId: string }): Excerpt {
  return {
    quote: '默认书摘',
    note: null,
    color: '#d9a441',
    locator: 'epubcfi(/6/2!/4/2/1:0)',
    chapter: null,
    bookTitle: null,
    createdAt: '2026-12-01T10:00:00Z',
    ...overrides,
  }
}

describe('notesModel', () => {
  const books = new Map<string, Book>([
    ['b1', makeBook('b1', '空想之拳', '杜停杯')],
    ['b2', makeBook('b2', '思考，快与慢', '丹尼尔·卡尼曼')],
    ['b3', makeBook('b3', '百年孤独', '马尔克斯')],
  ])

  const excerpts: Excerpt[] = [
    makeExcerpt({ id: 'e1', bookId: 'b1', quote: '界原行者', createdAt: '2026-12-03T08:00:00Z' }),
    makeExcerpt({
      id: 'e2',
      bookId: 'b1',
      quote: '高考作文',
      note: '这段很有意思',
      createdAt: '2026-11-25T08:00:00Z',
    }),
    makeExcerpt({ id: 'e3', bookId: 'b2', quote: '系统一', createdAt: '2026-12-02T08:00:00Z' }),
    makeExcerpt({ id: 'e4', bookId: 'b2', quote: '系统二', createdAt: '2026-12-02T09:00:00Z' }),
    makeExcerpt({ id: 'e5', bookId: 'b2', quote: '锚定效应', createdAt: '2026-12-02T10:00:00Z' }),
    makeExcerpt({ id: 'e6', bookId: 'b3', quote: '许多年之后', createdAt: '2026-10-01T08:00:00Z' }),
  ]

  it('builds summaries and sorts by recent, count, and title', () => {
    const byRecent = buildBookSummaries(excerpts, books, 'recent')
    expect(byRecent.map((item) => item.bookId)).toEqual(['b1', 'b2', 'b3'])
    expect(byRecent[0].totalCount).toBe(2)
    expect(byRecent[0].noteCount).toBe(1)
    expect(byRecent[0].latestDate).toBe('2026-12-03')

    const byCount = buildBookSummaries(excerpts, books, 'count')
    expect(byCount.map((item) => item.bookId)).toEqual(['b2', 'b1', 'b3'])

    const byTitle = buildBookSummaries(excerpts, books, 'title')
    expect(byTitle.map((item) => item.bookId)).toEqual(['b3', 'b1', 'b2'])
  })

  it('filters book summaries by title and author', () => {
    const summaries = buildBookSummaries(excerpts, books, 'recent')
    expect(filterBookSummaries(summaries, '空想').map((item) => item.bookId)).toEqual(['b1'])
    expect(filterBookSummaries(summaries, '卡尼曼').map((item) => item.bookId)).toEqual(['b2'])
    expect(filterBookSummaries(summaries, '  ').length).toBe(3)
  })

  it('matches excerpt content only against quote, note, and chapter title', () => {
    const item = makeExcerpt({
      id: 'e1',
      bookId: 'b1',
      bookTitle: '空想之拳',
      quote: '界原行者提高阶位',
      note: '核心设定',
      chapter: { key: 'ch-109', title: '第109章 毕业就业' },
    })

    expect(matchesExcerptContent(item, '界原行者')).toBe(true)
    expect(matchesExcerptContent(item, '核心设定')).toBe(true)
    expect(matchesExcerptContent(item, '毕业就业')).toBe(true)
    expect(matchesExcerptContent(item, '空想之拳')).toBe(false)
  })

  it('slices documents across books by total excerpt limit while keeping full document excerpts', () => {
    const docs: BookExcerptDocument[] = [
      { bookId: 'b1', title: 'Book 1', excerpts: [excerpts[0], excerpts[1]] },
      { bookId: 'b2', title: 'Book 2', excerpts: [excerpts[2], excerpts[3], excerpts[4]] },
      { bookId: 'b3', title: 'Book 3', excerpts: [excerpts[5]] },
    ]

    const result = sliceDocumentsByLimit(docs, 3)
    expect(result.totalCount).toBe(6)
    expect(result.shownCount).toBe(3)
    expect(result.remainingCount).toBe(3)
    expect(result.items).toHaveLength(2)
    expect(result.items[0].visibleExcerpts).toHaveLength(2)
    expect(result.items[1].visibleExcerpts).toHaveLength(1)
    expect(result.items[1].document.excerpts).toHaveLength(3)
  })
})
