import { beforeAll, describe, expect, it } from 'vitest'
import { normalizeSelectionRange } from './selectionRange'

type FakeNode = {
  nodeType: number
  nodeValue?: string
  data?: string
  id?: string
  parentNode: FakeNode | null
  childNodes: FakeNode[]
  firstChild: FakeNode | null
  lastChild: FakeNode | null
  nextSibling: FakeNode | null
  ownerDocument: FakeDocument
}

type FakeDocument = {
  documentElement: FakeNode
  getElementById: (id: string) => FakeNode | null
  createRange: () => FakeRange
  createTreeWalker: (root: FakeNode, whatToShow: number) => {
    currentNode: FakeNode
    nextNode: () => FakeNode | null
    previousNode: () => FakeNode | null
  }
}

type FakeRange = {
  startContainer: FakeNode
  startOffset: number
  endContainer: FakeNode
  endOffset: number
  collapsed: boolean
  commonAncestorContainer: FakeNode
  setStart: (node: FakeNode, offset: number) => void
  setEnd: (node: FakeNode, offset: number) => void
  setStartBefore: (node: FakeNode) => void
  setStartAfter: (node: FakeNode) => void
  setEndBefore: (node: FakeNode) => void
  setEndAfter: (node: FakeNode) => void
  comparePoint: (node: FakeNode, offset: number) => number
  intersectsNode: (node: FakeNode) => boolean
  toString: () => string
}

