import { describe, expect, it } from 'vitest'
import {
  computeViewportClampOffset,
  isUnpositionedPopperTransform,
  type MenuCollisionPadding,
} from './menuViewport'

const MOBILE_PADDING: MenuCollisionPadding = {
  top: 40,
  right: 12,
  bottom: 52,
  left: 12,
}

describe('computeViewportClampOffset', () => {
  it('shifts left-overflowing mobile context menu back inside the left screen margin', () => {
    // Reproduces long-pressing a middle-column book card on a 393px phone:
    // Radix ContextMenu flips `w-56` (224px) to `left-start` at x = -29px.
    const offset = computeViewportClampOffset(
      { left: -29, top: 285, width: 224, height: 340 },
      { width: 393, height: 852 },
      MOBILE_PADDING,
    )
    expect(offset).toEqual({ x: 41, y: 0 })
    expect(-29 + offset.x).toBe(12)
  })

  it('shifts right-overflowing menu back inside the right screen margin', () => {
    // When `right-start` places a 224px menu at x = 199px on a 393px screen (right = 423 > 381).
    const offset = computeViewportClampOffset(
      { left: 199, top: 285, width: 224, height: 340 },
      { width: 393, height: 852 },
      MOBILE_PADDING,
    )
    expect(offset).toEqual({ x: -42, y: 0 })
    expect(199 + offset.x + 224).toBe(393 - 12)
  })

  it('clamps vertical overflow away from mobile status and navigation bars', () => {
    const topOverflow = computeViewportClampOffset(
      { left: 24, top: 14, width: 200, height: 260 },
      { width: 393, height: 852 },
      MOBILE_PADDING,
    )
    expect(topOverflow).toEqual({ x: 0, y: 26 })

    const bottomOverflow = computeViewportClampOffset(
      { left: 24, top: 610, width: 200, height: 240 },
      { width: 393, height: 852 },
      MOBILE_PADDING,
    )
    // Max allowed top = 852 - 52 - 240 = 560 -> delta = -50
    expect(bottomOverflow).toEqual({ x: 0, y: -50 })
  })

  it('leaves in-bounds desktop menus untouched', () => {
    const offset = computeViewportClampOffset(
      { left: 420, top: 180, width: 224, height: 340 },
      { width: 1280, height: 800 },
      { top: 12, right: 12, bottom: 12, left: 12 },
    )
    expect(offset).toEqual({ x: 0, y: 0 })
  })

  it('pins oversized menus to the leading safe margin when viewport is narrower than menu width', () => {
    const offset = computeViewportClampOffset(
      { left: -40, top: 100, width: 300, height: 200 },
      { width: 280, height: 600 },
      { top: 12, right: 12, bottom: 12, left: 12 },
    )
    expect(offset).toEqual({ x: 52, y: 0 })
    expect(-40 + offset.x).toBe(12)
  })

  it('recognizes Radix Popper pre-measurement offscreen transform', () => {
    expect(isUnpositionedPopperTransform('translate(0, -200%)')).toBe(true)
    expect(isUnpositionedPopperTransform('translate3d(-29px, 334px, 0px)')).toBe(false)
    expect(isUnpositionedPopperTransform('')).toBe(false)
  })
})
