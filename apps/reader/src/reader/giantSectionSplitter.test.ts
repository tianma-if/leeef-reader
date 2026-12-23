import { beforeAll, describe, expect, it } from 'vitest'
import {
  normalizeLargeEpubBook,
  rewriteIncomingCfiForSplit,
  rewriteOutgoingCfiForSplit,
  type CfiModule,
} from './giantSectionSplitter'

let cfiMod: CfiModule

beforeAll(async () => {
  const modPath = '../../public/vendor/foliate-js/epubcfi.js'
  cfiMod = (await import(/* @vite-ignore */ modPath)) as CfiModule
})

type FakeNode = FakeText | FakeElement

class FakeText {
  nodeType = 3
  nodeValue: string
  parentNode: FakeElement | null = null
  ownerDocument: FakeDocument
  constructor(value: string, ownerDocument: FakeDocument) {
    this.nodeValue = value
    this.ownerDocument = ownerDocument
  }
  get textContent() {
    return this.nodeValue
  }
}

class FakeElement {
  nodeType = 1
  tagName: string
  localName: string
  namespaceURI = 'http://www.w3.org/1999/xhtml'
  childNodes: FakeNode[] = []
  parentNode: FakeElement | null = null
  ownerDocument: FakeDocument
  attributes: { name: string; value: string }[] = []

  constructor(tag: string, ownerDocument: FakeDocument, attrs: Record<string, string> = {}) {
    this.tagName = tag
    this.localName = tag.toLowerCase()
    this.ownerDocument = ownerDocument
    for (const [name, value] of Object.entries(attrs)) {
      this.attributes.push({ name, value })
    }
  }

  get id() {
    return this.getAttribute('id') ?? ''
  }

  getAttribute(name: string) {
    return this.attributes.find((a) => a.name === name)?.value ?? null
  }

  append(node: FakeNode) {
    node.parentNode = this
    this.childNodes.push(node)
    return node
  }

  get children(): FakeElement[] {
    return this.childNodes.filter((n): n is FakeElement => n.nodeType === 1)
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null
  }

  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null
  }

  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null
  }

  get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join('')
  }

  querySelectorAll(selector: string): FakeElement[] {
    const wantIdOrName = selector.includes('[id]') || selector.includes('[name]')
    const out: FakeElement[] = []
    const walk = (el: FakeElement) => {
      for (const child of el.children) {
        if (wantIdOrName && (child.getAttribute('id') || child.getAttribute('name'))) {
          out.push(child)
        }
        walk(child)
      }
    }
    walk(this)
    return out
  }

  querySelector(selector: string): FakeElement | null {
    const nameMatch = /^\[name="(.+)"\]$/.exec(selector)
    if (nameMatch) {
      const target = nameMatch[1]
      return this.querySelectorAll('[name]').find((el) => el.getAttribute('name') === target) ?? null
    }
    return null
  }

  serialize(): string {
    const attrs = this.attributes.map((a) => ` ${a.name}="${a.value}"`).join('')
    const inner = this.childNodes
      .map((n) => (n.nodeType === 3 ? (n as FakeText).nodeValue : (n as FakeElement).serialize()))
      .join('')
    return `<${this.localName}${attrs}>${inner}</${this.localName}>`
  }

  get outerHTML() {
    return this.serialize()
  }
}

class FakeRange {
  startContainer: FakeNode | null = null
  startOffset = 0
  endContainer: FakeNode | null = null
  endOffset = 0
  get collapsed() {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset
  }
  setStart(node: FakeNode, offset = 0) {
    this.startContainer = node
    this.startOffset = offset
  }
  setEnd(node: FakeNode, offset = 0) {
    this.endContainer = node
    this.endOffset = offset
  }
  setStartBefore(node: FakeNode) {
    this.startContainer = node.parentNode
    this.startOffset = 0
  }
  setStartAfter(node: FakeNode) {
    this.startContainer = node.parentNode
    this.startOffset = 0
  }
  setEndBefore(node: FakeNode) {
    this.endContainer = node.parentNode
    this.endOffset = 0
  }
  setEndAfter(node: FakeNode) {
    this.endContainer = node.parentNode
    this.endOffset = 0
  }
}

class FakeDocument {
  contentType = 'application/xhtml+xml'
  documentElement: FakeElement
  head: FakeElement
  body: FakeElement

  constructor(html: string) {
    this.documentElement = new FakeElement('html', this, { xmlns: 'http://www.w3.org/1999/xhtml' })
    this.head = new FakeElement('head', this)
    this.body = new FakeElement('body', this)
    this.documentElement.append(this.head)
    this.documentElement.append(this.body)
    this.parseBody(html)
  }

