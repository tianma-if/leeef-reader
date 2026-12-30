import { resolveSettleMotion } from './turnCommit'

const SCROLL_EDGE_EPSILON_PX = 2
const BOUNDARY_DRAG_MAX_PX = 28
const BOUNDARY_DRAG_DAMPING = 0.25
const SETTLE_DURATION_MS = 180
const SETTLE_FLOOR_MS = 90
const SETTLE_FAST_FLOOR_MS = 80
const SETTLE_CLEANUP_BUFFER_MS = 40

export type ScrollableBounds = Pick<HTMLElement, 'scrollLeft' | 'scrollTop' | 'scrollWidth' | 'clientWidth'>

export type FixedLayoutSwipeHost = HTMLElement & {
  startSwipe?: (forward: boolean, width: number) => boolean
  moveSwipe?: (progress: number) => void
  cancelSwipe?: (velocityPxPerMs?: number) => Promise<void> | void
  commitSwipe?: (velocityPxPerMs?: number) => Promise<boolean> | boolean
}

/**
 * Determine whether a horizontal swipe in `forward` direction should turn the
 * fixed-layout page rather than pan a zoomed viewport.
 */
export function canSwipeFixedLayout(
  renderer: ScrollableBounds | null | undefined,
  forward: boolean,
  visualScale = 1,
): boolean {
  if (visualScale > 1.01) return false
  if (!renderer) return true
  const maxScrollLeft = renderer.scrollWidth - renderer.clientWidth
  if (maxScrollLeft <= SCROLL_EDGE_EPSILON_PX) return true
  return forward
    ? renderer.scrollLeft >= maxScrollLeft - SCROLL_EDGE_EPSILON_PX
    : renderer.scrollLeft <= SCROLL_EDGE_EPSILON_PX
}

export function canPullFixedLayoutBookmark(
  renderer: Pick<HTMLElement, 'scrollTop'> | null | undefined,
): boolean {
  return !renderer || renderer.scrollTop <= SCROLL_EDGE_EPSILON_PX
}

export function canSwipeUpFixedLayoutChrome(
  renderer: Pick<HTMLElement, 'scrollHeight' | 'clientHeight'> | null | undefined,
  visualScale = 1,
): boolean {
  if (visualScale > 1.01) return false
  if (!renderer) return true
  return renderer.scrollHeight - renderer.clientHeight <= SCROLL_EDGE_EPSILON_PX
}

export function hasFixedLayoutTarget(
  currentIndex: number | undefined,
  totalSections: number | undefined,
  forward: boolean,
): boolean {
  if (typeof currentIndex !== 'number' || typeof totalSections !== 'number' || totalSections <= 0) {
    return true
  }
  return forward ? currentIndex < totalSections - 1 : currentIndex > 0
}

const supportsNativeTwoPageSwipe = (element: FixedLayoutSwipeHost): boolean =>
  typeof element.startSwipe === 'function'
  && typeof element.moveSwipe === 'function'
  && typeof element.cancelSwipe === 'function'
  && typeof element.commitSwipe === 'function'

export class FixedLayoutSwipeFeedback {
  private active: {
    element: FixedLayoutSwipeHost
    width: number
    forward: boolean
    hasTarget: boolean
    progress: number
    nativeTwoPage: boolean
  } | null = null
  private moveRaf = 0
  private pendingProgress: number | null = null
  private cleanupTimer = 0
  private cleanupTarget: HTMLElement | null = null
  private onTransitionEnd: ((event: TransitionEvent) => void) | null = null

  start(element: FixedLayoutSwipeHost, width: number, forward: boolean, hasTarget: boolean) {
    this.clear()
    if (width <= 0) return false
    if (supportsNativeTwoPageSwipe(element)) {
      if (!element.startSwipe!(forward, width)) return false
      this.active = { element, width, forward, hasTarget, progress: 0, nativeTwoPage: true }
      return true
    }
    element.style.transition = ''
    element.style.willChange = 'transform'
    this.active = { element, width, forward, hasTarget, progress: 0, nativeTwoPage: false }
    return true
  }

  move(progress: number) {
    const drag = this.active
    if (!drag) return
    drag.progress = Math.min(1, Math.max(0, progress))
    if (typeof requestAnimationFrame !== 'function') {
      this.applyMove(drag, drag.progress)
      return
    }
    if (!this.moveRaf) {
      // Leading-edge write for zero first-frame lag, then coalesce within the vsync frame.
      this.applyMove(drag, drag.progress)
      this.moveRaf = requestAnimationFrame(() => {
        this.moveRaf = 0
        const latest = this.pendingProgress
        this.pendingProgress = null
        if (latest !== null && this.active) {
          this.applyMove(this.active, latest)
        }
      })
    } else {
      this.pendingProgress = drag.progress
    }
  }

