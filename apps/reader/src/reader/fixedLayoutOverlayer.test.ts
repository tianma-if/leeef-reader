import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Listener = (event: { detail?: unknown }) => void

class FakeElement {
  tagName: string
  style: Record<string, string> = {}
  attributes = new Map<string, string>()
  children: FakeElement[] = []
  parentNode: FakeElement | null = null
  listeners = new Map<string, Listener[]>()
  contentDocument: unknown = null
  #src = ''

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase()
  }

  get isConnected() {
    return this.parentNode !== null
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value)
  }

  getAttribute(name: string) {
    return this.attributes.get(name) ?? null
  }

  append(...nodes: FakeElement[]) {
    for (const node of nodes) {
      node.parentNode = this
      this.children.push(node)
    }
  }

  replaceChildren(...nodes: FakeElement[]) {
    for (const child of this.children) child.parentNode = null
    this.children = []
    this.append(...nodes)
  }

  addEventListener(type: string, fn: Listener) {
    const list = this.listeners.get(type) ?? []
    list.push(fn)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, fn: Listener) {
    const list = this.listeners.get(type)
    if (!list) return
    const idx = list.indexOf(fn)
    if (idx >= 0) list.splice(idx, 1)
  }

  dispatchEvent(event: { type: string; detail?: unknown }) {
    for (const fn of [...(this.listeners.get(event.type) ?? [])]) fn(event)
    return true
  }

  set src(value: string) {
    this.#src = value
    if (value) {
      queueMicrotask(() => {
        const cssVars = new Map<string, string>()
        this.contentDocument = {
          documentElement: {
            localName: 'html',
            dataset: {} as Record<string, string>,
            style: {
              setProperty: (k: string, v: string) => cssVars.set(k, v),
              getPropertyValue: (k: string) => cssVars.get(k) ?? '',
            },
          },
          querySelector: (selector: string) =>
            selector === 'meta[name="viewport"]'
              ? { getAttribute: () => 'width=600, height=800' }
              : null,
        }
        this.dispatchEvent({ type: 'load' })
      })
    }
  }

  get src() {
    return this.#src
  }
}

class FakeShadowRoot extends FakeElement {
  adoptedStyleSheets: unknown[] = []
  constructor() {
    super('#shadow-root')
  }
  get isConnected() {
    return true
  }
}

