const PAGES_PER_CHUNK = 8
const SAMPLE_MIN_PAGE_CHARS = 80
const SAMPLE_MIN_TOTAL_CHARS = 120
const PAGE_IMAGE_MIN_CHARS = 10

const CJK_CHAR_RE = /[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\u3000-\u303F\uFF00-\uFFEF]/
const DIVIDER_RE = /^[-_=—–~*·•\s]{6,}$/
const DIVIDER_CHAR_RE = /[-_=—–~*·•]/g
const PAGE_NUMBER_RE = /^[-—–·•\s]*\d{1,5}(?:\s*[/／]\s*\d{1,5})?[-—–·•\s]*$|^第\s*\d{1,5}\s*页$/
const BLOCK_START_RE = /^(?:\[\d+\s*楼\]|\d+[、.．)）]\s*|[（(]\d+[)）]\s*|[一二三四五六七八九十百千万]+[、.．]\s*|第[一二三四五六七八九十百千万\d]+[章节回部篇卷节]|[-•·▪●◦]\s+)/
const SENTENCE_END_RE = /[。！？!?;；:：”"』】）)\]]$/
const ENGLISH_HYPHEN_RE = /[A-Za-z]-$/
const ENGLISH_START_RE = /^[A-Za-z]/

const isCJK = ch => Boolean(ch && CJK_CHAR_RE.test(ch))

const escapeHtml = str => String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const median = values => {
    if (!values.length) return 0
    const sorted = [...values].sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const percentile = (values, ratio) => {
    if (!values.length) return 0
    const sorted = [...values].sort((a, b) => a - b)
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * ratio)))
    return sorted[idx]
}

const weightedMedian = pairs => {
    if (!pairs.length) return 12
    const sorted = [...pairs].sort((a, b) => a[0] - b[0])
    const total = sorted.reduce((sum, [, w]) => sum + w, 0)
    if (total <= 0) return sorted[Math.floor(sorted.length / 2)][0]
    let acc = 0
    for (const [val, w] of sorted) {
        acc += w
        if (acc >= total / 2) return val
    }
    return sorted[sorted.length - 1][0]
}

const normalizeHeaderKey = text => text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()

export const getSamplePageNumbers = numPages => {
    if (!numPages || numPages <= 0) return []
    if (numPages <= 5) return Array.from({ length: numPages }, (_, i) => i + 1)
    const raw = [
        1,
        2,
        Math.max(1, Math.min(numPages, Math.ceil(numPages * 0.15))),
        Math.max(1, Math.min(numPages, Math.ceil(numPages * 0.4))),
        Math.max(1, Math.min(numPages, Math.ceil(numPages * 0.7))),
    ]
    return Array.from(new Set(raw))
}

export const hasReflowableText = async pdf => {
    const samplePages = getSamplePageNumbers(pdf?.numPages ?? 0)
    if (!samplePages.length) return false
    let totalChars = 0
    let maxPageChars = 0
    for (const pageNum of samplePages) {
        try {
            const page = await pdf.getPage(pageNum)
            const content = await page.getTextContent()
            let chars = 0
            for (const item of content?.items ?? []) {
                if (typeof item?.str === 'string') {
                    chars += item.str.replace(/\s+/g, '').length
                }
            }
            totalChars += chars
            if (chars > maxPageChars) maxPageChars = chars
            if (maxPageChars >= SAMPLE_MIN_PAGE_CHARS || totalChars >= SAMPLE_MIN_TOTAL_CHARS) {
                return true
            }
        } catch {
            // Keep checking remaining sample pages.
        }
    }
    return maxPageChars >= SAMPLE_MIN_PAGE_CHARS || totalChars >= SAMPLE_MIN_TOTAL_CHARS
}

