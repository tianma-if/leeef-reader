const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

const debounce = (f, wait, immediate) => {
    let timeout
    return (...args) => {
        const later = () => {
            timeout = null
            if (!immediate) f(...args)
        }
        const callNow = immediate && !timeout
        if (timeout) clearTimeout(timeout)
        timeout = setTimeout(later, wait)
        if (callNow) f(...args)
    }
}

const lerp = (min, max, x) => x * (max - min) + min
const easeOutQuad = x => 1 - (1 - x) * (1 - x)
const startAnimation = (a, b, duration, ease, render) => {
    let rafId = 0
    let done = false
    let resolvePromise
    const finish = () => {
        if (done) return
        done = true
        if (rafId) cancelAnimationFrame(rafId)
        render(lerp(a, b, 1))
        resolvePromise()
    }
    const promise = new Promise(resolve => {
        resolvePromise = resolve
        let start
        const step = now => {
            if (done) return
            if (document.hidden) return finish()
            start ??= now
            const fraction = Math.min(1, (now - start) / duration)
            render(lerp(a, b, ease(fraction)))
            if (fraction < 1) rafId = requestAnimationFrame(step)
            else {
                done = true
                resolve()
            }
        }
        if (document.hidden) return finish()
        rafId = requestAnimationFrame(step)
    })
    return { promise, finish }
}

const findTouchById = (list, id) => {
    if (!list) return null
    for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === id) return list[i]
    }
    return null
}

const TOUCH_SLOP_PX = 6
const TOUCH_START_WINDOW_MS = 350
const TOUCH_VELOCITY_WINDOW_MS = 90
const TOUCH_COMMIT_RATIO = 0.18
const TOUCH_COMMIT_MAX_PX = 76
const TOUCH_MIN_COMMIT_PX = 24
const TOUCH_FLICK_PROJECT_MS = 200
const PRELOAD_MAX_SECTION_BYTES = 512 * 1024

export const resolveCrossChapterPeer = ({
    page,
    pages,
    dragDelta,
    size,
    rtl = false,
    nextIndex = null,
    prevIndex = null,
}) => {
    if (!size || pages <= 2 || !dragDelta) return null
    const signedDrag = dragDelta * (rtl ? -1 : 1)
    if (signedDrag > 0 && page >= pages - 2 && nextIndex != null) {
        const chapterShift = (rtl ? -1 : 1) * size
        return {
            dir: 1,
            index: nextIndex,
            chapterShift,
            peerDelta: dragDelta - chapterShift,
        }
    }
    if (signedDrag < 0 && page <= 1 && prevIndex != null) {
        const chapterShift = (rtl ? 1 : -1) * size
        return {
            dir: -1,
            index: prevIndex,
            chapterShift,
            peerDelta: dragDelta - chapterShift,
        }
    }
    return null
}

export const sampleTouchVelocity = (samples, now, windowMs = TOUCH_VELOCITY_WINDOW_MS) => {
    const windowed = samples.filter(sample => now - sample.t <= windowMs)
    if (windowed.length < 2) return { vx: 0, vy: 0 }
    const first = windowed[0]
    const last = windowed[windowed.length - 1]
    const dt = last.t - first.t
    if (dt <= 0) return { vx: 0, vy: 0 }
    return {
        vx: (first.x - last.x) / dt,
        vy: (first.y - last.y) / dt,
    }
}

export const resolveSnapAnimation = ({
    distance,
    size,
    velocity = 0,
    baseDuration = 240,
    minDuration = 110,
    fastMinDuration = 85,
    maxDuration = 240,
}) => {
    const travel = Math.max(0, Number.isFinite(distance) ? distance : 0)
    const span = Math.max(1, Number.isFinite(size) && size > 0 ? size : 1)
    const v = Number.isFinite(velocity) && velocity > 0 ? velocity : 0
    const scaledBase = Math.max(minDuration, Math.min(maxDuration, Math.round(baseDuration * travel / span)))
    if (travel <= 0) {
        return {
            duration: scaledBase,
            easing: 'cubic-bezier(0.25, 0.375, 0.32, 1)',
        }
    }
    const duration = v > 0
        ? Math.max(fastMinDuration, Math.min(scaledBase, Math.round((travel * 2.0) / v)))
        : scaledBase
    const rawSlope = v > 0 ? (v * duration) / travel : 0
    const slope = Math.max(1.5, Math.min(4.2, rawSlope))
    let x1 = 0.25
    let y1 = slope * x1
    if (y1 > 1) {
        y1 = 1
        x1 = 1 / slope
    }
    const round3 = n => Number(n.toFixed(3))
    return {
        duration,
        easing: `cubic-bezier(${round3(x1)}, ${round3(y1)}, 0.32, 1)`,
    }
}

export const readTranslateOffset = (transform, vertical = false) => {
    if (!transform || transform === 'none') return null
    const m3d = transform.match(/^matrix3d\((.+)\)$/)
    if (m3d) {
        const parts = m3d[1].split(',').map(Number)
        const value = vertical ? parts[13] : parts[12]
        return Number.isFinite(value) ? value : null
    }
    const m2d = transform.match(/^matrix\((.+)\)$/)
    if (m2d) {
        const parts = m2d[1].split(',').map(Number)
        const value = vertical ? parts[5] : parts[4]
        return Number.isFinite(value) ? value : null
    }
    return null
}

export const resolveSnapPage = ({
    start,
    offset,
    boundsBefore,
    boundsAfter,
    pages,
    size,
    velocity = 0,
    rtl = false,
    fingerTravel = 0,
}) => {
    if (!pages || !size) return 0
    const baseOffset = Math.abs(offset)
    const basePage = Math.round(baseOffset / size)
    const delta = start - baseOffset
    const signedVelocity = (Number.isFinite(velocity) ? velocity : 0) * (rtl ? -1 : 1)
    const dir = delta === 0 ? Math.sign(signedVelocity) : Math.sign(delta)
    if (!dir) return Math.max(0, Math.min(pages - 1, basePage))
    const canTurn = dir > 0 ? boundsAfter > 0 : boundsBefore > 0
    if (!canTurn) return Math.max(0, Math.min(pages - 1, basePage))
    const visualTravel = Math.abs(delta)
    const clampedFinger = Number.isFinite(fingerTravel)
        ? Math.min(visualTravel + TOUCH_SLOP_PX, Math.abs(fingerTravel))
        : 0
    const travel = Math.max(visualTravel, clampedFinger)
    const vel = signedVelocity * dir
    const minDistance = Math.min(TOUCH_MIN_COMMIT_PX, size * 0.08)
    const threshold = Math.min(size * TOUCH_COMMIT_RATIO, TOUCH_COMMIT_MAX_PX)
    const projected = travel + vel * TOUCH_FLICK_PROJECT_MS
    const shouldTurn = travel >= minDistance && projected > threshold
    const target = shouldTurn ? basePage + dir : basePage
    return Math.max(0, Math.min(pages - 1, target))
}

export const restoreLockedPaginatedScroll = ({
    container,
    viewElement,
    doc,
    scrollProp,
    lockedOffset,
}) => {
    let restored = false
    if (container) {
        const crossProp = scrollProp === 'scrollLeft' ? 'scrollTop' : 'scrollLeft'
        if (container[crossProp] !== 0) {
            container[crossProp] = 0
            restored = true
        }
        if (lockedOffset != null && container[scrollProp] !== lockedOffset) {
            container[scrollProp] = lockedOffset
            restored = true
        }
    }
    if (viewElement) {
        if (viewElement.scrollLeft !== 0) {
            viewElement.scrollLeft = 0
            restored = true
        }
        if (viewElement.scrollTop !== 0) {
            viewElement.scrollTop = 0
            restored = true
        }
    }
    for (const root of [doc?.documentElement, doc?.body]) {
        if (!root) continue
        if (root.scrollLeft !== 0) {
            root.scrollLeft = 0
            restored = true
        }
        if (root.scrollTop !== 0) {
            root.scrollTop = 0
            restored = true
        }
    }
    return restored
}

// collapsed range doesn't return client rects sometimes (or always?)
// try make get a non-collapsed range or element
const uncollapse = range => {
    if (!range?.collapsed) return range
    const { endOffset, endContainer } = range
    if (endContainer.nodeType === 1) {
        const node = endContainer.childNodes[endOffset]
        if (node?.nodeType === 1) return node
        return endContainer
    }
    if (endOffset + 1 < endContainer.length) range.setEnd(endContainer, endOffset + 1)
    else if (endOffset > 1) range.setStart(endContainer, endOffset - 1)
    else return endContainer.parentNode
    return range
}

const makeRange = (doc, node, start, end = start) => {
    const range = doc.createRange()
    range.setStart(node, start)
    range.setEnd(node, end)
    return range
}

// use binary search to find an offset value in a text node
const bisectNode = (doc, node, cb, start = 0, end = node.nodeValue.length) => {
    if (end - start === 1) {
        const result = cb(makeRange(doc, node, start), makeRange(doc, node, end))
        return result < 0 ? start : end
    }
    const mid = Math.floor(start + (end - start) / 2)
    const result = cb(makeRange(doc, node, start, mid), makeRange(doc, node, mid, end))
    return result < 0 ? bisectNode(doc, node, cb, start, mid)
        : result > 0 ? bisectNode(doc, node, cb, mid, end) : mid
}

const { SHOW_ELEMENT, SHOW_TEXT, SHOW_CDATA_SECTION,
    FILTER_ACCEPT, FILTER_REJECT, FILTER_SKIP } = NodeFilter

const filter = SHOW_ELEMENT | SHOW_TEXT | SHOW_CDATA_SECTION

// needed cause there seems to be a bug in `getBoundingClientRect()` in Firefox
// where it fails to include rects that have zero width and non-zero height
// (CSSOM spec says "rectangles [...] of which the height or width is not zero")
// which makes the visible range include an extra space at column boundaries
const getBoundingClientRect = target => {
    let top = Infinity, right = -Infinity, left = Infinity, bottom = -Infinity
    for (const rect of target.getClientRects()) {
        left = Math.min(left, rect.left)
        top = Math.min(top, rect.top)
        right = Math.max(right, rect.right)
        bottom = Math.max(bottom, rect.bottom)
    }
    return new DOMRect(left, top, right - left, bottom - top)
}

