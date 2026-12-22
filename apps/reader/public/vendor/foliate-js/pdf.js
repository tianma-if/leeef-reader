import * as CFI from './epubcfi.js'
import {
    buildReflowChunks,
    extractPageLines,
    findChunkForPage,
    hasReflowableText,
    parseOriginalPdfPageFromCfi,
    parsePdfReflowCfiRange,
    renderChunkHtml,
} from './pdf-reflow.js'

const pdfjsPath = path => new URL(`vendor/pdfjs/${path}`, import.meta.url).toString()

import './vendor/pdfjs/pdf.mjs'
const pdfjsLib = globalThis.pdfjsLib
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsPath('pdf.worker.mjs')

const fetchText = async url => await (await fetch(url)).text()

// https://raw.githubusercontent.com/mozilla/pdf.js/refs/tags/v5.5.207/web/text_layer_builder.css
const textLayerBuilderCSS = await fetchText(pdfjsPath('text_layer_builder.css'))

// https://raw.githubusercontent.com/mozilla/pdf.js/refs/tags/v5.5.207/web/annotation_layer_builder.css
const annotationLayerBuilderCSS = await fetchText(pdfjsPath('annotation_layer_builder.css'))

const renderStates = new WeakMap()

const hideOffscreenCanvases = () => {
    // hide "offscreen" canvases appended to document when rendering text layer
    // https://github.com/mozilla/pdf.js/blob/642b9a5ae67ef642b9a8808fd9efd447e8c350e2/web/pdf_viewer.css#L51-L58
    for (const canvas of document.querySelectorAll('.hiddenCanvasElement'))
        Object.assign(canvas.style, {
            position: 'absolute',
            top: '0',
            left: '0',
            width: '0',
            height: '0',
            display: 'none',
        })
}

const isCancelledError = error =>
    error?.name === 'RenderingCancelledException' || error?.name === 'AbortException'

const isDetached = doc => {
    const frame = doc.defaultView?.frameElement
    return Boolean(frame && !frame.isConnected)
}

const MAX_CANVAS_PIXELS = 16_777_216
const CROP_DETECT_MAX_DIM = 280
const CROP_DETECT_MIN_SCALE = 0.15
const CROP_DETECT_MAX_SCALE = 0.25
const CROP_PADDING_PT = 8
const CROP_COLOR_THRESHOLD = 24
const CROP_MIN_WIDTH_RATIO = 0.55
const CROP_MIN_HEIGHT_RATIO = 0.6
const CROP_MIN_SAVING_RATIO = 0.04
const REFLOW_FALLBACK_IMAGE_MAX_DIM = 1280

