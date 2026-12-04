import { describe, expect, it } from 'vitest'
import type { Excerpt } from '../api'
import {
  bookExcerptMarkdown,
  bookExcerptText,
  excerptExportContent,
  excerptTimestamp,
  safeExportFilename,
} from './exportExcerpts'

const excerpt = (quote: string, note?: string): Excerpt => ({
  id: 'excerpt-1',
  bookId: 'book-1',
  locator: 'epubcfi(/6/2)',
  quote,
  note,
  color: '#c4a35a',
  createdAt: '2026-09-21T08:00:00Z',
  bookTitle: '换行测试',
})

describe('excerpt export', () => {
  it('preserves paragraph and blank-line structure in Markdown block quotes', () => {
    const output = bookExcerptMarkdown({
      bookId: 'book-1',
      title: '换行测试',
      author: '作者',
      excerpts: [excerpt('第一段\r\n第二行\r\n\r\n第二段', '想法一\n想法二')],
    })

    expect(output).toContain('> 第一段\n> 第二行\n>\n> 第二段')
    expect(output).toContain('**笔记**\n\n想法一\n想法二')
  })

  it('preserves paragraph and blank-line structure in plain text', () => {
    const output = bookExcerptText({
      bookId: 'book-1',
      title: '换行测试',
      excerpts: [excerpt('第一段\n\n第二段')],
    })

    expect(output).toContain('【书摘 1】\n第一段\n\n第二段')
  })

  it('separates books without changing their internal line breaks', () => {
    const output = excerptExportContent(
      [
        { bookId: '1', title: '甲', excerpts: [excerpt('甲一\n甲二')] },
        { bookId: '2', title: '乙', excerpts: [excerpt('乙一\n乙二')] },
      ],
      'markdown',
    )

    expect(output).toContain('> 甲一\n> 甲二\n\n— 2026-09-21\n\n---\n\n# 乙')
    expect(output).toContain('> 乙一\n> 乙二')
  })

  it('creates a filesystem-safe filename', () => {
    expect(safeExportFilename('  A/B: C  ', 'markdown')).toBe('A_B_ C-书摘.md')
  })

  it('renders the database Unix timestamp as a readable date', () => {
    const output = bookExcerptText({
      bookId: 'book-1',
      title: '时间测试',
      excerpts: [{ ...excerpt('正文'), createdAt: '1789948800' }],
    })

    expect(output).toContain('— 2026-09-21')
  })

  it('parses Unix seconds and ISO strings into comparable timestamps', () => {
    expect(excerptTimestamp('1789948800')).toBe(Date.parse('2026-09-21T00:00:00Z'))
    expect(excerptTimestamp('2026-09-21T08:00:00Z')).toBeGreaterThan(excerptTimestamp('1789948800'))
    expect(excerptTimestamp('not-a-date')).toBe(0)
  })

  it('orders exported excerpts by book/chapter position instead of creation time', () => {
    const laterChapterEarlierTime: Excerpt = {
      ...excerpt('第十章内容'),
      id: 'e-ch10',
      locator: 'epubcfi(/6/20!/4/2,/1:0,/1:5)',
      createdAt: '2026-09-20T08:00:00Z',
    }
    const earlierChapterLaterTime: Excerpt = {
      ...excerpt('第二章内容'),
      id: 'e-ch2',
      locator: 'epubcfi(/6/4!/4/2,/1:0,/1:5)',
      createdAt: '2026-09-22T08:00:00Z',
    }
    const output = bookExcerptMarkdown({
      bookId: 'book-1',
      title: '章节顺序测试',
      excerpts: [laterChapterEarlierTime, earlierChapterLaterTime],
    })

    expect(output.indexOf('> 第二章内容')).toBeLessThan(output.indexOf('> 第十章内容'))
  })
})
