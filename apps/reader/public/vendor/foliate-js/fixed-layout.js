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

export class FixedLayout extends HTMLElement {
    static observedAttributes = ['zoom', 'spread', 'crop']
    #root = this.attachShadow({ mode: 'closed' })
    #observer = new ResizeObserver(() => this.#render())
    #spreads
    #index = -1
    defaultViewport
    spread
    #spreadAttr = null
    #crop = false
    #cropSeq = 0
    #portrait = false
    #left
    #right
    #center
    #side
    #zoom
    #scale = 1
    constructor() {
        super()

        const sheet = new CSSStyleSheet()
        this.#root.adoptedStyleSheets = [sheet]
        sheet.replaceSync(`:host {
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
                this.#render()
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
                if (this.#side) {
                    if (nextCrop) void this.#ensureCropBoxes().then(() => this.#render())
                    else this.#render()
                }
                break
            }
        }
    }
    async #createFrame({ index, src: srcOption }) {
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
        this.#root.append(element)
        if (!src) return { blank: true, element, iframe }
        return new Promise(resolve => {
            iframe.addEventListener('load', () => {
                const doc = iframe.contentDocument
                this.dispatchEvent(new CustomEvent('load', { detail: { doc, index } }))
                const { width, height } = getViewport(doc, this.defaultViewport)
                resolve({
                    index,
                    element, iframe,
                    width: parseFloat(width),
                    height: parseFloat(height),
                    onZoom,
                    getCropBox,
                    cropBox: null,
                    overlayer: null,
                    zoomSeq: 0,
                })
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
    async #ensureCropBoxes() {
        if (!this.#crop) return
        const frames = [this.#center, this.#left, this.#right]
            .filter(frame => frame && !frame.blank && frame.getCropBox && !frame.cropBox)
        if (!frames.length) return
        const seq = ++this.#cropSeq
        const boxes = await Promise.all(frames.map(frame =>
            Promise.resolve(frame.getCropBox()).catch(() => null)))
        if (this.#cropSeq !== seq) return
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
    #render(side = this.#side) {
        if (!side) return
        const left = this.#left ?? {}
        const right = this.#center ?? this.#right ?? {}
        const target = side === 'left' ? left : right
        const { width, height } = this.getBoundingClientRect()
        const portrait = this.spread !== 'both' && this.spread !== 'portrait'
            && height > width
        this.#portrait = portrait
        const leftCrop = this.#cropOf(left)
        const rightCrop = this.#cropOf(right)
        const targetCrop = this.#cropOf(target)
        const blankWidth = leftCrop?.width ?? rightCrop?.width ?? left.width ?? right.width ?? 0
        const blankHeight = leftCrop?.height ?? rightCrop?.height ?? left.height ?? right.height ?? 0

        const fitWidthDenom = portrait || this.#center
            ? (targetCrop?.width ?? blankWidth)
            : ((leftCrop?.width ?? blankWidth) + (rightCrop?.width ?? blankWidth))
        const rawFitWidth = fitWidthDenom > 0 && width > 0 ? width / fitWidthDenom : 1
        const scale = typeof this.#zoom === 'number' && !isNaN(this.#zoom)
            ? this.#zoom
            : (this.#zoom === 'fit-width'
                ? Math.min(FIT_WIDTH_MAX_SCALE, rawFitWidth)
                : (portrait || this.#center
                    ? Math.min(
                        width / (targetCrop?.width ?? blankWidth),
                        height / (targetCrop?.height ?? blankHeight))
                    : Math.min(
                        width / ((leftCrop?.width ?? blankWidth) + (rightCrop?.width ?? blankWidth)),
                        height / Math.max(
                            leftCrop?.height ?? blankHeight,
                            rightCrop?.height ?? blankHeight)))
            ) || 1

        const prevScale = this.#scale
        this.#scale = scale
        if (Math.abs(prevScale - scale) > 1e-4) {
            this.dispatchEvent(new CustomEvent('zoom-change', { detail: { scale } }))
        }

        const transform = (frame, slot) => {
            let { element, iframe, width, height, blank, onZoom } = frame
            if (!iframe) return
            const crop = this.#cropOf(frame)
            const visW = crop?.width ?? blankWidth
            const visH = crop?.height ?? blankHeight
            const cropX = crop?.x ?? 0
            const cropY = crop?.y ?? 0
            const frameW = width ?? blankWidth
            const frameH = height ?? blankHeight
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
            const solo = slot === 'center' || portrait
            Object.assign(element.style, {
                position: 'relative',
                width: `${visW * scale}px`,
                height: `${visH * scale}px`,
                overflow: 'hidden',
                display: hidden ? 'none' : 'block',
                flexShrink: '0',
                marginBlock: 'auto',
                marginInlineStart: solo || slot === 'left' ? 'auto' : '0',
                marginInlineEnd: solo || slot === 'right' ? 'auto' : '0',
            })
            if (frame.overlayer) this.#syncOverlayerStyle(frame)
            if (blank || hidden) return
            if (onZoom) {
                const seq = (frame.zoomSeq = (frame.zoomSeq ?? 0) + 1)
                Promise.resolve(onZoom({ doc: frame.iframe.contentDocument, scale }))
                    .then(rendered => {
                        if (rendered === false || frame.zoomSeq !== seq || !frame.iframe.isConnected) return
                        if (frame.element.style.display === 'none') return
                        this.#ensureOverlayer(frame)
                    })
                    .catch(e => console.error(e))
            } else {
                this.#ensureOverlayer(frame)
            }
        }
        if (this.#center) {
            transform(this.#center, 'center')
        } else {
            transform(left, 'left')
            transform(right, 'right')
        }
    }
    async #showSpread({ left, right, center, side }) {
        this.#cropSeq++
        this.#root.replaceChildren()
        this.#left = null
        this.#right = null
        this.#center = null
        if (center) {
            this.#center = await this.#createFrame(center)
            this.#side = 'center'
            await this.#ensureCropBoxes()
            this.#render()
        } else {
            this.#left = await this.#createFrame(left)
            this.#right = await this.#createFrame(right)
            this.#side = this.#left.blank ? 'right'
                : this.#right.blank ? 'left' : side
            await this.#ensureCropBoxes()
            this.#render()
        }
        this.scrollLeft = 0
        this.scrollTop = 0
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
        if (index === this.#index) {
            if (side) this.#side = side
            this.#render(side)
            return
        }
        this.#index = index
        const spread = this.#spreads[index]
        if (spread.center) {
            const index = this.book.sections.indexOf(spread.center)
            const src = await spread.center?.load?.()
            await this.#showSpread({ center: { index, src } })
        } else {
            const indexL = this.book.sections.indexOf(spread.left)
            const indexR = this.book.sections.indexOf(spread.right)
            const srcL = await spread.left?.load?.()
            const srcR = await spread.right?.load?.()
            const left = { index: indexL, src: srcL }
            const right = { index: indexR, src: srcR }
            await this.#showSpread({ left, right, side })
        }
        this.#reportLocation(reason)
        this.#preloadAdjacentSpread(index)
    }
    #preloadAdjacentSpread(currentIndex) {
        const nextIndex = currentIndex + 1
        const spread = this.#spreads?.[nextIndex]
        if (!spread) return
        const sections = [spread.center, spread.left, spread.right].filter(Boolean)
        const warmup = () => {
            if (this.#index !== currentIndex) return
            for (const section of sections) {
                Promise.resolve(section.load?.())
                    .then(loaded => {
                        if (this.#crop && loaded && typeof loaded === 'object') {
                            void loaded.getCropBox?.()
                        }
                    })
                    .catch(() => undefined)
            }
        }
        if (typeof requestIdleCallback === 'function') requestIdleCallback(warmup, { timeout: 300 })
        else setTimeout(warmup, 80)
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
    }
}

customElements.define('foliate-fxl', FixedLayout)
