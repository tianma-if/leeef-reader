export const EDGE_ZONE_RATIO = 0.18
export const CENTER_MIN = 0.375
export const CENTER_MAX = 0.625
export const COMMIT_PROGRESS = 0.18
export const MAX_COMMIT_DISTANCE_PX = 76
export const MIN_COMMIT_DISTANCE_PX = 24
export const FLICK_PROJECT_MS = 200
export const SETTLE_MS = 280
export const SETTLE_FLOOR_MS = 90
export const SETTLE_FAST_FLOOR_MS = 85
export type SettleCurve = readonly [number, number, number, number]
export const DEFAULT_SETTLE_CURVE: SettleCurve = [0.22, 1, 0.36, 1]
export const GENTLE_SETTLE_CURVE: SettleCurve = [0.25, 0.375, 0.32, 1]
export const DEFAULT_SETTLE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'
export const TAP_SLOP_PX = 12

export type Zone = 'left' | 'center' | 'right'

export const zoneOf = (ratio: number): Zone => {
  if (ratio < CENTER_MIN) return 'left'
  if (ratio > CENTER_MAX) return 'right'
  return 'center'
}

export const shouldCommitTurn = (
  progress: number,
  velocityPxPerMs: number,
  width: number,
) => {
  if (width <= 0) return progress > COMMIT_PROGRESS
  const distance = progress * width
  const minDistance = Math.min(MIN_COMMIT_DISTANCE_PX, width * 0.08)
  if (distance < minDistance) return false
  const threshold = Math.min(width * COMMIT_PROGRESS, MAX_COMMIT_DISTANCE_PX)
  const projected = distance + velocityPxPerMs * FLICK_PROJECT_MS
  return projected > threshold
}

export type SettleMotion = {
  duration: number
  easing: string
  curve: SettleCurve
}

export const resolveSettleMotion = ({
  from,
  target,
  width = 0,
  velocityPxPerMs = 0,
  baseMs = SETTLE_MS,
  floorMs = SETTLE_FLOOR_MS,
  fastFloorMs = SETTLE_FAST_FLOOR_MS,
}: {
  from: number
  target: number
  width?: number
  velocityPxPerMs?: number
  baseMs?: number
  floorMs?: number
  fastFloorMs?: number
}): SettleMotion => {
  const travelRatio = Math.abs(target - from)
  const scaledBase = Math.max(floorMs, Math.round(baseMs * travelRatio))
  if (width <= 0 || travelRatio <= 0 || !Number.isFinite(velocityPxPerMs)) {
    return { duration: scaledBase, easing: DEFAULT_SETTLE_EASING, curve: DEFAULT_SETTLE_CURVE }
  }
  const direction = target >= from ? 1 : -1
  const towardVelocity = velocityPxPerMs * direction
  if (towardVelocity <= 0) {
    const curve = velocityPxPerMs === 0 ? DEFAULT_SETTLE_CURVE : GENTLE_SETTLE_CURVE
    return {
      duration: scaledBase,
      easing: `cubic-bezier(${curve[0]}, ${curve[1]}, ${curve[2]}, ${curve[3]})`,
      curve,
    }
  }
  const remainingPx = travelRatio * width
  const duration = Math.max(
    fastFloorMs,
    Math.min(scaledBase, Math.round((remainingPx * 2.0) / towardVelocity)),
  )
  const rawSlope = (towardVelocity * duration) / remainingPx
  const slope = Math.max(1.5, Math.min(4.2, rawSlope))
  let x1 = 0.25
  let y1 = slope * x1
  if (y1 > 1) {
    y1 = 1
    x1 = 1 / slope
  }
  const round3 = (n: number) => Number(n.toFixed(3))
  const curve: SettleCurve = [round3(x1), round3(y1), 0.32, 1]
  return {
    duration,
    easing: `cubic-bezier(${curve[0]}, ${curve[1]}, ${curve[2]}, ${curve[3]})`,
    curve,
  }
}

export const settleDuration = (
  from: number,
  target: number,
  velocityPxPerMs = 0,
  width = 0,
) => {
  if (!velocityPxPerMs || width <= 0) {
    return Math.max(SETTLE_FLOOR_MS, SETTLE_MS * Math.abs(target - from))
  }
  return resolveSettleMotion({ from, target, width, velocityPxPerMs }).duration
}

export const releaseVelocity = (
  samples: { distance: number; time: number }[],
  now: number,
) => {
  const windowed = samples.filter((sample) => now - sample.time <= 90)
  if (windowed.length < 2) return 0
  const first = windowed[0]!
  const last = windowed[windowed.length - 1]!
  const dt = last.time - first.time
  if (dt <= 0) return 0
  return (last.distance - first.distance) / dt
}