function createFakeDom() {
  const doc = {} as FakeDocument

  const makeNode = (nodeType: number, text?: string, id?: string): FakeNode => ({
    nodeType,
    nodeValue: text,
    data: text,
    id,
    parentNode: null,
    childNodes: [],
    get firstChild() {
      return this.childNodes[0] ?? null
    },
    get lastChild() {
      return this.childNodes[this.childNodes.length - 1] ?? null
    },
    get nextSibling() {
      if (!this.parentNode) return null
      const idx = this.parentNode.childNodes.indexOf(this)
      return idx >= 0 ? this.parentNode.childNodes[idx + 1] ?? null : null
    },
    ownerDocument: doc,
  })

  const append = (parent: FakeNode, ...children: FakeNode[]) => {
    for (const child of children) {
      child.parentNode = parent
      parent.childNodes.push(child)
    }
    return parent
  }

  const flattenTree = (root: FakeNode): FakeNode[] => {
    const out: FakeNode[] = [root]
    for (const child of root.childNodes) out.push(...flattenTree(child))
    return out
  }

  const pathOf = (node: FakeNode): number[] => {
    const path: number[] = []
    let current: FakeNode | null = node
    while (current?.parentNode) {
      path.unshift(current.parentNode.childNodes.indexOf(current))
      current = current.parentNode
    }
    return path
  }

  const comparePoints = (aNode: FakeNode, aOffset: number, bNode: FakeNode, bOffset: number): number => {
    if (aNode === bNode) return Math.sign(aOffset - bOffset)
    const aPath = aNode.nodeType === 3 ? pathOf(aNode) : [...pathOf(aNode), aOffset - 0.5]
    const bPath = bNode.nodeType === 3 ? pathOf(bNode) : [...pathOf(bNode), bOffset - 0.5]
    const len = Math.min(aPath.length, bPath.length)
    for (let i = 0; i < len; i++) {
      if (aPath[i] !== bPath[i]) return Math.sign(aPath[i] - bPath[i])
    }
    return Math.sign(aPath.length - bPath.length)
  }

  const createRange = (): FakeRange => {
    const range: FakeRange = {
      startContainer: doc.documentElement,
      startOffset: 0,
      endContainer: doc.documentElement,
      endOffset: 0,
      get collapsed() {
        return this.startContainer === this.endContainer && this.startOffset === this.endOffset
      },
      get commonAncestorContainer() {
        return doc.documentElement
      },
      setStart(node, offset) {
        this.startContainer = node
        this.startOffset = offset ?? 0
      },
      setEnd(node, offset) {
        this.endContainer = node
        this.endOffset = offset ?? 0
        if (comparePoints(this.startContainer, this.startOffset, this.endContainer, this.endOffset) > 0) {
          this.startContainer = this.endContainer
          this.startOffset = this.endOffset
        }
      },
      setStartBefore(node) {
        const parent = node.parentNode!
        this.setStart(parent, parent.childNodes.indexOf(node))
      },
      setStartAfter(node) {
        const parent = node.parentNode!
        this.setStart(parent, parent.childNodes.indexOf(node) + 1)
      },
      setEndBefore(node) {
        const parent = node.parentNode!
        this.setEnd(parent, parent.childNodes.indexOf(node))
      },
      setEndAfter(node) {
        const parent = node.parentNode!
        this.setEnd(parent, parent.childNodes.indexOf(node) + 1)
      },
      comparePoint(node, offset) {
        if (comparePoints(node, offset, this.startContainer, this.startOffset) < 0) return -1
        if (comparePoints(node, offset, this.endContainer, this.endOffset) > 0) return 1
        return 0
      },
      intersectsNode(node) {
        const len = node.nodeType === 3 ? (node.data?.length ?? 0) : node.childNodes.length
        const startsBeforeEnd = comparePoints(node, 0, this.endContainer, this.endOffset) < 0
        const endsAfterStart = comparePoints(node, len, this.startContainer, this.startOffset) > 0
        return startsBeforeEnd && endsAfterStart
      },
      toString() {
        if (this.collapsed) return ''
        const texts = flattenTree(doc.documentElement).filter((n) => n.nodeType === 3)
        let out = ''
        for (const text of texts) {
          if (!this.intersectsNode(text)) continue
          const value = text.data ?? ''
          const from = text === this.startContainer ? this.startOffset : 0
          const to = text === this.endContainer ? this.endOffset : value.length
          out += value.slice(from, to)
        }
        return out
      },
    }
    return range
  }

  const html = makeNode(1)
  const head = makeNode(1)
  const body = makeNode(1)
  const canvas = makeNode(1, undefined, 'canvas')
  const textLayer = makeNode(1)
  const span1 = append(makeNode(1), makeNode(3, 'Hello '))
  const span2 = append(makeNode(1), makeNode(3, 'world'))
  const br = makeNode(1)
  const marked = append(makeNode(1, undefined, 'p1R_mc1'), append(makeNode(1), makeNode(3, 'Second line')))
  const endOfContent = makeNode(1)
  const annotationLayer = makeNode(1)

  append(textLayer, span1, span2, br, marked, endOfContent)
  append(body, canvas, textLayer, annotationLayer)
  append(html, head, body)

  doc.documentElement = html
  doc.getElementById = (id) => flattenTree(html).find((n) => n.id === id) ?? null
  doc.createRange = createRange
  doc.createTreeWalker = (root, whatToShow) => {
    const all = flattenTree(root)
    let current = root
    const matches = (n: FakeNode) => (whatToShow === 4 ? n.nodeType === 3 : true)
    return {
      get currentNode() {
        return current
      },
      set currentNode(node: FakeNode) {
        current = node
      },
      nextNode() {
        const idx = all.indexOf(current)
        for (let i = idx + 1; i < all.length; i++) {
          if (matches(all[i])) {
            current = all[i]
            return current
          }
        }
        return null
      },
      previousNode() {
        const idx = all.indexOf(current)
        for (let i = idx - 1; i >= 0; i--) {
          if (matches(all[i])) {
            current = all[i]
            return current
          }
        }
        return null
      },
    }
  }

  return { doc, textLayer, span1, span2, br, marked, endOfContent }
}

