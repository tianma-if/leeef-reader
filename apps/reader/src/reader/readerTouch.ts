import { releaseVelocity, shouldCommitTurn, TAP_SLOP_PX } from './turnCommit'
import {
  createTurnGestureIntent,
  edgeDirectionOf,
  shouldClaimTurnGesture,
  TURN_FAST_CLAIM_DISTANCE_PX,
} from './turnGestureArena'

// Leave a stationary touch to the WebView before it starts native text selection.
const SWIPE_START_WINDOW_MS = 350
const BOOKMARK_PULL_START_PX = 6
const BOOKMARK_PULL_CANCEL_X_PX = 12
export const BOOKMARK_PULL_COMMIT_PX = 64
const BOOKMARK_PULL_TOP_EDGE_PX = 24
const BOOKMARK_PULL_MAX_OFFSET_PX = 108
const BOOKMARK_PULL_DAMPING_PX = 115

export type BookmarkPull = 'pulling' | 'ready'

export function computeBookmarkPullOffset(dy: number): number {
  if (dy <= 0) return 0
  return Math.round(BOOKMARK_PULL_MAX_OFFSET_PX * (1 - Math.exp(-dy / BOOKMARK_PULL_DAMPING_PX)) * 10) / 10
}

type TouchOptions = {
  signal: AbortSignal
  host: HTMLElement
  frame?: HTMLElement
  paginated: () => boolean
  selecting: () => boolean
  prepareTurn: () => void
  /** When false, horizontal drags stay with the paginator push instead of the captured sheet. */
  captureTurns?: () => boolean
  /** Optional per-direction guard evaluated on touchstart (e.g. zoomed PDF panning). */
  canTurn?: (forward: boolean) => boolean
  startTurn: (forward: boolean) => boolean
  moveTurn: (progress: number) => void
  finishTurn: (forward: boolean, captured: boolean, commit: boolean, velocity?: number) => void
  canPullBookmark: () => boolean
  previewBookmark: (pull: BookmarkPull | null) => void
  moveBookmarkPull?: (offset: number) => void
  addBookmark: () => void
  /** Optional guard evaluated on touchstart before allowing an upward swipe to open chrome. */
  canShowChrome?: () => boolean
  showChrome: () => void
}

const findTouch = (touches: TouchList | ArrayLike<Touch>, id: number): Touch | null => {
  for (let index = 0; index < touches.length; index++) {
    const item = touches[index]
    if (item && item.identifier === id) return item
  }
  return null
}