const detectCropBox = async page => {
    const base = page.getViewport({ scale: 1 })
    const full = { x: 0, y: 0, width: base.width, height: base.height }
    if (base.width <= 0 || base.height <= 0) return full

    const maxDim = Math.max(base.width, base.height)
    const scale = Math.min(
        CROP_DETECT_MAX_SCALE,
        Math.max(CROP_DETECT_MIN_SCALE, CROP_DETECT_MAX_DIM / maxDim),
    )
    const viewport = page.getViewport({ scale })
    const w = Math.max(1, Math.ceil(viewport.width))
    const h = Math.max(1, Math.ceil(viewport.height))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return full

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    try {
        await page.render({ canvasContext: ctx, viewport }).promise
    } catch (error) {
        if (isCancelledError(error)) return full
        throw error
    }
    const { data } = ctx.getImageData(0, 0, w, h)
    canvas.width = 0
    canvas.height = 0

    const ix = Math.min(2, w - 1)
    const iy = Math.min(2, h - 1)
    const sampleCoords = [
        [ix, iy],
        [Math.max(0, w - 1 - ix), iy],
        [ix, Math.max(0, h - 1 - iy)],
        [Math.max(0, w - 1 - ix), Math.max(0, h - 1 - iy)],
    ]
    const samples = sampleCoords.map(([x, y]) => {
        const o = (y * w + x) * 4
        return [data[o], data[o + 1], data[o + 2]]
    })
    let bestGroup = [samples[0]]
    for (const s of samples) {
        const group = samples.filter(t =>
            Math.abs(s[0] - t[0]) + Math.abs(s[1] - t[1]) + Math.abs(s[2] - t[2]) <= CROP_COLOR_THRESHOLD)
        if (group.length > bestGroup.length) bestGroup = group
    }
    if (bestGroup.length < 3) return full
    const bgR = bestGroup.reduce((sum, s) => sum + s[0], 0) / bestGroup.length
    const bgG = bestGroup.reduce((sum, s) => sum + s[1], 0) / bestGroup.length
    const bgB = bestGroup.reduce((sum, s) => sum + s[2], 0) / bestGroup.length

    const colHits = new Uint16Array(w)
    const rowHits = new Uint16Array(h)
    for (let y = 0; y < h; y++) {
        let offset = y * w * 4
        for (let x = 0; x < w; x++) {
            const diff = Math.abs(data[offset] - bgR)
                + Math.abs(data[offset + 1] - bgG)
                + Math.abs(data[offset + 2] - bgB)
            if (diff > CROP_COLOR_THRESHOLD) {
                colHits[x]++
                rowHits[y]++
            }
            offset += 4
        }
    }

    const findBounds = (hits, minHits) => {
        let first = -1
        let last = -1
        for (let i = 0; i < hits.length; i++) {
            if (hits[i] >= minHits) {
                if (first === -1) first = i
                last = i
            }
        }
        return first === -1 ? null : [first, last]
    }
    const xBounds = findBounds(colHits, 2) ?? findBounds(colHits, 1)
    const yBounds = findBounds(rowHits, 2) ?? findBounds(rowHits, 1)
    if (!xBounds || !yBounds) return full

    let left = Math.max(0, xBounds[0] / scale - CROP_PADDING_PT)
    let right = Math.min(base.width, (xBounds[1] + 1) / scale + CROP_PADDING_PT)
    let top = Math.max(0, yBounds[0] / scale - CROP_PADDING_PT)
    let bottom = Math.min(base.height, (yBounds[1] + 1) / scale + CROP_PADDING_PT)

    const minW = base.width * CROP_MIN_WIDTH_RATIO
    if (right - left < minW) {
        const cx = (left + right) / 2
        left = Math.max(0, Math.min(base.width - minW, cx - minW / 2))
        right = Math.min(base.width, left + minW)
    }
    const minH = base.height * CROP_MIN_HEIGHT_RATIO
    if (bottom - top < minH) {
        const cy = (top + bottom) / 2
        top = Math.max(0, Math.min(base.height - minH, cy - minH / 2))
        bottom = Math.min(base.height, top + minH)
    }

    const width = right - left
    const height = bottom - top
    if (
        width >= base.width * (1 - CROP_MIN_SAVING_RATIO)
        && height >= base.height * (1 - CROP_MIN_SAVING_RATIO)
    ) {
        return full
    }
    return { x: left, y: top, width, height }
}