const collectVisibleRangeSlice = (doc, children, start, end, mapRect, acceptNode) => {
    const len = children.length
    if (len <= 16) return null
    const rectOf = index => mapRect(children[index].getBoundingClientRect())
    const first = rectOf(0)
    const mid = rectOf(len >> 1)
    const last = rectOf(len - 1)
    if (first.left > mid.right || mid.left > last.right || first.left > last.right) return null

    // First child with right >= start
    let lo = 0, hi = len
    while (lo < hi) {
        const m = (lo + hi) >> 1
        if (rectOf(m).right < start) lo = m + 1
        else hi = m
    }
    if (lo >= len) return null
    const firstIdx = lo

    // Last child with left <= end
    lo = firstIdx
    hi = len
    while (lo < hi) {
        const m = (lo + hi) >> 1
        if (rectOf(m).left <= end) lo = m + 1
        else hi = m
    }
    const lastIdx = lo - 1
    if (lastIdx < firstIdx) return null

    const sliceStart = Math.max(0, firstIdx - 1)
    const sliceEnd = Math.min(len - 1, lastIdx + 1)
    if (sliceStart > 0 && rectOf(sliceStart - 1).right >= start) return null
    if (sliceEnd < len - 1 && rectOf(sliceEnd + 1).left <= end) return null

    const nodes = []
    for (let i = sliceStart; i <= sliceEnd; i++) {
        const child = children[i]
        const status = acceptNode(child)
        if (status === FILTER_ACCEPT) {
            nodes.push(child)
        } else if (status === FILTER_SKIP) {
            const walker = doc.createTreeWalker(child, filter, { acceptNode })
            for (let node = walker.nextNode(); node; node = walker.nextNode())
                nodes.push(node)
        }
    }
    return nodes.length ? nodes : null
}

export const getVisibleRange = (doc, start, end, mapRect) => {
    // first get all visible nodes
    const acceptNode = node => {
        const name = node.localName?.toLowerCase()
        // ignore all scripts, styles, and their children
        if (name === 'script' || name === 'style') return FILTER_REJECT
        if (node.nodeType === 1) {
            const { left, right } = mapRect(node.getBoundingClientRect())
            // no need to check child nodes if it's completely out of view
            if (right < start || left > end) return FILTER_REJECT
            // elements must be completely in view to be considered visible
            // because you can't specify offsets for elements
            if (left >= start && right <= end) return FILTER_ACCEPT
            // TODO: it should probably allow elements that do not contain text
            // because they can exceed the whole viewport in both directions
            // especially in scrolled mode
        } else {
            // ignore empty text nodes
            if (!node.nodeValue?.trim()) return FILTER_SKIP
            // create range to get rect
            const range = doc.createRange()
            range.selectNodeContents(node)
            const { left, right } = mapRect(range.getBoundingClientRect())
            // it's visible if any part of it is in view
            if (right >= start && left <= end) return FILTER_ACCEPT
        }
        return FILTER_SKIP
    }

    let container = doc.body
    while (container?.children?.length === 1 && container.firstElementChild?.children?.length > 0) {
        container = container.firstElementChild
    }
    let nodes = container?.children
        ? collectVisibleRangeSlice(doc, container.children, start, end, mapRect, acceptNode)
        : null
    if (!nodes) {
        const walker = doc.createTreeWalker(doc.body, filter, { acceptNode })
        nodes = []
        for (let node = walker.nextNode(); node; node = walker.nextNode())
            nodes.push(node)
    }

    // we're only interested in the first and last visible nodes
    const from = nodes[0] ?? doc.body
    const to = nodes[nodes.length - 1] ?? from

    // find the offset at which visibility changes
    const startOffset = from.nodeType === 1 ? 0
        : bisectNode(doc, from, (a, b) => {
            const p = mapRect(getBoundingClientRect(a))
            const q = mapRect(getBoundingClientRect(b))
            if (p.right < start && q.left > start) return 0
            return q.left > start ? -1 : 1
        })
    const endOffset = to.nodeType === 1 ? 0
        : bisectNode(doc, to, (a, b) => {
            const p = mapRect(getBoundingClientRect(a))
            const q = mapRect(getBoundingClientRect(b))
            if (p.right < end && q.left > end) return 0
            return q.left > end ? -1 : 1
        })

    const range = doc.createRange()
    range.setStart(from, startOffset)
    range.setEnd(to, endOffset)
    return range
}

const selectionIsBackward = sel => {
    const range = document.createRange()
    range.setStart(sel.anchorNode, sel.anchorOffset)
    range.setEnd(sel.focusNode, sel.focusOffset)
    return range.collapsed
}

const setSelectionTo = (target, collapse) => {
    let range
    if (target.startContainer) range = target.cloneRange()
    else if (target.nodeType) {
        range = document.createRange()
        range.selectNode(target)
    }
    if (range) {
        const sel = range.startContainer.ownerDocument.defaultView.getSelection()
        if (sel) {
            sel.removeAllRanges()
            if (collapse === -1) range.collapse(true)
            else if (collapse === 1) range.collapse()
            sel.addRange(range)
        }
    }
}

const getDirection = doc => {
    const { defaultView } = doc
    const { writingMode, direction } = defaultView.getComputedStyle(doc.body)
    const vertical = writingMode === 'vertical-rl'
        || writingMode === 'vertical-lr'
    const rtl = doc.body.dir === 'rtl'
        || direction === 'rtl'
        || doc.documentElement.dir === 'rtl'
    return { vertical, rtl }
}

const getBackground = doc => {
    const bodyStyle = doc.defaultView.getComputedStyle(doc.body)
    return bodyStyle.backgroundColor === 'rgba(0, 0, 0, 0)'
        && bodyStyle.backgroundImage === 'none'
        ? doc.defaultView.getComputedStyle(doc.documentElement).background
        : bodyStyle.background
}

const makeMarginals = (length, part) => Array.from({ length }, () => {
    const div = document.createElement('div')
    const child = document.createElement('div')
    div.append(child)
    child.setAttribute('part', part)
    return div
})

const setStylesImportant = (el, styles) => {
    const { style } = el
    for (const [k, v] of Object.entries(styles)) style.setProperty(k, v, 'important')
}