export const buildReflowChunks = (numPages, chapterStartPages = [], pagesPerChunk = PAGES_PER_CHUNK) => {
    if (!numPages || numPages <= 0) return []
    const step = Math.max(1, pagesPerChunk)
    const breaks = new Set([0])
    for (const pageIdx of chapterStartPages) {
        if (Number.isInteger(pageIdx) && pageIdx > 0 && pageIdx < numPages) {
            breaks.add(pageIdx)
        }
    }
    const sortedBreaks = Array.from(breaks).sort((a, b) => a - b)
    const chunks = []
    for (let i = 0; i < sortedBreaks.length; i++) {
        const segStart = sortedBreaks[i]
        const segEnd = i + 1 < sortedBreaks.length ? sortedBreaks[i + 1] : numPages
        for (let start = segStart; start < segEnd; start += step) {
            const end = Math.min(segEnd - 1, start + step - 1)
            chunks.push({
                index: chunks.length,
                startPage: start,
                endPage: end,
                pageCount: end - start + 1,
            })
        }
    }
    return chunks
}

export const findChunkForPage = (chunks, pageIndex) => {
    if (!chunks.length) return null
    const clamped = Math.max(0, pageIndex)
    for (const chunk of chunks) {
        if (clamped >= chunk.startPage && clamped <= chunk.endPage) return chunk
    }
    return chunks[chunks.length - 1]
}

export const parsePdfReflowCfiRange = cfi => {
    if (typeof cfi !== 'string') return null
    const match = /\[pdf-reflow-(\d+)-(\d+)\]/.exec(cfi)
    if (!match) return null
    const startPage = Number(match[1])
    const endPage = Number(match[2])
    if (!Number.isInteger(startPage) || !Number.isInteger(endPage)) return null
    return { startPage, endPage }
}

export const parseOriginalPdfPageFromCfi = cfi => {
    if (typeof cfi !== 'string' || parsePdfReflowCfiRange(cfi)) return null
    const match = /^epubcfi\(\/6\/(\d+)(?:\[[^\]]*\])?!/.exec(cfi)
    if (!match) return null
    const step = Number(match[1])
    if (!Number.isInteger(step) || step < 2 || step % 2 !== 0) return null
    return step / 2 - 1
}

const mapTextItem = (item, viewport) => {
    const str = typeof item?.str === 'string' ? item.str : ''
    if (!str) return null
    const transform = Array.isArray(item.transform) && item.transform.length >= 6
        ? item.transform
        : [12, 0, 0, 12, 0, 0]
    const vt = Array.isArray(viewport?.transform) && viewport.transform.length >= 6
        ? viewport.transform
        : [1, 0, 0, -1, 0, viewport?.height ?? 800]
    const [va, vb, vc, vd, ve, vf] = vt
    const [ia, ib, ic, id, itx, ity] = transform
    const x = va * itx + vc * ity + ve
    const y = vb * itx + vd * ity + vf
    const scaleY = Math.hypot(va * ic + vc * id, vb * ic + vd * id)
    const scaleX = Math.hypot(va * ia + vc * ib, vb * ia + vd * ib)
    const fontSize = scaleY || scaleX || item.height || 12
    const width = typeof item.width === 'number' && Number.isFinite(item.width) && item.width >= 0
        ? item.width * Math.hypot(va, vb)
        : str.length * fontSize * 0.55
    return { str, x, y, width, fontSize, xEnd: x + width }
}

const joinLineItems = items => {
    if (!items.length) return ''
    let text = ''
    let prev = null
    for (const item of items) {
        const piece = item.str
        if (!piece) continue
        if (!prev) {
            text = piece
            prev = item
            continue
        }
        const gap = item.x - prev.xEnd
        const fontSize = Math.max(prev.fontSize, item.fontSize) || 12
        const prevEndsSpace = /\s$/.test(text)
        const currStartsSpace = /^\s/.test(piece)
        if (prevEndsSpace || currStartsSpace) {
            text = text.replace(/\s+$/, '') + ' ' + piece.replace(/^\s+/, '')
        } else if (gap > fontSize * 0.22) {
            const leftChar = text[text.length - 1]
            const rightChar = piece[0]
            if (isCJK(leftChar) && isCJK(rightChar) && gap < fontSize * 0.9) {
                text += piece
            } else {
                text += ' ' + piece
            }
        } else {
            text += piece
        }
        prev = item
    }
    return text.replace(/[ \t]+/g, ' ').trim()
}

