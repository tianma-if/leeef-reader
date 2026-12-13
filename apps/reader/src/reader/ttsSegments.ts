export type TtsSegment = {
  index: number
  text: string
  range: Range
  lang?: string
}

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'AUDIO',
  'VIDEO',
  'IFRAME',
  'CANVAS',
  'RT',
  'RP',
  'TEMPLATE',
  'HEAD',
  'OBJECT',
  'EMBED',
])

const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'CAPTION',
  'DD',
  'DETAILS',
  'DIALOG',
  'DIV',
  'DL',
  'DT',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HGROUP',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TD',
  'TH',
  'TR',
  'UL',
  'BR',
])

const MAX_SEGMENT_LENGTH = 240
const SPOKEN_CHAR_RE = /[\p{L}\p{N}]/u
const CJK_CHAR_RE = /[\p{Script=Han}]/gu
const LATIN_OR_DIGIT_END_RE = /[A-Za-z0-9]$/
const LATIN_OR_DIGIT_START_RE = /^[A-Za-z0-9]/
const JAPANESE_KANA_RE = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const KOREAN_HANGUL_RE = /[\p{Script=Hangul}]/u

type TextRunNode = {
  node: Text
  start: number
  end: number
}

type TextBlock = {
  text: string
  nodes: TextRunNode[]
  lang?: string
}

function isSkippedElement(el: Element): boolean {
  if (SKIP_TAGS.has(el.tagName.toUpperCase())) return true
  if (el.getAttribute('aria-hidden') === 'true') return true
  if (el.hasAttribute('hidden')) return true
  return false
}

function findElementLang(node: Node | null): string | undefined {
  let current: Element | null =
    node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement ?? null
  while (current) {
    const lang = current.getAttribute('lang') || current.getAttribute('xml:lang')
    if (lang && lang.trim()) return lang.trim()
    current = current.parentElement
  }
  return undefined
}

function collectTextBlocks(doc: Document): TextBlock[] {
  const root = doc.body ?? doc.documentElement
  if (!root) return []

  const blocks: TextBlock[] = []
  let currentNodes: TextRunNode[] = []
  let currentParts: string[] = []
  let currentLength = 0
  let currentLang: string | undefined

  const flush = () => {
    if (!currentNodes.length) return
    const text = currentParts.join('')
    if (SPOKEN_CHAR_RE.test(text)) {
      blocks.push({
        text,
        nodes: currentNodes,
        lang: currentLang,
      })
    }
    currentNodes = []
    currentParts = []
    currentLength = 0
    currentLang = undefined
  }

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text
      const value = textNode.nodeValue ?? ''
      if (!value) return
      if (!currentLang) currentLang = findElementLang(textNode)
      if (
        currentParts.length > 0
        && LATIN_OR_DIGIT_END_RE.test(currentParts[currentParts.length - 1])
        && LATIN_OR_DIGIT_START_RE.test(value)
      ) {
        currentParts.push(' ')
        currentLength += 1
      }
      const start = currentLength
      currentParts.push(value)
      currentLength += value.length
      currentNodes.push({ node: textNode, start, end: currentLength })
      return
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as Element
    if (isSkippedElement(el)) return

    const tag = el.tagName.toUpperCase()
    const isBlock = BLOCK_TAGS.has(tag)
    if (isBlock) flush()
    if (tag === 'BR' || tag === 'HR') return

    for (let child = el.firstChild; child; child = child.nextSibling) {
      walk(child)
    }

    if (isBlock) flush()
  }

  walk(root)
  flush()
  return blocks
}

export function splitTextIntoSentenceSpans(
  text: string,
  lang?: string,
): Array<{ start: number; end: number }> {
  const rawSpans: Array<{ start: number; end: number }> = []

  const SegmenterCtor = (
    Intl as unknown as {
      Segmenter?: new (
        locales?: string | string[],
        options?: { granularity: 'sentence' | 'word' | 'grapheme' },
      ) => {
        segment: (input: string) => Iterable<{ segment: string; index: number }>
      }
    }
  ).Segmenter

  if (SegmenterCtor) {
    try {
      const segmenter = new SegmenterCtor(lang || undefined, { granularity: 'sentence' })
      for (const part of segmenter.segment(text)) {
        rawSpans.push({ start: part.index, end: part.index + part.segment.length })
      }
    } catch {
      rawSpans.length = 0
    }
  }

  if (rawSpans.length === 0) {
    const fallbackRe = /[^。！？!?\n]+[。！？!?\n]*/g
    let match: RegExpExecArray | null
    while ((match = fallbackRe.exec(text)) !== null) {
      rawSpans.push({ start: match.index, end: match.index + match[0].length })
    }
  }

  const finalSpans: Array<{ start: number; end: number }> = []
  for (const span of rawSpans) {
    pushBoundedSpan(text, span.start, span.end, finalSpans)
  }
  return finalSpans
}