  settleBack(velocityPxPerMs = 0) {
    this.cancelMoveRaf()
    const drag = this.active
    this.active = null
    if (!drag) return
    if (drag.nativeTwoPage) {
      void (velocityPxPerMs ? drag.element.cancelSwipe?.(velocityPxPerMs) : drag.element.cancelSwipe?.())
      return
    }
    const { element } = drag
    this.cleanupTarget = element
    const motion = resolveSettleMotion({
      from: drag.progress,
      target: 0,
      width: drag.width,
      velocityPxPerMs,
      baseMs: SETTLE_DURATION_MS,
      floorMs: SETTLE_FLOOR_MS,
      fastFloorMs: SETTLE_FAST_FLOOR_MS,
    })
    const finish = () => this.clearStyles(element)
    this.onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === element && event.propertyName === 'transform') finish()
    }
    element.addEventListener('transitionend', this.onTransitionEnd)
    element.style.transition = `transform ${motion.duration}ms ${motion.easing}`
    element.style.transform = 'translate3d(0px, 0, 0)'
    this.cleanupTimer = globalThis.setTimeout(finish, motion.duration + SETTLE_CLEANUP_BUFFER_MS) as unknown as number
  }

  async commit(navigate: () => Promise<void>, velocityPxPerMs = 0) {
    this.cancelMoveRaf()
    const drag = this.active
    if (!drag) {
      await navigate()
      return
    }
    if (!drag.hasTarget) {
      this.settleBack(velocityPxPerMs)
      return
    }
    this.active = null
    if (drag.nativeTwoPage) {
      const committed = await (velocityPxPerMs
        ? drag.element.commitSwipe?.(velocityPxPerMs)
        : drag.element.commitSwipe?.())
      if (!committed) await navigate()
      return
    }
    const motion = resolveSettleMotion({
      from: drag.progress,
      target: 1,
      width: drag.width,
      velocityPxPerMs,
      baseMs: SETTLE_DURATION_MS,
      floorMs: SETTLE_FLOOR_MS,
      fastFloorMs: SETTLE_FAST_FLOOR_MS,
    })
    const signed = drag.forward ? -drag.width : drag.width
    drag.element.style.transition = `transform ${motion.duration}ms ${motion.easing}`
    drag.element.style.transform = `translate3d(${signed}px, 0, 0)`
    try {
      await navigate()
    } finally {
      this.clearStyles(drag.element)
    }
  }

  clear() {
    this.cancelMoveRaf()
    const active = this.active
    this.active = null
    if (active?.nativeTwoPage) {
      void active.element.cancelSwipe?.()
      return
    }
    const target = active?.element ?? this.cleanupTarget
    if (target) this.clearStyles(target)
  }

  dispose() {
    this.clear()
  }

  private applyMove(
    drag: {
      element: FixedLayoutSwipeHost
      width: number
      forward: boolean
      hasTarget: boolean
      nativeTwoPage: boolean
    },
    clamped: number,
  ) {
    if (drag.nativeTwoPage) {
      drag.element.moveSwipe?.(clamped)
      return
    }
    const rawOffset = clamped * drag.width
    const offset = drag.hasTarget
      ? rawOffset
      : Math.min(BOUNDARY_DRAG_MAX_PX, rawOffset * BOUNDARY_DRAG_DAMPING)
    const signed = drag.forward ? -offset : offset
    drag.element.style.transform = `translate3d(${signed}px, 0, 0)`
  }

  private cancelMoveRaf() {
    if (this.moveRaf) {
      cancelAnimationFrame(this.moveRaf)
      this.moveRaf = 0
    }
    this.pendingProgress = null
  }

  private clearStyles(element: HTMLElement) {
    if (this.cleanupTimer) {
      globalThis.clearTimeout(this.cleanupTimer)
      this.cleanupTimer = 0
    }
    if (this.onTransitionEnd && this.cleanupTarget) {
      this.cleanupTarget.removeEventListener('transitionend', this.onTransitionEnd)
    }
    this.onTransitionEnd = null
    this.cleanupTarget = null
    element.style.transition = ''
    element.style.transform = ''
    element.style.willChange = ''
  }
}
