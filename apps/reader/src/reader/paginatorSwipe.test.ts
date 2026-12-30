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
  fingerTravel?: number
}

let resolveSnapPage: (args: SnapArgs) => number
let resolveSnapAnimation: (args: {
  distance: number
  size: number
  velocity?: number
}) => { duration: number; easing: string }
let readTranslateOffset: (transform: string, vertical?: boolean) => number | null
let resolveCrossChapterPeer: (args: {
  page: number
  pages: number
  dragDelta: number
  size: number
  rtl?: boolean
  nextIndex?: number | null
  prevIndex?: number | null
}) => { dir: 1 | -1; index: number; chapterShift: number; peerDelta: number } | null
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
    resolveSnapAnimation: typeof resolveSnapAnimation
    readTranslateOffset: typeof readTranslateOffset
    resolveCrossChapterPeer: typeof resolveCrossChapterPeer
    sampleTouchVelocity: typeof sampleTouchVelocity
    getVisibleRange: typeof getVisibleRange
    restoreLockedPaginatedScroll: typeof restoreLockedPaginatedScroll
  }
  resolveSnapPage = mod.resolveSnapPage
  resolveSnapAnimation = mod.resolveSnapAnimation
  readTranslateOffset = mod.readTranslateOffset
  resolveCrossChapterPeer = mod.resolveCrossChapterPeer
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

  it('matches settle animation duration and cubic-bezier initial slope to finger release velocity', () => {
    const idle = resolveSnapAnimation({ distance: 300, size: 390, velocity: 0 })
    const fast = resolveSnapAnimation({ distance: 300, size: 390, velocity: 4.0 })
    const extreme = resolveSnapAnimation({ distance: 300, size: 390, velocity: 12.0 })

    expect(idle.duration).toBe(185)
    expect(idle.easing).toBe('cubic-bezier(0.25, 0.375, 0.32, 1)')
    expect(fast.duration).toBeLessThan(idle.duration)
    expect(fast.duration).toBe(150)
    expect(fast.easing).toBe('cubic-bezier(0.25, 0.5, 0.32, 1)')
    expect(extreme.duration).toBe(85)
    // Clamped slope never exceeds y1 = 1 (monotonic, zero overshoot).
    const match = extreme.easing.match(/^cubic-bezier\(([^,]+), ([^,]+), ([^,]+), ([^)]+)\)$/)
    expect(match).not.toBeNull()
    expect(Number(match![2])).toBeLessThanOrEqual(1)
  })

  it('extracts translate offsets from 2D and 3D computed transform matrices for smooth interrupt catch', () => {
    expect(readTranslateOffset('none')).toBeNull()
    expect(readTranslateOffset('matrix(1, 0, 0, 1, -142.5, 18)', false)).toBe(-142.5)
    expect(readTranslateOffset('matrix(1, 0, 0, 1, -142.5, 18)', true)).toBe(18)
    expect(readTranslateOffset('matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 210, -44, 0, 1)', false)).toBe(210)
    expect(readTranslateOffset('matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 210, -44, 0, 1)', true)).toBe(-44)
  })

  it('preserves light-flick sensitivity after slop subtraction without letting reversed drags over-commit', () => {
    // 26px total finger flick -> 20px visual drag after 6px slop subtraction: still commits.
    expect(
      resolveSnapPage({
        start: 780 + 20,
        offset: 780,
        boundsBefore: 390,
        boundsAfter: 390,
        pages: 6,
        size: 390,
        velocity: 0.3,
        fingerTravel: 26,
      }),
    ).toBe(3)

    // Large fingerTravel hint cannot exceed visualTravel + 6px slop cap.
    expect(
      resolveSnapPage({
        start: 780 + 10,
        offset: 780,
        boundsBefore: 390,
        boundsAfter: 390,
        pages: 6,
        size: 390,
        velocity: 0.5,
        fingerTravel: 90,
      }),
    ).toBe(2)
  })

  it('resolves pixel-adjacent cross-chapter peer offsets for LTR, RTL, and single-page chapters', () => {
    // LTR last content page (page 4 of 6) dragging forward 100px -> next chapter enters from +300px
    expect(
      resolveCrossChapterPeer({
        page: 4,
        pages: 6,
        dragDelta: 100,
        size: 400,
        rtl: false,
        nextIndex: 8,
        prevIndex: 6,
      }),
    ).toEqual({
      dir: 1,
      index: 8,
      chapterShift: 400,
      peerDelta: -300,
    })

    // LTR first content page (page 1) dragging backward -100px -> prev chapter enters from -300px
    expect(
      resolveCrossChapterPeer({
        page: 1,
        pages: 6,
        dragDelta: -100,
        size: 400,
        rtl: false,
        nextIndex: 8,
        prevIndex: 6,
      }),
    ).toEqual({
      dir: -1,
      index: 6,
      chapterShift: -400,
      peerDelta: 300,
    })

    // RTL last content page dragging forward (negative dragDelta) -> next chapter enters from -300px
    expect(
      resolveCrossChapterPeer({
        page: 4,
        pages: 6,
        dragDelta: -100,
        size: 400,
        rtl: true,
        nextIndex: 8,
        prevIndex: 6,
      }),
    ).toEqual({
      dir: 1,
      index: 8,
      chapterShift: -400,
      peerDelta: 300,
    })

    // Single-page chapter (pages = 3, page = 1) selects next or prev depending on drag sign
    expect(
      resolveCrossChapterPeer({
        page: 1,
        pages: 3,
        dragDelta: 50,
        size: 400,
        nextIndex: 2,
        prevIndex: 0,
      })?.index,
    ).toBe(2)
    expect(
      resolveCrossChapterPeer({
        page: 1,
        pages: 3,
        dragDelta: -50,
        size: 400,
        nextIndex: 2,
        prevIndex: 0,
      })?.index,
    ).toBe(0)

    // Middle page or missing neighbor returns null
    expect(
      resolveCrossChapterPeer({
        page: 2,
        pages: 6,
        dragDelta: 100,
        size: 400,
        nextIndex: 8,
        prevIndex: 6,
      }),
    ).toBeNull()
    expect(
      resolveCrossChapterPeer({
        page: 4,
        pages: 6,
        dragDelta: 100,
        size: 400,
        nextIndex: null,
        prevIndex: 6,
      }),
    ).toBeNull()
  })
})
