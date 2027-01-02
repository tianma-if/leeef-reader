import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetRuntimeCacheForTest, writeCachedExcerpts } from '../lib/runtimeCache'
import { NotesScreen } from './NotesScreen'

afterEach(() => {
  resetRuntimeCacheForTest()
})

describe('NotesScreen excerpt cards', () => {
  it('renders excerpt items cleanly left-aligned without a left accent bar', () => {
    writeCachedExcerpts([
      {
        id: 'ex-1',
        bookId: 'book-1',
        bookTitle: '阳神',
        locator: 'epubcfi(/6/4!/4/2)',
        quote: '当断不断，反受其乱！',
        note: '杀伐果断',
        color: '#c4a35a',
        chapter: { key: 'ch-67', title: '第067章 激斗！' },
        createdAt: '2021-04-03T00:00:00Z',
      },
    ])

    const html = renderToStaticMarkup(
      createElement(NotesScreen, {
        onOpenBook: vi.fn(),
      }),
    )

    const articleMatch = html.match(/<article[^>]*>[\s\S]*?<\/article>/)
    expect(articleMatch).not.toBeNull()
    const articleHtml = articleMatch![0]

    expect(articleHtml).toContain('当断不断，反受其乱！')
    expect(articleHtml).toContain('杀伐果断')
    expect(articleHtml).not.toContain('w-[3px]')
    expect(articleHtml).not.toContain('background-color')
    expect(articleHtml).not.toContain('ml-4')
  })
})