let CFI: {
  fromRange: (range: Range) => string
  parse: (cfi: string) => unknown
  toRange: (doc: Document, parts: unknown) => Range
  joinIndir: (...xs: string[]) => string
  fake: { fromIndex: (index: number) => string; toIndex: (parts: unknown) => number }
}

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>
  g.NodeFilter ??= {
    SHOW_ELEMENT: 1,
    SHOW_TEXT: 4,
    FILTER_ACCEPT: 1,
    FILTER_REJECT: 2,
    FILTER_SKIP: 3,
  }
  const cfiModule = '../../public/vendor/foliate-js/epubcfi.js'
  CFI = (await import(/* @vite-ignore */ cfiModule)) as typeof CFI
})

describe('normalizeSelectionRange', () => {
  it('snaps PDF textLayer element-node range endpoints onto text nodes so CFI round-trips', () => {
    const { doc, textLayer, span1, span2 } = createFakeDom()
    const raw = doc.createRange()
    raw.setStart(span1.firstChild!, 0)
    // Browser sets endContainer to .textLayer after <br> (element offset 3)
    raw.setEnd(textLayer, 3)

    expect(raw.toString()).toBe('Hello world')

    // Without normalization, epubcfi drops element offset 3 and collapses the range
    const brokenCfi = CFI.joinIndir(CFI.fake.fromIndex(0), CFI.fromRange(raw as unknown as Range))
    const brokenParts = CFI.parse(brokenCfi) as { parent: unknown[] }
    brokenParts.parent.shift()
    const brokenRestored = CFI.toRange(doc as unknown as Document, brokenParts)
    expect(brokenRestored.toString()).toBe('')

    // With normalization, endpoints become text nodes and round-trip cleanly
    const normalized = normalizeSelectionRange(raw as unknown as Range)
    expect(normalized.startContainer).toBe(span1.firstChild)
    expect(normalized.startOffset).toBe(0)
    expect(normalized.endContainer).toBe(span2.firstChild)
    expect(normalized.endOffset).toBe(5)

    const cfi = CFI.joinIndir(CFI.fake.fromIndex(0), CFI.fromRange(normalized))
    const parts = CFI.parse(cfi) as { parent: unknown[] }
    expect(CFI.fake.toIndex(parts.parent.shift())).toBe(0)
    const restored = CFI.toRange(doc as unknown as Document, parts)
    expect(restored.toString()).toBe('Hello world')
  })

  it('snaps element start and end across markedContent and endOfContent', () => {
    const { doc, textLayer, marked } = createFakeDom()
    const raw = doc.createRange()
    raw.setStart(textLayer, 0)
    raw.setEnd(textLayer, 5)

    const normalized = normalizeSelectionRange(raw as unknown as Range)
    expect(normalized.toString()).toBe('Hello worldSecond line')
    expect(normalized.endContainer).toBe(marked.firstChild!.firstChild)
    expect(normalized.endOffset).toBe('Second line'.length)

    const cfi = CFI.joinIndir(CFI.fake.fromIndex(2), CFI.fromRange(normalized))
    const parts = CFI.parse(cfi) as { parent: unknown[] }
    expect(CFI.fake.toIndex(parts.parent.shift())).toBe(2)
    const restored = CFI.toRange(doc as unknown as Document, parts)
    expect(restored.toString()).toBe('Hello worldSecond line')
  })

  it('advances degenerate text boundaries (end of start node / start of end node)', () => {
    const { doc, span1, span2 } = createFakeDom()
    const raw = doc.createRange()
    raw.setStart(span1.firstChild!, 'Hello '.length)
    raw.setEnd(span2.firstChild!, 'world'.length)

    const normalized = normalizeSelectionRange(raw as unknown as Range)
    expect(normalized.startContainer).toBe(span2.firstChild)
    expect(normalized.startOffset).toBe(0)
    expect(normalized.toString()).toBe('world')
  })

  it('returns an already text-bounded range unchanged', () => {
    const { doc, span1 } = createFakeDom()
    const raw = doc.createRange()
    raw.setStart(span1.firstChild!, 1)
    raw.setEnd(span1.firstChild!, 4)

    expect(normalizeSelectionRange(raw as unknown as Range)).toBe(raw)
  })
})