  private parseBody(html: string) {
    const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html)
    const inner = bodyMatch ? bodyMatch[1] : html
    const wrapperMatch = /^\s*<div([^>]*)>([\s\S]*)<\/div>\s*$/i.exec(inner)
    let target = this.body
    let content = inner
    if (wrapperMatch) {
      const attrs = parseAttrs(wrapperMatch[1])
      const div = new FakeElement('div', this, attrs)
      this.body.append(div)
      target = div
      content = wrapperMatch[2]
    }
    const tagRe = /<(h[1-6]|p)([^>]*)>([\s\S]*?)<\/\1>/gi
    let match: RegExpExecArray | null
    while ((match = tagRe.exec(content)) !== null) {
      const el = new FakeElement(match[1].toLowerCase(), this, parseAttrs(match[2]))
      el.append(new FakeText(match[3], this))
      target.append(el)
    }
  }

  createRange() {
    return new FakeRange()
  }

  getElementById(id: string): FakeElement | null {
    return this.documentElement.querySelectorAll('[id]').find((el) => el.getAttribute('id') === id) ?? null
  }

  querySelector(selector: string): FakeElement | null {
    return this.documentElement.querySelector(selector)
  }
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)="([^"]*)"/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw)) !== null) {
    attrs[match[1]] = match[2]
  }
  return attrs
}

function installFakeDom() {
  const g = globalThis as Record<string, unknown>
  const prev = {
    DOMParser: g.DOMParser,
    XMLSerializer: g.XMLSerializer,
    CSS: g.CSS,
  }
  g.DOMParser = class {
    parseFromString(str: string) {
      return new FakeDocument(str)
    }
  }
  g.XMLSerializer = class {
    serializeToString(el: FakeElement) {
      return el.serialize()
    }
  }
  g.CSS = { escape: (value: string) => value }
  return () => {
    g.DOMParser = prev.DOMParser
    g.XMLSerializer = prev.XMLSerializer
    g.CSS = prev.CSS
  }
}

