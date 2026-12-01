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
  }
  resolveSnapPage = mod.resolveSnapPage
  sampleTouchVelocity = mod.sampleTouchVelocity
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
})