const groupItemsIntoLines = rawItems => {
    if (!rawItems.length) return []
    const sorted = [...rawItems].sort((a, b) => a.y - b.y || a.x - b.x)
    const buckets = []
    for (const item of sorted) {
        let matched = null
        for (let i = buckets.length - 1; i >= 0; i--) {
            const bucket = buckets[i]
            const tol = Math.max(bucket.fontSize, item.fontSize) * 0.48
            if (Math.abs(item.y - bucket.y) <= tol) {
                matched = bucket
                break
            }
            if (item.y - bucket.y > tol * 2.5) break
        }
        if (matched) {
            matched.items.push(item)
            const weight = Math.max(1, item.str.trim().length)
            matched.ySum += item.y * weight
            matched.fontSum += item.fontSize * weight
            matched.weight += weight
            matched.y = matched.ySum / matched.weight
            matched.fontSize = matched.fontSum / matched.weight
        } else {
            const weight = Math.max(1, item.str.trim().length)
            buckets.push({
                y: item.y,
                ySum: item.y * weight,
                fontSize: item.fontSize,
                fontSum: item.fontSize * weight,
                weight,
                items: [item],
            })
        }
    }
    buckets.sort((a, b) => a.y - b.y)
    const lines = []
    for (const bucket of buckets) {
        bucket.items.sort((a, b) => a.x - b.x)
        const nonEmpty = bucket.items.filter(it => it.str.trim().length > 0)
        if (!nonEmpty.length) continue
        const text = joinLineItems(bucket.items)
        if (!text) continue
        const x = nonEmpty[0].x
        const xEnd = Math.max(...nonEmpty.map(it => it.xEnd))
        lines.push({
            text,
            x,
            xEnd,
            y: bucket.y,
            fontSize: bucket.fontSize,
            items: nonEmpty,
        })
    }
    return lines
}

const splitTwoColumnLines = (lines, pageWidth) => {
    if (lines.length < 8 || !pageWidth || pageWidth <= 0) return lines
    const mid = pageWidth / 2
    const gutterLow = pageWidth * 0.42
    const gutterHigh = pageWidth * 0.58
    let splitCount = 0
    let spanningCount = 0
    const splitCandidates = []
    for (const line of lines) {
        let bestGap = 0
        let bestGapCenter = 0
        let splitIdx = -1
        for (let i = 0; i < line.items.length - 1; i++) {
            const left = line.items[i]
            const right = line.items[i + 1]
            const gap = right.x - left.xEnd
            const center = (left.xEnd + right.x) / 2
            if (center >= gutterLow && center <= gutterHigh && gap > bestGap) {
                bestGap = gap
                bestGapCenter = center
                splitIdx = i
            }
        }
        if (splitIdx >= 0 && bestGap >= Math.max(14, line.fontSize * 1.6)) {
            splitCount++
            splitCandidates.push({ line, splitIdx, center: bestGapCenter })
        } else if (line.x < gutterLow && line.xEnd > gutterHigh) {
            spanningCount++
        }
    }
    if (splitCount < 4 || splitCount < spanningCount * 1.5) return lines
    const gutterX = median(splitCandidates.map(c => c.center))
    const segments = []
    let leftCol = []
    let rightCol = []
    const flushCols = () => {
        if (leftCol.length || rightCol.length) {
            segments.push(...leftCol, ...rightCol)
            leftCol = []
            rightCol = []
        }
    }
    for (const line of lines) {
        const leftItems = []
        const rightItems = []
        let spans = false
        for (const item of line.items) {
            if (item.x < gutterX - 4 && item.xEnd > gutterX + 4) {
                spans = true
                break
            }
            if ((item.x + item.xEnd) / 2 < gutterX) leftItems.push(item)
            else rightItems.push(item)
        }
        if (spans) {
            flushCols()
            segments.push(line)
        } else {
            if (leftItems.length) {
                const text = joinLineItems(leftItems)
                if (text) {
                    leftCol.push({
                        text,
                        x: leftItems[0].x,
                        xEnd: Math.max(...leftItems.map(i => i.xEnd)),
                        y: line.y,
                        fontSize: line.fontSize,
                        items: leftItems,
                    })
                }
            }
            if (rightItems.length) {
                const text = joinLineItems(rightItems)
                if (text) {
                    rightCol.push({
                        text,
                        x: rightItems[0].x,
                        xEnd: Math.max(...rightItems.map(i => i.xEnd)),
                        y: line.y,
                        fontSize: line.fontSize,
                        items: rightItems,
                    })
                }
            }
        }
    }
    flushCols()
    return segments
}