export function bindReaderTouch(target: EventTarget, options: TouchOptions) {
  let ignoreClick = false
  let gesture: {
    id: number
    x: number
    y: number
    width: number
    startedAt: number
    startedSelecting: boolean
    selecting: boolean
    multiTouch: boolean
    paginated: boolean
    capturesTurn: boolean
    passThrough: boolean
    canPullBookmark: boolean
    bookmarkPull: BookmarkPull | null
    claimed: boolean
    captured: boolean
    forward: boolean
    canTurnForward: boolean
    canTurnBackward: boolean
    canShowChrome: boolean
    turnBlocked: boolean
    visualOrigin: number
    intent: ReturnType<typeof createTurnGestureIntent>
    samples: { distance: number; time: number }[]
  } | null = null
  const listen = <K extends keyof GlobalEventHandlersEventMap>(
    type: K,
    callback: (event: GlobalEventHandlersEventMap[K]) => void,
    settings?: AddEventListenerOptions,
  ) => target.addEventListener(type, callback as EventListener, { signal: options.signal, ...settings })
  const progressOf = (distance: number, origin: number, width: number) =>
    Math.min(1, Math.max(0, (distance - origin) / width))
  const capturesTurn = () => options.captureTurns?.() !== false
  const canTurn = (forward: boolean) => options.canTurn ? options.canTurn(forward) : true
  const own = (event: Event) => {
    if (event.cancelable) event.preventDefault()
    event.stopImmediatePropagation()
  }

  listen('touchstart', (event) => {
    ignoreClick = false
    if (gesture) {
      if (event.touches.length > 1) {
        gesture.selecting = true
        gesture.multiTouch = true
        if (gesture.bookmarkPull) {
          gesture.bookmarkPull = null
          options.moveBookmarkPull?.(0)
          options.previewBookmark(null)
        }
      }
      return
    }
    const touch = event.changedTouches[0]
    if (!touch || event.touches.length !== 1) return
    const bounds = options.host.getBoundingClientRect()
    if (!bounds.width) return
    const shouldCapture = capturesTurn()
    const frame = options.frame
    const needsFrameRect = Boolean(frame && (shouldCapture || touch.clientY < BOOKMARK_PULL_TOP_EDGE_PX))
    const frameRect = needsFrameRect ? frame?.getBoundingClientRect() : undefined
    const scale = frameRect && frame?.clientWidth ? frameRect.width / frame.clientWidth : 1
    const x = shouldCapture ? (frameRect?.left ?? 0) + touch.clientX * scale - bounds.left : 0
    const scaleY = frameRect && frame?.clientHeight ? frameRect.height / frame.clientHeight : 1
    const y = (frameRect?.top ?? 0) + touch.clientY * scaleY
    const now = performance.now()
    const zoomed = (globalThis.visualViewport?.scale ?? 1) > 1.01
    const alreadySelecting = options.selecting()
    gesture = {
      id: touch.identifier,
      x: touch.screenX,
      y: touch.screenY,
      width: bounds.width,
      startedAt: now,
      startedSelecting: alreadySelecting,
      selecting: alreadySelecting,
      multiTouch: false,
      paginated: options.paginated(),
      capturesTurn: shouldCapture,
      passThrough: false,
      canPullBookmark: y >= BOOKMARK_PULL_TOP_EDGE_PX && options.canPullBookmark(),
      bookmarkPull: null,
      claimed: false,
      captured: false,
      forward: true,
      canTurnForward: !zoomed && canTurn(true),
      canTurnBackward: !zoomed && canTurn(false),
      canShowChrome: !zoomed && (options.canShowChrome ? options.canShowChrome() : true),
      turnBlocked: false,
      visualOrigin: 0,
      intent: createTurnGestureIntent(shouldCapture ? edgeDirectionOf(x, bounds.width) : 0, now),
      samples: [{ distance: 0, time: now }],
    }
    if (gesture.paginated && !gesture.selecting && shouldCapture
      && (gesture.canTurnForward || gesture.canTurnBackward)) {
      options.prepareTurn()
    }
  }, { passive: true, capture: true })

  listen('touchmove', (event) => {
    const drag = gesture
    if (!drag || !drag.paginated || drag.selecting || drag.passThrough || event.touches.length !== 1) return
    const touch = findTouch(event.changedTouches, drag.id)
    if (!touch) return
    const dx = touch.screenX - drag.x
    const dy = touch.screenY - drag.y
    const now = performance.now()
    if (drag.bookmarkPull) {
      event.stopImmediatePropagation()
      if (event.cancelable) event.preventDefault()
      if (options.selecting()) {
        drag.selecting = true
        drag.bookmarkPull = null
        options.moveBookmarkPull?.(0)
        options.previewBookmark(null)
        return
      }
      const pull: BookmarkPull = dy >= BOOKMARK_PULL_COMMIT_PX && dy > Math.abs(dx) * 1.5 ? 'ready' : 'pulling'
      if (pull !== drag.bookmarkPull) {
        drag.bookmarkPull = pull
        options.previewBookmark(pull)
      }
      options.moveBookmarkPull?.(computeBookmarkPullOffset(Math.max(0, dy)))
      return
    }
    if (!drag.claimed) {
      if (options.selecting() || now - drag.startedAt >= SWIPE_START_WINDOW_MS) {
        drag.selecting = true
        return
      }
      if (
        dy <= -BOOKMARK_PULL_CANCEL_X_PX
        || (Math.abs(dx) >= BOOKMARK_PULL_CANCEL_X_PX && Math.abs(dx) > Math.abs(dy) * 1.25)
      ) {
        drag.canPullBookmark = false
        if (!drag.capturesTurn) {
          // Paginator push owns horizontal drags; stop running touchmove checks for this gesture.
          drag.passThrough = true
          return
        }
      }
      if (drag.canPullBookmark && dy >= BOOKMARK_PULL_START_PX && dy > Math.abs(dx) * 1.5
        && options.canPullBookmark()) {
        event.stopImmediatePropagation()
        if (event.cancelable) event.preventDefault()
        drag.bookmarkPull = dy >= BOOKMARK_PULL_COMMIT_PX ? 'ready' : 'pulling'
        options.previewBookmark(drag.bookmarkPull)
        options.moveBookmarkPull?.(computeBookmarkPullOffset(dy))
        return
      }
      if (!drag.capturesTurn || drag.turnBlocked) return
      const wantsTurn = shouldClaimTurnGesture(drag.intent, { deltaX: dx, deltaY: dy, deltaT: now })
      if (!wantsTurn || Math.abs(dx) < TURN_FAST_CLAIM_DISTANCE_PX) return
      const forward = dx < 0
      if (!(forward ? drag.canTurnForward : drag.canTurnBackward)) {
        drag.turnBlocked = true
        return
      }
      drag.claimed = true
      drag.forward = forward
      drag.visualOrigin = Math.abs(dx)
      drag.captured = options.startTurn(drag.forward)
    }
    own(event)
    const distance = drag.forward ? -dx : dx
    if (drag.captured) options.moveTurn(progressOf(distance, drag.visualOrigin, drag.width))
    drag.samples.push({ distance, time: now })
    if (drag.samples.length > 8) drag.samples.shift()
  }, { passive: false, capture: true })

  const finish = (event: TouchEvent) => {
    const drag = gesture
    if (!drag) return
    const touch = findTouch(event.changedTouches, drag.id)
    if (!touch && event.type !== 'touchcancel') return
    gesture = null
    const dx = (touch?.screenX ?? drag.x) - drag.x
    const dy = (touch?.screenY ?? drag.y) - drag.y
    const now = performance.now()
    const cancelled = event.type === 'touchcancel'
    if (drag.bookmarkPull || drag.claimed) event.stopImmediatePropagation()
    if (drag.bookmarkPull) {
      ignoreClick = true
      options.moveBookmarkPull?.(0)
      options.previewBookmark(null)
      if (!cancelled && !drag.selecting && !options.selecting() && options.paginated() && options.canPullBookmark()
        && dy >= BOOKMARK_PULL_COMMIT_PX && dy > Math.abs(dx) * 1.5) {
        options.addBookmark()
      }
      return
    }
    if (drag.claimed) {
      ignoreClick = true
      const distance = drag.forward ? -dx : dx
      const visualProgress = progressOf(distance, drag.captured ? drag.visualOrigin : 0, drag.width)
      if (drag.captured) options.moveTurn(visualProgress)
      drag.samples.push({ distance, time: now })
      const commitProgress = progressOf(distance, 0, drag.width)
      const velocity = releaseVelocity(drag.samples, now)
      const commit = !cancelled && !drag.selecting && !options.selecting()
        && shouldCommitTurn(commitProgress, velocity, drag.width)
      options.finishTurn(drag.forward, drag.captured, commit, cancelled ? 0 : velocity)
      return
    }
    const selectionStartedDuringTouch = !drag.startedSelecting && (drag.selecting || options.selecting())
    if (cancelled || drag.multiTouch || selectionStartedDuringTouch || now - drag.startedAt >= SWIPE_START_WINDOW_MS) {
      ignoreClick = true
      return
    }
    if (drag.startedSelecting) {
      // Allow a clean short tap while selection is active to fire `click` and dismiss it.
      ignoreClick = Math.hypot(dx, dy) > TAP_SLOP_PX
      return
    }
    if (!drag.selecting && !drag.turnBlocked && drag.paginated && capturesTurn()
      && Math.abs(dx) > Math.abs(dy) * 1.5) {
      const forward = dx < 0
      if (forward ? drag.canTurnForward : drag.canTurnBackward) {
        const distance = Math.abs(dx)
        const samples = [...drag.samples, { distance, time: now }]
        const velocity = releaseVelocity(samples, now)
        if (shouldCommitTurn(progressOf(distance, 0, drag.width), velocity, drag.width)) {
          ignoreClick = true
          options.finishTurn(forward, false, true, velocity)
          return
        }
      }
    }
    ignoreClick = Math.hypot(dx, dy) > TAP_SLOP_PX
    if (
      drag.paginated
      && options.paginated()
      && drag.canShowChrome
      && !drag.selecting
      && dy < -10
      && Math.abs(dy) > 2 * Math.abs(dx)
      && Math.abs(dx) < drag.width * 0.3
    ) {
      ignoreClick = true
      options.showChrome()
    }
  }
  listen('touchend', finish, { passive: true, capture: true })
  listen('touchcancel', finish, { passive: true, capture: true })
  listen('pointerdown', (event) => {
    if (event.pointerType === 'mouse') ignoreClick = false
  })
  listen('click', (event) => {
    if (!ignoreClick) return
    ignoreClick = false
    // Native selection handles can consume the original touch sequence themselves.
    event.preventDefault()
    event.stopImmediatePropagation()
  }, { capture: true })
}
