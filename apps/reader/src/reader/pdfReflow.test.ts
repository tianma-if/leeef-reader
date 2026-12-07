import { describe, expect, it } from 'vitest'
import {
  buildChunkBlocks,
  buildReflowChunks,
  extractPageLines,
  findChunkForPage,
  getSamplePageNumbers,
  hasReflowableText,
  parseOriginalPdfPageFromCfi,
  parsePdfReflowCfiRange,
  renderChunkHtml,
} from '../../public/vendor/foliate-js/pdf-reflow.js'

const makeViewport = (width = 595, height = 842) => ({
  width,
  height,
  // Standard top-down transform mapping PDF bottom-left Y to top-down pixels.
  transform: [1, 0, 0, -1, 0, height],
})

const itemAt = (str: string, x: number, yTop: number, width: number, fontSize = 11, pageHeight = 842) => ({
  str,
  x,
  width,
  height: fontSize,
  transform: [fontSize, 0, 0, fontSize, x, pageHeight - yTop],
})

describe('pdf-reflow', () => {
  it('reconstructs Chinese forum-style PDF pages with dividers, list items, and wrapped paragraphs', () => {
    const vp = makeViewport(595, 842)
    const items = [
      itemAt('书生误国啊。', 60, 80, 66),
      itemAt('----------------------------------', 60, 120, 220),
      itemAt('[138 楼] [kkndme] [楼主] [2010-08-13 17:57]', 60, 140, 290),
      itemAt('----------------------------------', 60, 160, 220),
      itemAt('许多兄弟关心房价什么时候会涨', 60, 185, 165),
      itemAt('1、全国房产成交量大幅下降', 60, 220, 150),
      itemAt('2、一线城市房价略有下跌，但并不持续', 60, 244, 210),
      itemAt('农产品价格的上涨是很值得警惕的。想买房子但嫌房子贵的都市白领对农产品的价格很不', 60, 300, 470),
      itemAt('敏感，但是金字塔最底层的最大多数群众是很敏感的。领导们也很敏感。这牵扯到相当大', 60, 316, 470),
      itemAt('比例人口的吃饭问题，稳定压倒一切。', 60, 332, 195),
    ]
    const lines = extractPageLines(items, vp)
    const blocks = buildChunkBlocks([{ pageIndex: 14, width: vp.width, height: vp.height, lines }])

    expect(blocks.filter((b: { type: string }) => b.type === 'hr')).toHaveLength(2)
    const paragraphs = blocks
      .filter((b: { type: string }) => b.type === 'paragraph')
      .map((b: { segments: { text: string }[] }) => b.segments.map((s) => s.text).join(''))

    expect(paragraphs).toEqual([
      '书生误国啊。',
      '[138 楼] [kkndme] [楼主] [2010-08-13 17:57]',
      '许多兄弟关心房价什么时候会涨',
      '1、全国房产成交量大幅下降',
      '2、一线城市房价略有下跌，但并不持续',
      '农产品价格的上涨是很值得警惕的。想买房子但嫌房子贵的都市白领对农产品的价格很不敏感，但是金字塔最底层的最大多数群众是很敏感的。领导们也很敏感。这牵扯到相当大比例人口的吃饭问题，稳定压倒一切。',
    ])

    const html = renderChunkHtml([{ pageIndex: 14, width: vp.width, height: vp.height, lines }], { lang: 'zh' })
    expect(html).toContain('id="pdf-page-14"')
    expect(html).toContain('data-pdf-page="14"')
    expect(html).toContain('<hr/>')
  })

  it('stitches split paragraphs across consecutive PDF pages while preserving page anchors', () => {
    const vp = makeViewport(595, 842)
    const page0Lines = extractPageLines([
      itemAt('一线城市仍然沉默，国家队在积极运动。二三线城市的房价上涨的成交量的回升却给了市', 60, 760, 470),
    ], vp)
    const page1Lines = extractPageLines([
      itemAt('场一个明确的信号。这是资金运动的规律。', 60, 80, 220),
      itemAt('下一段开始新的论述。', 60, 120, 120),
    ], vp)

    const html = renderChunkHtml([
      { pageIndex: 14, width: vp.width, height: vp.height, lines: page0Lines },
      { pageIndex: 15, width: vp.width, height: vp.height, lines: page1Lines },
    ])

    expect(html).toContain(
      '<p id="pdf-page-14" data-pdf-page="14">一线城市仍然沉默，国家队在积极运动。二三线城市的房价上涨的成交量的回升却给了市<span id="pdf-page-15" data-pdf-page="15"></span>场一个明确的信号。这是资金运动的规律。</p>',
    )
    expect(html).toContain('<p>下一段开始新的论述。</p>')
  })

  it('handles English hyphenation, inline word gaps, headings, and repeating headers/footers', () => {
    const vp = makeViewport(600, 800)
    const makePage = (pageIndex: number, bodyItems: ReturnType<typeof itemAt>[]) => ({
      pageIndex,
      width: vp.width,
      height: vp.height,
      lines: extractPageLines([
        itemAt('Running Book Title', 200, 30, 150, 9, 800),
        ...bodyItems,
        itemAt(`${pageIndex + 1}`, 295, 770, 14, 9, 800),
      ], vp),
    })

    const pages = [
      makePage(0, [
        itemAt('Chapter One', 60, 100, 140, 18, 800),
        itemAt('Design', 60, 140, 42, 11, 800),
        itemAt('systems', 107, 140, 48, 11, 800),
        itemAt('enable', 160, 140, 42, 11, 800),
        itemAt('inter-', 480, 140, 52, 11, 800),
        itemAt('operable typography.', 60, 156, 120, 11, 800),
      ]),
      makePage(1, [itemAt('Second page body paragraph.', 60, 100, 200, 11, 800)]),
      makePage(2, [itemAt('Third page body paragraph.', 60, 100, 200, 11, 800)]),
    ]

    const html = renderChunkHtml(pages, { lang: 'en' })
    expect(html).not.toContain('Running Book Title')
    expect(html).toContain('<h2 id="pdf-page-0" data-pdf-page="0">Chapter One</h2>')
    expect(html).toContain('<p>Design systems enable interoperable typography.</p>')
  })

  it('splits two-column pages into left column followed by right column', () => {
    const vp = makeViewport(600, 800)
    const items = [
      itemAt('Paper Title Spanning Both Columns', 120, 60, 360, 16, 800),
      ...Array.from({ length: 8 }, (_, idx) => [
        itemAt(`Left line ${idx + 1}`, 50, 120 + idx * 18, 180, 11, 800),
        itemAt(`Right line ${idx + 1}`, 330, 120 + idx * 18, 180, 11, 800),
      ]).flat(),
    ]
    const lines = extractPageLines(items, vp)
    const texts = lines.map((l: { text: string }) => l.text)
    expect(texts[0]).toBe('Paper Title Spanning Both Columns')
    expect(texts.slice(1, 9)).toEqual(Array.from({ length: 8 }, (_, i) => `Left line ${i + 1}`))
    expect(texts.slice(9, 17)).toEqual(Array.from({ length: 8 }, (_, i) => `Right line ${i + 1}`))
  })

  it('embeds fallback image figures for textless cover or illustration pages', () => {
    const html = renderChunkHtml([
      { pageIndex: 0, width: 600, height: 800, lines: [], fallbackImageUrl: 'blob:cover-img' },
    ])
    expect(html).toContain('<figure id="pdf-page-0" data-pdf-page="0" class="pdf-reflow-figure">')
    expect(html).toContain('src="blob:cover-img"')
  })

  it('detects reflowable text PDFs even with an image cover and rejects scanned PDFs', async () => {
    const textPdf = {
      numPages: 20,
      getPage: async (pageNum: number) => ({
        getTextContent: async () => ({
          items: pageNum === 1 ? [] : [{ str: '这是一段包含足够中文字符的正文内容，用于判断该 PDF 是否支持文本重排阅读模式。'.repeat(3) }],
        }),
      }),
    }
    expect(await hasReflowableText(textPdf)).toBe(true)

    const scannedPdf = {
      numPages: 20,
      getPage: async () => ({
        getTextContent: async () => ({ items: [] }),
      }),
    }
    expect(await hasReflowableText(scannedPdf)).toBe(false)
    expect(getSamplePageNumbers(3)).toEqual([1, 2, 3])
    expect(getSamplePageNumbers(100)).toEqual([1, 2, 15, 40, 70])
  })

  it('chunks pages along chapter boundaries and parses cross-mode CFIs', () => {
    const chunks = buildReflowChunks(20, [0, 5, 16], 8)
    expect(chunks).toEqual([
      { index: 0, startPage: 0, endPage: 4, pageCount: 5 },
      { index: 1, startPage: 5, endPage: 12, pageCount: 8 },
      { index: 2, startPage: 13, endPage: 15, pageCount: 3 },
      { index: 3, startPage: 16, endPage: 19, pageCount: 4 },
    ])
    expect(findChunkForPage(chunks, 14)?.index).toBe(2)

    expect(parsePdfReflowCfiRange('epubcfi(/6/6[pdf-reflow-13-15]!/4/2/1:0)')).toEqual({
      startPage: 13,
      endPage: 15,
    })
    expect(parseOriginalPdfPageFromCfi('epubcfi(/6/6[pdf-reflow-13-15]!/4/2/1:0)')).toBeNull()
    expect(parseOriginalPdfPageFromCfi('epubcfi(/6/30!)')).toBe(14)
    expect(parsePdfReflowCfiRange('epubcfi(/6/30!)')).toBeNull()
  })
})
