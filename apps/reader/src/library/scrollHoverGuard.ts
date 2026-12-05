export const SCROLL_SETTLE_MS = 120
export const POINTER_RELEASE_PX = 6

type Point = { x: number; y: number }

export type ScrollHoverGuard = {
  isSuppressed: () => boolean
  onWheel: (now: number, clientX: number, clientY: number, canScroll: boolean) => boolean
  onScroll: (now: number) => boolean
  onPointerMove: (now: number, clientX: number, clientY: number, pointerType?: string) => boolean
  reset: () => boolean
}

/**
 * Suppresses hover feedback on dense grids/lists while scrolling with a wheel,
 * trackpad, scrollbar, or keyboard. Unlike a fixed timeout, hover stays
 * suppressed across wheel notches, pauses, and direction reversals until
 * scrolling has settled AND the user intentionally moves the pointer.
 */
export function createScrollHoverGuard(
  options: { settleMs?: number; releasePx?: number } = {},
): ScrollHoverGuard {
  const settleMs = options.settleMs ?? SCROLL_SETTLE_MS
  const releasePx = options.releasePx ?? POINTER_RELEASE_PX

  let suppressed = false
  let lastScrollAt = -Infinity
  let lastPointer: Point | null = null
  let anchor: Point | null = null

  return {
    isSuppressed: () => suppressed,

    onWheel(now, clientX, clientY, canScroll) {
      lastPointer = { x: clientX, y: clientY }
      if (!canScroll) return suppressed
      suppressed = true
      lastScrollAt = now
      anchor = { x: clientX, y: clientY }
      return suppressed
    },

    onScroll(now) {
      suppressed = true
      lastScrollAt = now
      anchor = lastPointer ? { ...lastPointer } : null
      return suppressed
    },

    onPointerMove(now, clientX, clientY, pointerType = 'mouse') {
      if (pointerType === 'touch') return suppressed
      lastPointer = { x: clientX, y: clientY }
      if (!suppressed) return false
      if (now - lastScrollAt < settleMs) {
        return true
      }
      if (!anchor) {
        anchor = { x: clientX, y: clientY }
        return true
      }
      if (Math.hypot(clientX - anchor.x, clientY - anchor.y) >= releasePx) {
        suppressed = false
        anchor = null
      }
      return suppressed
    },

    reset() {
      suppressed = false
      lastScrollAt = -Infinity
      anchor = null
      return suppressed
    },
  }
}

export function isScrollerScrollable(scroller: HTMLElement | Window): boolean {
  if (scroller instanceof Window) {
    return document.documentElement.scrollHeight > window.innerHeight + 1
  }
  return scroller.scrollHeight > scroller.clientHeight + 1
}

export function attachScrollHoverGuard(
  scroller: HTMLElement | Window,
  target: HTMLElement,
): () => void {
  const guard = createScrollHoverGuard()
  let applied: boolean | null = null

  const sync = (next: boolean) => {
    if (applied === next) return
    applied = next
    target.dataset.scrolling = next ? 'true' : 'false'
  }

  sync(false)

  const onWheel = (event: Event) => {
    const wheelEvent = event as WheelEvent
    if (wheelEvent.deltaY === 0 && wheelEvent.deltaX === 0) return
    sync(
      guard.onWheel(
        performance.now(),
        wheelEvent.clientX,
        wheelEvent.clientY,
        isScrollerScrollable(scroller),
      ),
    )
  }

  const onScroll = () => {
    sync(guard.onScroll(performance.now()))
  }

  const onPointerMove = (event: PointerEvent) => {
    sync(guard.onPointerMove(performance.now(), event.clientX, event.clientY, event.pointerType))
  }

  scroller.addEventListener('wheel', onWheel, { passive: true })
  scroller.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('pointermove', onPointerMove, { passive: true })

  return () => {
    scroller.removeEventListener('wheel', onWheel)
    scroller.removeEventListener('scroll', onScroll)
    window.removeEventListener('pointermove', onPointerMove)
    sync(guard.reset())
  }
}
