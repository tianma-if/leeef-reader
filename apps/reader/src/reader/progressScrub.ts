export const PROGRESS_SLIDER_MAX = 1000

export function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

export function fractionToSliderValue(fraction: number, max = PROGRESS_SLIDER_MAX): number {
  return Math.round(clampFraction(fraction) * max)
}

/**
 * Coordinates interactive preview and commit for the reading progress slider.
 *
 * Radix Slider skips `onValueCommit` if a controlled `value` has not re-rendered
 * before `pointerup` (e.g. a fast tap), and invokes `props.onPointerUp` before
 * its own `onSlideEnd`. Committing on `onPointerUp` while deduplicating the
 * immediate synchronous `onValueCommit` handles taps, drags, and keyboard input
 * reliably without duplicate jumps.
 */
export class ProgressScrubController {
  private pointerActive = false
  private pendingValue: number | null = null
  private lastPointerCommitted: number | null = null
  private commitToken = 0

  constructor(
    private readonly onPreview: (value: number | null) => void,
    private readonly onCommit: (fraction: number) => Promise<void> | void,
    private readonly max = PROGRESS_SLIDER_MAX,
  ) {}

  private normalize(value: number): number | null {
    if (!Number.isFinite(value)) return null
    return Math.min(this.max, Math.max(0, Math.round(value)))
  }

  private commit(value: number, fromPointerUp: boolean) {
    this.pendingValue = null
    if (fromPointerUp) {
      this.lastPointerCommitted = value
      queueMicrotask(() => {
        if (this.lastPointerCommitted === value) this.lastPointerCommitted = null
      })
    } else {
      this.lastPointerCommitted = null
    }
    this.onPreview(value)
    const token = ++this.commitToken
    void Promise.resolve()
      .then(() => this.onCommit(value / this.max))
      .catch(() => undefined)
      .finally(() => {
        if (this.commitToken === token && this.pendingValue === null && !this.pointerActive) {
          this.onPreview(null)
        }
      })
  }

  get isPointerActive() {
    return this.pointerActive
  }

  onPointerDown() {
    this.pointerActive = true
    this.lastPointerCommitted = null
  }

  onValueChange(value: number) {
    const normalized = this.normalize(value)
    if (normalized === null) return
    if (!this.pointerActive) return
    this.pendingValue = normalized
    this.lastPointerCommitted = null
    this.onPreview(normalized)
  }

  onPointerUp() {
    const pending = this.pendingValue
    this.pointerActive = false
    if (pending !== null) {
      this.commit(pending, true)
    }
  }

  onValueCommit(value: number) {
    const normalized = this.normalize(value)
    if (normalized === null) return
    if (this.lastPointerCommitted === normalized) {
      this.lastPointerCommitted = null
      return
    }
    this.pointerActive = false
    this.commit(normalized, false)
  }

  onPointerCancel() {
    this.pointerActive = false
    this.pendingValue = null
    this.lastPointerCommitted = null
    this.commitToken += 1
    this.onPreview(null)
  }

  onLostPointerCapture() {
    if (this.pointerActive) this.onPointerCancel()
  }

  reset() {
    this.pointerActive = false
    this.pendingValue = null
    this.lastPointerCommitted = null
    this.commitToken += 1
    this.onPreview(null)
  }
}