function makeXhtml(title: string, bodyInner: string) {
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><title>${title}</title></head>
  <body>${bodyInner}</body>
</html>`
}

function makeMockEpubBook(sections: { id: string; xhtml: string }[], toc: TocItem[]) {
  const encoder = new TextEncoder()
  const sectionObjs = sections.map((sec, index) => ({
    id: sec.id,
    size: encoder.encode(sec.xhtml).byteLength,
    cfi: `epubcfi(/6/${(index + 1) * 2})`,
    linear: 'yes',
    load: () => `blob:orig-${index}`,
    unload: () => undefined,
    createDocument: async () => new FakeDocument(sec.xhtml) as unknown as Document,
  }))

  return {
    sections: sectionObjs,
    toc,
    resolveCFI(cfi: string) {
      const parsed = cfiMod.parse(cfi)
      const start = cfiMod.collapse(parsed, false)
      const spineStep = start[0]?.[1]?.index ?? 2
      const index = spineStep / 2 - 1
      const local = Array.isArray(parsed)
        ? parsed.slice(1)
        : {
            parent: parsed.parent.slice(1),
            start: parsed.start,
            end: parsed.end,
          }
      return {
        index,
        anchor: (doc: Document) => cfiMod.toRange(doc, local),
      }
    },
    resolveHref(href: string) {
      const [path, hash] = href.split('#')
      const index = sectionObjs.findIndex((s) => s.id === path)
      if (index < 0) return null
      return {
        index,
        anchor: hash ? (doc: Document) => doc.getElementById(hash) : () => 0,
      }
    },
    splitTOCHref(href?: string): [string, string | undefined] {
      if (!href) return ['', undefined]
      const [path, hash] = href.split('#')
      return [path, hash]
    },
    destroy() {
      return undefined
    },
  }
}

describe('giantSectionSplitter CFI arithmetic', () => {
  it('rewrites incoming and outgoing point, parent-range, and body-range CFIs identically', () => {
    const plan = {
      origIndex: 1,
      origId: 'OEBPS/text/chap2.xhtml',
      origCfi: 'epubcfi(/6/4)',
      wrapperSteps: [4],
      idToSlice: new Map<string, number>(),
      synthesizedChapters: [],
      slices: [
        { virtualIndex: 10, localIndex: 0, startChild: 0, endChild: 50, html: '', byteSize: 100, id: 's0' },
        { virtualIndex: 11, localIndex: 1, startChild: 50, endChild: 120, html: '', byteSize: 100, id: 's1' },
      ],
    }

    // Body-level range inside slice 1: children 84..87 -> original steps 170..176 -> slice steps 70..76
    const incoming1 = rewriteIncomingCfiForSplit('epubcfi(/6/4!/4,/170,/176/1:90)', plan, cfiMod)!
    expect(incoming1.virtualIndex).toBe(11)
    expect(
      rewriteOutgoingCfiForSplit('epubcfi(/4,/70,/76/1:90)', plan.origCfi, plan.wrapperSteps, plan.slices[1], cfiMod),
    ).toBe('epubcfi(/6/4!/4,/170,/176/1:90)')

    // Single-child range inside slice 1: child 80 -> original step 162 -> slice step 62
    const incoming2 = rewriteIncomingCfiForSplit('epubcfi(/6/4!/4/162,/1:12,/1:45)', plan, cfiMod)!
    expect(incoming2.virtualIndex).toBe(11)
    expect(
      rewriteOutgoingCfiForSplit('epubcfi(/4/62,/1:12,/1:45)', plan.origCfi, plan.wrapperSteps, plan.slices[1], cfiMod),
    ).toBe('epubcfi(/6/4!/4/162,/1:12,/1:45)')

    // Cross-boundary range (child 48 in slice 0 -> child 52 in slice 1) clamps safely into slice 0
    const cross = rewriteIncomingCfiForSplit('epubcfi(/6/4!/4,/98/1:0,/106/1:5)', plan, cfiMod)!
    expect(cross.virtualIndex).toBe(10)
  })
})

describe('normalizeLargeEpubBook', () => {
  it('leaves normal-sized EPUBs completely untouched', async () => {
    const restore = installFakeDom()
    try {
      const smallXhtml = makeXhtml('Ch1', '<h1>第一章</h1><p>正文很短。</p>')
      const book = makeMockEpubBook([{ id: 'OEBPS/chap1.xhtml', xhtml: smallXhtml }], [
        { label: '第一章', href: 'OEBPS/chap1.xhtml' },
      ])
      const originalSections = book.sections

      const normalized = await normalizeLargeEpubBook(book, cfiMod, 256 * 1024)
      expect(normalized.sections).toBe(originalSections)
    } finally {
      restore()
    }
  })

  it('splits giant mis-parsed TXT-EPUB chapters, synthesizes TOC, and round-trips canonical CFIs', async () => {
    const restore = installFakeDom()
    try {
      const bodyParts: string[] = ['<h1>地狱电影院</h1>', '<p>简介内容</p>']
      for (let ch = 1; ch <= 6; ch++) {
        bodyParts.push(`<p>${ch}.第${ch}章测试标题${ch}</p>`)
        for (let p = 0; p < 15; p++) {
          bodyParts.push(`<p>第${ch}章第${p + 1}段正文内容，叶想在黑暗的走廊里前行。</p>`)
        }
      }
      const chap1Xhtml = makeXhtml('地狱电影院', bodyParts.join(''))

      const chap2Parts: string[] = [
        '<h1>第四部恐怖片！也熬过来了！对叶想来说，他已经有着越来越强的保命手段。</h1>',
      ]
      for (let p = 0; p < 10; p++) {
        chap2Parts.push(`<p>残余的上一章末尾段落 ${p + 1}。</p>`)
      }
      for (let ch = 7; ch <= 10; ch++) {
        chap2Parts.push(`<p>${ch}.第${ch}章继续冒险${ch}</p>`)
        for (let p = 0; p < 15; p++) {
          chap2Parts.push(`<p>第${ch}章第${p + 1}段详细正文内容。</p>`)
        }
      }
      const chap2Xhtml = makeXhtml('broken', chap2Parts.join(''))

      const book = makeMockEpubBook(
        [
          { id: 'OEBPS/text/chap1.xhtml', xhtml: chap1Xhtml },
          { id: 'OEBPS/text/chap2.xhtml', xhtml: chap2Xhtml },
        ],
        [
          { label: '地狱电影院', href: 'OEBPS/text/chap1.xhtml' },
          {
            label: '第四部恐怖片！也熬过来了！对叶想来说，他已经有着越来越强的保命手段。',
            href: 'OEBPS/text/chap2.xhtml',
          },
        ],
      )

      const origDoc1 = new FakeDocument(chap1Xhtml)
      const origRange1 = origDoc1.createRange()
      const pStart1 = origDoc1.body.children[2 + 2 * 16 + 3]
      const pEnd1 = origDoc1.body.children[2 + 2 * 16 + 5]
      origRange1.setStart(pStart1.firstChild!, 2)
      origRange1.setEnd(pEnd1.firstChild!, 10)
      const canonicalCfi1 = cfiMod.joinIndir(
        'epubcfi(/6/2)',
        cfiMod.fromRange(origRange1 as unknown as Range),
      )

      const origDoc2 = new FakeDocument(chap2Xhtml)
      const origRange2 = origDoc2.createRange()
      const pTarget2 = origDoc2.body.children[1 + 10 + 2 * 16 + 4]
      origRange2.setStart(pTarget2.firstChild!, 1)
      origRange2.setEnd(pTarget2.firstChild!, 8)
      const canonicalCfi2 = cfiMod.joinIndir(
        'epubcfi(/6/4)',
        cfiMod.fromRange(origRange2 as unknown as Range),
      )

      const normalized = await normalizeLargeEpubBook(book, cfiMod, 1024)
      expect(normalized.sections.length).toBeGreaterThanOrEqual(11)

      const tocLabels = normalized.toc.map((item) => String(item.label))
      expect(tocLabels).toContain('地狱电影院')
      expect(tocLabels).toContain('1.第1章测试标题1')
      expect(tocLabels).toContain('6.第6章测试标题6')
      expect(tocLabels).toContain('7.第7章继续冒险7')
      expect(tocLabels).toContain('10.第10章继续冒险10')
      expect(tocLabels.some((l) => l.includes('第四部恐怖片'))).toBe(false)

      const res1 = normalized.resolveCFI(canonicalCfi1)!
      const sliceDoc1 = (await normalized.sections[res1.index].createDocument())!
      const mappedRange1 = res1.anchor(sliceDoc1) as unknown as FakeRange
      expect(mappedRange1.startContainer?.textContent).toBe(pStart1.firstChild!.textContent)
      expect(mappedRange1.endContainer?.textContent).toBe(pEnd1.firstChild!.textContent)
      expect((normalized as unknown as { getCFI: (i: number, r: Range) => string }).getCFI(res1.index, mappedRange1 as unknown as Range)).toBe(canonicalCfi1)

      const res2 = normalized.resolveCFI(canonicalCfi2)!
      const sliceDoc2 = (await normalized.sections[res2.index].createDocument())!
      const mappedRange2 = res2.anchor(sliceDoc2) as unknown as FakeRange
      expect(mappedRange2.startContainer?.textContent).toBe(pTarget2.firstChild!.textContent)
      expect((normalized as unknown as { getCFI: (i: number, r: Range) => string }).getCFI(res2.index, mappedRange2 as unknown as Range)).toBe(canonicalCfi2)
    } finally {
      restore()
    }
  })

  it('handles wrapped containers (body > div) and internal #fragment TOC anchors', async () => {
    const restore = installFakeDom()
    try {
      const paragraphs: string[] = []
      for (let i = 0; i < 60; i++) {
        const idAttr = i === 35 ? ' id="sec-middle"' : ''
        paragraphs.push(`<p${idAttr}>段落 ${i}：${'这是较长的测试内容。'.repeat(60)}</p>`)
      }
      const xhtml = makeXhtml('Wrapped', `<div class="content">${paragraphs.join('')}</div>`)
      const book = makeMockEpubBook(
        [{ id: 'OEBPS/wrapped.xhtml', xhtml }],
        [
          { label: '开篇', href: 'OEBPS/wrapped.xhtml' },
          { label: '中段', href: 'OEBPS/wrapped.xhtml#sec-middle' },
        ],
      )

      const origDoc = new FakeDocument(xhtml)
      const targetP = origDoc.getElementById('sec-middle')!
      const origRange = origDoc.createRange()
      origRange.setStart(targetP.firstChild!, 0)
      origRange.setEnd(targetP.firstChild!, 10)
      const canonicalCfi = cfiMod.joinIndir(
        'epubcfi(/6/2)',
        cfiMod.fromRange(origRange as unknown as Range),
      )

      const normalized = await normalizeLargeEpubBook(book, cfiMod, 1024)
      expect(normalized.sections.length).toBeGreaterThan(1)

      const hrefResolved = normalized.resolveHref('OEBPS/wrapped.xhtml#sec-middle')!
      expect(hrefResolved.index).toBeGreaterThan(0)
      const fragDoc = (await normalized.sections[hrefResolved.index].createDocument())!
      const fragEl = hrefResolved.anchor(fragDoc) as Element
      expect(fragEl?.id).toBe('sec-middle')

      const cfiResolved = normalized.resolveCFI(canonicalCfi)!
      const cfiDoc = (await normalized.sections[cfiResolved.index].createDocument())!
      const mappedRange = cfiResolved.anchor(cfiDoc) as unknown as FakeRange
      expect(mappedRange.startContainer?.textContent).toBe(targetP.firstChild!.textContent)
      expect((normalized as unknown as { getCFI: (i: number, r: Range) => string }).getCFI(cfiResolved.index, mappedRange as unknown as Range)).toBe(canonicalCfi)
    } finally {
      restore()
    }
  })
})
