import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindReaderTouch, BOOKMARK_PULL_COMMIT_PX, computeBookmarkPullOffset } from './readerTouch'
import { resolveBookmarkPullLabel } from './ReaderChrome'

const setup = (
  selecting = () => false,
  paginated = () => true,
  captureTurns = () => true,
  canTurn?: (forward: boolean) => boolean,
  canShowChrome?: () => boolean,
) => {
  const target = new EventTarget()
  const controller = new AbortController()
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  const startTurn = vi.fn(() => true)
  const moveTurn = vi.fn()
  const finishTurn = vi.fn()
  const previewBookmark = vi.fn()
  const moveBookmarkPull = vi.fn()
  const addBookmark = vi.fn()
  const showChrome = vi.fn()
  bindReaderTouch(target, {
    signal: controller.signal,
    host: { getBoundingClientRect: () => ({ left: 0, width: 400 }) } as HTMLElement,
    paginated,
    selecting,
    prepareTurn: vi.fn(),
    captureTurns,
    canTurn,
    startTurn,
    moveTurn,
    finishTurn,
    canPullBookmark: () => true,
    previewBookmark,
    moveBookmarkPull,
    addBookmark,
    canShowChrome,
    showChrome,
  })
  const touch = (type: string, x: number, time: number, y = 100, fingers = 1, cancelable = true) => {
    now = time
    const point = { identifier: 1, screenX: x, screenY: y, clientX: x, clientY: y }
    const event = Object.assign(new Event(type, { cancelable }), {
      touches: type === 'touchend' || type === 'touchcancel' ? [] : Array(fingers).fill(point),
      changedTouches: [point],
    })
    return target.dispatchEvent(event)
  }
  const click = () => target.dispatchEvent(new Event('click', { cancelable: true }))
  return {
    touch,
    click,
    startTurn,
    moveTurn,
    finishTurn,
    previewBookmark,
    moveBookmarkPull,
    addBookmark,
    showChrome,
  }
}

afterEach(() => vi.restoreAllMocks())

