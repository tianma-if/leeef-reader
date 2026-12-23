import { strFromU8, strToU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { isTxtChapterHeading, MAX_TXT_CHAPTER_CHARS, splitTxtChapters } from './txtChapters'
import { txtToEpub } from './txtToEpub'

describe('txtToEpub determinism', () => {
  it('produces identical EPUB bytes across repeated conversions of the same TXT file', () => {
    const sample = strToU8('第一章 初见\n清晨的湖面笼罩着薄雾。\n第二章 远行\n风吹过松林。')
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
      const first = txtToEpub(sample, '瓦尔登湖.txt')

      vi.setSystemTime(new Date('2026-06-15T12:34:56Z'))
      const second = txtToEpub(sample, '瓦尔登湖.txt')

      expect(first).toEqual(second)

      const different = strToU8('第一章 另一本书\n内容不同。')
      expect(first).not.toEqual(txtToEpub(different, '瓦尔登湖.txt'))
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('txtChapters detection and size capping', () => {
  it('detects numbered-prefix Chinese chapters and rejects narrative prose false positives', () => {
    expect(isTxtChapterHeading('1.第1章真实恐怖电影')).toBe(true)
    expect(isTxtChapterHeading('207.第207章归来叶想的特别出演')).toBe(true)
    expect(isTxtChapterHeading('863.第863章夜王侯爵，宿命决战！')).toBe(true)
    expect(isTxtChapterHeading('1946.第1940章大结局（下）')).toBe(true)
    expect(isTxtChapterHeading('1948.完本感言')).toBe(true)
    expect(isTxtChapterHeading('【第12章】黑暗降临')).toBe(true)
    expect(isTxtChapterHeading('Chapter IV: The Shadow')).toBe(true)
    expect(isTxtChapterHeading('Prologue')).toBe(true)

    expect(
      isTxtChapterHeading(
        '第四部恐怖片！也熬过来了！而且，鬼差的技能还多了一个鬼枷！对叶想来说，他已经有着越来越强的保命手段。',
      ),
    ).toBe(false)
    expect(
      isTxtChapterHeading(
        '第一部电影的结局，大家终于可以确定，这个梦魇诅咒，一共有九层。而第九层梦境，就是所有人的葬身之地。',
      ),
    ).toBe(false)
    expect(isTxtChapterHeading('第一回合……叶想和侯爵，不分上下！')).toBe(false)
    expect(isTxtChapterHeading('第一部《异度教室》中，这个白色面具人，也出现过！')).toBe(false)
    expect(isTxtChapterHeading('0.1秒？0.01秒？0.001秒？')).toBe(false)
  })

  it('splits numbered-prefix novel TXT into real chapters in EPUB TOC', () => {
    const novel = [
      '『地狱电影院/作者:黑色火种』',
      '1.第1章真实恐怖电影',
      '叶想发现自己出现在一个阴森的木屋内。',
      '第四部恐怖片！也熬过来了！而且，鬼差的技能还多了一个鬼枷！对叶想来说，他已经有着越来越强的保命手段。',
      '2.第2章赎死券',
      '巴士在荒僻的山路上行驶。',
      '1948.完本感言',
      '感谢各位读者一路陪伴。',
    ].join('\n')

    const epubBytes = txtToEpub(strToU8(novel), '地狱电影院.txt')
    const entries = unzipSync(epubBytes)
    const ncx = strFromU8(entries['OEBPS/toc.ncx'])

    expect(ncx).toContain('1.第1章真实恐怖电影')
    expect(ncx).toContain('2.第2章赎死券')
    expect(ncx).toContain('1948.完本感言')
    expect(ncx).not.toContain('第四部恐怖片！也熬过来了！')
  })

  it('caps oversized chapters into bounded continuation spine items without polluting TOC', () => {
    const bigParagraph = '这是一段用于测试超长章节自动拆分的中文正文内容。'.repeat(20)
    const paragraphs = Array.from({ length: 120 }, () => bigParagraph)
    const novel = ['第一章 巨无霸章节', ...paragraphs, '第二章 正常章节', '简短结尾。'].join('\n')

    const chapters = splitTxtChapters(novel, '测试书', MAX_TXT_CHAPTER_CHARS)
    expect(chapters.length).toBeGreaterThan(2)
    expect(chapters[0].title).toBe('第一章 巨无霸章节')
    expect(chapters[0].isContinuation).toBeFalsy()
    expect(chapters[1].isContinuation).toBe(true)
    expect(chapters[chapters.length - 1]?.title).toBe('第二章 正常章节')

    for (const ch of chapters) {
      const len = ch.paragraphs.reduce((sum, p) => sum + p.length, 0)
      expect(len).toBeLessThanOrEqual(MAX_TXT_CHAPTER_CHARS)
    }

    const epubBytes = txtToEpub(strToU8(novel), '测试书.txt')
    const entries = unzipSync(epubBytes)
    const ncx = strFromU8(entries['OEBPS/toc.ncx'])
    expect(ncx).toContain('第一章 巨无霸章节')
    expect(ncx).toContain('第二章 正常章节')
    expect(ncx).not.toContain('第一章 巨无霸章节 (2)')
  })
})
