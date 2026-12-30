import { describe, expect, it } from 'vitest'
import { resolveSettleMotion, settleDuration, shouldCommitTurn, zoneOf } from './turnCommit'
import {
  createTurnGestureIntent,
  shouldClaimTurnGesture,
} from './turnGestureArena'

describe('zoneOf', () => {
  it('splits the page into edge turn and center chrome', () => {
    expect(zoneOf(0.1)).toBe('left')
    expect(zoneOf(0.5)).toBe('center')
    expect(zoneOf(0.9)).toBe('right')
  })
})

describe('shouldCommitTurn', () => {
  it('commits a relaxed drag past the distance threshold without flick speed', () => {
    expect(shouldCommitTurn(0.22, 0, 390)).toBe(true)
    expect(shouldCommitTurn(0.12, 0, 390)).toBe(false)
  })

  it('commits a short light flick and ignores tiny jitter', () => {
    // 32px flick on a 390px phone at 0.25 px/ms
    expect(shouldCommitTurn(32 / 390, 0.25, 390)).toBe(true)
    // 14px accidental twitch even with high velocity stays below min distance
    expect(shouldCommitTurn(14 / 390, 0.5, 390)).toBe(false)
    // 40px slow hesitant drag without momentum snaps back
    expect(shouldCommitTurn(40 / 390, 0.05, 390)).toBe(false)
  })

  it('cancels when the user pulls back before release', () => {
    expect(shouldCommitTurn(90 / 390, -0.25, 390)).toBe(false)
  })

  it('caps the pixel threshold on wide screens so tablet swipes stay light', () => {
    expect(shouldCommitTurn(80 / 800, 0, 800)).toBe(true)
    expect(shouldCommitTurn(35 / 800, 0.25, 800)).toBe(true)
  })
})

describe('shouldClaimTurnGesture', () => {
  it('claims a center swipe after two coherent horizontal samples', () => {
    const intent = createTurnGestureIntent(0, 0)
    expect(shouldClaimTurnGesture(intent, { deltaX: -4, deltaY: 0, deltaT: 10 })).toBe(false)
    expect(shouldClaimTurnGesture(intent, { deltaX: -8, deltaY: 0, deltaT: 20 })).toBe(true)
  })

  it('claims an inward edge swipe on the first sample', () => {
    const intent = createTurnGestureIntent(-1, 0)
    expect(shouldClaimTurnGesture(intent, { deltaX: -3, deltaY: 0, deltaT: 8 })).toBe(true)
  })

  it('locks vertical flicks so chrome toggle still works', () => {
    const intent = createTurnGestureIntent(0, 0)
    expect(shouldClaimTurnGesture(intent, { deltaX: 2, deltaY: -20, deltaT: 16 })).toBe(false)
    expect(intent.verticalLocked).toBe(true)
    expect(shouldClaimTurnGesture(intent, { deltaX: -20, deltaY: -20, deltaT: 30 })).toBe(false)
  })
})

describe('settleDuration', () => {
  it('scales with remaining travel and never goes below the floor', () => {
    expect(settleDuration(0, 1)).toBe(280)
    expect(settleDuration(0.9, 1)).toBeGreaterThanOrEqual(90)
    expect(settleDuration(0.99, 1)).toBe(90)
  })

  it('shortens settle duration and matches initial velocity on fast flicks and fast cancel pull-backs', () => {
    const slow = resolveSettleMotion({ from: 0.2, target: 1, width: 400, velocityPxPerMs: 0 })
    const fast = resolveSettleMotion({ from: 0.2, target: 1, width: 400, velocityPxPerMs: 4.5 })
    expect(fast.duration).toBeLessThan(slow.duration)
    expect(fast.duration).toBeGreaterThanOrEqual(85)
    expect(fast.easing).toMatch(/^cubic-bezier\(/)
    expect(settleDuration(0.2, 1, 4.5, 400)).toBe(fast.duration)

    const cancelSlow = resolveSettleMotion({ from: 0.4, target: 0, width: 400, velocityPxPerMs: 0 })
    const cancelFast = resolveSettleMotion({ from: 0.4, target: 0, width: 400, velocityPxPerMs: -3.5 })
    expect(cancelFast.duration).toBeLessThan(cancelSlow.duration)
  })
})
