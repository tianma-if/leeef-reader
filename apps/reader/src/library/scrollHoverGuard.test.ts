import { describe, expect, it } from 'vitest'
import { createScrollHoverGuard } from './scrollHoverGuard'

describe('scrollHoverGuard', () => {
  it('suppresses hover immediately on wheel when scrollable and keeps it suppressed across pauses', () => {
    const guard = createScrollHoverGuard({ settleMs: 120, releasePx: 6 })

    expect(guard.isSuppressed()).toBe(false)
    expect(guard.onWheel(100, 200, 300, true)).toBe(true)

    // Synthetic pointermove at the exact same position after a long pause must not flash hover back on.
    expect(guard.onPointerMove(500, 200, 300)).toBe(true)

    // Another wheel tick in the opposite direction keeps hover suppressed cleanly.
    expect(guard.onWheel(600, 201, 300, true)).toBe(true)
    expect(guard.isSuppressed()).toBe(true)
  })

  it('ignores wheel events when the container cannot scroll', () => {
    const guard = createScrollHoverGuard()
    expect(guard.onWheel(100, 200, 300, false)).toBe(false)
    expect(guard.isSuppressed()).toBe(false)
  })

  it('ignores mouse micro-jitter during and after wheel scrolling', () => {
    const guard = createScrollHoverGuard({ settleMs: 120, releasePx: 6 })

    guard.onWheel(100, 200, 300, true)
    // Micro-jitter during settle window stays suppressed.
    expect(guard.onPointerMove(150, 210, 300)).toBe(true)
    // Next wheel event re-anchors at current pointer coordinates.
    expect(guard.onWheel(180, 210, 300, true)).toBe(true)
    // Tiny 3px twitch after scrolling stops must not release hover.
    expect(guard.onPointerMove(400, 213, 300)).toBe(true)
  })

  it('releases hover once scrolling has settled and pointer moves intentionally', () => {
    const guard = createScrollHoverGuard({ settleMs: 120, releasePx: 6 })

    guard.onWheel(100, 200, 300, true)
    guard.onScroll(140)

    // Still within settle window (200 - 140 = 60 < 120): stays suppressed.
    expect(guard.onPointerMove(200, 220, 300)).toBe(true)

    // After settle window (300 - 140 = 160 >= 120) and moved 20px >= 6px: releases hover.
    expect(guard.onPointerMove(300, 220, 300)).toBe(false)
    expect(guard.isSuppressed()).toBe(false)
  })

  it('waits for real movement after keyboard or scrollbar scroll without prior pointer coordinates', () => {
    const guard = createScrollHoverGuard({ settleMs: 120, releasePx: 6 })

    expect(guard.onScroll(100)).toBe(true)
    // First pointermove after settle sets the anchor without immediately flashing hover.
    expect(guard.onPointerMove(300, 400, 250)).toBe(true)
    // Subsequent movement >= 6px releases hover.
    expect(guard.onPointerMove(320, 408, 250)).toBe(false)
  })

  it('ignores touch pointermove events', () => {
    const guard = createScrollHoverGuard({ settleMs: 120, releasePx: 6 })

    guard.onScroll(100)
    expect(guard.onPointerMove(300, 100, 100, 'touch')).toBe(true)
    expect(guard.onPointerMove(350, 200, 200, 'touch')).toBe(true)
  })
})
