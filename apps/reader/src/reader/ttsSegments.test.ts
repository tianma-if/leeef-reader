import { beforeAll, describe, expect, it } from 'vitest'
import {
  detectReadingLanguage,
  extractDocumentTtsSegments,
  findStartSegmentIndex,
  splitTextIntoSentenceSpans,
} from './ttsSegments'

type FakeNode = {
  nodeType: number
  tagName?: string
  nodeValue?: string
  length?: number
  attrs?: Record<string, string>
  parentElement: FakeNode | null
  childNodes: FakeNode[]
  firstChild: FakeNode | null
  nextSibling: FakeNode | null
  ownerDocument: FakeDocument
  getAttribute?: (name: string) => string | null
  hasAttribute?: (name: string) => boolean
}

type FakeRange = {
  startContainer: FakeNode
  startOffset: number
  endContainer: FakeNode
  endOffset: number
  setStart: (node: FakeNode, offset: number) => void
  setEnd: (node: FakeNode, offset: number) => void
  compareBoundaryPoints: (how: number, source: FakeRange) => number
  getClientRects: () => DOMRect[]
  _rects?: DOMRect[]
  _orderStart?: number
  _orderEnd?: number
}

type FakeDocument = {
  documentElement: FakeNode
  body: FakeNode
  createRange: () => FakeRange
}

beforeAll(() => {
  if (typeof globalThis.Node === 'undefined') {
    ;(globalThis as unknown as Record<string, unknown>).Node = {
      ELEMENT_NODE: 1,
      TEXT_NODE: 3,
      DOCUMENT_NODE: 9,
    }
  }
  if (typeof globalThis.Range === 'undefined') {
    ;(globalThis as unknown as Record<string, unknown>).Range = {
      START_TO_START: 0,
      START_TO_END: 1,
      END_TO_END: 2,
      END_TO_START: 3,
    }
  }
})

function buildFakeDoc(
  lang: string | null,
  bodyChildren: (doc: FakeDocument) => FakeNode[],
): FakeDocument {
  const nodeOrder = new Map<FakeNode, number>()
  let seq = 0

  const doc = {} as FakeDocument
  const makeEl = (
    tagName: string,
    attrs: Record<string, string> = {},
    children: FakeNode[] = [],
  ): FakeNode => {
    const node: FakeNode = {
      nodeType: 1,
      tagName: tagName.toUpperCase(),
      attrs,
      parentElement: null,
      childNodes: [],
      firstChild: null,
      nextSibling: null,
      ownerDocument: doc,
      getAttribute: (name) => (name in attrs ? attrs[name] : null),
      hasAttribute: (name) => name in attrs,
    }
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i]
      child.parentElement = node
      node.childNodes.push(child)
      if (i > 0) children[i - 1].nextSibling = child
    }
    node.firstChild = children[0] ?? null
    return node
  }

  const body = makeEl('body', {}, bodyChildren(doc))
  const htmlAttrs: Record<string, string> = lang ? { lang } : {}
  const html = makeEl('html', htmlAttrs, [body])

  const indexTree = (n: FakeNode) => {
    nodeOrder.set(n, seq++)
    for (const c of n.childNodes) indexTree(c)
  }
  indexTree(html)

  doc.documentElement = html
  doc.body = body
  doc.createRange = () => {
    const range: FakeRange = {
      startContainer: body,
      startOffset: 0,
      endContainer: body,
      endOffset: 0,
      setStart(node, offset) {
        range.startContainer = node
        range.startOffset = offset
      },
      setEnd(node, offset) {
        range.endContainer = node
        range.endOffset = offset
      },
      compareBoundaryPoints(how, source) {
        const pos = (node: FakeNode, offset: number) => (nodeOrder.get(node) ?? 0) * 10000 + offset
        const thisStart = pos(range.startContainer, range.startOffset)
        const thisEnd = pos(range.endContainer, range.endOffset)
        const srcStart = pos(source.startContainer, source.startOffset)
        const srcEnd = pos(source.endContainer, source.endOffset)
        const a = how === 1 || how === 2 ? thisEnd : thisStart
        const b = how === 0 || how === 1 ? srcStart : srcEnd
        return a === b ? 0 : a < b ? -1 : 1
      },
      getClientRects() {
        return range._rects ?? []
      },
    }
    return range
  }

  return doc
}

