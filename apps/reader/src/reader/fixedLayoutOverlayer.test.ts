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

  dispatchEvent(event: { type: string; detail?: unknown }) {
    for (const fn of [...(this.listeners.get(event.type) ?? [])]) fn(event)
    return true
  }

  set src(value: string) {
    this.#src = value
    if (value) {
      queueMicrotask(() => {
        this.contentDocument = {
          documentElement: { localName: 'html' },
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
})
