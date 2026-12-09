import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { StatsScreen } from './StatsScreen'
import { resetLibraryCacheForTest, writeLibrarySnapshot } from '../library/libraryCache'
import {
  resetRuntimeCacheForTest,
  writeCachedExcerpts,
  writeCachedSessions,
} from '../lib/runtimeCache'
import type { Book } from '../api'

function makeBook(index: number, progress: number): Book {
  return {
    id: `book-${index}`,
    sha256: `sha-${index}`,
    title: `测试书籍 ${index}`,
    author: `作者 ${index}`,
    mediaType: 'application/epub+zip',
    isAvailableLocally: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    progress,
    tags: [],
    shelfIds: [],
  }
}

describe('StatsScreen markup & sections', () => {
  afterEach(() => {
    resetLibraryCacheForTest()
    resetRuntimeCacheForTest()
  })

  it('renders period selector, 4 KPI cards, trend chart, habits, 52-week heatmap, and expandable rankings', () => {
    const now = new Date()
    const books = Array.from({ length: 8 }, (_, idx) =>
      makeBook(idx + 1, idx === 0 ? 1 : (idx + 1) * 0.1),
    )

    writeLibrarySnapshot({ books, tags: [], shelves: [] })
    writeCachedSessions([
      ...books.map((book, idx) => ({
        id: `session-${idx}`,
        bookId: book.id,
        durationSeconds: (8 - idx) * 900,
        startedAt: new Date(now.getTime() - idx * 86_400_000).toISOString(),
        endedAt: new Date(now.getTime() - idx * 86_400_000 + 900_000).toISOString(),
      })),
      {
        id: 'orphan-session',
        bookId: 'deleted-book-uuid',
        durationSeconds: 36_000,
        startedAt: now.toISOString(),
        endedAt: now.toISOString(),
      },
    ])
    writeCachedExcerpts([
      {
        id: 'ex-1',
        bookId: 'book-1',
        locator: 'cfi-1',
        quote: '精彩片段',
        note: '读后笔记',
        color: 'gold',
        createdAt: now.toISOString(),
      },
    ])

    const html = renderToStaticMarkup(
      <StatsScreen
        onBack={() => undefined}
        onOpenBook={() => undefined}
        onOpenNotes={() => undefined}
      />,
    )

    // Period selector
    expect(html).toContain('本周')
    expect(html).toContain('本月')
    expect(html).toContain('今年')
    expect(html).toContain('全部')

    // Updated KPI cards & non-duplicated insights
    expect(html).toContain('累计阅读')
    expect(html).toContain('阅读天数')
    expect(html).toContain('最长')
    expect(html).toContain('书库藏书')
    expect(html).toContain('摘录笔记')
    expect(html).toContain('1 条想法')

    // Trend & Habits sections
    expect(html).toContain('阅读趋势')
    expect(html).toContain('阅读习惯')
    expect(html).toContain('清晨')
    expect(html).toContain('午后')
    expect(html).toContain('夜晚')
    expect(html).toContain('深夜')

    // Heatmap & Rankings
    expect(html).toContain('阅读足迹')
    expect(html).toContain('近一年共有')
    expect(html).toContain('阅读时长排行')
    expect(html).toContain('已读完')
    expect(html).toContain('展开全部 8 本')
    expect(html).not.toContain('deleted-book-uuid')
  })
})
