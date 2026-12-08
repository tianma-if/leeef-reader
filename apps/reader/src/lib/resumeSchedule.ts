import type { SettingsSyncStatus } from '../api'

export const RESUME_SETTLE_DELAY_MS = 1_500
export const RESUME_SYNC_COOLDOWN_MS = 15_000

export type ResumeWorkSchedulerOptions = {
  delayMs?: number
  isVisible?: () => boolean
  requestFrame?: (callback: () => void) => number
  cancelFrame?: (handle: number) => void
  setTimer?: (callback: () => void, ms: number) => number
  clearTimer?: (handle: number) => void
}

export type ResumeWorkScheduler = {
  schedule: () => void
  cancel: () => void
}

/**
 * Defers non-urgent background work when returning from background until after
 * the browser/WebView has produced a foreground animation frame and settled,
 * so IPC, SQLite locks, and network I/O never stall resume painting.
 */
export function createResumeWorkScheduler(
  work: () => void,
  options: ResumeWorkSchedulerOptions = {},
): ResumeWorkScheduler {
  const delayMs = options.delayMs ?? RESUME_SETTLE_DELAY_MS
  const isVisible =
    options.isVisible ??
    (() => typeof document === 'undefined' || document.visibilityState === 'visible')
  const requestFrame =
    options.requestFrame ??
    ((callback: () => void) =>
      typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame(() => callback())
        : globalThis.setTimeout(callback, 16) as unknown as number)
  const cancelFrame =
    options.cancelFrame ??
    ((handle: number) => {
      if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(handle)
      } else {
        globalThis.clearTimeout(handle)
      }
    })
  const setTimer =
    options.setTimer ??
    ((callback: () => void, ms: number) => globalThis.setTimeout(callback, ms) as unknown as number)
  const clearTimer =
    options.clearTimer ?? ((handle: number) => globalThis.clearTimeout(handle))

  let frameId: number | null = null
  let timerId: number | null = null

  const cancel = () => {
    if (frameId !== null) {
      cancelFrame(frameId)
      frameId = null
    }
    if (timerId !== null) {
      clearTimer(timerId)
      timerId = null
    }
  }

  const schedule = () => {
    cancel()
    if (!isVisible()) return
    frameId = requestFrame(() => {
      frameId = null
      if (!isVisible()) return
      timerId = setTimer(() => {
        timerId = null
        if (!isVisible()) return
        work()
      }, delayMs)
    })
  }

  return { schedule, cancel }
}

export function shouldTriggerResumeAutoSync(
  status: Pick<SettingsSyncStatus, 'paired' | 'autoSync' | 'running' | 'lastSuccessAt'>,
  nowMs: number,
  lastTriggeredAtMs: number,
  cooldownMs = RESUME_SYNC_COOLDOWN_MS,
): boolean {
  if (!status.paired || !status.autoSync || status.running) return false
  if (lastTriggeredAtMs > 0 && nowMs - lastTriggeredAtMs < cooldownMs) return false
  if (
    typeof status.lastSuccessAt === 'number' &&
    status.lastSuccessAt > 0 &&
    nowMs - status.lastSuccessAt < cooldownMs
  ) {
    return false
  }
  return true
}
