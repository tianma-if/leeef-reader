import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type Book, type Excerpt } from '../api'
import { loadBookSource, loadFoliate } from './bookSource'
import {
  excerptChapter,
  formatTocChapterPath,
  formatTocChapterTitle,
  isVolumeHeading,
  prepareExcerptChaptersForSync,
} from './excerptChapters'

vi.mock('../api', () => ({
  api: {
    listBooks: vi.fn(),
    listExcerpts: vi.fn(),
    cacheExcerptChapters: vi.fn(),
  },
}))

vi.mock('./bookSource', () => ({
  loadBookSource: vi.fn(),
  loadFoliate: vi.fn(),
}))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('isVolumeHeading', () => {
  it('recognizes Chinese and English volume/part headings', () => {
    expect(isVolumeHeading('第一卷 潜龙在渊')).toBe(true)
    expect(isVolumeHeading('第一卷潜龙在渊')).toBe(true)
    expect(isVolumeHeading('第2卷')).toBe(true)
    expect(isVolumeHeading('卷三：天下')).toBe(true)
    expect(isVolumeHeading('第二部 烽火')).toBe(true)
    expect(isVolumeHeading('上部 崛起')).toBe(true)
    expect(isVolumeHeading('第一篇 缘起')).toBe(true)
    expect(isVolumeHeading('Part 2: Return')).toBe(true)
    expect(isVolumeHeading('Volume II')).toBe(true)
  })

  it('rejects regular chapters, afterwords, and combined volume+chapter headings', () => {
    expect(isVolumeHeading('第三十四章 通宝')).toBe(false)
    expect(isVolumeHeading('第一卷 第三十四章 通宝')).toBe(false)
    expect(isVolumeHeading('第三卷后记和烂钱残梦')).toBe(false)
    expect(isVolumeHeading('卷土重来')).toBe(false)
    expect(isVolumeHeading('部分内容')).toBe(false)
    expect(isVolumeHeading('序章')).toBe(false)
  })
})

describe('formatTocChapterTitle', () => {
  it('prefixes nested volume ancestor titles for multi-volume TOCs', () => {
    const ch34: TocItem = { id: 101, label: '第三十四章 通宝', href: 'c34.xhtml' }
    const ch2: TocItem = { id: 201, label: '第二章 恨别鸟惊心', href: 'c2.xhtml' }
    const vol1: TocItem = { id: 1, label: '第一卷 靖康耻', href: 'v1.xhtml', subitems: [ch34] }
    const vol2: TocItem = { id: 2, label: '第二卷 飞龙在天', href: 'v2.xhtml', subitems: [ch2] }
    const toc = [vol1, vol2]

    expect(formatTocChapterTitle(ch34, toc, '绍宋')).toBe('第一卷 靖康耻 · 第三十四章 通宝')
    expect(formatTocChapterTitle(ch2, toc, '绍宋')).toBe('第二卷 飞龙在天 · 第二章 恨别鸟惊心')
    expect(formatTocChapterTitle(vol1, toc, '绍宋')).toBe('第一卷 靖康耻')
    expect(formatTocChapterPath(ch34, toc, '绍宋')).toEqual(['第一卷 靖康耻', '第三十四章 通宝'])
    expect(excerptChapter(ch34, toc, '绍宋')).toEqual({
      key: 'c34.xhtml',
      title: '第一卷 靖康耻 · 第三十四章 通宝',
      path: ['第一卷 靖康耻', '第三十四章 通宝'],
    })
  })

  it('skips redundant single root book-title or generic TOC wrappers', () => {
    const ch1: TocItem = { id: 3, label: '第一章 初入汴京', href: 'c1.xhtml' }
    const vol1: TocItem = { id: 2, label: '第一卷 潜龙在渊', subitems: [ch1] }
    const toc: TocItem[] = [{ id: 1, label: '《绍宋》', subitems: [vol1] }]

    expect(formatTocChapterTitle(ch1, toc, '绍宋(榴弹怕水)')).toBe('第一卷 潜龙在渊 · 第一章 初入汴京')
  })

  it('prefixes preceding volume heading in a flat TOC without duplicating volume labels', () => {
    const vol1: TocItem = { id: 1, label: '第一卷 潜龙在渊', href: 'v1.xhtml' }
    const ch34: TocItem = { id: 2, label: '第三十四章 通宝', href: 'c34.xhtml' }
    const vol2: TocItem = { id: 3, label: '第二卷 飞龙在天', href: 'v2.xhtml' }
    const ch2: TocItem = { id: 4, label: '第二章 恨别鸟惊心', href: 'c2.xhtml' }
    const alreadyPrefixed: TocItem = { id: 5, label: '第二卷 飞龙在天 第三章', href: 'c3.xhtml' }
    const toc = [vol1, ch34, vol2, ch2, alreadyPrefixed]

    expect(formatTocChapterTitle(ch34, toc)).toBe('第一卷 潜龙在渊 · 第三十四章 通宝')
    expect(formatTocChapterTitle(ch2, toc)).toBe('第二卷 飞龙在天 · 第二章 恨别鸟惊心')
    expect(formatTocChapterTitle(vol2, toc)).toBe('第二卷 飞龙在天')
    expect(formatTocChapterTitle(alreadyPrefixed, toc)).toBe('第二卷 飞龙在天 第三章')
  })

  it('keeps flat non-volume chapters unchanged', () => {
    const ch1: TocItem = { id: 1, label: '第一章 序幕', href: 'c1.xhtml' }
    const ch2: TocItem = { id: 2, label: '第二章 启程', href: 'c2.xhtml' }
    expect(excerptChapter(ch2, [ch1, ch2])).toEqual({
      key: 'c2.xhtml',
      title: '第二章 启程',
      path: ['第二章 启程'],
    })
  })

  it('does not invent a volume level for flat essay lists, back-matter, or extended book-title wrappers', () => {
    const p1: TocItem = { id: 1, label: '第一篇 论自由', href: 'p1.xhtml' }
    const p2: TocItem = { id: 2, label: '第二篇 论平等', href: 'p2.xhtml' }
    const closing: TocItem = { id: 3, label: '写在最后', href: 'end.xhtml' }
    const afterword: TocItem = { id: 4, label: '后记', href: 'after.xhtml' }
    const essayToc = [p1, p2, closing, afterword]

    expect(formatTocChapterPath(closing, essayToc)).toEqual(['写在最后'])
    expect(formatTocChapterPath(afterword, essayToc)).toEqual(['后记'])

    const vol1: TocItem = { id: 10, label: '第一卷 潜龙在渊', href: 'v1.xhtml' }
    const ch1: TocItem = { id: 11, label: '第一章 初入汴京', href: 'c1.xhtml' }
    const bookAfterword: TocItem = { id: 12, label: '完本感言', href: 'end.xhtml' }
    expect(formatTocChapterPath(bookAfterword, [vol1, ch1, bookAfterword])).toEqual(['完本感言'])

    const wrappedCh1: TocItem = { id: 21, label: '第一章 科学边界', href: 'c1.xhtml' }
    const wrappedToc: TocItem[] = [{ id: 20, label: '《三体》全集', subitems: [wrappedCh1] }]
    expect(formatTocChapterPath(wrappedCh1, wrappedToc, '三体')).toEqual(['第一章 科学边界'])
  })
})

