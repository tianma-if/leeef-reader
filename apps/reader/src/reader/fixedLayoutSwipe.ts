const SCROLL_EDGE_EPSILON_PX = 2
const BOUNDARY_DRAG_MAX_PX = 28
const BOUNDARY_DRAG_DAMPING = 0.25
const SETTLE_DURATION_MS = 180
const SETTLE_CLEANUP_MS = 220

export type ScrollableBounds = Pick<HTMLElement, 'scrollLeft' | 'scrollTop' | 'scrollWidth' | 'clientWidth'>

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

export class FixedLayoutSwipeFeedback {
  private active: {
    element: HTMLElement
    width: number
    forward: boolean
    hasTarget: boolean
  } | null = null
  private cleanupTimer = 0
  private cleanupTarget: HTMLElement | null = null
  private onTransitionEnd: ((event: TransitionEvent) => void) | null = null

  start(element: HTMLElement, width: number, forward: boolean, hasTarget: boolean) {
    this.clear()
    if (width <= 0) return false
    element.style.transition = ''
    element.style.willChange = 'transform'
    this.active = { element, width, forward, hasTarget }
    return true
  }

  move(progress: number) {
    const drag = this.active
    if (!drag) return
    const clamped = Math.min(1, Math.max(0, progress))
    const rawOffset = clamped * drag.width
    const offset = drag.hasTarget
      ? rawOffset
      : Math.min(BOUNDARY_DRAG_MAX_PX, rawOffset * BOUNDARY_DRAG_DAMPING)
    const signed = drag.forward ? -offset : offset
    drag.element.style.transform = `translate3d(${signed}px, 0, 0)`
  }

  settleBack() {
    const drag = this.active
    this.active = null
    if (!drag) return
    const { element } = drag
    this.cleanupTarget = element
    const finish = () => this.clearStyles(element)
    this.onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === element && event.propertyName === 'transform') finish()
    }
    element.addEventListener('transitionend', this.onTransitionEnd)
    element.style.transition = `transform ${SETTLE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
    element.style.transform = 'translate3d(0px, 0, 0)'
    this.cleanupTimer = globalThis.setTimeout(finish, SETTLE_CLEANUP_MS) as unknown as number
  }

  async commit(navigate: () => Promise<void>) {
    const drag = this.active
    if (!drag) {
      await navigate()
      return
    }
    if (!drag.hasTarget) {
      this.settleBack()
      return
    }
    this.active = null
    try {
      await navigate()
    } finally {
      this.clearStyles(drag.element)
    }
  }

  clear() {
    const target = this.active?.element ?? this.cleanupTarget
    this.active = null
    if (target) this.clearStyles(target)
  }

  dispose() {
    this.clear()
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
