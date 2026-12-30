const parseViewport = str => str
    ?.split(/[,;\s]/) // NOTE: technically, only the comma is valid
    ?.filter(x => x)
    ?.map(x => x.split('=').map(x => x.trim()))

const getViewport = (doc, viewport) => {
    // use `viewBox` for SVG
    if (doc.documentElement.localName === 'svg') {
        const [, , width, height] = doc.documentElement
            .getAttribute('viewBox')?.split(/\s/) ?? []
        return { width, height }
    }

    // get `viewport` `meta` element
    const meta = parseViewport(doc.querySelector('meta[name="viewport"]')
        ?.getAttribute('content'))
    if (meta) return Object.fromEntries(meta)

    // fallback to book's viewport
    if (typeof viewport === 'string') return parseViewport(viewport)
    if (viewport?.width && viewport.height) return viewport

    // if no viewport (possibly with image directly in spine), get image size
    const img = doc.querySelector('img')
    if (img) return { width: img.naturalWidth, height: img.naturalHeight }

    // just show *something*, i guess...
    console.warn(new Error('Missing viewport properties'))
    return { width: 1000, height: 2000 }
}

const FIT_WIDTH_MAX_SCALE = 2.2
const SWIPE_BOUNDARY_MAX_PX = 28
const SWIPE_BOUNDARY_DAMPING = 0.25
const SWIPE_SETTLE_MS = 180
const SWIPE_SETTLE_FLOOR_MS = 90
const SWIPE_SETTLE_FAST_FLOOR_MS = 80
const SWIPE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'

