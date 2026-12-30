import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  canPullFixedLayoutBookmark,
  canSwipeFixedLayout,
  canSwipeUpFixedLayoutChrome,
  FixedLayoutSwipeFeedback,
  hasFixedLayoutTarget,
} from './fixedLayoutSwipe'

const makeElement = () => {
  const target = new EventTarget() as HTMLElement
  Object.assign(target, {
    style: {
      transition: '',
      transform: '',
      willChange: '',
    },
  })
  return target
}

afterEach(() => {
  vi.useRealTimers()
})

describe('canSwipeFixedLayout', () => {
  it('allows swiping in both directions when page fits horizontally', () => {
    const renderer = { scrollLeft: 0, scrollTop: 0, scrollWidth: 390, clientWidth: 390 }
    expect(canSwipeFixedLayout(renderer, true)).toBe(true)
    expect(canSwipeFixedLayout(renderer, false)).toBe(true)
  })

  it('tolerates subpixel horizontal overflow in fit-width mode', () => {
    const renderer = { scrollLeft: 0, scrollTop: 120, scrollWidth: 391.5, clientWidth: 390 }
    expect(canSwipeFixedLayout(renderer, true)).toBe(true)
    expect(canSwipeFixedLayout(renderer, false)).toBe(true)
  })

  it('defers horizontal drags to native panning when zoomed beyond viewport width', () => {
    const middle = { scrollLeft: 100, scrollTop: 0, scrollWidth: 800, clientWidth: 390 }
    expect(canSwipeFixedLayout(middle, true)).toBe(false)
    expect(canSwipeFixedLayout(middle, false)).toBe(false)

    const leftEdge = { scrollLeft: 0, scrollTop: 0, scrollWidth: 800, clientWidth: 390 }
    expect(canSwipeFixedLayout(leftEdge, false)).toBe(true)
    expect(canSwipeFixedLayout(leftEdge, true)).toBe(false)

    const rightEdge = { scrollLeft: 410, scrollTop: 0, scrollWidth: 800, clientWidth: 390 }
    expect(canSwipeFixedLayout(rightEdge, true)).toBe(true)
    expect(canSwipeFixedLayout(rightEdge, false)).toBe(false)
  })

  it('blocks swipe turns while pinch-zoomed', () => {
    const renderer = { scrollLeft: 0, scrollTop: 0, scrollWidth: 390, clientWidth: 390 }
    expect(canSwipeFixedLayout(renderer, true, 1.5)).toBe(false)
    expect(canSwipeFixedLayout(renderer, false, 1.5)).toBe(false)
  })
})

describe('canPullFixedLayoutBookmark', () => {
  it('only allows pull-down bookmarks near the top of the page', () => {
    expect(canPullFixedLayoutBookmark({ scrollTop: 0 })).toBe(true)
    expect(canPullFixedLayoutBookmark({ scrollTop: 2 })).toBe(true)
    expect(canPullFixedLayoutBookmark({ scrollTop: 40 })).toBe(false)
  })
})

describe('canSwipeUpFixedLayoutChrome', () => {
  it('only allows upward chrome swipe when the page fits vertically and is not zoomed', () => {
    expect(canSwipeUpFixedLayoutChrome({ scrollHeight: 700, clientHeight: 700 })).toBe(true)
    expect(canSwipeUpFixedLayoutChrome({ scrollHeight: 701.5, clientHeight: 700 })).toBe(true)
    expect(canSwipeUpFixedLayoutChrome({ scrollHeight: 960, clientHeight: 700 })).toBe(false)
    expect(canSwipeUpFixedLayoutChrome({ scrollHeight: 700, clientHeight: 700 }, 1.4)).toBe(false)
  })
})

describe('hasFixedLayoutTarget', () => {
  it('detects first and last page boundaries', () => {
    expect(hasFixedLayoutTarget(0, 5, false)).toBe(false)
    expect(hasFixedLayoutTarget(0, 5, true)).toBe(true)
    expect(hasFixedLayoutTarget(4, 5, true)).toBe(false)
    expect(hasFixedLayoutTarget(4, 5, false)).toBe(true)
    expect(hasFixedLayoutTarget(undefined, 5, true)).toBe(true)
  })
})

describe('FixedLayoutSwipeFeedback', () => {
  it('follows the finger and clears transform after committing navigation', async () => {
    const feedback = new FixedLayoutSwipeFeedback()
    const el = makeElement()
    expect(feedback.start(el, 400, true, true)).toBe(true)
    feedback.move(0.25)
    expect(el.style.transform).toBe('translate3d(-100px, 0, 0)')

    const navigate = vi.fn(async () => undefined)
    await feedback.commit(navigate)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(el.style.transform).toBe('')
    expect(el.style.transition).toBe('')
    expect(el.style.willChange).toBe('')
  })

  it('dampens boundary drags and settles back without calling navigate', async () => {
    vi.useFakeTimers()
    const feedback = new FixedLayoutSwipeFeedback()
    const el = makeElement()
    feedback.start(el, 400, false, false)
    feedback.move(0.5)
    expect(el.style.transform).toBe('translate3d(28px, 0, 0)')

    const navigate = vi.fn(async () => undefined)
    await feedback.commit(navigate)
    expect(navigate).not.toHaveBeenCalled()
    expect(el.style.transform).toBe('translate3d(0px, 0, 0)')
    expect(el.style.transition).toContain('transform')

    vi.advanceTimersByTime(250)
    expect(el.style.transform).toBe('')
    expect(el.style.transition).toBe('')
  })

  it('resets inline styles when settling back a cancelled drag', () => {
    vi.useFakeTimers()
    const feedback = new FixedLayoutSwipeFeedback()
    const el = makeElement()
    feedback.start(el, 400, true, true)
    feedback.move(0.1)
    feedback.settleBack()
    expect(el.style.transform).toBe('translate3d(0px, 0, 0)')
    vi.advanceTimersByTime(250)
    expect(el.style.transform).toBe('')
    expect(el.style.transition).toBe('')
  })

  it('delegates to native two-page FixedLayout swipe without redundant fallback navigate', async () => {
    const feedback = new FixedLayoutSwipeFeedback()
    const startSwipe = vi.fn(() => true)
    const moveSwipe = vi.fn()
    const cancelSwipe = vi.fn(async () => undefined)
    const commitSwipe = vi.fn(async () => true)
    const el = Object.assign(makeElement(), {
      startSwipe,
      moveSwipe,
      cancelSwipe,
      commitSwipe,
    })

    expect(feedback.start(el, 400, true, true)).toBe(true)
    expect(startSwipe).toHaveBeenCalledWith(true, 400)

    feedback.move(0.4)
    expect(moveSwipe).toHaveBeenCalledWith(0.4)

    const navigate = vi.fn(async () => undefined)
    await feedback.commit(navigate)
    expect(commitSwipe).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()

    feedback.start(el, 400, false, true)
    feedback.settleBack()
    expect(cancelSwipe).toHaveBeenCalledTimes(1)

    feedback.start(el, 400, true, true)
    feedback.move(0.25)
    await feedback.commit(navigate, 3.6)
    expect(commitSwipe).toHaveBeenLastCalledWith(3.6)

    feedback.start(el, 400, true, true)
    feedback.move(0.25)
    feedback.settleBack(-2.4)
    expect(cancelSwipe).toHaveBeenLastCalledWith(-2.4)
  })
})