export const extractPageLines = (items, viewport) => {
    const mapped = []
    for (const item of items ?? []) {
        const normalized = mapTextItem(item, viewport)
        if (normalized) mapped.push(normalized)
    }
    const grouped = groupItemsIntoLines(mapped)
    return splitTwoColumnLines(grouped, viewport?.width ?? 0)
}

const stripHeadersAndFooters = pages => {
    const topFreq = new Map()
    const bottomFreq = new Map()
    const textPages = pages.filter(p => p.lines.length > 0)
    for (const page of textPages) {
        const h = page.height || 800
        const first = page.lines[0]
        const last = page.lines[page.lines.length - 1]
        if (first && first.y <= h * 0.1) {
            const key = normalizeHeaderKey(first.text)
            if (key) topFreq.set(key, (topFreq.get(key) ?? 0) + 1)
        }
        if (last && last.y >= h * 0.9) {
            const key = normalizeHeaderKey(last.text)
            if (key) bottomFreq.set(key, (bottomFreq.get(key) ?? 0) + 1)
        }
    }
    const repeatThreshold = textPages.length >= 3 ? Math.ceil(textPages.length * 0.6) : Infinity

    return pages.map(page => {
        if (!page.lines.length) return page
        const h = page.height || 800
        let start = 0
        let end = page.lines.length
        const first = page.lines[0]
        if (first && first.y <= h * 0.1 && page.lines.length > 1) {
            const key = normalizeHeaderKey(first.text)
            const isolated = (page.lines[1].y - first.y) > first.fontSize * 1.4
            if ((PAGE_NUMBER_RE.test(first.text) && isolated) || (topFreq.get(key) ?? 0) >= repeatThreshold) {
                start = 1
            }
        }
        const last = page.lines[end - 1]
        if (last && end - start > 1 && last.y >= h * 0.9) {
            const key = normalizeHeaderKey(last.text)
            const isolated = (last.y - page.lines[end - 2].y) > last.fontSize * 1.4
            if ((PAGE_NUMBER_RE.test(last.text) && isolated) || (bottomFreq.get(key) ?? 0) >= repeatThreshold) {
                end--
            }
        }
        return { ...page, lines: page.lines.slice(start, end) }
    })
}

const joinParagraphText = (existing, next) => {
    if (!existing) return next
    if (!next) return existing
    if (ENGLISH_HYPHEN_RE.test(existing) && ENGLISH_START_RE.test(next)) {
        return existing.slice(0, -1) + next
    }
    const lastChar = existing[existing.length - 1]
    const firstChar = next[0]
    if (isCJK(lastChar) || isCJK(firstChar)) {
        return existing + next
    }
    return `${existing} ${next}`
}

const isDividerLine = text => {
    if (!DIVIDER_RE.test(text)) return false
    const matches = text.match(DIVIDER_CHAR_RE)
    return Boolean(matches && matches.length >= 4)
}

