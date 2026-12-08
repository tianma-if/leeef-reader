import { beforeAll, describe, expect, it } from 'vitest'

type SnapArgs = {
  start: number
  offset: number
  boundsBefore: number
  boundsAfter: number
  pages: number
  size: number
  velocity?: number
  rtl?: boolean
}

let resolveSnapPage: (args: SnapArgs) => number
let sampleTouchVelocity: (
  samples: { x: number; y: number; t: number }[],
  now: number,
  windowMs?: number,
) => { vx: number; vy: number }
let getVisibleRange: (
  doc: unknown,
  start: number,
  end: number,
  mapRect: (rect: { left: number; right: number }) => { left: number; right: number },
) => { startContainer: unknown; endContainer: unknown }
let restoreLockedPaginatedScroll: (args: {
  container?: { scrollLeft: number; scrollTop: number } | null
  viewElement?: { scrollLeft: number; scrollTop: number } | null
  doc?: {
    documentElement?: { scrollLeft: number; scrollTop: number } | null
    body?: { scrollLeft: number; scrollTop: number } | null
  } | null
  scrollProp: 'scrollLeft' | 'scrollTop'
  lockedOffset: number | null
}) => boolean

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>
  if (!g.NodeFilter) {
    g.NodeFilter = {
      SHOW_ELEMENT: 1,
      SHOW_TEXT: 4,
      SHOW_CDATA_SECTION: 8,
      FILTER_ACCEPT: 1,
      FILTER_REJECT: 2,
      FILTER_SKIP: 3,
    }
  }
  if (!g.HTMLElement) {
    g.HTMLElement = class {}
  }
  const paginatorModule = '../../public/vendor/foliate-js/paginator.js'
  const mod = (await import(/* @vite-ignore */ paginatorModule)) as {
    resolveSnapPage: typeof resolveSnapPage
    sampleTouchVelocity: typeof sampleTouchVelocity
    getVisibleRange: typeof getVisibleRange
    restoreLockedPaginatedScroll: typeof restoreLockedPaginatedScroll
  }
  resolveSnapPage = mod.resolveSnapPage
  sampleTouchVelocity = mod.sampleTouchVelocity
  getVisibleRange = mod.getVisibleRange
  restoreLockedPaginatedScroll = mod.restoreLockedPaginatedScroll
})

describe('paginator swipe physics', () => {
  it('preserves flick velocity across the recent window even if the last frame decelerated', () => {
    const { vx } = sampleTouchVelocity(
      [
        { x: 300, y: 200, t: 0 },
        { x: 280, y: 200, t: 25 },
        { x: 255, y: 200, t: 55 },
        { x: 254, y: 200, t: 75 },
        { x: 254, y: 200, t: 85 },
      ],
      85,
    )
    expect(vx).toBeGreaterThan(0.45)
  })

  it('zeros velocity when the finger pauses before lifting', () => {
    const { vx } = sampleTouchVelocity(
      [
        { x: 300, y: 200, t: 0 },
        { x: 250, y: 200, t: 60 },
        { x: 250, y: 200, t: 220 },
      ],
      220,
    )
    expect(vx).toBe(0)
  })

  it('turns on a light thumb flick without requiring half the screen', () => {
    expect(
      resolveSnapPage({
        start: 780 + 36,
        offset: 780,
        boundsBefore: 390,
        boundsAfter: 390,
        pages: 6,
        size: 390,
        velocity: 0.25,
      }),
    ).toBe(3)
  })

  it('turns on a relaxed 80px swipe even when release velocity is zero', () => {
    expect(
      resolveSnapPage({
        start: 780 + 80,
        offset: 780,
        boundsBefore: 390,
        boundsAfter: 390,
        pages: 6,
        size: 390,
        velocity: 0,
      }),
    ).toBe(3)
  })

  it('snaps back on tiny jitter or when pulled back toward origin', () => {
    expect(
      resolveSnapPage({
        start: 780 + 16,
        offset: 780,
        boundsBefore: 390,
        boundsAfter: 390,
        pages: 6,
        size: 390,
        velocity: 0.5,
      }),
    ).toBe(2)

    expect(
      resolveSnapPage({
        start: 780 + 95,
        offset: 780,
        boundsBefore: 390,
        boundsAfter: 390,
        pages: 6,
        size: 390,
        velocity: -0.25,
      }),
    ).toBe(2)
  })

  it('supports backward turns, RTL, and respects chapter/book bounds', () => {
    // Backward swipe
    expect(
      resolveSnapPage({
        start: 780 - 40,
        offset: 780,
        boundsBefore: 390,
        boundsAfter: 390,
        pages: 6,
        size: 390,
        velocity: -0.25,
      }),
    ).toBe(1)

    // RTL forward swipe (negative scroll offset, negative velocity moves to next page)
    expect(
      resolveSnapPage({
        start: 780 + 36,
        offset: -780,
        boundsBefore: 390,
        boundsAfter: 390,
        pages: 6,
        size: 390,
        velocity: -0.25,
        rtl: true,
      }),
    ).toBe(3)

    // At book start (boundsBefore = 0)
    expect(
      resolveSnapPage({
        start: 390 - 80,
        offset: 390,
        boundsBefore: 0,
        boundsAfter: 390,
        pages: 6,
        size: 390,
        velocity: -0.4,
      }),
    ).toBe(1)
  })

  it('binary-searches long monotonic chapters in getVisibleRange without scanning every block', () => {
    let rectCalls = 0
    const children = Array.from({ length: 400 }, (_, index) => {
      const page = Math.floor(index / 4)
      const left = page * 400 + 20
      const right = page * 400 + 380
      return {
        nodeType: 1,
        localName: 'p',
        index,
        children: [],
        getBoundingClientRect() {
          rectCalls++
          return { left, right }
        },
      }
    })
    const doc = {
      body: { children },
      createTreeWalker: () => ({ nextNode: () => null }),
      createRange: () => ({
        startContainer: null as unknown,
        endContainer: null as unknown,
        setStart(node: unknown) { this.startContainer = node },
        setEnd(node: unknown) { this.endContainer = node },
      }),
    }
    const range = getVisibleRange(doc, 20_000, 20_400, (r) => r)
    expect((range.startContainer as { index: number }).index).toBe(200)
    expect((range.endContainer as { index: number }).index).toBe(203)
    expect(rectCalls).toBeLessThan(60)
  })

  it('restores unauthorized WebView selection auto-scroll drift in paginated mode', () => {
    const container = { scrollLeft: 1950 + 80, scrollTop: 12 }
    const viewElement = { scrollLeft: 24, scrollTop: 0 }
    const doc = {
      documentElement: { scrollLeft: 40, scrollTop: 4 },
      body: { scrollLeft: 16, scrollTop: 0 },
    }
    const restored = restoreLockedPaginatedScroll({
      container,
      viewElement,
      doc,
      scrollProp: 'scrollLeft',
      lockedOffset: 1950,
    })
    expect(restored).toBe(true)
    expect(container).toEqual({ scrollLeft: 1950, scrollTop: 0 })
    expect(viewElement).toEqual({ scrollLeft: 0, scrollTop: 0 })
    expect(doc.documentElement).toEqual({ scrollLeft: 0, scrollTop: 0 })
    expect(doc.body).toEqual({ scrollLeft: 0, scrollTop: 0 })

    expect(
      restoreLockedPaginatedScroll({
        container,
        viewElement,
        doc,
        scrollProp: 'scrollLeft',
        lockedOffset: 1950,
      }),
    ).toBe(false)
  })
})