class View {
    #observer = new ResizeObserver(() => this.expand())
    #element = document.createElement('div')
    #iframe = document.createElement('iframe')
    #contentRange = document.createRange()
    #overlayer
    #vertical = false
    #rtl = false
    #column = true
    #size
    #layout = {}
    #lastExpandSig = ''
    #overlayerStyle = null
    constructor({ container, onExpand }) {
        this.container = container
        this.onExpand = onExpand
        this.#iframe.setAttribute('part', 'filter')
        this.#element.append(this.#iframe)
        Object.assign(this.#element.style, {
            boxSizing: 'content-box',
            position: 'relative',
            overflow: 'hidden',
            flex: '0 0 auto',
            width: '100%', height: '100%',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
        })
        this.#element.style.overflow = 'clip'
        Object.assign(this.#iframe.style, {
            overflow: 'hidden',
            border: '0',
            display: 'none',
            width: '100%', height: '100%',
        })
        this.#iframe.style.overflow = 'clip'
        // `allow-scripts` is needed for events because of WebKit bug
        // https://bugs.webkit.org/show_bug.cgi?id=218086
        this.#iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts')
        this.#iframe.setAttribute('scrolling', 'no')
    }
    get element() {
        return this.#element
    }
    get document() {
        return this.#iframe.contentDocument
    }
    async load(src, afterLoad, beforeRender) {
        if (typeof src !== 'string') throw new Error(`${src} is not string`)
        return new Promise(resolve => {
            this.#iframe.addEventListener('load', () => {
                const doc = this.document
                afterLoad?.(doc)

                // it needs to be visible for Firefox to get computed style
                this.#iframe.style.display = 'block'
                const { vertical, rtl } = getDirection(doc)
                const background = getBackground(doc)
                this.#iframe.style.display = 'none'

                this.#vertical = vertical
                this.#rtl = rtl

                this.#contentRange.selectNodeContents(doc.body)
                const layout = beforeRender?.({ vertical, rtl, background })
                this.#iframe.style.display = 'block'
                this.render(layout)
                this.#observer.observe(doc.body)

                // the resize observer above doesn't work in Firefox
                // (see https://bugzilla.mozilla.org/show_bug.cgi?id=1832939)
                // until the bug is fixed we can at least account for font load
                doc.fonts.ready.then(() => this.expand())

                resolve()
            }, { once: true })
            this.#iframe.src = src
        })
    }
    render(layout) {
        if (!layout) return
        this.#column = layout.flow !== 'scrolled'
        this.#layout = layout
        this.#lastExpandSig = ''
        if (this.#column) this.columnize(layout)
        else this.scrolled(layout)
    }
    scrolled({ gap, columnWidth }) {
        const vertical = this.#vertical
        const doc = this.document
        setStylesImportant(doc.documentElement, {
            'box-sizing': 'border-box',
            'padding': vertical ? `${gap}px 0` : `0 ${gap}px`,
            'column-width': 'auto',
            'height': 'auto',
            'width': 'auto',
        })
        setStylesImportant(doc.body, {
            [vertical ? 'max-height' : 'max-width']: `${columnWidth}px`,
            'margin': 'auto',
        })
        this.setImageSize()
        this.expand()
    }
    columnize({ width, height, gap, columnWidth }) {
        const vertical = this.#vertical
        this.#size = vertical ? height : width

        const doc = this.document
        setStylesImportant(doc.documentElement, {
            'box-sizing': 'border-box',
            'column-width': `${Math.trunc(columnWidth)}px`,
            'column-gap': `${gap}px`,
            'column-fill': 'auto',
            ...(vertical
                ? { 'width': `${width}px` }
                : { 'height': `${height}px` }),
            'padding': vertical ? `${gap / 2}px 0` : `0 ${gap / 2}px`,
            'overflow': 'hidden',
            // force wrap long words
            'overflow-wrap': 'break-word',
            // reset some potentially problematic props
            'position': 'static', 'border': '0', 'margin': '0',
            'max-height': 'none', 'max-width': 'none',
            'min-height': 'none', 'min-width': 'none',
            // fix glyph clipping in WebKit
            '-webkit-line-box-contain': 'block glyphs replaced',
        })
        setStylesImportant(doc.body, {
            'max-height': 'none',
            'max-width': 'none',
            'margin': '0',
        })
        this.setImageSize()
        this.expand()
    }
    setImageSize() {
        const { width, height, margin } = this.#layout
        const vertical = this.#vertical
        const doc = this.document
        for (const el of doc.body.querySelectorAll('img, svg, video')) {
            // preserve max size if they are already set
            const { maxHeight, maxWidth } = doc.defaultView.getComputedStyle(el)
            setStylesImportant(el, {
                'max-height': vertical
                    ? (maxHeight !== 'none' && maxHeight !== '0px' ? maxHeight : '100%')
                    : `${height - margin * 2}px`,
                'max-width': vertical
                    ? `${width - margin * 2}px`
                    : (maxWidth !== 'none' && maxWidth !== '0px' ? maxWidth : '100%'),
                'object-fit': 'contain',
                'page-break-inside': 'avoid',
                'break-inside': 'avoid',
                'box-sizing': 'border-box',
            })
        }
    }
    expand() {
        const { documentElement } = this.document
        if (this.#column) {
            const side = this.#vertical ? 'height' : 'width'
            const otherSide = this.#vertical ? 'width' : 'height'
            const contentRect = this.#contentRange.getBoundingClientRect()
            const rootRect = documentElement.getBoundingClientRect()
            // offset caused by column break at the start of the page
            // which seem to be supported only by WebKit and only for horizontal writing
            const contentStart = this.#vertical ? 0
                : this.#rtl ? rootRect.right - contentRect.right : contentRect.left - rootRect.left
            const contentSize = contentStart + contentRect[side]
            if (!this.#size) return
            const pageCount = Math.ceil(contentSize / this.#size)
            const expandedSize = pageCount * this.#size
            const viewSize = expandedSize + this.#size * 2
            const sig = `c:${this.#size}:${expandedSize}:${viewSize}:${this.#vertical ? 1 : 0}`
            if (sig === this.#lastExpandSig) return
            this.#lastExpandSig = sig
            this.#element.style.padding = '0'
            this.#iframe.style[side] = `${expandedSize}px`
            this.#element.style[side] = `${viewSize}px`
            this.#iframe.style[otherSide] = '100%'
            this.#element.style[otherSide] = '100%'
            documentElement.style[side] = `${this.#size}px`
            this.#overlayerStyle = {
                margin: '0',
                left: this.#vertical ? '0' : `${this.#size}px`,
                top: this.#vertical ? `${this.#size}px` : '0',
                side,
                expandedSize: `${expandedSize}px`,
            }
            if (this.#overlayer) {
                this.#applyOverlayerStyle()
                this.#overlayer.redraw()
            }
            this.onExpand(viewSize)
        } else {
            const side = this.#vertical ? 'width' : 'height'
            const otherSide = this.#vertical ? 'height' : 'width'
            const contentSize = documentElement.getBoundingClientRect()[side]
            const expandedSize = contentSize
            const { margin } = this.#layout
            const sig = `s:${expandedSize}:${margin}:${this.#vertical ? 1 : 0}`
            if (sig === this.#lastExpandSig) return
            this.#lastExpandSig = sig
            const padding = this.#vertical ? `0 ${margin}px` : `${margin}px 0`
            this.#element.style.padding = padding
            this.#iframe.style[side] = `${expandedSize}px`
            this.#element.style[side] = `${expandedSize}px`
            this.#iframe.style[otherSide] = '100%'
            this.#element.style[otherSide] = '100%'
            this.#overlayerStyle = {
                margin: padding,
                left: '0',
                top: '0',
                side,
                expandedSize: `${expandedSize}px`,
            }
            if (this.#overlayer) {
                this.#applyOverlayerStyle()
                this.#overlayer.redraw()
            }
            this.onExpand(expandedSize)
        }
    }
    #applyOverlayerStyle() {
        if (!this.#overlayer || !this.#overlayerStyle) return
        const { margin, left, top, side, expandedSize } = this.#overlayerStyle
        this.#overlayer.element.style.margin = margin
        this.#overlayer.element.style.left = left
        this.#overlayer.element.style.top = top
        this.#overlayer.element.style[side] = expandedSize
    }
    set overlayer(overlayer) {
        this.#overlayer = overlayer
        this.#applyOverlayerStyle()
        this.#element.append(overlayer.element)
    }
    get overlayer() {
        return this.#overlayer
    }
    destroy() {
        if (this.document) this.#observer.unobserve(this.document.body)
    }
}

// NOTE: everything here assumes the so-called "negative scroll type" for RTL
export class Paginator extends HTMLElement {
    static observedAttributes = [
        'flow', 'gap', 'margin',
        'max-inline-size', 'max-block-size', 'max-column-count',
    ]
    #root = this.attachShadow({ mode: 'closed' })
    #lastContainerWidth = 0
    #lastContainerHeight = 0
    #observer = new ResizeObserver(() => {
        const rect = this.#stage?.getBoundingClientRect()
        if (rect && rect.width > 0 && rect.height > 0
            && Math.abs(rect.width - this.#lastContainerWidth) < 0.5
            && Math.abs(rect.height - this.#lastContainerHeight) < 0.5) {
            return
        }
        if (rect) {
            this.#lastContainerWidth = rect.width
            this.#lastContainerHeight = rect.height
        }
        this.#cachedSize = 0
        this.#cachedViewSize = 0
        this.#disposePreloadedViews()
        this.render()
    })
    #top
    #background
    #stage
    #container
    #header
    #footer
    #view
    #vertical = false
    #rtl = false
    #margin = 0
    #index = -1
    #anchor = 0 // anchor view to a fraction (0-1), Range, or Element
    #justAnchored = false
    #locked = false // while true, prevent any further navigation
    #styles
    #styleKey = ''
    #styleVersion = 0
    #styleMap = new WeakMap()
    #mediaQuery = matchMedia('(prefers-color-scheme: dark)')
    #mediaQueryListener
    #scrollBounds
    #touchState
    #touchScrolled
    #finishAnimation
    #animating = false
    #pendingExpandReanchor = false
    #lastVisibleRange
    #cachedSize = 0
    #cachedViewSize = 0
    #dragDelta = 0
    #dragRaf = 0
    #dragTransformDirty = false
    #willChangeTimer = 0
    #lockedScrollOffset = null
    #pendingRelocate = null
    #preloaded = new Map()
    #preloadedViews = new Map()
    #buildingViews = new Map()
    #preloadIdleTimer = null
    #activePeer = null
    #onScrolledSettle = null
    constructor() {
        super()
        this.#root.innerHTML = `<style>
        :host {
            display: block;
            container-type: size;
        }
        :host, #top {
            box-sizing: border-box;
            position: relative;
            overflow: hidden;
            width: 100%;
            height: 100%;
        }
        #top {
            --_gap: 7%;
            --_margin: 48px;
            --_max-inline-size: 720px;
            --_max-block-size: 1440px;
            --_max-column-count: 2;
            --_max-column-count-portrait: 1;
            --_max-column-count-spread: var(--_max-column-count);
            --_half-gap: calc(var(--_gap) / 2);
            --_max-width: calc(var(--_max-inline-size) * var(--_max-column-count-spread));
            --_max-height: var(--_max-block-size);
            display: grid;
            grid-template-columns:
                minmax(var(--_half-gap), 1fr)
                var(--_half-gap)
                minmax(0, calc(var(--_max-width) - var(--_gap)))
                var(--_half-gap)
                minmax(var(--_half-gap), 1fr);
            grid-template-rows:
                minmax(var(--_margin), 1fr)
                minmax(0, var(--_max-height))
                minmax(var(--_margin), 1fr);
            &.vertical {
                --_max-column-count-spread: var(--_max-column-count-portrait);
                --_max-width: var(--_max-block-size);
                --_max-height: calc(var(--_max-inline-size) * var(--_max-column-count-spread));
            }
            @container (orientation: portrait) {
                & {
                    --_max-column-count-spread: var(--_max-column-count-portrait);
                }
                &.vertical {
                    --_max-column-count-spread: var(--_max-column-count);
                }
            }
        }
        #background {
            grid-column: 1 / -1;
            grid-row: 1 / -1;
        }
        #stage {
            grid-column: 2 / 5;
            grid-row: 2;
            position: relative;
            overflow: hidden;
        }
        :host([flow="scrolled"]) #stage {
            grid-column: 1 / -1;
            grid-row: 1 / -1;
        }
        .view-slot {
            position: absolute;
            inset: 0;
            overflow: hidden;
        }
        :host([flow="scrolled"]) .view-slot {
            overflow: auto;
        }
        #header {
            grid-column: 3 / 4;
            grid-row: 1;
        }
        #footer {
            grid-column: 3 / 4;
            grid-row: 3;
            align-self: end;
        }
        #header, #footer {
            display: grid;
            height: var(--_margin);
        }
        :is(#header, #footer) > * {
            display: flex;
            align-items: center;
            min-width: 0;
        }
        :is(#header, #footer) > * > * {
            width: 100%;
            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
            text-align: center;
            font-size: .75em;
            opacity: .6;
        }
        </style>
        <div id="top">
            <div id="background" part="filter"></div>
            <div id="header"></div>
            <div id="stage"></div>
            <div id="footer"></div>
        </div>
        `

        this.#top = this.#root.getElementById('top')
        this.#background = this.#root.getElementById('background')
        this.#stage = this.#root.getElementById('stage')
        this.#header = this.#root.getElementById('header')
        this.#footer = this.#root.getElementById('footer')

        this.#observer.observe(this.#stage)
        this.#onScrolledSettle = debounce(() => {
            if (this.scrolled) {
                if (this.#justAnchored) this.#justAnchored = false
                else this.#afterScroll('scroll')
            }
        }, 250)
        this.#container = this.#createSlot(true)

        const moveOpts = { passive: false }
        const startOpts = { passive: true }
        this.addEventListener('touchstart', this.#onTouchStart.bind(this), startOpts)
        this.addEventListener('touchmove', this.#onTouchMove.bind(this), moveOpts)
        this.addEventListener('touchend', this.#onTouchEnd.bind(this))
        this.addEventListener('touchcancel', this.#onTouchEnd.bind(this))
        this.addEventListener('load', ({ detail: { doc } }) => {
            doc.addEventListener('touchstart', e => {
                if (doc === this.#view?.document) this.#onTouchStart(e)
            }, startOpts)
            doc.addEventListener('touchmove', e => {
                if (doc === this.#view?.document) this.#onTouchMove(e)
            }, moveOpts)
            doc.addEventListener('touchend', e => {
                if (doc === this.#view?.document) this.#onTouchEnd(e)
            })
            doc.addEventListener('touchcancel', e => {
                if (doc === this.#view?.document) this.#onTouchEnd(e)
            })
        })

        this.addEventListener('relocate', ({ detail }) => {
            if (detail.reason === 'selection') setSelectionTo(this.#anchor, 0)
            else if (detail.reason === 'navigation') {
                if (this.#anchor === 1) setSelectionTo(detail.range, 1)
                else if (typeof this.#anchor === 'number')
                    setSelectionTo(detail.range, -1)
                else setSelectionTo(this.#anchor, -1)
            }
        })
        const checkPointerSelection = debounce((range, sel, shouldTurn) => {
            if (!shouldTurn?.() || !sel.rangeCount) return
            const selRange = sel.getRangeAt(0)
            const backward = selectionIsBackward(sel)
            if (backward && selRange.compareBoundaryPoints(Range.START_TO_START, range) < 0)
                this.prev()
            else if (!backward && selRange.compareBoundaryPoints(Range.END_TO_END, range) > 0)
                this.next()
        }, 700)
        this.addEventListener('load', ({ detail: { doc } }) => {
            let isPointerSelecting = false
            const stopPointerSelecting = () => { isPointerSelecting = false }
            doc.addEventListener('pointerdown', e => {
                isPointerSelecting = e.pointerType === 'mouse' && (e.buttons === 1 || e.button === 0)
            })
            doc.addEventListener('pointerup', stopPointerSelecting)
            doc.addEventListener('pointercancel', stopPointerSelecting)
            doc.addEventListener('mouseup', stopPointerSelecting)
            doc.defaultView?.addEventListener('mouseup', stopPointerSelecting)
            doc.defaultView?.addEventListener('blur', stopPointerSelecting)
            doc.addEventListener('scroll', () => {
                if (doc !== this.#view?.document) return
                if (!this.scrolled) this.#restoreLockedScroll()
            }, { passive: true, capture: true })
            let isKeyboardSelecting = false
            doc.addEventListener('keydown', () => isKeyboardSelecting = true)
            doc.addEventListener('keyup', () => isKeyboardSelecting = false)
            doc.addEventListener('selectionchange', () => {
                if (doc !== this.#view?.document || this.scrolled) return
                this.#restoreLockedScroll()
                if (this.#hasNativeSelection()) {
                    if (this.#touchState) {
                        this.#touchState.lockedOut = true
                        this.#touchState.dragging = false
                    }
                    this.#touchScrolled = false
                    if (this.#dragDelta) this.#snapToBase()
                }
                const range = this.#lastVisibleRange
                if (!range) return
                const sel = doc.getSelection()
                if (!sel?.rangeCount) return
                if (isPointerSelecting && sel.type === 'Range')
                    checkPointerSelection(range, sel, () => isPointerSelecting && !this.scrolled)
                else if (isKeyboardSelecting) {
                    const selRange = sel.getRangeAt(0).cloneRange()
                    const backward = selectionIsBackward(sel)
                    if (!backward) selRange.collapse()
                    this.#scrollToAnchor(selRange)
                }
            })
            doc.addEventListener('focusin', e => {
                if (doc !== this.#view?.document || this.scrolled || this.#hasNativeSelection()) return
                const target = e.target
                if (!target || target === doc || target === doc.documentElement || target === doc.body)
                    return
                // NOTE: `requestAnimationFrame` is needed in WebKit
                requestAnimationFrame(() => {
                    if (doc === this.#view?.document && !this.scrolled && !this.#hasNativeSelection())
                        this.#scrollToAnchor(target)
                })
            })
        })

        this.#mediaQueryListener = () => {
            if (!this.#view) return
            this.#background.style.background = getBackground(this.#view.document)
        }
        this.#mediaQuery.addEventListener('change', this.#mediaQueryListener)
    }
    attributeChangedCallback(name, _, value) {
        switch (name) {
            case 'flow':
                this.#cachedSize = 0
                this.#cachedViewSize = 0
                this.#lockedScrollOffset = null
                this.#clearDragTransform()
                this.#disposePreloadedViews()
                this.render()
                break
            case 'gap':
            case 'margin':
            case 'max-block-size':
            case 'max-column-count':
                this.#top.style.setProperty('--_' + name, value)
                this.#disposePreloadedViews()
                break
            case 'max-inline-size':
                // needs explicit `render()` as it doesn't necessarily resize
                this.#top.style.setProperty('--_' + name, value)
                this.#disposePreloadedViews()
                this.render()
                break
        }
    }
    get index() {
        return this.#index
    }
    #createSlot(active = false) {
        const slot = document.createElement('div')
        slot.className = 'view-slot'
        Object.assign(slot.style, active
            ? { visibility: 'visible', pointerEvents: 'auto', zIndex: '2', transform: '', willChange: '' }
            : { visibility: 'hidden', pointerEvents: 'none', zIndex: '1', transform: '', willChange: '' })
        slot.addEventListener('scroll', () => {
            if (slot !== this.#container) return
            if (!this.scrolled) {
                this.#restoreLockedScroll()
                return
            }
            this.dispatchEvent(new Event('scroll'))
            this.#onScrolledSettle?.()
        }, { passive: true })
        this.#stage.append(slot)
        return slot
    }
    #styleSlotActive(slot) {
        if (!slot) return
        Object.assign(slot.style, {
            visibility: 'visible',
            pointerEvents: 'auto',
            zIndex: '2',
            transform: '',
            willChange: '',
        })
    }
    #styleSlotHidden(slot) {
        if (!slot) return
        Object.assign(slot.style, {
            visibility: 'hidden',
            pointerEvents: 'none',
            zIndex: '1',
            transform: '',
            willChange: '',
        })
    }
    #layoutSignature() {
        const rect = this.#stage?.getBoundingClientRect()
        const w = Math.round(rect?.width ?? this.#lastContainerWidth ?? 0)
        const h = Math.round(rect?.height ?? this.#lastContainerHeight ?? 0)
        return [
            w, h,
            this.getAttribute('flow') ?? '',
            this.getAttribute('gap') ?? '',
            this.getAttribute('margin') ?? '',
            this.getAttribute('max-inline-size') ?? '',
            this.getAttribute('max-column-count') ?? '',
            this.getAttribute('max-block-size') ?? '',
            this.#styleVersion,
        ].join(':')
    }
    #cancelPreloadIdle() {
        if (this.#preloadIdleTimer !== null) {
            if (typeof cancelIdleCallback === 'function' && this.#preloadIdleTimer.idle) {
                cancelIdleCallback(this.#preloadIdleTimer.id)
            } else {
                clearTimeout(this.#preloadIdleTimer.id)
            }
            this.#preloadIdleTimer = null
        }
    }
    #hideActivePeer() {
        const peer = this.#activePeer
        this.#activePeer = null
        if (!peer) return
        if (peer.entry?.slot && peer.entry.slot !== this.#container) {
            this.#styleSlotHidden(peer.entry.slot)
        }
    }
    #disposeSlotEntry(entry, unloadSection = true) {
        if (!entry) return
        if (this.#activePeer?.entry === entry) this.#activePeer = null
        entry.view?.destroy()
        entry.slot?.remove()
        if (unloadSection && entry.index !== this.#index && !this.#preloaded.has(entry.index)) {
            this.sections?.[entry.index]?.unload?.()
        }
    }
    #disposePreloadedViews() {
        this.#cancelPreloadIdle()
        this.#hideActivePeer()
        this.#buildingViews.clear()
        for (const [idx, entry] of this.#preloadedViews.entries()) {
            this.#preloadedViews.delete(idx)
            if (entry.slot !== this.#container) this.#disposeSlotEntry(entry, true)
        }
    }
    #prepareDocStyles(doc) {
        if (!doc?.head) return
        const $styleBefore = doc.createElement('style')
        doc.head.prepend($styleBefore)
        const $style = doc.createElement('style')
        doc.head.append($style)
        this.#styleMap.set(doc, [$styleBefore, $style])
        this.#applyStylesToDoc(doc, this.#styles)
    }
    #applyStylesToDoc(doc, styles) {
        const $$styles = this.#styleMap.get(doc)
        if (!$$styles || styles == null) return
        const [$beforeStyle, $style] = $$styles
        if (Array.isArray(styles)) {
            const [beforeStyle, style] = styles
            $beforeStyle.textContent = beforeStyle
            $style.textContent = style
        } else $style.textContent = styles
    }
    open(book) {
        this.bookDir = book.dir
        this.sections = book.sections
        book.transformTarget?.addEventListener('data', ({ detail }) => {
            if (detail.type !== 'text/css') return
            const w = innerWidth
            const h = innerHeight
            detail.data = Promise.resolve(detail.data).then(data => data
                // unprefix as most of the props are (only) supported unprefixed
                .replace(/(?<=[{\s;])-epub-/gi, '')
                // replace vw and vh as they cause problems with layout
                .replace(/(\d*\.?\d+)vw/gi, (_, d) => parseFloat(d) * w / 100 + 'px')
                .replace(/(\d*\.?\d+)vh/gi, (_, d) => parseFloat(d) * h / 100 + 'px')
                // `page-break-*` unsupported in columns; replace with `column-break-*`
                .replace(/page-break-(after|before|inside)\s*:/gi, (_, x) =>
                    `-webkit-column-break-${x}:`)
                .replace(/break-(after|before|inside)\s*:\s*(avoid-)?page/gi, (_, x, y) =>
                    `break-${x}: ${y ?? ''}column`))
        })
    }
    #createView() {
        this.#finishAnimation?.(false)
        this.#animating = false
        this.#pendingExpandReanchor = false
        this.#clearDragTransform()
        this.#cachedViewSize = 0
        this.#lockedScrollOffset = 0
        if (this.#container) {
            this.#container.scrollLeft = 0
            this.#container.scrollTop = 0
        }
        if (this.#view) {
            this.#view.destroy()
            this.#container.removeChild(this.#view.element)
        }
        const view = new View({
            container: this,
            onExpand: viewSize => {
                if (this.#view !== view) {
                    for (const entry of this.#preloadedViews.values()) {
                        if (entry.view === view) {
                            if (viewSize > 0) entry.viewSize = viewSize
                            if (this.#activePeer?.entry === entry) {
                                this.#framePreloadedSlot(entry, this.#activePeer.dir)
                            }
                            break
                        }
                    }
                    return
                }
                if (viewSize > 0) this.#cachedViewSize = viewSize
                if (this.#animating) {
                    this.#pendingExpandReanchor = true
                    return
                }
                this.#scrollToAnchor(this.#anchor)
            },
        })
        this.#view = view
        this.#container.append(view.element)
        return view
    }
    #computeLayout({ vertical, rtl }) {
        const { width, height } = this.#stage.getBoundingClientRect()
        const size = vertical ? height : width

        const style = getComputedStyle(this.#top)
        const maxInlineSize = parseFloat(style.getPropertyValue('--_max-inline-size'))
        const maxColumnCount = parseInt(style.getPropertyValue('--_max-column-count-spread'))
        const margin = parseFloat(style.getPropertyValue('--_margin'))

        const g = parseFloat(style.getPropertyValue('--_gap')) / 100
        const gap = -g / (g - 1) * size

        const flow = this.getAttribute('flow')
        if (flow === 'scrolled') {
            return { flow, width, height, size, margin, gap, columnWidth: maxInlineSize, divisor: 1, marginalDivisor: 1 }
        }

        const divisor = Math.min(maxColumnCount, Math.ceil(size / maxInlineSize))
        const columnWidth = (size / divisor) - gap
        const marginalDivisor = vertical
            ? Math.min(2, Math.ceil(width / maxInlineSize))
            : divisor
        return { flow, height, width, size, margin, gap, columnWidth, divisor, marginalDivisor, rtl }
    }
    #applyActivePresentation({ vertical, rtl, background }, layout) {
        this.#vertical = vertical
        this.#rtl = rtl
        this.#top.classList.toggle('vertical', vertical)
        if (background !== undefined) this.#background.style.background = background

        this.#lastContainerWidth = layout.width
        this.#lastContainerHeight = layout.height
        this.#cachedSize = layout.size
        this.#margin = layout.margin

        if (layout.flow === 'scrolled') {
            // FIXME: vertical-rl only, not -lr
            this.setAttribute('dir', vertical ? 'rtl' : 'ltr')
            this.#top.style.padding = '0'
            this.heads = null
            this.feet = null
            this.#header.replaceChildren()
            this.#footer.replaceChildren()
            return
        }

        this.setAttribute('dir', rtl ? 'rtl' : 'ltr')
        const marginalStyle = {
            gridTemplateColumns: `repeat(${layout.marginalDivisor}, 1fr)`,
            gap: `${layout.gap}px`,
            direction: this.bookDir === 'rtl' ? 'rtl' : 'ltr',
        }
        Object.assign(this.#header.style, marginalStyle)
        Object.assign(this.#footer.style, marginalStyle)
        const heads = makeMarginals(layout.marginalDivisor, 'head')
        const feet = makeMarginals(layout.marginalDivisor, 'foot')
        this.heads = heads.map(el => el.children[0])
        this.feet = feet.map(el => el.children[0])
        this.#header.replaceChildren(...heads)
        this.#footer.replaceChildren(...feet)
    }
    #beforeRender({ vertical, rtl, background }) {
        const layout = this.#computeLayout({ vertical, rtl })
        this.#applyActivePresentation({ vertical, rtl, background }, layout)
        if (layout.flow === 'scrolled') {
            return { flow: layout.flow, margin: layout.margin, gap: layout.gap, columnWidth: layout.columnWidth }
        }
        return {
            height: layout.height,
            width: layout.width,
            margin: layout.margin,
            gap: layout.gap,
            columnWidth: layout.columnWidth,
        }
    }
    render() {
        if (!this.#view) return
        if (this.#animating) {
            this.#finishAnimation?.(false)
            this.#anchor = this.#getVisibleRange()
        }
        this.#view.render(this.#beforeRender({
            vertical: this.#vertical,
            rtl: this.#rtl,
        }))
    }
    get scrolled() {
        return this.getAttribute('flow') === 'scrolled'
    }
    get scrollProp() {
        const { scrolled } = this
        return this.#vertical ? (scrolled ? 'scrollLeft' : 'scrollTop')
            : scrolled ? 'scrollTop' : 'scrollLeft'
    }
    get sideProp() {
        const { scrolled } = this
        return this.#vertical ? (scrolled ? 'width' : 'height')
            : scrolled ? 'height' : 'width'
    }
    get size() {
        return this.#cachedSize || this.#stage.getBoundingClientRect()[this.sideProp]
    }
    get viewSize() {
        return this.#cachedViewSize || this.#view.element.getBoundingClientRect()[this.sideProp]
    }
    get start() {
        return Math.abs(this.#container[this.scrollProp] + this.#dragDelta)
    }
    get end() {
        return this.start + this.size
    }
    get page() {
        const size = this.size
        return Math.floor((this.start + size / 2) / size)
    }
    get pages() {
        return Math.round(this.viewSize / this.size)
    }
    #dragTransform(delta) {
        return this.#vertical
            ? `translate3d(0, ${-delta}px, 0)`
            : `translate3d(${-delta}px, 0, 0)`
    }
    #cancelDragRaf() {
        if (this.#dragRaf) {
            cancelAnimationFrame(this.#dragRaf)
            this.#dragRaf = 0
        }
        this.#dragTransformDirty = false
    }
    #cancelWillChangeTimer() {
        if (this.#willChangeTimer) {
            clearTimeout(this.#willChangeTimer)
            this.#willChangeTimer = 0
        }
    }
    #keepTransformLayer(el) {
        if (!el) return
        this.#cancelWillChangeTimer()
        if (el.style.willChange !== 'transform') el.style.willChange = 'transform'
    }
    #releaseTransformLayerLater(el) {
        if (!el) return
        this.#cancelWillChangeTimer()
        this.#willChangeTimer = setTimeout(() => {
            this.#willChangeTimer = 0
            if (!this.#animating && !this.#dragDelta && this.#view?.element === el) {
                el.style.willChange = ''
            }
        }, 600)
    }
    #clearDragTransform() {
        this.#cancelDragRaf()
        this.#cancelWillChangeTimer()
        this.#hideActivePeer()
        this.#dragDelta = 0
        const el = this.#view?.element
        if (el) {
            el.style.transform = ''
            el.style.willChange = ''
        }
    }
    #setContainerScroll(offset) {
        const element = this.#container
        if (!element) return
        const { scrollProp } = this
        const crossProp = scrollProp === 'scrollLeft' ? 'scrollTop' : 'scrollLeft'
        element[scrollProp] = offset
        if (!this.scrolled) {
            if (element[crossProp] !== 0) element[crossProp] = 0
            this.#lockedScrollOffset = element[scrollProp]
        }
    }
    #restoreLockedScroll() {
        if (this.scrolled) return false
        return restoreLockedPaginatedScroll({
            container: this.#container,
            viewElement: this.#view?.element,
            doc: this.#view?.document,
            scrollProp: this.scrollProp,
            lockedOffset: this.#lockedScrollOffset,
        })
    }
    #getCompatiblePreloadedEntry(index) {
        if (index == null || this.scrolled) return null
        const entry = this.#preloadedViews.get(index)
        if (!entry || !entry.ready || !entry.slot?.isConnected) return null
        if (entry.layoutSig !== this.#layoutSignature()) return null
        if (entry.vertical !== this.#vertical || entry.rtl !== this.#rtl) return null
        return entry
    }
    #framePreloadedSlot(entry, dir) {
        const size = this.size
        if (!entry || !size || !entry.viewSize) return false
        const entryPages = Math.round(entry.viewSize / size)
        if (entryPages <= 2) return false
        const targetPage = dir === 1 ? 1 : Math.max(1, entryPages - 2)
        const offset = size * (entry.rtl ? -targetPage : targetPage)
        const { scrollProp } = this
        const crossProp = scrollProp === 'scrollLeft' ? 'scrollTop' : 'scrollLeft'
        entry.slot[scrollProp] = offset
        if (entry.slot[crossProp] !== 0) entry.slot[crossProp] = 0
        return true
    }
    #syncCrossChapterPeer(dragDelta) {
        if (this.scrolled || !dragDelta) {
            this.#hideActivePeer()
            return
        }
        const size = this.size
        if (!size) return
        const basePage = Math.round(Math.abs(this.#container[this.scrollProp]) / size)
        const peer = resolveCrossChapterPeer({
            page: basePage,
            pages: this.pages,
            dragDelta,
            size,
            rtl: this.#rtl,
            nextIndex: this.#adjacentIndex(1),
            prevIndex: this.#adjacentIndex(-1),
        })
        if (!peer) {
            this.#hideActivePeer()
            return
        }
        const entry = this.#getCompatiblePreloadedEntry(peer.index)
        if (!entry) {
            this.#hideActivePeer()
            return
        }
        const switchingPeer = this.#activePeer?.entry !== entry || this.#activePeer?.dir !== peer.dir
        if (switchingPeer) {
            this.#hideActivePeer()
            if (!this.#framePreloadedSlot(entry, peer.dir)) return
            entry.slot.style.visibility = 'visible'
            entry.slot.style.pointerEvents = 'none'
            entry.slot.style.zIndex = '3'
            entry.slot.style.willChange = 'transform'
            this.#activePeer = { entry, dir: peer.dir, chapterShift: peer.chapterShift }
        }
        entry.slot.style.transform = this.#dragTransform(peer.peerDelta)
    }
    #flushDragTransform() {
        const el = this.#view?.element
        if (!el) return
        el.style.transform = this.#dragDelta ? this.#dragTransform(this.#dragDelta) : ''
        this.#syncCrossChapterPeer(this.#dragDelta)
    }
    #scheduleDragTransform() {
        const el = this.#view?.element
        if (!el) return
        this.#keepTransformLayer(el)
        if (typeof requestAnimationFrame !== 'function') {
            this.#flushDragTransform()
            return
        }
        if (!this.#dragRaf) {
            // Leading-edge write removes 1-frame touch-to-glass lag;
            // additional moves within the same vsync coalesce into the rAF.
            this.#flushDragTransform()
            this.#dragTransformDirty = false
            this.#dragRaf = requestAnimationFrame(() => {
                this.#dragRaf = 0
                if (this.#dragTransformDirty) {
                    this.#dragTransformDirty = false
                    this.#flushDragTransform()
                }
            })
        } else {
            this.#dragTransformDirty = true
        }
    }
    scrollBy(dx, dy) {
        const delta = this.#vertical ? dy : dx
        const element = this.#container
        const { scrollProp } = this
        const [offset, a, b] = this.#scrollBounds ?? [this.start, this.size, this.size]
        const rtl = this.#rtl
        const min = rtl ? offset - b : offset - a
        const max = rtl ? offset + a : offset + b
        if (this.scrolled || !this.#view) {
            element[scrollProp] = Math.max(min, Math.min(max,
                element[scrollProp] + delta))
            return
        }
        const base = element[scrollProp]
        const next = Math.max(min, Math.min(max, base + this.#dragDelta + delta))
        this.#dragDelta = next - base
        this.#scheduleDragTransform()
    }
    snap(vx, vy, fingerTravel = 0) {
        const velocity = this.#vertical ? vy : vx
        const [offset, a, b] = this.#scrollBounds ?? [this.start, this.size, this.size]
        const { start, pages, size } = this
        if (!pages || !size) return
        const page = resolveSnapPage({
            start,
            offset,
            boundsBefore: a,
            boundsAfter: b,
            pages,
            size,
            velocity,
            rtl: this.#rtl,
            fingerTravel,
        })
        const targetOffset = size * (this.#rtl ? -page : page)
        const currentOffset = this.#container[this.scrollProp] + this.#dragDelta
        const remaining = targetOffset - currentOffset
        const towardVelocity = remaining !== 0 && Number.isFinite(velocity)
            ? velocity * Math.sign(remaining)
            : 0

        this.#scrollToPage(page, 'snap', false, towardVelocity).then(() => {
            const dir = page <= 0 ? -1 : page >= pages - 1 ? 1 : null
            if (dir) return this.#goTo({
                index: this.#adjacentIndex(dir),
                anchor: dir < 0 ? () => 1 : () => 0,
            })
        })
    }
    #snapToBase() {
        const [offset] = this.#scrollBounds ?? [this.start]
        const { pages, size } = this
        if (!pages || !size) return
        const basePage = Math.max(0, Math.min(pages - 1, Math.round(Math.abs(offset) / size)))
        this.#scrollToPage(basePage, 'snap')
    }
    #hasNativeSelection() {
        const sel = this.#view?.document?.getSelection?.()
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false
        return !!sel.toString().trim()
    }
    #onTouchStart(e) {
        if (this.#ownsSwipe() || this.scrolled) return
        this.#restoreLockedScroll()
        if (e.touches.length !== 1) {
            if (this.#touchState) this.#touchState.pinched = true
            return
        }
        const touch = e.changedTouches[0]
        if (!touch) return
        this.#finishAnimation?.(true)
        const hasSelection = this.#hasNativeSelection()
        if (hasSelection && this.#dragDelta) {
            this.#snapToBase()
        }
        const t = e.timeStamp || performance.now()
        this.#touchState = {
            id: touch.identifier,
            startX: touch.screenX,
            startY: touch.screenY,
            x: touch.screenX,
            y: touch.screenY,
            t,
            startedAt: t,
            dragging: false,
            lockedOut: hasSelection,
            pinched: (globalThis.visualViewport?.scale ?? 1) > 1.01,
            samples: [{ x: touch.screenX, y: touch.screenY, t }],
        }
    }
    #ownsSwipe() {
        return this.hasAttribute('no-swipe')
            || this.closest?.('foliate-view')?.hasAttribute('no-swipe')
    }
    #onTouchMove(e) {
        const state = this.#touchState
        if (!state || this.#ownsSwipe() || this.scrolled) return
        if (state.pinched || state.lockedOut) return
        if (this.#hasNativeSelection()) {
            state.lockedOut = true
            this.#touchScrolled = false
            this.#restoreLockedScroll()
            if (state.dragging || this.#dragDelta) {
                state.dragging = false
                this.#snapToBase()
            }
            return
        }
        if ((globalThis.visualViewport?.scale ?? 1) > 1.01) {
            state.pinched = true
            return
        }
        if (e.touches.length > 1) {
            state.pinched = true
            if (this.#touchScrolled && e.cancelable) e.preventDefault()
            return
        }
        const touch = findTouchById(e.changedTouches, state.id)
        if (!touch) return
        const x = touch.screenX, y = touch.screenY
        const t = e.timeStamp || performance.now()
        if (!state.dragging) {
            if (t - state.startedAt >= TOUCH_START_WINDOW_MS) {
                state.lockedOut = true
                return
            }
            const totalX = x - state.startX
            const totalY = y - state.startY
            if (Math.hypot(totalX, totalY) < TOUCH_SLOP_PX) return
            const absPrimary = this.#vertical ? Math.abs(totalY) : Math.abs(totalX)
            const absCross = this.#vertical ? Math.abs(totalX) : Math.abs(totalY)
            if (absCross > absPrimary) {
                state.lockedOut = true
                return
            }
            state.dragging = true
            // Subtract slop once along the primary axis so slow drags start at 0px
            // without a 6px pop, while fast flicks still follow immediately.
            if (this.#vertical) {
                state.y = state.startY + Math.sign(totalY) * Math.min(Math.abs(totalY), TOUCH_SLOP_PX)
            } else {
                state.x = state.startX + Math.sign(totalX) * Math.min(Math.abs(totalX), TOUCH_SLOP_PX)
            }
        }
        if (e.cancelable) e.preventDefault()
        const dx = state.x - x, dy = state.y - y
        state.x = x
        state.y = y
        state.t = t
        state.samples.push({ x, y, t })
        if (state.samples.length > 10) state.samples.shift()
        this.#touchScrolled = true
        if (dx || dy) this.scrollBy(dx, dy)
    }
    #onTouchEnd(e) {
        const state = this.#touchState
        this.#touchScrolled = false
        if (!state) return
        const cancelled = e?.type === 'touchcancel'
        const touch = findTouchById(e?.changedTouches, state.id)
        if (!touch && !cancelled) return
        this.#touchState = null
        if (this.#ownsSwipe() || this.scrolled) return
        this.#restoreLockedScroll()
        const hasSelection = this.#hasNativeSelection()
        if (cancelled || state.pinched || hasSelection) {
            if (state.dragging || this.#dragDelta) this.#snapToBase()
            else if (this.#pendingRelocate) {
                const reason = this.#pendingRelocate
                this.#pendingRelocate = null
                this.#afterScroll(reason)
            }
            return
        }
        const now = e?.timeStamp || performance.now()
        if (!state.dragging) {
            if (state.lockedOut || !touch || now - state.startedAt >= TOUCH_START_WINDOW_MS) {
                if (this.#dragDelta) this.#snapToBase()
                else if (this.#pendingRelocate) {
                    const reason = this.#pendingRelocate
                    this.#pendingRelocate = null
                    this.#afterScroll(reason)
                }
                return
            }
            const totalX = touch.screenX - state.startX
            const totalY = touch.screenY - state.startY
            const absPrimary = this.#vertical ? Math.abs(totalY) : Math.abs(totalX)
            const absCross = this.#vertical ? Math.abs(totalX) : Math.abs(totalY)
            if (absPrimary < TOUCH_MIN_COMMIT_PX || absCross >= absPrimary) {
                if (this.#dragDelta) this.#snapToBase()
                else if (this.#pendingRelocate) {
                    const reason = this.#pendingRelocate
                    this.#pendingRelocate = null
                    this.#afterScroll(reason)
                }
                return
            }
            state.dragging = true
        }
        let fingerTravel = 0
        if (touch) {
            fingerTravel = Math.abs(this.#vertical ? touch.screenY - state.startY : touch.screenX - state.startX)
            const dx = state.x - touch.screenX
            const dy = state.y - touch.screenY
            if (dx || dy) this.scrollBy(dx, dy)
            state.samples.push({ x: touch.screenX, y: touch.screenY, t: now })
        }
        if ((globalThis.visualViewport?.scale ?? 1) <= 1.01) {
            const { vx, vy } = sampleTouchVelocity(state.samples, now)
            this.snap(vx, vy, fingerTravel)
        }
    }
    // allows one to process rects as if they were LTR and horizontal
    #getRectMapper() {
        if (this.scrolled) {
            const size = this.viewSize
            const margin = this.#margin
            return this.#vertical
                ? ({ left, right }) =>
                    ({ left: size - right - margin, right: size - left - margin })
                : ({ top, bottom }) => ({ left: top + margin, right: bottom + margin })
        }
        const pxSize = this.pages * this.size
        return this.#rtl
            ? ({ left, right }) =>
                ({ left: pxSize - right, right: pxSize - left })
            : this.#vertical
                ? ({ top, bottom }) => ({ left: top, right: bottom })
                : f => f
    }
    async #scrollToRect(rect, reason) {
        if (this.scrolled) {
            const offset = this.#getRectMapper()(rect).left - this.#margin
            return this.#scrollTo(offset, reason)
        }
        const offset = this.#getRectMapper()(rect).left
        return this.#scrollToPage(Math.floor(offset / this.size) + (this.#rtl ? -1 : 1), reason)
    }
    async #scrollTo(offset, reason, smooth, velocity = 0) {
        this.#finishAnimation?.(false)
        this.#pendingRelocate = null
        const element = this.#container
        const { scrollProp, size } = this
        // FIXME: vertical-rl only, not -lr
        if (this.scrolled && this.#vertical) offset = -offset
        const current = element[scrollProp] + this.#dragDelta
        if (current === offset) {
            this.#clearDragTransform()
            this.#setContainerScroll(offset)
            this.#scrollBounds = [offset, this.atStart ? 0 : size, this.atEnd ? 0 : size]
            this.#afterScroll(reason)
            return
        }
        if ((reason === 'snap' || smooth) && this.hasAttribute('animated')) {
            const motion = reason === 'snap' && size > 0
                ? resolveSnapAnimation({ distance: Math.abs(offset - current), size, velocity })
                : { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            const { duration, easing } = motion
            const targetEl = !this.scrolled ? this.#view?.element : null
            if (targetEl && typeof targetEl.animate === 'function' && !document.hidden && this.viewSize <= 100_000) {
                this.#cancelDragRaf()
                const base = element[scrollProp]
                const fromDelta = this.#dragDelta
                const toDelta = offset - base
                this.#keepTransformLayer(targetEl)
                this.#animating = true
                const waapi = targetEl.animate(
                    [
                        { transform: this.#dragTransform(fromDelta) },
                        { transform: this.#dragTransform(toDelta) },
                    ],
                    {
                        duration,
                        easing,
                        fill: 'forwards',
                    },
                )
                let settled = false
                let interrupted = false
                let resolvePromise
                const promise = new Promise(resolve => { resolvePromise = resolve })
                let fallbackTimer = 0
                const targetPage = size > 0 ? Math.round(Math.abs(offset) / size) : this.page
                const pagesCount = this.pages
                const atChapterBoundary = pagesCount > 0 && (targetPage <= 0 || targetPage >= pagesCount - 1)
                const boundaryDir = targetPage <= 0 ? -1 : targetPage >= pagesCount - 1 ? 1 : 0
                let peer = this.#activePeer
                if (!peer && atChapterBoundary && boundaryDir !== 0) {
                    const adjIdx = this.#adjacentIndex(boundaryDir)
                    const entry = this.#getCompatiblePreloadedEntry(adjIdx)
                    if (entry && this.#framePreloadedSlot(entry, boundaryDir)) {
                        const chapterShift = (boundaryDir === 1 ? 1 : -1) * (this.#rtl ? -1 : 1) * size
                        entry.slot.style.visibility = 'visible'
                        entry.slot.style.pointerEvents = 'none'
                        entry.slot.style.zIndex = '3'
                        entry.slot.style.willChange = 'transform'
                        entry.slot.style.transform = this.#dragTransform(fromDelta - chapterShift)
                        peer = { entry, dir: boundaryDir, chapterShift }
                        this.#activePeer = peer
                    }
                }
                const peerCommitting = Boolean(peer && atChapterBoundary && peer.dir === boundaryDir)
                let peerWaapi = null
                if (peer && typeof peer.entry.slot.animate === 'function') {
                    const peerFrom = fromDelta - peer.chapterShift
                    const peerTo = peerCommitting ? 0 : -peer.chapterShift
                    peerWaapi = peer.entry.slot.animate(
                        [
                            { transform: this.#dragTransform(peerFrom) },
                            { transform: this.#dragTransform(peerTo) },
                        ],
                        {
                            duration,
                            easing,
                            fill: 'forwards',
                        },
                    )
                }
                const commit = (isInterrupt = false) => {
                    if (settled) return
                    settled = true
                    interrupted = isInterrupt
                    this.#animating = false
                    if (fallbackTimer) clearTimeout(fallbackTimer)
                    if (this.#finishAnimation === finish) this.#finishAnimation = null
                    let residualDelta = 0
                    if (isInterrupt && !atChapterBoundary && typeof getComputedStyle === 'function') {
                        const liveTranslate = readTranslateOffset(
                            getComputedStyle(targetEl).transform,
                            this.#vertical,
                        )
                        if (liveTranslate !== null) {
                            const visualPosition = base + (-liveTranslate)
                            const candidate = visualPosition - offset
                            if (Math.abs(candidate) <= size * 1.1) {
                                residualDelta = candidate
                            }
                        }
                    }
                    this.#setContainerScroll(offset)
                    this.#dragDelta = residualDelta
                    targetEl.style.transform = residualDelta ? this.#dragTransform(residualDelta) : ''
                    waapi.cancel()
                    if (peerWaapi) peerWaapi.cancel()
                    if (peerCommitting && !isInterrupt && peer?.entry?.slot) {
                        // Keep the incoming chapter covering the viewport at 0px until #goTo promotes it.
                        peer.entry.slot.style.transform = ''
                        peer.entry.slot.style.visibility = 'visible'
                        peer.entry.slot.style.zIndex = '3'
                    } else if (peer) {
                        this.#hideActivePeer()
                    }
                    if (residualDelta) this.#keepTransformLayer(targetEl)
                    else this.#releaseTransformLayerLater(targetEl)
                    this.#scrollBounds = [offset, this.atStart ? 0 : size, this.atEnd ? 0 : size]
                    resolvePromise()
                }
                fallbackTimer = setTimeout(() => commit(false), duration + 120)
                const finish = (isInterrupt = false) => commit(isInterrupt)
                this.#finishAnimation = finish
                waapi.onfinish = () => commit(false)
                waapi.oncancel = () => commit(interrupted)
                return promise.then(() => {
                    if (interrupted && !atChapterBoundary) {
                        this.#pendingRelocate = reason
                    } else {
                        this.#afterScroll(reason)
                        if (this.#pendingExpandReanchor) {
                            this.#pendingExpandReanchor = false
                            this.#scrollToAnchor(this.#anchor)
                        }
                    }
                })
            }
            this.#clearDragTransform()
            const from = current
            this.#animating = true
            const anim = startAnimation(from, offset, duration, easeOutQuad,
                x => this.#setContainerScroll(x))
            let settled = false
            const settle = () => {
                if (settled) return
                settled = true
                this.#animating = false
                if (this.#finishAnimation === finish) this.#finishAnimation = null
                this.#setContainerScroll(offset)
                this.#scrollBounds = [offset, this.atStart ? 0 : size, this.atEnd ? 0 : size]
            }
            const finish = () => {
                anim.finish()
                settle()
            }
            this.#finishAnimation = finish
            return anim.promise.then(() => {
                settle()
                this.#afterScroll(reason)
                if (this.#pendingExpandReanchor) {
                    this.#pendingExpandReanchor = false
                    this.#scrollToAnchor(this.#anchor)
                }
            })
        }
        else {
            this.#clearDragTransform()
            this.#setContainerScroll(offset)
            this.#scrollBounds = [offset, this.atStart ? 0 : size, this.atEnd ? 0 : size]
            this.#afterScroll(reason)
        }
    }
    async #scrollToPage(page, reason, smooth, velocity = 0) {
        const offset = this.size * (this.#rtl ? -page : page)
        return this.#scrollTo(offset, reason, smooth, velocity)
    }
    async scrollToAnchor(anchor, select) {
        return this.#scrollToAnchor(anchor, select ? 'selection' : 'navigation')
    }
    async #scrollToAnchor(anchor, reason = 'anchor') {
        this.#anchor = anchor
        const rects = uncollapse(anchor)?.getClientRects?.()
        // if anchor is an element or a range
        if (rects) {
            // when the start of the range is immediately after a hyphen in the
            // previous column, there is an extra zero width rect in that column
            const rect = Array.from(rects)
                .find(r => r.width > 0 && r.height > 0) || rects[0]
            if (!rect) return
            await this.#scrollToRect(rect, reason)
            return
        }
        // if anchor is a fraction
        if (this.scrolled) {
            await this.#scrollTo(anchor * this.viewSize, reason)
            return
        }
        const { pages } = this
        if (!pages) return
        const textPages = pages - 2
        const newPage = Math.round(anchor * (textPages - 1))
        await this.#scrollToPage(newPage + 1, reason)
    }
    #getVisibleRange() {
        if (this.scrolled) return getVisibleRange(this.#view.document,
            this.start + this.#margin, this.end - this.#margin, this.#getRectMapper())
        const size = this.#rtl ? -this.size : this.size
        return getVisibleRange(this.#view.document,
            this.start - size, this.end - size, this.#getRectMapper())
    }
    #afterScroll(reason) {
        const range = this.#getVisibleRange()
        this.#lastVisibleRange = range
        // don't set new anchor if relocation was to scroll to anchor
        if (reason !== 'selection' && reason !== 'navigation' && reason !== 'anchor')
            this.#anchor = range
        else this.#justAnchored = true

        const index = this.#index
        const detail = { reason, range, index }
        if (this.scrolled) detail.fraction = this.start / this.viewSize
        else if (this.pages > 0) {
            const { page, pages } = this
            this.#header.style.visibility = page > 1 ? 'visible' : 'hidden'
            detail.fraction = (page - 1) / (pages - 2)
            detail.size = 1 / (pages - 2)
        }
        this.dispatchEvent(new CustomEvent('relocate', { detail }))
        this.#preloadAdjacent()
    }
    #preloadAdjacent() {
        if (this.scrolled || !this.sections) return
        const pages = this.pages
        if (pages <= 2) return
        const page = this.page
        const want = new Set()
        const nextIdx = this.#adjacentIndex(1)
        const prevIdx = this.#adjacentIndex(-1)
        if (nextIdx != null && page >= pages - 3) want.add(nextIdx)
        if (prevIdx != null && page <= 2) want.add(prevIdx)

        for (const [idx, entry] of Array.from(this.#preloadedViews.entries())) {
            if (!want.has(idx) && idx !== this.#index && this.#activePeer?.entry !== entry) {
                this.#preloadedViews.delete(idx)
                this.#disposeSlotEntry(entry, true)
            }
        }
        for (const idx of Array.from(this.#preloaded.keys())) {
            if (!want.has(idx)) {
                this.#preloaded.delete(idx)
                if (idx !== this.#index && !this.#preloadedViews.has(idx)) {
                    this.sections[idx]?.unload?.()
                }
            }
        }
        for (const idx of want) {
            if (idx === this.#index || this.#preloaded.has(idx) || this.#preloadedViews.has(idx)) continue
            const section = this.sections[idx]
            if (!section?.load) continue
            this.#preloaded.set(idx, Promise.resolve(section.load()).catch(() => null))
        }

        const toMount = Array.from(want).filter(idx => {
            if (idx === this.#index) return false
            const existing = this.#preloadedViews.get(idx)
            if (existing && existing.layoutSig === this.#layoutSignature()) return false
            if (this.#buildingViews.has(idx)) return false
            const section = this.sections[idx]
            if (!section?.load) return false
            if (typeof section.size === 'number' && section.size > PRELOAD_MAX_SECTION_BYTES) return false
            return true
        })
        if (!toMount.length) return
        this.#cancelPreloadIdle()
        const scheduledSig = this.#layoutSignature()
        const run = () => {
            this.#preloadIdleTimer = null
            if (this.scrolled || scheduledSig !== this.#layoutSignature()) return
            for (const idx of toMount) {
                if (idx === this.#index || this.#preloadedViews.has(idx) || this.#buildingViews.has(idx)) continue
                void this.#buildPreloadedView(idx, scheduledSig)
            }
        }
        if (typeof requestIdleCallback === 'function') {
            this.#preloadIdleTimer = { id: requestIdleCallback(run, { timeout: 220 }), idle: true }
        } else {
            this.#preloadIdleTimer = { id: setTimeout(run, 80), idle: false }
        }
    }
    async #buildPreloadedView(index, layoutSig) {
        const section = this.sections?.[index]
        if (!section?.load || this.scrolled) return null
        const work = (async () => {
            const preloadedSrc = this.#preloaded.get(index)
            const src = preloadedSrc
                ? await preloadedSrc.then(s => s ?? section.load())
                : await section.load()
            if (!src || this.scrolled || index === this.#index || layoutSig !== this.#layoutSignature()) {
                return null
            }
            const slot = this.#createSlot(false)
            const entry = {
                index,
                slot,
                view: null,
                vertical: this.#vertical,
                rtl: this.#rtl,
                background: undefined,
                layoutSig,
                viewSize: 0,
                ready: false,
            }
            const view = new View({
                container: this,
                onExpand: viewSize => {
                    if (viewSize > 0) entry.viewSize = viewSize
                    if (this.#view === view) {
                        if (viewSize > 0) this.#cachedViewSize = viewSize
                        if (this.#animating) {
                            this.#pendingExpandReanchor = true
                            return
                        }
                        this.#scrollToAnchor(this.#anchor)
                    } else if (this.#activePeer?.entry === entry) {
                        this.#framePreloadedSlot(entry, this.#activePeer.dir)
                    }
                },
            })
            entry.view = view
            slot.append(view.element)
            try {
                await view.load(
                    src,
                    doc => {
                        this.#prepareDocStyles(doc)
                        this.dispatchEvent(new CustomEvent('load', { detail: { doc, index } }))
                    },
                    ({ vertical, rtl, background }) => {
                        entry.vertical = vertical
                        entry.rtl = rtl
                        entry.background = background
                        const layout = this.#computeLayout({ vertical, rtl })
                        if (layout.flow === 'scrolled') {
                            return { flow: layout.flow, margin: layout.margin, gap: layout.gap, columnWidth: layout.columnWidth }
                        }
                        return {
                            height: layout.height,
                            width: layout.width,
                            margin: layout.margin,
                            gap: layout.gap,
                            columnWidth: layout.columnWidth,
                        }
                    },
                )
            } catch {
                this.#disposeSlotEntry(entry, false)
                return null
            }
            if (
                this.scrolled
                || index === this.#index
                || layoutSig !== this.#layoutSignature()
                || !slot.isConnected
            ) {
                this.#disposeSlotEntry(entry, false)
                return null
            }
            entry.ready = true
            const old = this.#preloadedViews.get(index)
            if (old && old !== entry) this.#disposeSlotEntry(old, false)
            this.#preloadedViews.set(index, entry)
            return entry
        })()
        this.#buildingViews.set(index, work)
        try {
            return await work
        } finally {
            if (this.#buildingViews.get(index) === work) {
                this.#buildingViews.delete(index)
            }
        }
    }
    async #activatePreloadedEntry(entry, anchor, select) {
        const oldIndex = this.#index
        const oldSlot = this.#container
        const oldView = this.#view
        const oldViewSize = this.#cachedViewSize
        const oldVertical = this.#vertical
        const oldRtl = this.#rtl
        const oldBackground = this.#background?.style?.background
        const hasFocus = oldView?.document?.hasFocus()

        this.#finishAnimation?.(false)
        this.#animating = false
        this.#pendingExpandReanchor = false
        this.#cancelDragRaf()
        this.#cancelWillChangeTimer()
        this.#dragDelta = 0
        this.#activePeer = null
        this.#preloadedViews.delete(entry.index)
        this.#preloaded.delete(entry.index)

        // Keep the previous chapter cached for instant backward swipe if paginated.
        if (oldView && oldSlot && oldIndex >= 0 && oldIndex !== entry.index) {
            if (oldView.element) {
                oldView.element.style.transform = ''
                oldView.element.style.willChange = ''
            }
            if (!this.scrolled) {
                this.#styleSlotHidden(oldSlot)
                const oldEntry = {
                    index: oldIndex,
                    slot: oldSlot,
                    view: oldView,
                    vertical: oldVertical,
                    rtl: oldRtl,
                    background: oldBackground,
                    layoutSig: this.#layoutSignature(),
                    viewSize: oldViewSize,
                    ready: true,
                }
                const prevCached = this.#preloadedViews.get(oldIndex)
                if (prevCached && prevCached !== oldEntry) this.#disposeSlotEntry(prevCached, false)
                this.#preloadedViews.set(oldIndex, oldEntry)
            } else {
                oldView.destroy()
                oldSlot.remove()
                this.sections[oldIndex]?.unload?.()
            }
        } else if (oldSlot && oldSlot !== entry.slot) {
            oldView?.destroy()
            oldSlot.remove()
        }

        this.#index = entry.index
        this.#container = entry.slot
        this.#view = entry.view
        this.#cachedViewSize = entry.viewSize
        this.#lockedScrollOffset = entry.slot[this.scrollProp]
        this.#styleSlotActive(entry.slot)

        const layout = this.#computeLayout({ vertical: entry.vertical, rtl: entry.rtl })
        this.#applyActivePresentation(
            { vertical: entry.vertical, rtl: entry.rtl, background: entry.background },
            layout,
        )
        if (!entry.view.overlayer) {
            this.dispatchEvent(new CustomEvent('create-overlayer', {
                detail: {
                    doc: entry.view.document,
                    index: entry.index,
                    attach: overlayer => entry.view.overlayer = overlayer,
                },
            }))
        }
        await this.scrollToAnchor((typeof anchor === 'function'
            ? anchor(this.#view.document) : anchor) ?? 0, select)
        if (hasFocus) this.focusView()
    }
    async #display(promise) {
        const { index, src, anchor, onLoad, select } = await promise
        this.#index = index
        const hasFocus = this.#view?.document?.hasFocus()
        if (src) {
            const view = this.#createView()
            const afterLoad = doc => {
                this.#prepareDocStyles(doc)
                onLoad?.({ doc, index })
            }
            const beforeRender = this.#beforeRender.bind(this)
            await view.load(src, afterLoad, beforeRender)
            this.dispatchEvent(new CustomEvent('create-overlayer', {
                detail: {
                    doc: view.document, index,
                    attach: overlayer => view.overlayer = overlayer,
                },
            }))
            this.#view = view
        }
        await this.scrollToAnchor((typeof anchor === 'function'
            ? anchor(this.#view.document) : anchor) ?? 0, select)
        if (hasFocus) this.focusView()
    }
    #canGoToIndex(index) {
        return index >= 0 && index <= this.sections.length - 1
    }
    async #goTo({ index, anchor, select}) {
        if (index === this.#index) await this.#display({ index, anchor, select })
        else {
            const readyEntry = this.#preloadedViews.get(index)
            if (
                readyEntry
                && readyEntry.ready
                && readyEntry.slot?.isConnected
                && !this.scrolled
                && readyEntry.layoutSig === this.#layoutSignature()
            ) {
                await this.#activatePreloadedEntry(readyEntry, anchor, select)
                return
            }
            const building = this.#buildingViews.get(index)
            if (building && !this.scrolled) {
                const built = await building.catch(() => null)
                if (
                    built
                    && built.ready
                    && built.slot?.isConnected
                    && built.layoutSig === this.#layoutSignature()
                ) {
                    await this.#activatePreloadedEntry(built, anchor, select)
                    return
                }
            }
            const oldIndex = this.#index
            const onLoad = detail => {
                if (!this.#preloadedViews.has(oldIndex) && !this.#preloaded.has(oldIndex)) {
                    this.sections[oldIndex]?.unload?.()
                }
                this.setStyles(this.#styles)
                this.dispatchEvent(new CustomEvent('load', { detail }))
            }
            const preloaded = this.#preloaded.get(index)
            if (preloaded) this.#preloaded.delete(index)
            const sourcePromise = preloaded
                ? preloaded.then(src => src ?? this.sections[index].load())
                : Promise.resolve(this.sections[index].load())
            await this.#display(sourcePromise
                .then(src => ({ index, src, anchor, onLoad, select }))
                .catch(e => {
                    console.warn(e)
                    console.warn(new Error(`Failed to load section ${index}`))
                    return {}
                }))
        }
    }
    async goTo(target) {
        if (this.#locked) return
        const resolved = await target
        if (this.#canGoToIndex(resolved.index)) return this.#goTo(resolved)
    }
    #scrollPrev(distance) {
        if (!this.#view) return true
        if (this.scrolled) {
            if (this.start > 0) return this.#scrollTo(
                Math.max(0, this.start - (distance ?? this.size)), null, true)
            return true
        }
        if (this.atStart) return
        const page = this.page - 1
        return this.#scrollToPage(page, 'page', true).then(() => page <= 0)
    }
    #scrollNext(distance) {
        if (!this.#view) return true
        if (this.scrolled) {
            if (this.viewSize - this.end > 2) return this.#scrollTo(
                Math.min(this.viewSize, distance ? this.start + distance : this.end), null, true)
            return true
        }
        if (this.atEnd) return
        const page = this.page + 1
        const pages = this.pages
        return this.#scrollToPage(page, 'page', true).then(() => page >= pages - 1)
    }
    get atStart() {
        return this.#adjacentIndex(-1) == null && this.page <= 1
    }
    get atEnd() {
        return this.#adjacentIndex(1) == null && this.page >= this.pages - 2
    }
    #adjacentIndex(dir) {
        for (let index = this.#index + dir; this.#canGoToIndex(index); index += dir)
            if (this.sections[index]?.linear !== 'no') return index
    }
    async #turnPage(dir, distance) {
        if (this.#locked) return
        this.#locked = true
        try {
            const prev = dir === -1
            const shouldGo = await (prev ? this.#scrollPrev(distance) : this.#scrollNext(distance))
            if (shouldGo) await this.#goTo({
                index: this.#adjacentIndex(dir),
                anchor: prev ? () => 1 : () => 0,
            })
            // Captured-slide sets no-swipe and owns the animation. Only debounce
            // non-animated instant turns.
            if (!this.hasAttribute('animated') && !this.hasAttribute('no-swipe'))
                await wait(100)
        } finally {
            this.#locked = false
        }
    }
    prev(distance) {
        return this.#turnPage(-1, distance)
    }
    next(distance) {
        return this.#turnPage(1, distance)
    }
    prevSection() {
        return this.goTo({ index: this.#adjacentIndex(-1) })
    }
    nextSection() {
        return this.goTo({ index: this.#adjacentIndex(1) })
    }
    firstSection() {
        const index = this.sections.findIndex(section => section.linear !== 'no')
        return this.goTo({ index })
    }
    lastSection() {
        const index = this.sections.findLastIndex(section => section.linear !== 'no')
        return this.goTo({ index })
    }
    getContents() {
        if (this.#view) return [{
            index: this.#index,
            overlayer: this.#view.overlayer,
            doc: this.#view.document,
        }]
        return []
    }
    setStyles(styles) {
        const nextKey = Array.isArray(styles) ? styles.join('\u0000') : String(styles ?? '')
        if (nextKey !== this.#styleKey) {
            this.#styleKey = nextKey
            this.#styleVersion++
            this.#disposePreloadedViews()
        }
        this.#styles = styles
        const doc = this.#view?.document
        if (!doc || !this.#styleMap.get(doc)) return
        this.#applyStylesToDoc(doc, styles)

        // NOTE: needs `requestAnimationFrame` in Chromium
        requestAnimationFrame(() => {
            if (this.#view?.document) {
                this.#background.style.background = getBackground(this.#view.document)
            }
        })

        // needed because the resize observer doesn't work in Firefox
        this.#view?.document?.fonts?.ready?.then(() => this.#view?.expand())
    }
    focusView() {
        this.#view.document.defaultView.focus()
    }
    destroy() {
        this.#finishAnimation?.(false)
        this.#clearDragTransform()
        this.#disposePreloadedViews()
        this.#observer.unobserve(this.#stage)
        this.#view?.destroy()
        this.#view = null
        this.#container?.remove()
        this.sections?.[this.#index]?.unload?.()
        for (const idx of this.#preloaded.keys()) {
            this.sections[idx]?.unload?.()
        }
        this.#preloaded.clear()
        this.#mediaQuery.removeEventListener('change', this.#mediaQueryListener)
    }
}

if (typeof customElements !== 'undefined' && !customElements.get?.('foliate-paginator'))
    customElements.define('foliate-paginator', Paginator)
