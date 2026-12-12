export type WheelTurnState = {
  lastEventTime: number
  lastTurnTime: number
  lastTurnDirection: -1 | 0 | 1
  lastTurnAxis: 'x' | 'y' | null
  distance: number
  consumed: boolean
  minAbsDeltaAfterCooldown: number
}

/** Idle pause long enough to end a consumed wheel/momentum burst. */
const WHEEL_GESTURE_GAP_MS = 140
/** Longer window so gentle consecutive mouse wheel notches accumulate cleanly. */
const WHEEL_ACCUMULATE_GAP_MS = 600
/** Minimum same-direction interval between consecutive turns (matches page animation). */
const WHEEL_REPEAT_COOLDOWN_MS = 220
/**
 * Pixel threshold for DOM_DELTA_PIXEL input.
 * macOS WKWebView reports ~4–20 px for gentle physical mouse wheel notches,
 * while accidental two-finger trackpad contact jitter is typically 1–4 px.
 */
const WHEEL_TURN_DISTANCE_PX = 10
/** Line-mode (DOM_DELTA_LINE) step in px: guaranteed discrete mouse wheel notch. */
const WHEEL_LINE_PX = 40
/** Discrete pixel-mode mouse notches arrive far slower than 60–120Hz trackpad streams. */
const DISCRETE_NOTCH_GAP_MS = 80
const DISCRETE_NOTCH_MIN_DELTA_PX = 4
/** Re-acceleration above a decaying momentum tail signals a fresh deliberate flick. */
const REACCELERATION_RATIO = 2.2
const REACCELERATION_MIN_DELTA_PX = 10
/** Ignore tiny opposite-direction trackpad lift-off bounce right after a turn. */
const REVERSE_BOUNCE_GUARD_MS = 80
const REVERSE_BOUNCE_MIN_DELTA_PX = 4

export const createWheelTurnState = (): WheelTurnState => ({
  lastEventTime: -Infinity,
  lastTurnTime: -Infinity,
  lastTurnDirection: 0,
  lastTurnAxis: null,
  distance: 0,
  consumed: false,
  minAbsDeltaAfterCooldown: Infinity,
})

/**
 * Return a page-turn direction (`true` = next, `false` = prev) or `null`.
 * Pass a single monotonic host clock (`performance.now()`) via `now` so events
 * coming from different chapter iframes and the host container never compare
 * mismatched per-document `event.timeStamp` origins.
 */
export const wheelTurnDirection = (
  state: WheelTurnState,
  event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'timeStamp'>,
  pageHeight: number,
  now = event.timeStamp,
): boolean | null => {
  const gap = now - state.lastEventTime

  if (gap < 0) {
    state.distance = 0
    state.consumed = false
    state.lastTurnTime = -Infinity
    state.lastTurnDirection = 0
    state.lastTurnAxis = null
    state.minAbsDeltaAfterCooldown = Infinity
  } else if (state.consumed) {
    if (gap > WHEEL_GESTURE_GAP_MS) {
      state.distance = 0
      state.consumed = false
      state.lastTurnAxis = null
      state.minAbsDeltaAfterCooldown = Infinity
    }
  } else if (gap > WHEEL_ACCUMULATE_GAP_MS) {
    state.distance = 0
  }

  state.lastEventTime = now
  const sinceTurn = now - state.lastTurnTime

  const multiplier =
    event.deltaMode === 1
      ? WHEEL_LINE_PX
      : event.deltaMode === 2
        ? Math.max(pageHeight, WHEEL_LINE_PX)
        : 1
  const x = event.deltaX * multiplier
  const y = event.deltaY * multiplier
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null

  // While inside a consumed burst, stick to the burst's axis if it still has
  // motion so diagonal momentum drift cannot masquerade as a direction reversal.
  let axis: 'x' | 'y'
  let dominant: number
  if (state.consumed && state.lastTurnAxis === 'y' && y !== 0) {
    axis = 'y'
    dominant = y
  } else if (state.consumed && state.lastTurnAxis === 'x' && x !== 0) {
    axis = 'x'
    dominant = x
  } else if (Math.abs(x) > Math.abs(y)) {
    axis = 'x'
    dominant = x
  } else {
    axis = 'y'
    dominant = y
  }
  if (dominant === 0) return null

  const absDominant = Math.abs(dominant)
  const dir: -1 | 1 = dominant > 0 ? 1 : -1

  if (state.consumed) {
    const crossAxis = state.lastTurnAxis !== null && axis !== state.lastTurnAxis
    if (crossAxis && absDominant < WHEEL_TURN_DISTANCE_PX) {
      return null
    }
    const reversed = !crossAxis && state.lastTurnDirection !== 0 && dir !== state.lastTurnDirection
    if (reversed) {
      if (absDominant < REVERSE_BOUNCE_MIN_DELTA_PX && sinceTurn < REVERSE_BOUNCE_GUARD_MS) {
        return null
      }
      state.consumed = false
      state.distance = 0
      state.lastTurnAxis = null
      state.minAbsDeltaAfterCooldown = Infinity
    } else if (sinceTurn >= WHEEL_REPEAT_COOLDOWN_MS) {
      const isDiscrete = event.deltaMode !== 0
      const isSlowCadenceNotch =
        gap >= DISCRETE_NOTCH_GAP_MS && absDominant >= DISCRETE_NOTCH_MIN_DELTA_PX
      const isReacceleration =
        absDominant >= REACCELERATION_MIN_DELTA_PX
        && absDominant >= state.minAbsDeltaAfterCooldown * REACCELERATION_RATIO
      if (isDiscrete || isSlowCadenceNotch || isReacceleration || crossAxis) {
        state.consumed = false
        state.distance = 0
        state.lastTurnAxis = null
        state.minAbsDeltaAfterCooldown = Infinity
      } else {
        if (absDominant < state.minAbsDeltaAfterCooldown) {
          state.minAbsDeltaAfterCooldown = absDominant
        }
        return null
      }
    } else {
      return null
    }
  }

  if (Math.sign(dominant) !== Math.sign(state.distance)) state.distance = 0
  state.distance += dominant
  if (Math.abs(state.distance) < WHEEL_TURN_DISTANCE_PX) return null

  if (dir === state.lastTurnDirection && sinceTurn >= 0 && sinceTurn < WHEEL_REPEAT_COOLDOWN_MS) {
    state.distance = 0
    state.consumed = true
    state.lastTurnAxis = axis
    state.minAbsDeltaAfterCooldown = Infinity
    return null
  }

  state.distance = 0
  state.consumed = true
  state.lastTurnTime = now
  state.lastTurnDirection = dir
  state.lastTurnAxis = axis
  state.minAbsDeltaAfterCooldown = Infinity
  return dir > 0
}