function pushBoundedSpan(
  text: string,
  start: number,
  end: number,
  out: Array<{ start: number; end: number }>,
) {
  let left = start
  while (left < end && /\s/.test(text[left])) left += 1
  let right = end
  while (right > left && /\s/.test(text[right - 1])) right -= 1
  if (right <= left) return

  if (right - left <= MAX_SEGMENT_LENGTH) {
    out.push({ start: left, end: right })
    return
  }

  // Split long unbroken passages at clause punctuation or whitespace.
  let cursor = left
  while (cursor < right) {
    const remaining = right - cursor
    if (remaining <= MAX_SEGMENT_LENGTH) {
      out.push({ start: cursor, end: right })
      break
    }
    const windowEnd = cursor + MAX_SEGMENT_LENGTH
    const slice = text.slice(cursor, windowEnd)
    let splitAt = -1
    const clauseMatch = /[，,；;：:、—–…]\s*[^，,；;：:、—–…]*$/.exec(slice)
    if (clauseMatch && clauseMatch.index > MAX_SEGMENT_LENGTH * 0.35) {
      splitAt = cursor + clauseMatch.index + 1
    } else {
      const spaceIdx = slice.lastIndexOf(' ')
      if (spaceIdx > MAX_SEGMENT_LENGTH * 0.45) {
        splitAt = cursor + spaceIdx + 1
      } else {
        splitAt = windowEnd
      }
    }
    let chunkRight = splitAt
    while (chunkRight > cursor && /\s/.test(text[chunkRight - 1])) chunkRight -= 1
    if (chunkRight > cursor) {
      out.push({ start: cursor, end: chunkRight })
    }
    cursor = splitAt
    while (cursor < right && /\s/.test(text[cursor])) cursor += 1
  }
}

function buildRangeForSpan(
  doc: Document,
  nodes: readonly TextRunNode[],
  spanStart: number,
  spanEnd: number,
): Range | null {
  let startNode: Text | null = null
  let startOffset = 0
  let endNode: Text | null = null
  let endOffset = 0

  for (const run of nodes) {
    if (!startNode && run.end > spanStart) {
      startNode = run.node
      startOffset = Math.max(0, Math.min(run.node.length, spanStart - run.start))
    }
    if (run.start < spanEnd) {
      endNode = run.node
      endOffset = Math.max(0, Math.min(run.node.length, spanEnd - run.start))
    }
    if (run.start >= spanEnd) break
  }

  if (!startNode || !endNode) return null
  try {
    const range = doc.createRange()
    range.setStart(startNode, startOffset)
    range.setEnd(endNode, endOffset)
    return range
  } catch {
    return null
  }
}

export function detectReadingLanguage(
  declaredLang: string | undefined | null,
  sampleText: string,
  fallbackLang?: string,
): string {
  const sample = sampleText.slice(0, 600)
  if (JAPANESE_KANA_RE.test(sample)) return 'ja-JP'
  if (KOREAN_HANGUL_RE.test(sample)) return 'ko-KR'

  const hanMatches = sample.match(CJK_CHAR_RE)
  const hanCount = hanMatches ? hanMatches.length : 0
  const spokenCount = (sample.match(/[\p{L}]/gu) ?? []).length
  const declared = declaredLang?.trim() || ''

  if (spokenCount > 0 && hanCount / spokenCount >= 0.25) {
    if (/^zh[-_](tw|hk|mo|hant)/i.test(declared)) return declared
    if (/^zh/i.test(declared)) return declared
    return 'zh-CN'
  }

  if (declared) return declared
  return fallbackLang || 'en-US'
}