const render = async (page, doc, zoom) => {
    const baseViewport = page.getViewport({ scale: 1 })
    const deviceDpr = devicePixelRatio || 1
    const basePixels = baseViewport.width * baseViewport.height * zoom * zoom
    const dpr = basePixels > 0
        ? Math.max(0.5, Math.min(deviceDpr, Math.sqrt(MAX_CANVAS_PIXELS / basePixels)))
        : deviceDpr
    let state = renderStates.get(doc)
    if (!state) {
        state = {
            seq: 0,
            zoom: null,
            dpr: null,
            renderTask: null,
            textLayer: null,
            textReady: false,
            promise: null,
        }
        renderStates.set(doc, state)
    }
    if (state.promise && state.dpr === dpr && state.zoom !== null && Math.abs(state.zoom - zoom) < 1e-4) {
        return state.promise
    }

    const seq = ++state.seq
    state.zoom = zoom
    state.dpr = dpr
    state.renderTask?.cancel?.()
    if (!state.textReady) state.textLayer?.cancel?.()

    const run = (async () => {
        const scale = zoom * dpr
        const viewport = page.getViewport({ scale })

        // the canvas must be in the `PDFDocument`'s `ownerDocument`
        // (`globalThis.document` by default); that's where the fonts are loaded
        const canvas = document.createElement('canvas')
        canvas.height = viewport.height
        canvas.width = viewport.width
        const canvasContext = canvas.getContext('2d')
        const renderTask = page.render({ canvasContext, viewport })
        state.renderTask = renderTask
        try {
            await renderTask.promise
        } catch (error) {
            if (isCancelledError(error)) return false
            throw error
        } finally {
            if (state.renderTask === renderTask) state.renderTask = null
        }
        if (state.seq !== seq || isDetached(doc)) return false
        // Apply scale transform atomically with canvas swap so existing content
        // never briefly jumps to the wrong size while the new bitmap renders.
        doc.documentElement.style.transform = `scale(${1 / dpr})`
        doc.documentElement.style.transformOrigin = 'top left'
        doc.documentElement.style.setProperty('--scale-factor', scale)
        doc.querySelector('#canvas')?.replaceChildren(doc.adoptNode(canvas))

        const container = doc.querySelector('.textLayer')
        if (container) {
            if (state.textReady && state.textLayer && container.childElementCount > 0) {
                state.textLayer.update({ viewport })
                hideOffscreenCanvases()
            } else {
                const textContentSource = await page.streamTextContent()
                if (state.seq !== seq || isDetached(doc)) return false
                container.replaceChildren()
                const textLayer = new pdfjsLib.TextLayer({
                    textContentSource,
                    container, viewport,
                })
                state.textLayer = textLayer
                try {
                    await textLayer.render()
                } catch (error) {
                    if (isCancelledError(error)) return false
                    throw error
                }
                if (state.seq !== seq || isDetached(doc)) return false
                hideOffscreenCanvases()

                // fix text selection
                // https://github.com/mozilla/pdf.js/blob/642b9a5ae67ef642b9a8808fd9efd447e8c350e2/web/text_layer_builder.js#L105-L107
                const endOfContent = doc.createElement('div')
                endOfContent.className = 'endOfContent'
                container.append(endOfContent)
                // TODO: this only works in Firefox; see https://github.com/mozilla/pdf.js/pull/17923
                container.onpointerdown = () => container.classList.add('selecting')
                container.onpointerup = () => container.classList.remove('selecting')
                state.textReady = true
            }
        }

        const div = doc.querySelector('.annotationLayer')
        if (div) {
            const annotations = await page.getAnnotations()
            if (state.seq !== seq || isDetached(doc)) return false
            div.replaceChildren()
            const linkService = {
                goToDestination: () => {},
                getDestinationHash: dest => JSON.stringify(dest),
                addLinkAttributes: (link, url) => link.href = url,
            }
            await new pdfjsLib.AnnotationLayer({ page, viewport, div, linkService })
                .render({ annotations })
        }
        return state.seq === seq && !isDetached(doc)
    })()

    state.promise = run.catch(error => {
        if (state.seq === seq) {
            state.zoom = null
            state.promise = null
        }
        throw error
    })
    return state.promise
}

const renderPage = async (page, getImageBlob) => {
    const viewport = page.getViewport({ scale: 1 })
    if (getImageBlob) {
        const canvas = document.createElement('canvas')
        canvas.height = viewport.height
        canvas.width = viewport.width
        const canvasContext = canvas.getContext('2d')
        await page.render({ canvasContext, viewport }).promise
        return new Promise(resolve => canvas.toBlob(resolve))
    }
    const src = URL.createObjectURL(new Blob([`
        <!DOCTYPE html>
        <html lang="en">
        <meta charset="utf-8">
        <meta name="viewport" content="width=${viewport.width}, height=${viewport.height}">
        <style>
        html, body {
            margin: 0;
            padding: 0;
            background: var(--pdf-paper-bg, #ffffff);
        }
        #canvas canvas {
            display: block;
        }
        html[data-pdf-theme="tinted"] #canvas canvas {
            mix-blend-mode: multiply;
        }
        html[data-pdf-theme="dark"] #canvas canvas {
            filter: invert(1) hue-rotate(180deg) brightness(0.88) contrast(0.95);
            mix-blend-mode: lighten;
        }
        /*
        https://github.com/mozilla/pdf.js/commit/bd05b255fabfc313b194bfe9a17ccded4d90fb5a
        */
        :root {
          --user-unit: 1;
          --total-scale-factor: calc(var(--scale-factor) * var(--user-unit));
          --scale-round-x: 1px;
          --scale-round-y: 1px;
        }
        ${textLayerBuilderCSS}
        ${annotationLayerBuilderCSS}
        </style>
        <div id="canvas"></div>
        <div class="textLayer"></div>
        <div class="annotationLayer"></div>
    `], { type: 'text/html' }))
    const onZoom = ({ doc, scale }) => render(page, doc, scale)
    let cropBoxPromise
    const getCropBox = () => (cropBoxPromise ??= detectCropBox(page).catch(() => ({
        x: 0, y: 0, width: viewport.width, height: viewport.height,
    })))
    return { src, onZoom, getCropBox }
}