export const buildChunkBlocks = rawPages => {
    const pages = stripHeadersAndFooters(rawPages)
    const allLines = pages.flatMap(p => p.lines)
    const fontPairs = allLines.map(l => [l.fontSize, Math.max(1, l.text.length)])
    const bodySize = weightedMedian(fontPairs) || 12

    const bodyLineGaps = []
    const bodyLefts = []
    const bodyRights = []
    for (const page of pages) {
        for (let i = 0; i < page.lines.length; i++) {
            const line = page.lines[i]
            if (line.fontSize <= bodySize * 1.18 && !isDividerLine(line.text)) {
                bodyLefts.push(line.x)
                bodyRights.push(line.xEnd)
            }
            if (i > 0) {
                const gap = line.y - page.lines[i - 1].y
                if (gap > bodySize * 0.7 && gap < bodySize * 2.8) {
                    bodyLineGaps.push(gap)
                }
            }
        }
    }
    const bodyLeading = Math.max(
        bodySize * 1.05,
        Math.min(bodySize * 2.4, median(bodyLineGaps) || bodySize * 1.45),
    )
    const contentLeft = percentile(bodyLefts, 0.15)
    const contentRight = percentile(bodyRights, 0.85)
    const contentWidth = Math.max(bodySize * 6, contentRight - contentLeft)
    const shortLineThreshold = contentRight - Math.max(bodySize * 2.2, contentWidth * 0.16)

    const blocks = []
    let openParagraph = null
    let prevLine = null
    let prevLinePage = -1

    const closeParagraph = () => {
        openParagraph = null
    }

    for (const page of pages) {
        const pageIndex = page.pageIndex
        let pageAnchored = false
        const nonWsChars = page.lines.reduce((sum, l) => sum + l.text.replace(/\s+/g, '').length, 0)

        if (nonWsChars < PAGE_IMAGE_MIN_CHARS) {
            closeParagraph()
            if (page.fallbackImageUrl) {
                blocks.push({
                    type: 'image',
                    pageIndex,
                    src: page.fallbackImageUrl,
                    width: page.width,
                    height: page.height,
                })
            } else {
                blocks.push({ type: 'anchor', pageIndex })
            }
            prevLine = null
            prevLinePage = pageIndex
            continue
        }

        for (let i = 0; i < page.lines.length; i++) {
            const line = page.lines[i]
            const text = line.text

            if (isDividerLine(text)) {
                closeParagraph()
                blocks.push({ type: 'hr', pageIndex: !pageAnchored ? pageIndex : null })
                pageAnchored = true
                prevLine = line
                prevLinePage = pageIndex
                continue
            }

            const isHeading = line.fontSize >= bodySize * 1.22
                && text.length <= 80
                && !SENTENCE_END_RE.test(text)
            if (isHeading) {
                const level = line.fontSize >= bodySize * 1.48 ? 2 : 3
                const last = blocks[blocks.length - 1]
                const closeHeading = last
                    && last.type === 'heading'
                    && last.level === level
                    && prevLinePage === pageIndex
                    && prevLine
                    && (line.y - prevLine.y) <= line.fontSize * 1.7
                if (closeHeading) {
                    last.text = joinParagraphText(last.text, text)
                } else {
                    closeParagraph()
                    blocks.push({
                        type: 'heading',
                        level,
                        text,
                        pageIndex: !pageAnchored ? pageIndex : null,
                    })
                    pageAnchored = true
                }
                prevLine = line
                prevLinePage = pageIndex
                continue
            }

            const samePage = prevLinePage === pageIndex
            const yGap = samePage && prevLine ? line.y - prevLine.y : 0
            const indented = line.x - contentLeft >= bodySize * 1.15
            const startsMarker = BLOCK_START_RE.test(text)
            const prevEndedShort = prevLine
                ? prevLine.xEnd < shortLineThreshold
                : true
            const prevEndedSentence = prevLine
                ? SENTENCE_END_RE.test(prevLine.text)
                : true
            const crossPageContinue = !samePage
                && openParagraph
                && !indented
                && !startsMarker
                && !prevEndedShort
                && !prevEndedSentence

            const shouldBreak = !openParagraph
                || (samePage && yGap > bodyLeading * 1.38)
                || indented
                || startsMarker
                || (samePage && prevEndedShort)
                || (!samePage && !crossPageContinue)

            if (shouldBreak) {
                openParagraph = {
                    type: 'paragraph',
                    pageIndex: !pageAnchored ? pageIndex : null,
                    segments: [{ text, anchorPage: null }],
                }
                pageAnchored = true
                blocks.push(openParagraph)
            } else {
                const anchorPage = !pageAnchored ? pageIndex : null
                if (anchorPage !== null) pageAnchored = true
                const lastSeg = openParagraph.segments[openParagraph.segments.length - 1]
                if (anchorPage === null) {
                    lastSeg.text = joinParagraphText(lastSeg.text, text)
                } else {
                    // Join across PDF page boundary while keeping an inline anchor for exact page jumps.
                    const joined = joinParagraphText(lastSeg.text, text)
                    const prefixLen = lastSeg.text.length
                    if (ENGLISH_HYPHEN_RE.test(lastSeg.text) && ENGLISH_START_RE.test(text)) {
                        lastSeg.text = lastSeg.text.slice(0, -1)
                        openParagraph.segments.push({ text, anchorPage })
                    } else {
                        const separator = joined.slice(prefixLen, joined.length - text.length)
                        if (separator) lastSeg.text += separator
                        openParagraph.segments.push({ text, anchorPage })
                    }
                }
            }
            prevLine = line
            prevLinePage = pageIndex
        }
    }

    return blocks
}