export function extractDocumentTtsSegments(
  doc: Document,
  bookLang?: string | null,
): { segments: TtsSegment[]; language: string } {
  const blocks = collectTextBlocks(doc)
  const sampleText = blocks
    .slice(0, 12)
    .map((b) => b.text)
    .join(' ')
  const docLang =
    doc.documentElement?.getAttribute('lang')
    || doc.documentElement?.getAttribute('xml:lang')
    || bookLang
    || undefined
  const language = detectReadingLanguage(docLang, sampleText)

  const segments: TtsSegment[] = []
  for (const block of blocks) {
    const segLang = block.lang || language
    const spans = splitTextIntoSentenceSpans(block.text, segLang)
    for (const span of spans) {
      const normalized = block.text.slice(span.start, span.end).replace(/\s+/g, ' ').trim()
      if (!normalized || !SPOKEN_CHAR_RE.test(normalized)) continue
      const range = buildRangeForSpan(doc, block.nodes, span.start, span.end)
      if (!range) continue
      segments.push({
        index: segments.length,
        text: normalized,
        range,
        lang: segLang,
      })
    }
  }

  return { segments, language }
}

export function isRangeInDocument(range: Range | null | undefined, doc: Document): boolean {
  if (!range) return false
  const owner =
    range.startContainer.nodeType === Node.DOCUMENT_NODE
      ? (range.startContainer as Document)
      : range.startContainer.ownerDocument
  return owner === doc
}

export function findStartSegmentIndex(
  segments: readonly TtsSegment[],
  options: {
    doc: Document
    selectionRange?: Range | null
    locationRange?: Range | null
    viewportRect?: { left: number; top: number; right: number; bottom: number } | null
    frameRect?: { left: number; top: number; width: number; height: number } | null
  },
): number {
  if (segments.length === 0) return -1

  const anchor = isRangeInDocument(options.selectionRange, options.doc)
    ? options.selectionRange!
    : isRangeInDocument(options.locationRange, options.doc)
      ? options.locationRange!
      : null

  if (anchor) {
    for (let i = 0; i < segments.length; i += 1) {
      try {
        // First segment whose end boundary comes strictly after the anchor's start boundary.
        if (segments[i].range.compareBoundaryPoints(Range.START_TO_END, anchor) > 0) {
          return i
        }
      } catch {
        // Ignore detached ranges.
      }
    }
  }

  if (options.viewportRect && options.frameRect) {
    const { viewportRect, frameRect } = options
    for (let i = 0; i < segments.length; i += 1) {
      const rects = segments[i].range.getClientRects?.()
      if (!rects || rects.length === 0) continue
      for (const raw of Array.from(rects)) {
        if (raw.width <= 0 || raw.height <= 0) continue
        const left = frameRect.left + raw.left
        const right = frameRect.left + raw.right
        const top = frameRect.top + raw.top
        const bottom = frameRect.top + raw.bottom
        const overlapX = Math.min(right, viewportRect.right) - Math.max(left, viewportRect.left)
        const overlapY = Math.min(bottom, viewportRect.bottom) - Math.max(top, viewportRect.top)
        if (overlapX > 2 && overlapY > 2) {
          return i
        }
      }
    }
  }

  return 0
}

export function isSegmentVisibleInViewport(
  range: Range,
  frame: HTMLElement | null | undefined,
  viewportRect: { left: number; top: number; right: number; bottom: number } | null | undefined,
): boolean {
  if (!frame || !viewportRect) return false
  const frameRect = frame.getBoundingClientRect()
  const rects = range.getClientRects?.()
  if (!rects || rects.length === 0) return false
  let visibleArea = 0
  let totalArea = 0
  for (const raw of Array.from(rects)) {
    if (raw.width <= 0 || raw.height <= 0) continue
    totalArea += raw.width * raw.height
    const left = frameRect.left + raw.left
    const right = frameRect.left + raw.right
    const top = frameRect.top + raw.top
    const bottom = frameRect.top + raw.bottom
    const overlapX = Math.max(0, Math.min(right, viewportRect.right) - Math.max(left, viewportRect.left))
    const overlapY = Math.max(0, Math.min(bottom, viewportRect.bottom) - Math.max(top, viewportRect.top))
    visibleArea += overlapX * overlapY
  }
  return totalArea > 0 && visibleArea / totalArea >= 0.75
}