function el(
  doc: FakeDocument,
  tagName: string,
  children: FakeNode[],
  attrs: Record<string, string> = {},
): FakeNode {
  const node: FakeNode = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    attrs,
    parentElement: null,
    childNodes: [],
    firstChild: null,
    nextSibling: null,
    ownerDocument: doc,
    getAttribute: (name) => (name in attrs ? attrs[name] : null),
    hasAttribute: (name) => name in attrs,
  }
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    child.parentElement = node
    node.childNodes.push(child)
    if (i > 0) children[i - 1].nextSibling = child
  }
  node.firstChild = children[0] ?? null
  return node
}

function txt(doc: FakeDocument, value: string): FakeNode {
  return {
    nodeType: 3,
    nodeValue: value,
    length: value.length,
    parentElement: null,
    childNodes: [],
    firstChild: null,
    nextSibling: null,
    ownerDocument: doc,
  }
}

describe('ttsSegments', () => {
  it('splits Chinese and English paragraphs into clean sentence spans', () => {
    const zh = '第一句话在这里。第二句话接着说！第三句呢？'
    const zhSpans = splitTextIntoSentenceSpans(zh, 'zh-CN')
    expect(zhSpans.map((s) => zh.slice(s.start, s.end))).toEqual([
      '第一句话在这里。',
      '第二句话接着说！',
      '第三句呢？',
    ])

    const en = 'Hello world. How are you doing? Great!'
    const enSpans = splitTextIntoSentenceSpans(en, 'en-US')
    expect(enSpans.map((s) => en.slice(s.start, s.end))).toEqual([
      'Hello world.',
      'How are you doing?',
      'Great!',
    ])
  })

  it('chunks overly long unbroken text along clause punctuation', () => {
    const longText = `${'这是一段很长没有句号的古文内容，'.repeat(25)}结束`
    const spans = splitTextIntoSentenceSpans(longText, 'zh-CN')
    expect(spans.length).toBeGreaterThan(1)
    for (const span of spans) {
      expect(span.end - span.start).toBeLessThanOrEqual(240)
    }
    expect(spans.map((s) => longText.slice(s.start, s.end)).join('')).toBe(longText)
  })

  it('detects reading language accurately even when OPF falsely declares English for Chinese books', () => {
    expect(detectReadingLanguage('en', '这是一本中文小说，讲述了清晨的微风。')).toBe('zh-CN')
    expect(detectReadingLanguage('zh-TW', '這是一本繁體中文書籍。')).toBe('zh-TW')
    expect(detectReadingLanguage('en', 'これは日本語の文章です。')).toBe('ja-JP')
    expect(detectReadingLanguage('en', 'This is an English paragraph about reading.')).toBe('en')
  })

  it('extracts DOM segments while skipping script, ruby rt/rp, and aria-hidden nodes', () => {
    const doc = buildFakeDoc('zh-CN', (d) => [
      el(d, 'script', [txt(d, 'console.log("ignore me")')]),
      el(d, 'h1', [txt(d, '第一章')]),
      el(d, 'p', [
        txt(d, '前面有一只'),
        el(d, 'ruby', [
          txt(d, '猫'),
          el(d, 'rp', [txt(d, '(')]),
          el(d, 'rt', [txt(d, 'māo')]),
          el(d, 'rp', [txt(d, ')')]),
        ]),
        txt(d, '。它睡得很香！'),
      ]),
      el(d, 'p', [txt(d, '隐藏文本')], { 'aria-hidden': 'true' }),
      el(d, 'p', [txt(d, '***')]),
    ])

    const { segments, language } = extractDocumentTtsSegments(doc as unknown as Document)
    expect(language).toBe('zh-CN')
    expect(segments.map((s) => s.text)).toEqual(['第一章', '前面有一只猫。', '它睡得很香！'])
  })

  it('finds starting segment from selection range', () => {
    let secondTextNode: FakeNode | null = null
    const doc = buildFakeDoc('zh-CN', (d) => {
      secondTextNode = txt(d, '第二段第一句。第二段第二句。')
      return [
        el(d, 'p', [txt(d, '第一段内容。')]),
        el(d, 'p', [secondTextNode]),
      ]
    })

    const { segments } = extractDocumentTtsSegments(doc as unknown as Document)
    expect(segments.length).toBe(3)

    const selection = doc.createRange()
    selection.setStart(secondTextNode!, 8)
    selection.setEnd(secondTextNode!, 12)

    const startIdx = findStartSegmentIndex(segments, {
      doc: doc as unknown as Document,
      selectionRange: selection as unknown as Range,
    })
    expect(startIdx).toBe(2)
  })
})