export const renderChunkHtml = (rawPages, { lang = '' } = {}) => {
    const blocks = buildChunkBlocks(rawPages)
    const parts = []
    for (const block of blocks) {
        const pageAttr = block.pageIndex != null
            ? ` id="pdf-page-${block.pageIndex}" data-pdf-page="${block.pageIndex}"`
            : ''
        if (block.type === 'anchor') {
            parts.push(`<div${pageAttr} aria-hidden="true"></div>`)
        } else if (block.type === 'hr') {
            parts.push(`<hr${pageAttr}/>`)
        } else if (block.type === 'heading') {
            const tag = block.level === 2 ? 'h2' : 'h3'
            parts.push(`<${tag}${pageAttr}>${escapeHtml(block.text)}</${tag}>`)
        } else if (block.type === 'image') {
            parts.push(
                `<figure${pageAttr} class="pdf-reflow-figure"><img src="${escapeHtml(block.src)}" alt=""/></figure>`,
            )
        } else if (block.type === 'paragraph') {
            const inner = block.segments.map(seg => {
                const anchor = seg.anchorPage != null
                    ? `<span id="pdf-page-${seg.anchorPage}" data-pdf-page="${seg.anchorPage}"></span>`
                    : ''
                return anchor + escapeHtml(seg.text)
            }).join('')
            parts.push(`<p${pageAttr}>${inner}</p>`)
        }
    }
    const langAttr = lang ? ` lang="${escapeHtml(lang)}"` : ''
    return `<!DOCTYPE html>
<html${langAttr}>
<head>
<meta charset="utf-8">
<style>
body { margin: 0; padding: 0; }
h2, h3 { line-height: 1.35; margin: 1.15em 0 0.55em; font-weight: 700; }
h2 { font-size: 1.25em; }
h3 { font-size: 1.12em; }
hr { border: none; border-top: 1px solid currentColor; opacity: 0.2; width: 42%; margin: 1.2em auto; }
.pdf-reflow-figure { margin: 0.8em 0; text-align: center; }
.pdf-reflow-figure img { max-width: 100%; height: auto; display: inline-block; }
</style>
</head>
<body>${parts.join('\n')}</body>
</html>`
}