describe('prepareExcerptChaptersForSync', () => {
  function setupMockReader() {
    const ch1: TocItem = { id: 1, label: '第一章 引论', href: 'text/part0004.html' }
    const book: Book = {
      id: 'book-1',
      title: '海权论',
      author: '马汉',
      mediaType: 'application/epub+zip',
      filePath: '/tmp/book-1.epub',
      coverPath: null,
      sha256: 'abc',
      progress: 0,
      locator: null,
      chapterTitle: null,
      rating: null,
      description: null,
      shelfIds: [],
      tags: [],
      isAvailableLocally: true,
      createdAt: '1',
      updatedAt: '1',
    }
    const excerpt: Excerpt = {
      id: 'ex-1',
      bookId: 'book-1',
      bookTitle: '海权论',
      locator: 'epubcfi(/6/12!/4/6,/1:0,/1:10)',
      quote: '引文',
      note: null,
      color: 'yellow',
      createdAt: '1',
      chapter: null,
    }

    vi.mocked(api.listBooks).mockResolvedValue([book])
    vi.mocked(api.listExcerpts).mockResolvedValue([excerpt])
    vi.mocked(api.cacheExcerptChapters).mockResolvedValue()
    vi.mocked(loadBookSource).mockResolvedValue(new File(['epub'], 'book-1.epub'))
    vi.mocked(loadFoliate).mockResolvedValue()
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({
        book: { toc: [ch1], metadata: { title: '海权论' }, destroy: vi.fn() },
        open: vi.fn().mockResolvedValue(undefined),
        close: vi.fn(),
        getTOCItemOf: vi.fn().mockResolvedValue(ch1),
      })),
    })
  }

  it('defaults scheduleSync to false for full all-connector sync', async () => {
    setupMockReader()

    await prepareExcerptChaptersForSync()

    expect(api.cacheExcerptChapters).toHaveBeenCalledWith(
      'book-1',
      [['epubcfi(/6/12!/4/6,/1:0,/1:10)', { key: 'text/part0004.html', title: '第一章 引论', path: ['第一章 引论'] }]],
      { scheduleSync: false },
    )
  })

  it('forwards scheduleSync: true for single-connector sync so sibling connectors are queued', async () => {
    setupMockReader()

    await prepareExcerptChaptersForSync({ scheduleSync: true })

    expect(api.cacheExcerptChapters).toHaveBeenCalledWith(
      'book-1',
      [['epubcfi(/6/12!/4/6,/1:0,/1:10)', { key: 'text/part0004.html', title: '第一章 引论', path: ['第一章 引论'] }]],
      { scheduleSync: true },
    )
  })
})