const resolveSwipeSettle = (remainingRatio, width, towardVelocity = 0) => {
    const ratio = Math.max(0, Math.min(1, remainingRatio))
    const scaledBase = Math.max(SWIPE_SETTLE_FLOOR_MS, Math.round(SWIPE_SETTLE_MS * ratio))
    const v = Number.isFinite(towardVelocity) && towardVelocity > 0 ? towardVelocity : 0
    if (v <= 0 || width <= 0 || ratio <= 0) {
        return { duration: scaledBase, easing: SWIPE_EASING }
    }
    const remainingPx = ratio * width
    const duration = Math.max(
        SWIPE_SETTLE_FAST_FLOOR_MS,
        Math.min(scaledBase, Math.round((remainingPx * 2.0) / v)),
    )
    const rawSlope = (v * duration) / remainingPx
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

const removeNode = node => {
    if (!node) return
    if (typeof node.remove === 'function') {
        node.remove()
    } else if (node.parentNode && Array.isArray(node.parentNode.children)) {
        const idx = node.parentNode.children.indexOf(node)
        if (idx >= 0) node.parentNode.children.splice(idx, 1)
        node.parentNode = null
    }
}

const waitForTransformTransition = (element, timeoutMs) =>
    new Promise(resolve => {
        let done = false
        let timer = 0
        const finish = () => {
            if (done) return
            done = true
            if (timer) globalThis.clearTimeout(timer)
            element?.removeEventListener?.('transitionend', onEnd)
            resolve()
        }
        const onEnd = event => {
            if (event.target === element && event.propertyName === 'transform') finish()
        }
        element?.addEventListener?.('transitionend', onEnd)
        timer = globalThis.setTimeout(finish, timeoutMs)
    })

export class FixedLayout extends HTMLElement {
    static observedAttributes = ['zoom', 'spread', 'crop', 'paper-bg', 'paper-dark']
    #root = this.attachShadow({ mode: 'closed' })
    #observer = new ResizeObserver(() => this.#onResize())
    #spreads
    #index = -1
    defaultViewport
    spread
    #spreadAttr = null
    #crop = false
    #cropSeq = 0
    #paperBg = '#ffffff'
    #paperDark = false
    #portrait = false
    #left
    #right
    #center
    #side
    #zoom
    #scale = 1
    #navSeq = 0
    #activeSlot = null
    #spreadCache = new Map()
    #buildingCache = new Map()
    #lastViewportW = 0
    #lastViewportH = 0
    #swipe = null
    #preloadTimer = null
    constructor() {
        super()

        const sheet = new CSSStyleSheet()
        this.#root.adoptedStyleSheets = [sheet]
        sheet.replaceSync(`:host {
            position: relative;
            width: 100%;
            height: 100%;
            display: flex;
            justify-content: flex-start;
            align-items: flex-start;
            overflow: auto;
        }`)

        this.#observer.observe(this)
    }
    get scale() {
        return this.#scale
    }
    attributeChangedCallback(name, _, value) {
        switch (name) {
            case 'zoom':
                this.#zoom = value !== 'fit-width' && value !== 'fit-page'
                    ? parseFloat(value) : value
                this.#invalidateCache()
                this.#render()
                if (this.#index >= 0) this.#preloadAdjacentSpreads(this.#index)
                break
            case 'spread': {
                const next = value || null
                if (this.#spreadAttr === next) return
                this.#spreadAttr = next
                if (!this.book) return
                const prevSpread = this.spread
                const nextSpread = next ?? this.book.rendition?.spread
                if (prevSpread === nextSpread) return
                const currentIndex = this.#index >= 0 ? this.index : -1
                this.#clearAllSlots()
                this.#buildSpreads(this.book)
                if (currentIndex >= 0) {
                    this.#index = -1
                    void this.goTo({ index: currentIndex })
                }
                break
            }
            case 'crop': {
                const nextCrop = value === 'auto'
                if (this.#crop === nextCrop) return
                this.#crop = nextCrop
                this.#invalidateCache()
                if (this.#activeSlot && this.#side) {
                    if (nextCrop) {
                        void this.#ensureCropBoxesForSlot(this.#activeSlot).then(() => {
                            this.#render()
                            if (this.#index >= 0) this.#preloadAdjacentSpreads(this.#index)
                        })
                    } else {
                        this.#render()
                        if (this.#index >= 0) this.#preloadAdjacentSpreads(this.#index)
                    }
                }
                break
            }
            case 'paper-bg': {
                const nextBg = value || '#ffffff'
                if (this.#paperBg === nextBg) return
                this.#paperBg = nextBg
                this.#syncAllPaperThemes()
                break
            }
            case 'paper-dark': {
                const nextDark = value === 'true'
                if (this.#paperDark === nextDark) return
                this.#paperDark = nextDark
                this.#syncAllPaperThemes()
                break
            }
        }
    }
    #onResize() {
        const { width, height } = this.getBoundingClientRect()
        if (Math.abs(width - this.#lastViewportW) < 0.5 && Math.abs(height - this.#lastViewportH) < 0.5) {
            return
        }
        this.#lastViewportW = width
        this.#lastViewportH = height
        this.#invalidateCache()
        this.#render()
        if (this.#index >= 0) this.#preloadAdjacentSpreads(this.#index)
    }
    #applyPaperThemeToFrame(frame) {
        const doc = frame?.iframe?.contentDocument
        const root = doc?.documentElement
        if (!root) return
        const bg = this.#paperBg || '#ffffff'
        root.style?.setProperty?.('--pdf-paper-bg', bg)
        if (root.dataset) {
            root.dataset.pdfTheme = this.#paperDark
                ? 'dark'
                : bg.toLowerCase() === '#ffffff' ? 'plain' : 'tinted'
        }
    }
    #applyPaperThemeToSlot(slot) {
        if (!slot) return
        this.#applyPaperThemeToFrame(slot.center)
        this.#applyPaperThemeToFrame(slot.left)
        this.#applyPaperThemeToFrame(slot.right)
    }
    #syncAllPaperThemes() {
        this.#applyPaperThemeToSlot(this.#activeSlot)
        for (const slot of this.#spreadCache.values()) {
            this.#applyPaperThemeToSlot(slot)
        }
        if (this.#swipe?.incomingSlot) {
            this.#applyPaperThemeToSlot(this.#swipe.incomingSlot)
        }
    }
    #styleSlotActive(slot) {
        Object.assign(slot.container.style, {
            position: 'relative',
            display: 'flex',
            justifyContent: 'flex-start',
            alignItems: 'flex-start',
            minWidth: '100%',
            minHeight: '100%',
            width: '',
            height: '',
            top: '',
            left: '',
            flexShrink: '0',
            overflow: '',
            visibility: 'visible',
            pointerEvents: 'auto',
            zIndex: '2',
            transition: '',
            transform: '',
            willChange: '',
        })
    }
    #styleSlotHidden(slot) {
        Object.assign(slot.container.style, {
            position: 'absolute',
            top: '0',
            left: '0',
            width: '100%',
            height: '100%',
            minWidth: '100%',
            minHeight: '100%',
            display: 'flex',
            justifyContent: 'flex-start',
            alignItems: 'flex-start',
            flexShrink: '0',
            overflow: 'hidden',
            visibility: 'hidden',
            pointerEvents: 'none',
            zIndex: '0',
            transition: '',
            transform: '',
            willChange: '',
        })
    }
    #disposeSlot(slot) {
        if (!slot) return
        removeNode(slot.container)
    }
    #invalidateCache() {
        this.#cancelPreload()
        this.#buildingCache.clear()
        for (const slot of this.#spreadCache.values()) {
            if (slot !== this.#activeSlot && slot !== this.#swipe?.incomingSlot) {
                this.#disposeSlot(slot)
            }
        }
        this.#spreadCache.clear()
    }
    #clearAllSlots() {
        this.#cancelSwipeImmediate()
        this.#invalidateCache()
        if (this.#activeSlot) {
            this.#disposeSlot(this.#activeSlot)
            this.#activeSlot = null
        }
        this.#left = null
        this.#right = null
        this.#center = null
        this.#root.replaceChildren()
    }
    #pruneCache(centerIndex) {
        for (const [idx, slot] of this.#spreadCache.entries()) {
            if (Math.abs(idx - centerIndex) > 1 || idx === centerIndex) {
                if (slot !== this.#activeSlot && slot !== this.#swipe?.incomingSlot) {
                    this.#disposeSlot(slot)
                }
                this.#spreadCache.delete(idx)
            }
        }
    }
    #cancelPreload() {
        if (this.#preloadTimer !== null) {
            if (typeof cancelIdleCallback === 'function' && this.#preloadTimer.idle) {
                cancelIdleCallback(this.#preloadTimer.id)
            } else {
                clearTimeout(this.#preloadTimer.id)
            }
            this.#preloadTimer = null
        }
    }
    async #createFrame({ index, src: srcOption }, container) {
        const srcOptionIsString = typeof srcOption === 'string'
        const src = srcOptionIsString ? srcOption : srcOption?.src
        const onZoom = srcOptionIsString ? null : srcOption?.onZoom
        const getCropBox = srcOptionIsString ? null : srcOption?.getCropBox
        const element = document.createElement('div')
        element.setAttribute('dir', 'ltr')
        const iframe = document.createElement('iframe')
        element.append(iframe)
        Object.assign(iframe.style, {
            border: '0',
            display: 'none',
            overflow: 'hidden',
        })
        // `allow-scripts` is needed for events because of WebKit bug
        // https://bugs.webkit.org/show_bug.cgi?id=218086
        iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts')
        iframe.setAttribute('scrolling', 'no')
        iframe.setAttribute('part', 'filter')
        container.append(element)
        if (!src) return { blank: true, element, iframe }
        return new Promise(resolve => {
            iframe.addEventListener('load', () => {
                const doc = iframe.contentDocument
                const frame = {
                    index,
                    element, iframe,
                    width: 0,
                    height: 0,
                    onZoom,
                    getCropBox,
                    cropBox: null,
                    overlayer: null,
                    zoomSeq: 0,
                }
                this.#applyPaperThemeToFrame(frame)
                this.dispatchEvent(new CustomEvent('load', { detail: { doc, index } }))
                const { width, height } = getViewport(doc, this.defaultViewport)
                frame.width = parseFloat(width)
                frame.height = parseFloat(height)
                resolve(frame)
            }, { once: true })
            iframe.src = src
        })
    }
    #cropOf(frame) {
        if (!frame || frame.blank || !frame.width || !frame.height) return null
        if (this.#crop && frame.cropBox && frame.cropBox.width > 0 && frame.cropBox.height > 0) {
            return frame.cropBox
        }
        return { x: 0, y: 0, width: frame.width, height: frame.height }
    }
    async #ensureCropBoxesForSlot(slot) {
        if (!this.#crop || !slot) return
        const frames = [slot.center, slot.left, slot.right]
            .filter(frame => frame && !frame.blank && frame.getCropBox && !frame.cropBox)
        if (!frames.length) return
        const seq = ++this.#cropSeq
        const boxes = await Promise.all(frames.map(frame =>
            Promise.resolve(frame.getCropBox()).catch(() => null)))
        if (this.#cropSeq !== seq && slot === this.#activeSlot) return
        frames.forEach((frame, i) => {
            const box = boxes[i]
            if (box && box.width > 0 && box.height > 0) frame.cropBox = box
        })
    }
    #syncOverlayerStyle(frame) {
        const { overlayer, iframe, blank } = frame
        if (!overlayer || !iframe) return
        Object.assign(overlayer.element.style, {
            left: iframe.style.left || '0px',
            top: iframe.style.top || '0px',
            width: iframe.style.width,
            height: iframe.style.height,
            transform: iframe.style.transform,
            transformOrigin: 'top left',
            display: blank ? 'none' : 'block',
        })
    }
    #ensureOverlayer(frame) {
        if (!frame || frame.blank || !frame.iframe?.isConnected) return
        const doc = frame.iframe.contentDocument
        if (!doc) return
        if (!frame.overlayer) {
            this.dispatchEvent(new CustomEvent('create-overlayer', {
                detail: {
                    doc,
                    index: frame.index,
                    attach: overlayer => {
                        frame.overlayer = overlayer
                        frame.element.append(overlayer.element)
                        this.#syncOverlayerStyle(frame)
                    },
                },
            }))
        } else {
            this.#syncOverlayerStyle(frame)
            frame.overlayer.redraw()
        }
    }
    #renderSlot(slot, side = slot?.side, isActive = slot === this.#activeSlot) {
        if (!slot || !side) return { scale: this.#scale, readyPromise: Promise.resolve() }
        const left = slot.left ?? {}
        const right = slot.center ?? slot.right ?? {}
        const target = side === 'left' ? left : right
        const { width, height } = this.getBoundingClientRect()
        this.#lastViewportW = width
        this.#lastViewportH = height
        const portrait = this.spread !== 'both' && this.spread !== 'portrait'
            && height > width
        if (isActive) this.#portrait = portrait
        const leftCrop = this.#cropOf(left)
        const rightCrop = this.#cropOf(right)
        const targetCrop = this.#cropOf(target)
        const blankWidth = leftCrop?.width ?? rightCrop?.width ?? left.width ?? right.width ?? 0
        const blankHeight = leftCrop?.height ?? rightCrop?.height ?? left.height ?? right.height ?? 0

        const fitWidthDenom = portrait || slot.center
            ? (targetCrop?.width ?? blankWidth)
            : ((leftCrop?.width ?? blankWidth) + (rightCrop?.width ?? blankWidth))
        const rawFitWidth = fitWidthDenom > 0 && width > 0 ? width / fitWidthDenom : 1
        const scale = typeof this.#zoom === 'number' && !isNaN(this.#zoom)
            ? this.#zoom
            : (this.#zoom === 'fit-width'
                ? Math.min(FIT_WIDTH_MAX_SCALE, rawFitWidth)
                : (portrait || slot.center
                    ? Math.min(
                        width / (targetCrop?.width ?? blankWidth),
                        height / (targetCrop?.height ?? blankHeight))
                    : Math.min(
                        width / ((leftCrop?.width ?? blankWidth) + (rightCrop?.width ?? blankWidth)),
                        height / Math.max(
                            leftCrop?.height ?? blankHeight,
                            rightCrop?.height ?? blankHeight)))
            ) || 1

        slot.scale = scale
        slot.crop = this.#crop
        slot.zoomKey = String(this.#zoom ?? '')
        slot.viewportW = width
        slot.viewportH = height
        slot.side = side

        if (isActive) {
            const prevScale = this.#scale
            this.#scale = scale
            if (Math.abs(prevScale - scale) > 1e-4) {
                this.dispatchEvent(new CustomEvent('zoom-change', { detail: { scale } }))
            }
        }

        const renderPromises = []
        const transform = (frame, slotSide) => {
            const { element, iframe, width: fw, height: fh, blank, onZoom } = frame
            if (!iframe) return
            this.#applyPaperThemeToFrame(frame)
            const crop = this.#cropOf(frame)
            const visW = crop?.width ?? blankWidth
            const visH = crop?.height ?? blankHeight
            const cropX = crop?.x ?? 0
            const cropY = crop?.y ?? 0
            const frameW = fw ?? blankWidth
            const frameH = fh ?? blankHeight
            const iframeScale = onZoom ? scale : 1
            Object.assign(iframe.style, {
                position: 'absolute',
                left: `${-cropX * scale}px`,
                top: `${-cropY * scale}px`,
                width: `${frameW * iframeScale}px`,
                height: `${frameH * iframeScale}px`,
                transform: onZoom ? 'none' : `scale(${scale})`,
                transformOrigin: 'top left',
                display: blank ? 'none' : 'block',
            })
            const hidden = portrait && frame !== target
            const solo = slotSide === 'center' || portrait
            Object.assign(element.style, {
                position: 'relative',
                width: `${visW * scale}px`,
                height: `${visH * scale}px`,
                overflow: 'hidden',
                display: hidden ? 'none' : 'block',
                flexShrink: '0',
                marginBlock: 'auto',
                marginInlineStart: solo || slotSide === 'left' ? 'auto' : '0',
                marginInlineEnd: solo || slotSide === 'right' ? 'auto' : '0',
            })
            if (frame.overlayer) this.#syncOverlayerStyle(frame)
            if (blank || hidden) return
            if (onZoom) {
                const seq = (frame.zoomSeq = (frame.zoomSeq ?? 0) + 1)
                const task = Promise.resolve(onZoom({ doc: frame.iframe.contentDocument, scale }))
                    .then(rendered => {
                        if (rendered === false || frame.zoomSeq !== seq || !frame.iframe.isConnected) return
                        if (frame.element.style.display === 'none') return
                        this.#ensureOverlayer(frame)
                    })
                    .catch(e => console.error(e))
                renderPromises.push(task)
            } else {
                this.#ensureOverlayer(frame)
            }
        }
        if (slot.center) {
            transform(slot.center, 'center')
        } else {
            transform(left, 'left')
            transform(right, 'right')
        }
        const readyPromise = renderPromises.length
            ? Promise.all(renderPromises).then(() => undefined)
            : Promise.resolve()
        slot.readyPromise = readyPromise
        return { scale, readyPromise }
    }
    #render(side = this.#side) {
        if (!this.#activeSlot || !side) return
        this.#renderSlot(this.#activeSlot, side, true)
    }
    #slotMatchesCurrentConfig(slot) {
        if (!slot || !slot.container?.isConnected) return false
        const { width, height } = this.getBoundingClientRect()
        return slot.crop === this.#crop
            && slot.zoomKey === String(this.#zoom ?? '')
            && Math.abs((slot.viewportW ?? 0) - width) < 0.5
            && Math.abs((slot.viewportH ?? 0) - height) < 0.5
    }
    async #buildSpreadSlot(spreadIndex, side) {
        const spread = this.#spreads?.[spreadIndex]
        if (!spread) return null
        const container = document.createElement('div')
        const slot = {
            index: spreadIndex,
            container,
            left: null,
            right: null,
            center: null,
            side: side ?? 'center',
            scale: this.#scale,
            crop: this.#crop,
            zoomKey: String(this.#zoom ?? ''),
            viewportW: 0,
            viewportH: 0,
            readyPromise: Promise.resolve(),
        }
        this.#styleSlotHidden(slot)
        this.#root.append(container)
        try {
            if (spread.center) {
                const index = this.book.sections.indexOf(spread.center)
                const src = await spread.center?.load?.()
                slot.center = await this.#createFrame({ index, src }, container)
                slot.side = 'center'
            } else {
                const indexL = this.book.sections.indexOf(spread.left)
                const indexR = this.book.sections.indexOf(spread.right)
                const [srcL, srcR] = await Promise.all([
                    spread.left?.load?.(),
                    spread.right?.load?.(),
                ])
                slot.left = await this.#createFrame({ index: indexL, src: srcL }, container)
                slot.right = await this.#createFrame({ index: indexR, src: srcR }, container)
                slot.side = slot.left.blank ? 'right'
                    : slot.right.blank ? 'left' : (side ?? 'left')
            }
            await this.#ensureCropBoxesForSlot(slot)
            this.#renderSlot(slot, slot.side, false)
            return slot
        } catch (error) {
            this.#disposeSlot(slot)
            throw error
        }
    }
    async #getOrBuildSlot(spreadIndex, side) {
        const cached = this.#spreadCache.get(spreadIndex)
        if (cached && this.#slotMatchesCurrentConfig(cached)) {
            this.#spreadCache.delete(spreadIndex)
            if (side && !cached.center && cached.side !== side) {
                this.#renderSlot(cached, side, false)
            }
            return cached
        }
        if (cached) {
            this.#spreadCache.delete(spreadIndex)
            this.#disposeSlot(cached)
        }
        const inflight = this.#buildingCache.get(spreadIndex)
        if (inflight) {
            const built = await inflight
            if (built && this.#slotMatchesCurrentConfig(built)) {
                this.#spreadCache.delete(spreadIndex)
                if (side && !built.center && built.side !== side) {
                    this.#renderSlot(built, side, false)
                }
                return built
            }
        }
        const work = this.#buildSpreadSlot(spreadIndex, side)
        this.#buildingCache.set(spreadIndex, work)
        try {
            return await work
        } finally {
            if (this.#buildingCache.get(spreadIndex) === work) {
                this.#buildingCache.delete(spreadIndex)
            }
        }
    }
    #activateSlot(slot, reason) {
        const prev = this.#activeSlot
        if (prev && prev !== slot) {
            if (Math.abs(prev.index - slot.index) <= 1 && this.#slotMatchesCurrentConfig(prev)) {
                this.#styleSlotHidden(prev)
                const existing = this.#spreadCache.get(prev.index)
                if (existing && existing !== prev) this.#disposeSlot(existing)
                this.#spreadCache.set(prev.index, prev)
            } else {
                this.#disposeSlot(prev)
            }
        }
        this.#spreadCache.delete(slot.index)
        this.#activeSlot = slot
        this.#index = slot.index
        this.#left = slot.left
        this.#right = slot.right
        this.#center = slot.center
        this.#side = slot.side
        const prevScale = this.#scale
        this.#scale = slot.scale
        this.#styleSlotActive(slot)
        this.#applyPaperThemeToSlot(slot)
        if (Math.abs(prevScale - slot.scale) > 1e-4) {
            this.dispatchEvent(new CustomEvent('zoom-change', { detail: { scale: slot.scale } }))
        }
        this.#pruneCache(slot.index)
        this.scrollLeft = 0
        this.scrollTop = 0
        this.#reportLocation(reason)
        this.#preloadAdjacentSpreads(slot.index)
    }
    #goLeft() {
        if (this.#center || this.#left?.blank) return
        if (this.#portrait && this.#left?.element?.style?.display === 'none') {
            this.#side = 'left'
            this.#render()
            this.scrollLeft = 0
            this.scrollTop = 0
            this.#reportLocation('page')
            return true
        }
    }
    #goRight() {
        if (this.#center || this.#right?.blank) return
        if (this.#portrait && this.#right?.element?.style?.display === 'none') {
            this.#side = 'right'
            this.#render()
            this.scrollLeft = 0
            this.scrollTop = 0
            this.#reportLocation('page')
            return true
        }
    }
    #buildSpreads(book) {
        const { rendition } = book
        this.spread = this.#spreadAttr ?? rendition?.spread
        this.defaultViewport = rendition?.viewport

        const rtl = book.dir === 'rtl'
        const ltr = !rtl
        this.rtl = rtl

        if (this.spread === 'none')
            this.#spreads = book.sections.map(section => ({ center: section }))
        else this.#spreads = book.sections.reduce((arr, section, i) => {
            const last = arr[arr.length - 1]
            const { pageSpread } = section
            const newSpread = () => {
                const spread = {}
                arr.push(spread)
                return spread
            }
            if (pageSpread === 'center') {
                const spread = last.left || last.right ? newSpread() : last
                spread.center = section
            }
            else if (pageSpread === 'left') {
                const spread = last.center || last.left || ltr && i ? newSpread() : last
                spread.left = section
            }
            else if (pageSpread === 'right') {
                const spread = last.center || last.right || rtl && i ? newSpread() : last
                spread.right = section
            }
            else if (ltr) {
                if (last.center || last.right) newSpread().left = section
                else if (last.left || !i) last.right = section
                else last.left = section
            }
            else {
                if (last.center || last.left) newSpread().right = section
                else if (last.right || !i) last.left = section
                else last.right = section
            }
            return arr
        }, [{}])
    }
    open(book) {
        this.book = book
        this.#buildSpreads(book)
    }
    get index() {
        const spread = this.#spreads[this.#index]
        const section = spread?.center ?? (this.#side === 'left'
            ? spread.left ?? spread.right : spread.right ?? spread.left)
        return this.book.sections.indexOf(section)
    }
    #reportLocation(reason) {
        this.dispatchEvent(new CustomEvent('relocate', { detail:
            { reason, range: null, index: this.index, fraction: 0, size: 1 } }))
    }
    getSpreadOf(section) {
        const spreads = this.#spreads
        for (let index = 0; index < spreads.length; index++) {
            const { left, right, center } = spreads[index]
            if (left === section) return { index, side: 'left' }
            if (right === section) return { index, side: 'right' }
            if (center === section) return { index, side: 'center' }
        }
    }
    async goToSpread(index, side, reason) {
        if (index < 0 || index > this.#spreads.length - 1) return
        this.#cancelSwipeImmediate()
        if (index === this.#index && this.#activeSlot) {
            if (side) this.#side = side
            this.#render(side)
            return
        }
        const navSeq = ++this.#navSeq
        const hadActive = Boolean(this.#activeSlot)
        const slot = await this.#getOrBuildSlot(index, side)
        if (!slot) return
        if (navSeq !== this.#navSeq) {
            if (Math.abs(slot.index - this.#index) <= 1 && !this.#spreadCache.has(slot.index)) {
                this.#styleSlotHidden(slot)
                this.#spreadCache.set(slot.index, slot)
            } else {
                this.#disposeSlot(slot)
            }
            return
        }
        // Keep the current page on screen until the incoming canvas finishes rendering
        // so page turns never flash a blank background.
        if (hadActive) {
            await slot.readyPromise
            if (navSeq !== this.#navSeq) {
                if (Math.abs(slot.index - this.#index) <= 1 && !this.#spreadCache.has(slot.index)) {
                    this.#styleSlotHidden(slot)
                    this.#spreadCache.set(slot.index, slot)
                } else {
                    this.#disposeSlot(slot)
                }
                return
            }
        }
        this.#activateSlot(slot, reason)
    }
    #preloadAdjacentSpreads(currentIndex) {
        this.#cancelPreload()
        if (!this.#spreads || currentIndex < 0) return
        const targets = [
            { index: currentIndex + 1, side: this.rtl ? 'right' : 'left' },
            { index: currentIndex - 1, side: this.rtl ? 'left' : 'right' },
        ].filter(({ index }) => index >= 0 && index < this.#spreads.length)
        if (!targets.length) return

        const warmup = async () => {
            this.#preloadTimer = null
            for (const { index, side } of targets) {
                if (this.#index !== currentIndex || this.#swipe) return
                const existing = this.#spreadCache.get(index)
                if (existing && this.#slotMatchesCurrentConfig(existing)) continue
                if (this.#buildingCache.has(index)) continue
                try {
                    const work = this.#buildSpreadSlot(index, side)
                    this.#buildingCache.set(index, work)
                    const slot = await work
                    if (this.#buildingCache.get(index) === work) {
                        this.#buildingCache.delete(index)
                    }
                    if (!slot) continue
                    if (this.#index !== currentIndex || !this.#slotMatchesCurrentConfig(slot)) {
                        if (slot !== this.#activeSlot && slot !== this.#swipe?.incomingSlot) {
                            this.#disposeSlot(slot)
                        }
                        continue
                    }
                    await slot.readyPromise
                    if (this.#index !== currentIndex) {
                        if (slot !== this.#activeSlot && slot !== this.#swipe?.incomingSlot) {
                            this.#disposeSlot(slot)
                        }
                        continue
                    }
                    const old = this.#spreadCache.get(index)
                    if (old && old !== slot) this.#disposeSlot(old)
                    this.#spreadCache.set(index, slot)
                } catch {
                    // Best-effort prefetch; ignore transient cancellation errors.
                }
            }
        }
        if (typeof requestIdleCallback === 'function') {
            this.#preloadTimer = { id: requestIdleCallback(() => void warmup(), { timeout: 220 }), idle: true }
        } else {
            this.#preloadTimer = { id: setTimeout(() => void warmup(), 60), idle: false }
        }
    }
    #positionSwipeIncoming(swipe, offset) {
        const slot = swipe.incomingSlot
        if (!slot) return
        const x = swipe.forward ? swipe.width - offset : -swipe.width + offset
        Object.assign(slot.container.style, {
            position: 'absolute',
            top: '0',
            left: '0',
            width: '100%',
            height: '100%',
            minWidth: '100%',
            minHeight: '100%',
            overflow: 'hidden',
            visibility: 'visible',
            pointerEvents: 'none',
            zIndex: '1',
            transition: '',
            willChange: 'transform',
            transform: `translate3d(${x}px, 0, 0)`,
        })
    }
    startSwipe(forward, width) {
        this.#cancelSwipeImmediate()
        if (!this.#activeSlot || width <= 0) return false
        const step = this.rtl ? (forward ? -1 : 1) : (forward ? 1 : -1)
        const targetIndex = this.#index + step
        const targetSide = forward
            ? (this.rtl ? 'right' : 'left')
            : (this.rtl ? 'left' : 'right')
        const hasTarget = targetIndex >= 0 && targetIndex < (this.#spreads?.length ?? 0)
        const activeSlot = this.#activeSlot
        this.#cancelPreload()
        if (this.style) this.style.overflow = 'hidden'
        activeSlot.container.style.transition = ''
        activeSlot.container.style.willChange = 'transform'
        activeSlot.container.style.zIndex = '2'

        const swipe = {
            forward,
            width,
            hasTarget,
            targetIndex,
            targetSide,
            activeSlot,
            incomingSlot: null,
            incomingPromise: null,
            progress: 0,
            settled: false,
        }
        this.#swipe = swipe

        if (hasTarget) {
            const cached = this.#spreadCache.get(targetIndex)
            if (cached && this.#slotMatchesCurrentConfig(cached)) {
                this.#spreadCache.delete(targetIndex)
                swipe.incomingSlot = cached
                swipe.incomingPromise = Promise.resolve(cached)
                this.#positionSwipeIncoming(swipe, 0)
            } else {
                const promise = this.#getOrBuildSlot(targetIndex, targetSide)
                    .then(slot => {
                        if (!slot) return null
                        if (this.#swipe !== swipe) {
                            if (Math.abs(slot.index - this.#index) <= 1 && !this.#spreadCache.has(slot.index)) {
                                this.#styleSlotHidden(slot)
                                this.#spreadCache.set(slot.index, slot)
                            } else if (slot !== this.#activeSlot) {
                                this.#disposeSlot(slot)
                            }
                            return null
                        }
                        swipe.incomingSlot = slot
                        if (!swipe.settled) {
                            this.#positionSwipeIncoming(swipe, swipe.progress * swipe.width)
                        }
                        return slot
                    })
                    .catch(() => null)
                swipe.incomingPromise = promise
            }
        }
        return true
    }
    moveSwipe(progress) {
        const swipe = this.#swipe
        if (!swipe || swipe.settled) return
        const clamped = Math.min(1, Math.max(0, progress))
        swipe.progress = clamped
        const rawOffset = clamped * swipe.width
        const offset = swipe.hasTarget
            ? rawOffset
            : Math.min(SWIPE_BOUNDARY_MAX_PX, rawOffset * SWIPE_BOUNDARY_DAMPING)
        const signed = swipe.forward ? -offset : offset
        swipe.activeSlot.container.style.transform = `translate3d(${signed}px, 0, 0)`
        if (swipe.hasTarget && swipe.incomingSlot) {
            const incomingX = swipe.forward ? swipe.width - offset : -swipe.width + offset
            swipe.incomingSlot.container.style.transform = `translate3d(${incomingX}px, 0, 0)`
        }
    }
    async cancelSwipe(velocityPxPerMs = 0) {
        const swipe = this.#swipe
        if (!swipe || swipe.settled) return
        swipe.settled = true
        const towardVelocity = Number.isFinite(velocityPxPerMs) ? -velocityPxPerMs : 0
        const { duration, easing } = resolveSwipeSettle(swipe.progress, swipe.width, towardVelocity)
        const transition = `transform ${duration}ms ${easing}`
        swipe.activeSlot.container.style.transition = transition
        swipe.activeSlot.container.style.transform = 'translate3d(0px, 0, 0)'
        if (swipe.incomingSlot) {
            const offX = swipe.forward ? swipe.width : -swipe.width
            swipe.incomingSlot.container.style.transition = transition
            swipe.incomingSlot.container.style.transform = `translate3d(${offX}px, 0, 0)`
        }
        await waitForTransformTransition(swipe.activeSlot.container, duration + 40)
        if (this.#swipe !== swipe) return
        this.#finishSwipeCleanup(swipe, false)
    }
    async commitSwipe(velocityPxPerMs = 0) {
        const swipe = this.#swipe
        if (!swipe || swipe.settled) return false
        if (!swipe.hasTarget) {
            await this.cancelSwipe(velocityPxPerMs)
            return false
        }
        swipe.settled = true
        if (!swipe.incomingSlot && swipe.incomingPromise) {
            const loaded = await swipe.incomingPromise
            if (this.#swipe !== swipe) return false
            if (loaded) {
                swipe.incomingSlot = loaded
                this.#positionSwipeIncoming(swipe, swipe.progress * swipe.width)
                // Force style flush so the incoming slot animates smoothly from its drag offset.
                void loaded.container.offsetWidth
            }
        }
        if (!swipe.incomingSlot) {
            this.#finishSwipeCleanup(swipe, false)
            return false
        }
        const remaining = Math.max(0, 1 - swipe.progress)
        const { duration, easing } = resolveSwipeSettle(remaining, swipe.width, velocityPxPerMs)
        const transition = `transform ${duration}ms ${easing}`
        const outX = swipe.forward ? -swipe.width : swipe.width
        swipe.activeSlot.container.style.transition = transition
        swipe.activeSlot.container.style.transform = `translate3d(${outX}px, 0, 0)`
        swipe.incomingSlot.container.style.transition = transition
        swipe.incomingSlot.container.style.transform = 'translate3d(0px, 0, 0)'

        await Promise.all([
            waitForTransformTransition(swipe.activeSlot.container, duration + 40),
            swipe.incomingSlot.readyPromise,
        ])
        if (this.#swipe !== swipe) return false
        this.#finishSwipeCleanup(swipe, true)
        return true
    }
    #finishSwipeCleanup(swipe, committed) {
        this.#swipe = null
        if (this.style) this.style.overflow = ''
        if (committed && swipe.incomingSlot) {
            this.#activateSlot(swipe.incomingSlot, 'page')
            return
        }
        if (swipe.activeSlot === this.#activeSlot) {
            this.#styleSlotActive(swipe.activeSlot)
        }
        if (swipe.incomingSlot && swipe.incomingSlot !== this.#activeSlot) {
            this.#styleSlotHidden(swipe.incomingSlot)
            this.#spreadCache.set(swipe.incomingSlot.index, swipe.incomingSlot)
            this.#pruneCache(this.#index)
        }
        if (this.#index >= 0) this.#preloadAdjacentSpreads(this.#index)
    }
    #cancelSwipeImmediate() {
        const swipe = this.#swipe
        if (!swipe) return
        this.#swipe = null
        if (this.style) this.style.overflow = ''
        if (swipe.activeSlot === this.#activeSlot) {
            this.#styleSlotActive(swipe.activeSlot)
        }
        if (swipe.incomingSlot && swipe.incomingSlot !== this.#activeSlot) {
            this.#styleSlotHidden(swipe.incomingSlot)
            this.#spreadCache.set(swipe.incomingSlot.index, swipe.incomingSlot)
        }
    }
    async select(target) {
        await this.goTo(target)
        // TODO
    }
    async goTo(target) {
        const { book } = this
        const resolved = await target
        const section = book.sections[resolved.index]
        if (!section) return
        const { index, side } = this.getSpreadOf(section)
        await this.goToSpread(index, side)
    }
    async next() {
        const s = this.rtl ? this.#goLeft() : this.#goRight()
        if (!s) return this.goToSpread(this.#index + 1, this.rtl ? 'right' : 'left', 'page')
    }
    async prev() {
        const s = this.rtl ? this.#goRight() : this.#goLeft()
        if (!s) return this.goToSpread(this.#index - 1, this.rtl ? 'left' : 'right', 'page')
    }
    getContents() {
        return [this.#center, this.#left, this.#right]
            .filter(frame => frame && !frame.blank && frame.iframe?.contentDocument)
            .map(frame => ({
                index: frame.index,
                overlayer: frame.overlayer,
                doc: frame.iframe.contentDocument,
            }))
    }
    destroy() {
        this.#observer.unobserve(this)
        this.#clearAllSlots()
    }
}

customElements.define('foliate-fxl', FixedLayout)