describe('reader touch gestures', () => {
  it('leaves a long press and subsequent movement to native selection', () => {
    const { touch, click, startTurn } = setup()
    expect(touch('touchstart', 375, 0)).toBe(true)
    expect(touch('touchmove', 373, 20)).toBe(true)
    expect(touch('touchmove', 270, 500)).toBe(true)
    expect(touch('touchend', 270, 550)).toBe(true)
    expect(startTurn).not.toHaveBeenCalled()
    expect(click()).toBe(false)
  })

  it('does not steal drags from a selection that appears during the touch', () => {
    let selected = false
    const { touch, startTurn } = setup(() => selected)
    touch('touchstart', 320, 0)
    selected = true
    expect(touch('touchmove', 260, 100)).toBe(true)
    expect(startTurn).not.toHaveBeenCalled()
  })

  it('commits a horizontal page turn and suppresses the resulting tap', () => {
    const { touch, click, startTurn, finishTurn } = setup()
    touch('touchstart', 320, 0)
    expect(touch('touchmove', 280, 30)).toBe(false)
    touch('touchmove', 180, 55)
    touch('touchend', 50, 70)
    expect(startTurn).toHaveBeenCalledWith(true)
    expect(finishTurn).toHaveBeenCalledWith(true, true, true, expect.any(Number))
    expect(finishTurn.mock.calls[0]?.[3]).toBeGreaterThan(2)
    expect(click()).toBe(false)
    touch('touchstart', 50, 100)
    touch('touchend', 50, 150)
    expect(click()).toBe(true)
  })

  it('rolls back a captured turn when the WebView cancels the touch', () => {
    const { touch, finishTurn } = setup()
    touch('touchstart', 320, 0)
    touch('touchmove', 280, 30)
    touch('touchcancel', 50, 60)
    expect(finishTurn).toHaveBeenCalledWith(true, true, false, 0)
  })

  it('previews a downward pull and adds the bookmark on release without turning or tapping', () => {
    const { touch, click, startTurn, previewBookmark, addBookmark, showChrome } = setup()
    touch('touchstart', 150, 0)
    expect(touch('touchmove', 150, 30, 117)).toBe(false)
    expect(previewBookmark).toHaveBeenLastCalledWith('pulling')
    touch('touchmove', 157, 60, 180)
    expect(previewBookmark).toHaveBeenLastCalledWith('ready')
    expect(addBookmark).not.toHaveBeenCalled()
    touch('touchend', 157, 500, 180)
    expect(previewBookmark).toHaveBeenLastCalledWith(null)
    expect(addBookmark).toHaveBeenCalledTimes(1)
    expect(startTurn).not.toHaveBeenCalled()
    expect(showChrome).not.toHaveBeenCalled()
    expect(click()).toBe(false)
  })

  it('accepts a completed pull when the WebView delivers non-cancelable move events', () => {
    const { touch, addBookmark } = setup()
    touch('touchstart', 150, 0)
    touch('touchmove', 150, 25, 108, 1, false)
    touch('touchmove', 150, 60, 180, 1, false)
    touch('touchend', 150, 80, 180)
    expect(addBookmark).toHaveBeenCalledTimes(1)
  })

  it.each(['short pull', 'reversed pull', 'cancelled pull', 'second finger', 'text selection'])(
    'discards the preview after a %s',
    (kind) => {
      let selected = false
      const { touch, previewBookmark, addBookmark } = setup(() => selected)
      touch('touchstart', 150, 0)
      touch('touchmove', 150, 30, kind === 'short pull' ? 135 : 180)
      if (kind === 'second finger') touch('touchstart', 150, 50, 180, 2)
      if (kind === 'text selection') selected = true
      const endType = kind === 'cancelled pull' ? 'touchcancel' : 'touchend'
      touch(endType, 150, 60, kind === 'short pull' || kind === 'reversed pull' ? 135 : 180)
      expect(previewBookmark).toHaveBeenLastCalledWith(null)
      expect(addBookmark).not.toHaveBeenCalled()
    },
  )

  it.each([
    { paginated: false, startY: 100, startTime: 20 },
    { paginated: true, startY: 10, startTime: 20 },
    { paginated: true, startY: 100, startTime: 400 },
  ])('leaves an ineligible downward motion to the WebView (%o)', ({ paginated, startY, startTime }) => {
    const { touch, previewBookmark, addBookmark } = setup(() => false, () => paginated)
    touch('touchstart', 150, 0, startY)
    expect(touch('touchmove', 150, startTime, startY + 85)).toBe(true)
    touch('touchend', 150, startTime + 20, startY + 85)
    expect(previewBookmark).not.toHaveBeenCalled()
    expect(addBookmark).not.toHaveBeenCalled()
  })

  it('leaves a horizontal drag to the paginator when the captured sheet is off', () => {
    const selecting = vi.fn(() => false)
    const { touch, startTurn } = setup(selecting, () => true, () => false)
    touch('touchstart', 320, 0)
    expect(touch('touchmove', 200, 40)).toBe(true)
    const callsAfterHorizontal = selecting.mock.calls.length
    expect(touch('touchmove', 160, 50)).toBe(true)
    expect(touch('touchmove', 120, 60)).toBe(true)
    expect(selecting.mock.calls.length).toBe(callsAfterHorizontal)
    touch('touchend', 80, 70)
    expect(startTurn).not.toHaveBeenCalled()
  })

  it('still bookmarks from a pull when the paginator owns horizontal drags', () => {
    const { touch, addBookmark, startTurn } = setup(() => false, () => true, () => false)
    touch('touchstart', 150, 0)
    touch('touchmove', 150, 40, 180)
    touch('touchend', 150, 70, 190)
    expect(addBookmark).toHaveBeenCalledTimes(1)
    expect(startTurn).not.toHaveBeenCalled()
  })

  it('still opens the reader controls on an upward swipe', () => {
    const { touch, addBookmark, showChrome } = setup()
    touch('touchstart', 150, 0)
    touch('touchmove', 150, 30, 60)
    touch('touchend', 150, 50, 45)
    expect(showChrome).toHaveBeenCalledTimes(1)
    expect(addBookmark).not.toHaveBeenCalled()
  })

  it('does not open reader controls on an upward scroll in scrolled mode', () => {
    const { touch, click, showChrome } = setup(() => false, () => false)
    touch('touchstart', 150, 0, 400)
    expect(touch('touchmove', 150, 30, 320)).toBe(true)
    touch('touchend', 150, 60, 260)
    expect(showChrome).not.toHaveBeenCalled()
    expect(click()).toBe(false)

    // Clean taps in scrolled mode still reach click handlers to toggle chrome.
    touch('touchstart', 150, 120, 300)
    touch('touchend', 151, 160, 301)
    expect(click()).toBe(true)
  })

  it('does not open reader controls on an upward swipe when canShowChrome blocks it', () => {
    const { touch, showChrome } = setup(
      () => false,
      () => true,
      () => true,
      undefined,
      () => false,
    )
    touch('touchstart', 150, 0, 400)
    touch('touchmove', 150, 30, 320)
    touch('touchend', 150, 60, 260)
    expect(showChrome).not.toHaveBeenCalled()
  })

  it('commits a light short flick even when the first move jumped past claim distance', () => {
    const { touch, finishTurn } = setup()
    touch('touchstart', 240, 0)
    touch('touchmove', 200, 30)
    touch('touchend', 180, 70)
    expect(finishTurn).toHaveBeenCalledWith(true, true, true, expect.any(Number))
  })

  it('commits an ultra-fast center flick that finishes before a second move sample', () => {
    const { touch, click, finishTurn } = setup()
    touch('touchstart', 220, 0)
    touch('touchmove', 208, 12)
    touch('touchend', 175, 36)
    expect(finishTurn).toHaveBeenCalledWith(true, false, true, expect.any(Number))
    expect(click()).toBe(false)
  })

  it('cancels a claimed drag when pulled back toward the starting point', () => {
    const { touch, finishTurn } = setup()
    touch('touchstart', 300, 0)
    touch('touchmove', 240, 30)
    touch('touchmove', 200, 60)
    touch('touchmove', 225, 90)
    touch('touchend', 245, 120)
    expect(finishTurn).toHaveBeenCalledWith(true, true, false, expect.any(Number))
  })

  it('leaves horizontal panning to the viewport when canTurn blocks that direction', () => {
    const { touch, startTurn, finishTurn } = setup(
      () => false,
      () => true,
      () => true,
      (forward) => !forward,
    )
    touch('touchstart', 300, 0)
    expect(touch('touchmove', 240, 30)).toBe(true)
    expect(touch('touchmove', 340, 60)).toBe(true)
    touch('touchend', 340, 90)
    expect(startTurn).not.toHaveBeenCalled()
    expect(finishTurn).not.toHaveBeenCalled()

    touch('touchstart', 100, 200)
    expect(touch('touchmove', 160, 230)).toBe(false)
    touch('touchend', 220, 260)
    expect(startTurn).toHaveBeenCalledWith(false)
    expect(finishTurn).toHaveBeenCalledWith(false, true, true, expect.any(Number))
  })

  it('does not trigger an unclaimed fast flick when canTurn blocks that direction', () => {
    const { touch, finishTurn } = setup(
      () => false,
      () => true,
      () => true,
      () => false,
    )
    touch('touchstart', 220, 0)
    touch('touchmove', 208, 12)
    touch('touchend', 175, 36)
    expect(finishTurn).not.toHaveBeenCalled()
  })

  it('lets a short tap reach click handlers to dismiss an already-active selection', () => {
    const { touch, click, startTurn, finishTurn } = setup(() => true)
    touch('touchstart', 200, 0, 300)
    touch('touchend', 203, 80, 302)
    expect(startTurn).not.toHaveBeenCalled()
    expect(finishTurn).not.toHaveBeenCalled()
    expect(click()).toBe(true)
  })

  it('suppresses click when dragging or long-pressing while a selection is already active', () => {
    const { touch, click } = setup(() => true)
    touch('touchstart', 200, 0, 300)
    touch('touchmove', 240, 60, 310)
    touch('touchend', 240, 120, 310)
    expect(click()).toBe(false)

    touch('touchstart', 200, 200, 300)
    touch('touchend', 201, 620, 300)
    expect(click()).toBe(false)
  })

  it('suppresses click and rolls back if native selection appears mid-touch', () => {
    let selected = false
    const { touch, click, finishTurn } = setup(() => selected)
    touch('touchstart', 300, 0)
    touch('touchmove', 240, 30)
    selected = true
    touch('touchend', 120, 70)
    expect(finishTurn).toHaveBeenCalledWith(true, true, false, expect.any(Number))
    expect(click()).toBe(false)
  })

  it('skips frame layout reads on touchstart in push mode for mid-screen touches', () => {
    const target = new EventTarget()
    const controller = new AbortController()
    const frameRectSpy = vi.fn(() => ({ left: 0, top: 30, width: 400, height: 700 }))
    bindReaderTouch(target, {
      signal: controller.signal,
      host: { getBoundingClientRect: () => ({ left: 0, width: 400 }) } as HTMLElement,
      frame: { getBoundingClientRect: frameRectSpy, clientWidth: 400, clientHeight: 700 } as unknown as HTMLElement,
      paginated: () => true,
      selecting: () => false,
      prepareTurn: vi.fn(),
      captureTurns: () => false,
      startTurn: vi.fn(() => false),
      moveTurn: vi.fn(),
      finishTurn: vi.fn(),
      canPullBookmark: () => true,
      previewBookmark: vi.fn(),
      addBookmark: vi.fn(),
      showChrome: vi.fn(),
    })
    const point = { identifier: 1, screenX: 200, screenY: 300, clientX: 200, clientY: 300 }
    target.dispatchEvent(Object.assign(new Event('touchstart'), { touches: [point], changedTouches: [point] }))
    expect(frameRectSpy).not.toHaveBeenCalled()
  })

  it('drives damped whole-page pull offsets and resets to 0 on release', () => {
    expect(computeBookmarkPullOffset(0)).toBe(0)
    expect(computeBookmarkPullOffset(-20)).toBe(0)
    const atCommit = computeBookmarkPullOffset(BOOKMARK_PULL_COMMIT_PX)
    const atDeep = computeBookmarkPullOffset(180)
    expect(atCommit).toBeGreaterThan(40)
    expect(atDeep).toBeGreaterThan(atCommit)
    expect(atDeep).toBeLessThan(108)

    const { touch, moveBookmarkPull, addBookmark } = setup(() => false, () => true, () => false)
    touch('touchstart', 180, 0, 120)
    // Slight thumb horizontal wobble (<12px) on mobile default push mode must not abort vertical pull.
    touch('touchmove', 187, 15, 125)
    touch('touchmove', 189, 45, 200)
    expect(moveBookmarkPull).toHaveBeenCalledWith(computeBookmarkPullOffset(80))
    touch('touchend', 189, 80, 200)
    expect(moveBookmarkPull).toHaveBeenLastCalledWith(0)
    expect(addBookmark).toHaveBeenCalledTimes(1)
  })

  it('resolves pull-to-bookmark labels for adding and removing page bookmarks', () => {
    expect(resolveBookmarkPullLabel(false, 'pulling')).toEqual({
      label: '下拉添加书签',
      filled: false,
      ready: false,
    })
    expect(resolveBookmarkPullLabel(false, 'ready')).toEqual({
      label: '松手添加书签',
      filled: true,
      ready: true,
    })
    expect(resolveBookmarkPullLabel(true, 'pulling')).toEqual({
      label: '下拉取消书签',
      filled: true,
      ready: false,
    })
    expect(resolveBookmarkPullLabel(true, 'ready')).toEqual({
      label: '松手取消书签',
      filled: false,
      ready: true,
    })
  })
})