const makeTOCItem = item => ({
    label: item.title,
    href: JSON.stringify(item.dest),
    subitems: item.items.length ? item.items.map(makeTOCItem) : null,
})

const renderFallbackPageImage = async page => {
    const base = page.getViewport({ scale: 1 })
    const maxDim = Math.max(base.width, base.height) || 1
    const scale = Math.min(2, REFLOW_FALLBACK_IMAGE_MAX_DIM / maxDim)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(viewport.width))
    canvas.height = Math.max(1, Math.ceil(viewport.height))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport }).promise
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88))
    canvas.width = 0
    canvas.height = 0
    return blob ? URL.createObjectURL(blob) : null
}

const readPdfSourceRange = async (source, begin, end) => {
    if (typeof source?.readRange === 'function') {
        return await source.readRange(begin, end)
    }
    return await source.slice(begin, end).arrayBuffer()
}

export const makePDF = async (file, options = {}) => {
    const transport = new pdfjsLib.PDFDataRangeTransport(file.size, [])
    let aborted = false
    transport.abort = () => {
        aborted = true
    }
    transport.requestDataRange = (begin, end) => {
        readPdfSourceRange(file, begin, end)
            .then(chunk => {
                if (!aborted) transport.onDataRange(begin, chunk)
            })
            .catch(error => {
                console.error('PDF range read failed', { begin, end, error })
                if (!aborted) transport.onDataRange(begin, new ArrayBuffer(0))
            })
    }
    const pdf = await pdfjsLib.getDocument({
        range: transport,
        rangeChunkSize: 65536,
        cMapUrl: pdfjsPath('cmaps/'),
        standardFontDataUrl: pdfjsPath('standard_fonts/'),
        isEvalSupported: false,
    }).promise

    const canReflow = await hasReflowableText(pdf)
    const useReflow = Boolean(options?.reflow && canReflow)
    const createdUrls = new Set()

    const book = {
        rendition: useReflow
            ? { layout: 'reflowable' }
            : { layout: 'pre-paginated', spread: 'none' },
        pdfMode: useReflow ? 'reflow' : 'original',
        pdfCanReflow: canReflow,
        pdfNumPages: pdf.numPages,
    }

    const { metadata, info } = await pdf.getMetadata() ?? {}
    // TODO: for better results, parse `metadata.getRaw()`
    book.metadata = {
        title: metadata?.get('dc:title') ?? info?.Title,
        author: metadata?.get('dc:creator') ?? info?.Author,
        contributor: metadata?.get('dc:contributor'),
        description: metadata?.get('dc:description') ?? info?.Subject,
        language: metadata?.get('dc:language'),
        publisher: metadata?.get('dc:publisher'),
        subject: metadata?.get('dc:subject'),
        identifier: metadata?.get('dc:identifier'),
        source: metadata?.get('dc:source'),
        rights: metadata?.get('dc:rights'),
    }

    const outline = await pdf.getOutline()
    book.toc = outline?.map(makeTOCItem)

    const resolveDestToPageIndex = async href => {
        const parsed = JSON.parse(href)
        const dest = typeof parsed === 'string'
            ? await pdf.getDestination(parsed) : parsed
        return await pdf.getPageIndex(dest[0])
    }

    book.isExternal = uri => /^\w+:/i.test(uri)
    book.getCover = async () => renderPage(await pdf.getPage(1), true)

    if (useReflow) {
        const chapterStartPages = []
        if (Array.isArray(outline)) {
            await Promise.all(outline.map(async item => {
                if (!item?.dest) return
                try {
                    const dest = typeof item.dest === 'string'
                        ? await pdf.getDestination(item.dest)
                        : item.dest
                    if (dest?.[0]) {
                        const pageIdx = await pdf.getPageIndex(dest[0])
                        if (Number.isInteger(pageIdx)) chapterStartPages.push(pageIdx)
                    }
                } catch {
                    // Ignore invalid outline entries.
                }
            }))
        }
        const chunks = buildReflowChunks(pdf.numPages, chapterStartPages)
        const htmlCache = new Map()
        const urlCache = new Map()

        const buildChunkHtmlFor = async chunk => {
            const cached = htmlCache.get(chunk.index)
            if (cached) return cached
            const work = (async () => {
                const rawPages = []
                for (let pageIndex = chunk.startPage; pageIndex <= chunk.endPage; pageIndex++) {
                    const page = await pdf.getPage(pageIndex + 1)
                    const viewport = page.getViewport({ scale: 1 })
                    const textContent = await page.getTextContent()
                    const lines = extractPageLines(textContent?.items ?? [], viewport)
                    const nonWsChars = lines.reduce(
                        (sum, l) => sum + l.text.replace(/\s+/g, '').length,
                        0,
                    )
                    let fallbackImageUrl = null
                    if (nonWsChars < 10) {
                        fallbackImageUrl = await renderFallbackPageImage(page).catch(() => null)
                        if (fallbackImageUrl) createdUrls.add(fallbackImageUrl)
                    }
                    rawPages.push({
                        pageIndex,
                        width: viewport.width,
                        height: viewport.height,
                        lines,
                        fallbackImageUrl,
                    })
                }
                return renderChunkHtml(rawPages, { lang: book.metadata.language || '' })
            })()
            htmlCache.set(chunk.index, work)
            return work
        }

        book.sections = chunks.map(chunk => ({
            id: chunk.index,
            cfi: `epubcfi(/6/${(chunk.index + 1) * 2}[pdf-reflow-${chunk.startPage}-${chunk.endPage}])`,
            load: async () => {
                const cached = urlCache.get(chunk.index)
                if (cached) return cached
                const html = await buildChunkHtmlFor(chunk)
                const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
                createdUrls.add(url)
                urlCache.set(chunk.index, url)
                return url
            },
            createDocument: async () => {
                const html = await buildChunkHtmlFor(chunk)
                return new DOMParser().parseFromString(html, 'text/html')
            },
            size: chunk.pageCount * 1500,
        }))

        book.resolvePdfPage = pageIndex => {
            const clamped = Math.max(0, Math.min(pdf.numPages - 1, pageIndex))
            const chunk = findChunkForPage(chunks, clamped)
            return {
                index: chunk ? chunk.index : 0,
                anchor: doc => doc.getElementById(`pdf-page-${clamped}`) ?? doc.documentElement,
            }
        }
        book.resolveHref = async href => {
            const pageIndex = await resolveDestToPageIndex(href)
            return book.resolvePdfPage(pageIndex)
        }
        book.splitTOCHref = async href => {
            const pageIndex = await resolveDestToPageIndex(href)
            const chunk = findChunkForPage(chunks, pageIndex)
            return [chunk ? chunk.index : 0, `pdf-page-${pageIndex}`]
        }
        book.getTOCFragment = (doc, id) =>
            (id ? doc.getElementById(id) : null) ?? doc.documentElement
        book.resolveCFI = cfi => {
            const originalPage = parseOriginalPdfPageFromCfi(cfi)
            if (originalPage !== null) {
                return book.resolvePdfPage(originalPage)
            }
            const parts = CFI.parse(cfi)
            const rawIndex = CFI.fake.toIndex((parts.parent ?? parts).shift())
            const index = Math.max(0, Math.min(chunks.length - 1, rawIndex))
            const anchor = doc => CFI.toRange(doc, parts)
            return { index, anchor }
        }
    } else {
        const cache = new Map()
        book.sections = Array.from({ length: pdf.numPages }).map((_, i) => ({
            id: i,
            load: async () => {
                const cached = cache.get(i)
                if (cached) return cached
                const url = await renderPage(await pdf.getPage(i + 1))
                if (url?.src) createdUrls.add(url.src)
                cache.set(i, url)
                return url
            },
            size: 1000,
        }))
        book.resolvePdfPage = pageIndex => ({
            index: Math.max(0, Math.min(pdf.numPages - 1, pageIndex)),
        })
        book.resolveHref = async href => {
            const index = await resolveDestToPageIndex(href)
            return { index }
        }
        book.splitTOCHref = async href => {
            const index = await resolveDestToPageIndex(href)
            return [index, null]
        }
        book.getTOCFragment = doc => doc.documentElement
        book.resolveCFI = cfi => {
            const reflowRange = parsePdfReflowCfiRange(cfi)
            if (reflowRange) {
                return book.resolvePdfPage(reflowRange.startPage)
            }
            const parts = CFI.parse(cfi)
            const rawIndex = CFI.fake.toIndex((parts.parent ?? parts).shift())
            const index = Math.max(0, Math.min(pdf.numPages - 1, rawIndex))
            const anchor = doc => CFI.toRange(doc, parts)
            return { index, anchor }
        }
    }

    book.destroy = () => {
        for (const url of createdUrls) {
            try { URL.revokeObjectURL(url) } catch { /* ignore */ }
        }
        createdUrls.clear()
        return pdf.destroy()
    }
    return book
}