describe('FixedLayout overlayer lifecycle', () => {
  const originals = new Map<string, unknown>()
  const setGlobal = (key: string, value: unknown) => {
    const g = globalThis as Record<string, unknown>
    if (!originals.has(key)) originals.set(key, g[key])
    g[key] = value
  }

  beforeEach(() => {
    setGlobal('CSSStyleSheet', class { replaceSync() {} })
    setGlobal('ResizeObserver', class { observe() {} unobserve() {} })
    setGlobal('CustomEvent', class {
      type: string
      detail: unknown
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type
        this.detail = init?.detail
      }
    })
    setGlobal('document', {
      createElement: (tag: string) => new FakeElement(tag),
    })
    setGlobal('customElements', {
      define: () => {},
    })
    setGlobal('HTMLElement', class {
      #listeners = new Map<string, Listener[]>()
      style: Record<string, string> = {}
      scrollLeft = 0
      scrollTop = 0
      attachShadow() {
        return new FakeShadowRoot()
      }
      getBoundingClientRect() {
        return { width: 400, height: 800 }
      }
      addEventListener(type: string, fn: Listener) {
        const list = this.#listeners.get(type) ?? []
        list.push(fn)
        this.#listeners.set(type, list)
      }
      dispatchEvent(event: { type: string; detail?: unknown }) {
        for (const fn of [...(this.#listeners.get(event.type) ?? [])]) fn(event)
        return true
      }
    })
  })

  afterEach(() => {
    const g = globalThis as Record<string, unknown>
    for (const [key, value] of originals.entries()) g[key] = value
    originals.clear()
  })

  it('attaches Overlayer after async PDF onZoom completes, exposes it in getContents, and redraws on zoom', async () => {
    const modulePath = `../../public/vendor/foliate-js/fixed-layout.js?t=${Date.now()}`
    const { FixedLayout } = (await import(/* @vite-ignore */ modulePath)) as {
      FixedLayout: new () => {
        open: (book: unknown) => void
        goTo: (target: { index: number }) => Promise<void>
        getContents: () => { index: number; overlayer: unknown; doc: unknown }[]
        attributeChangedCallback: (name: string, oldVal: unknown, newVal: string) => void
        addEventListener: (type: string, fn: Listener) => void
      }
    }

    let resolveZoom!: (rendered: boolean) => void
    const onZoom = vi.fn(
      () => new Promise<boolean>((resolve) => { resolveZoom = resolve }),
    )
    const redraw = vi.fn()
    const overlayerEl = new FakeElement('svg')
    const overlayer = { element: overlayerEl, redraw }
    const createdEvents: { index: number; doc: unknown }[] = []

    const fxl = new FixedLayout()
    fxl.addEventListener('create-overlayer', (event) => {
      const detail = event.detail as { index: number; doc: unknown; attach: (o: unknown) => void }
      createdEvents.push({ index: detail.index, doc: detail.doc })
      detail.attach(overlayer)
    })

    fxl.open({
      rendition: { layout: 'pre-paginated' },
      sections: [
        { id: 0, load: async () => ({ src: 'blob:pdf-page-1', onZoom }) },
      ],
    })

    await fxl.goTo({ index: 0 })

    // Blank left spread iframe must be excluded, and page 0 is awaiting onZoom before overlayer attaches.
    expect(fxl.getContents()).toHaveLength(1)
    expect(fxl.getContents()[0].index).toBe(0)
    expect(fxl.getContents()[0].overlayer).toBeNull()
    expect(createdEvents).toHaveLength(0)

    // Finish initial PDF render -> Overlayer is created, mounted, styled, and returned by getContents().
    resolveZoom(true)
    await Promise.resolve()
    await Promise.resolve()

    expect(createdEvents).toHaveLength(1)
    expect(createdEvents[0].index).toBe(0)
    expect(fxl.getContents()).toEqual([
      { index: 0, overlayer, doc: createdEvents[0].doc },
    ])
    expect(overlayerEl.parentNode).not.toBeNull()
    expect(overlayerEl.parentNode?.style.position).toBe('relative')
    expect(overlayerEl.style.transform).toBe('none')
    expect(redraw).not.toHaveBeenCalled()

    // Zoom change -> onZoom runs again, then existing Overlayer is redrawn without re-creating it.
    fxl.attributeChangedCallback('zoom', 'fit-page', '1.5')
    expect(onZoom).toHaveBeenCalledTimes(2)
    resolveZoom(true)
    await Promise.resolve()
    await Promise.resolve()

    expect(createdEvents).toHaveLength(1)
    expect(redraw).toHaveBeenCalledTimes(1)
    expect(overlayerEl.style.width).toBe('900px')
    expect(overlayerEl.style.height).toBe('1200px')
  })

  it('attaches Overlayer immediately for non-PDF fixed-layout frames without onZoom', async () => {
    const modulePath = `../../public/vendor/foliate-js/fixed-layout.js?t=${Date.now()}-epub`
    const { FixedLayout } = (await import(/* @vite-ignore */ modulePath)) as {
      FixedLayout: new () => {
        open: (book: unknown) => void
        goTo: (target: { index: number }) => Promise<void>
        getContents: () => { index: number; overlayer: unknown; doc: unknown }[]
        addEventListener: (type: string, fn: Listener) => void
      }
    }

    const overlayerEl = new FakeElement('svg')
    const overlayer = { element: overlayerEl, redraw: vi.fn() }
    const fxl = new FixedLayout()
    fxl.addEventListener('create-overlayer', (event) => {
      const detail = event.detail as { attach: (o: unknown) => void }
      detail.attach(overlayer)
    })

    fxl.open({
      rendition: { layout: 'pre-paginated', spread: 'none' },
      sections: [{ id: 0, load: async () => 'blob:fxl-page-1' }],
    })

    await fxl.goTo({ index: 0 })

    expect(fxl.getContents()).toHaveLength(1)
    expect(fxl.getContents()[0].index).toBe(0)
    expect(fxl.getContents()[0].overlayer).toBe(overlayer)
    expect(overlayerEl.style.transform).toMatch(/^scale\(/)
  })

  it('crops PDF white margins, keeps overlayer aligned, emits zoom-change, and toggles single/double spread', async () => {
    const modulePath = `../../public/vendor/foliate-js/fixed-layout.js?t=${Date.now()}-crop`
    const { FixedLayout } = (await import(/* @vite-ignore */ modulePath)) as {
      FixedLayout: new () => {
        scale: number
        index: number
        getBoundingClientRect: () => { width: number; height: number }
        open: (book: unknown) => void
        goTo: (target: { index: number }) => Promise<void>
        getContents: () => { index: number; overlayer: unknown; doc: unknown }[]
        attributeChangedCallback: (name: string, oldVal: unknown, newVal: string) => void
        addEventListener: (type: string, fn: Listener) => void
      }
    }

    const onZoom = vi.fn(() => Promise.resolve(true))
    const getCropBox = vi.fn(async () => ({ x: 60, y: 80, width: 480, height: 640 }))
    const overlayerEl = new FakeElement('svg')
    const overlayer = { element: overlayerEl, redraw: vi.fn() }
    const zoomEvents: number[] = []

    const fxl = new FixedLayout()
    // Simulate a 960x720 desktop landscape viewport.
    fxl.getBoundingClientRect = () => ({ width: 960, height: 720 })
    fxl.addEventListener('zoom-change', (event) => {
      zoomEvents.push((event.detail as { scale: number }).scale)
    })
    fxl.addEventListener('create-overlayer', (event) => {
      const detail = event.detail as { attach: (o: unknown) => void }
      detail.attach(overlayer)
    })

    fxl.open({
      rendition: { layout: 'pre-paginated', spread: 'none' },
      sections: [
        { id: 0, load: async () => ({ src: 'blob:pdf-page-1', onZoom, getCropBox }) },
        { id: 1, load: async () => ({ src: 'blob:pdf-page-2', onZoom, getCropBox }) },
      ],
    })
    fxl.attributeChangedCallback('spread', null, 'none')
    fxl.attributeChangedCallback('crop', null, 'auto')
    fxl.attributeChangedCallback('zoom', null, 'fit-width')

    await fxl.goTo({ index: 0 })
    await Promise.resolve()
    await Promise.resolve()

    // Single-page fit-width against 480px cropped width on 960px viewport -> scale 2.0.
    expect(getCropBox).toHaveBeenCalledTimes(1)
    expect(fxl.scale).toBe(2)
    expect(zoomEvents[zoomEvents.length - 1]).toBe(2)
    // Wrapper clips to cropped dimensions (480*2 x 640*2), centered safely via auto margins.
    expect(overlayerEl.parentNode?.style.width).toBe('960px')
    expect(overlayerEl.parentNode?.style.height).toBe('1280px')
    expect(overlayerEl.parentNode?.style.marginInlineStart).toBe('auto')
    expect(overlayerEl.parentNode?.style.marginInlineEnd).toBe('auto')
    // Both iframe and overlayer shift by -crop.x*scale, -crop.y*scale so highlights align pixel-for-pixel.
    expect(overlayerEl.style.left).toBe('-120px')
    expect(overlayerEl.style.top).toBe('-160px')
    expect(overlayerEl.style.width).toBe('1200px')
    expect(overlayerEl.style.height).toBe('1600px')

    // Disabling crop restores full 600px width -> 960/600 = 1.6 and resets offset to 0px.
    fxl.attributeChangedCallback('crop', 'auto', 'none')
    await Promise.resolve()
    await Promise.resolve()
    expect(fxl.scale).toBe(1.6)
    expect(overlayerEl.style.left).toBe('0px')
    expect(overlayerEl.style.top).toBe('0px')

    // Ultrawide viewport caps automatic fit-width scale at 2.2 so pages don't blow up.
    fxl.getBoundingClientRect = () => ({ width: 2560, height: 1440 })
    fxl.attributeChangedCallback('zoom', 'fit-width', 'fit-width')
    expect(fxl.scale).toBe(2.2)

    // Switching to two-page spread preserves current index and fits two pages across 960px.
    fxl.getBoundingClientRect = () => ({ width: 960, height: 720 })
    fxl.attributeChangedCallback('spread', 'none', 'auto')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(fxl.index).toBe(0)
    expect(fxl.scale).toBe(0.8)
  })

  it('keeps the outgoing spread visible until incoming onZoom finishes, blends paper theme, and commits two-page swipe cleanly', async () => {
    const modulePath = `../../public/vendor/foliate-js/fixed-layout.js?t=${Date.now()}-doublebuf`
    const { FixedLayout } = (await import(/* @vite-ignore */ modulePath)) as {
      FixedLayout: new () => {
        index: number
        open: (book: unknown) => void
        goTo: (target: { index: number }) => Promise<void>
        next: () => Promise<void>
        startSwipe: (forward: boolean, width: number) => boolean
        moveSwipe: (progress: number) => void
        commitSwipe: () => Promise<boolean>
        getContents: () => { index: number; overlayer: unknown; doc: { documentElement: { dataset: Record<string, string>; style: { getPropertyValue: (k: string) => string } } } }[]
        attributeChangedCallback: (name: string, oldVal: unknown, newVal: string) => void
        addEventListener: (type: string, fn: Listener) => void
      }
    }

    const pendingZooms: (() => void)[] = []
    const makeSection = (id: number, defer = false) => ({
      id,
      load: async () => ({
        src: `blob:pdf-page-${id}`,
        onZoom: defer
          ? () => new Promise<boolean>((resolve) => { pendingZooms.push(() => resolve(true)) })
          : () => Promise.resolve(true),
      }),
    })

    const fxl = new FixedLayout()
    fxl.attributeChangedCallback('paper-bg', null, '#d6dbbd')
    fxl.attributeChangedCallback('paper-dark', null, 'false')
    fxl.open({
      rendition: { layout: 'pre-paginated', spread: 'none' },
      sections: [makeSection(0, false), makeSection(1, true), makeSection(2, false)],
    })

    await fxl.goTo({ index: 0 })
    expect(fxl.index).toBe(0)
    expect(fxl.getContents()[0].doc.documentElement.dataset.pdfTheme).toBe('tinted')
    expect(fxl.getContents()[0].doc.documentElement.style.getPropertyValue('--pdf-paper-bg')).toBe('#d6dbbd')

    // Turning from page 0 -> page 1 keeps page 0 active until page 1's onZoom finishes (no blank flash).
    const turnPromise = fxl.next()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(fxl.index).toBe(0)
    expect(fxl.getContents()[0].index).toBe(0)

    while (pendingZooms.length) pendingZooms.shift()!()
    await turnPromise
    expect(fxl.index).toBe(1)
    expect(fxl.getContents()[0].index).toBe(1)

    // Interactive two-page swipe from page 1 -> page 2 commits atomically and emits relocate.
    const relocated: number[] = []
    fxl.addEventListener('relocate', (event) => {
      relocated.push((event.detail as { index: number }).index)
    })
    expect(fxl.startSwipe(true, 400)).toBe(true)
    fxl.moveSwipe(0.5)
    const committed = await fxl.commitSwipe()
    expect(committed).toBe(true)
    expect(fxl.index).toBe(2)
    expect(relocated).toEqual([2])

    // Switching to dark paper theme updates the active document immediately.
    fxl.attributeChangedCallback('paper-bg', '#d6dbbd', '#121212')
    fxl.attributeChangedCallback('paper-dark', 'false', 'true')
    expect(fxl.getContents()[0].doc.documentElement.dataset.pdfTheme).toBe('dark')
  })
})
