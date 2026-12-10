import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import type { Book } from '../api'
import { setUiLocalePreference, t } from '../i18n'
import { CoverImage, compactMicroLabel } from './CoverImage'

function makeBook(overrides?: Partial<Book>): Book {
  return {
    id: 'book-1',
    sha256: 'abc123',
    title: '黎明之剑',
    author: '远瞳',
    description: null,
    mediaType: 'application/epub+zip',
    filePath: null,
    coverPath: null,
    rating: null,
    isAvailableLocally: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    progress: 0,
    locator: null,
    chapterTitle: null,
    tags: [],
    shelfIds: [],
    ...overrides,
  }
}

afterEach(() => {
  setUiLocalePreference('system')
})

describe('compactMicroLabel', () => {
  it('returns the first two characters for CJK and Latin titles', () => {
    expect(compactMicroLabel('黎明之剑', '书')).toBe('黎明')
    expect(compactMicroLabel('剑来', '书')).toBe('剑来')
    expect(compactMicroLabel('鬼吹灯', '书')).toBe('鬼吹')
    expect(compactMicroLabel('Dune', 'B')).toBe('Du')
  })

  it('strips surrounding book-title punctuation before slicing', () => {
    expect(compactMicroLabel('《鬼吹灯》', '书')).toBe('鬼吹')
    expect(compactMicroLabel('《剑》', '书')).toBe('剑')
    expect(compactMicroLabel('  【三体】  ', '书')).toBe('三体')
  })

  it('handles single-character and empty titles gracefully', () => {
    expect(compactMicroLabel('剑', '书')).toBe('剑')
    expect(compactMicroLabel('   ', '书')).toBe('书')
  })
})

describe('CoverImage compact fallback', () => {
  it('renders both the full multi-line title and a two-char micro label inside a container query layout', () => {
    setUiLocalePreference('zh-CN')
    const html = renderToStaticMarkup(
      createElement(CoverImage, {
        book: makeBook({ title: '修真四万年' }),
        compact: true,
      }),
    )

    expect(html).toContain('@container')
    expect(html).toContain('>修真<')
    expect(html).toContain('>修真四万年<')
  })

  it('falls back to localized untitled title when the book title is blank', () => {
    setUiLocalePreference('zh-CN')
    const untitled = t('library.untitledBook', undefined, 'zh-CN')
    const html = renderToStaticMarkup(
      createElement(CoverImage, {
        book: makeBook({ title: '   ' }),
        compact: true,
      }),
    )

    expect(html).toContain(`>${untitled}<`)
    expect(html).toContain(`>${Array.from(untitled).slice(0, 2).join('')}<`)
  })
})
