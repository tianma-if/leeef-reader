import { describe, expect, it, vi } from 'vitest'
import {
  RESUME_SETTLE_DELAY_MS,
  RESUME_SYNC_COOLDOWN_MS,
  createResumeWorkScheduler,
  shouldTriggerResumeAutoSync,
} from './resumeSchedule'

describe('createResumeWorkScheduler', () => {
  it('waits for a foreground animation frame and settle delay before running work', () => {
    vi.useFakeTimers()
    try {
      let visible = true
      let frameCallback: (() => void) | null = null
      const work = vi.fn()
      const scheduler = createResumeWorkScheduler(work, {
        isVisible: () => visible,
        requestFrame: (cb) => {
          frameCallback = cb
          return 1
        },
        cancelFrame: () => {
          frameCallback = null
        },
      })

      scheduler.schedule()
      expect(work).not.toHaveBeenCalled()
      expect(frameCallback).not.toBeNull()

      // Timer does not start until the first foreground frame is produced.
      vi.advanceTimersByTime(RESUME_SETTLE_DELAY_MS * 2)
      expect(work).not.toHaveBeenCalled()

      frameCallback!()
      vi.advanceTimersByTime(RESUME_SETTLE_DELAY_MS - 1)
      expect(work).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1)
      expect(work).toHaveBeenCalledTimes(1)
      visible = false
    } finally {
      vi.useRealTimers()
    }
  })

  it('cancels pending work if hidden again before frame or timer completes', () => {
    vi.useFakeTimers()
    try {
      let visible = true
      let frameCallback: (() => void) | null = null
      const work = vi.fn()
      const scheduler = createResumeWorkScheduler(work, {
        delayMs: 500,
        isVisible: () => visible,
        requestFrame: (cb) => {
          frameCallback = cb
          return 7
        },
        cancelFrame: () => {
          frameCallback = null
        },
      })

      scheduler.schedule()
      frameCallback!()
      visible = false
      scheduler.cancel()
      vi.advanceTimersByTime(1_000)
      expect(work).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('coalesces consecutive schedule calls into a single execution', () => {
    vi.useFakeTimers()
    try {
      const frames = new Map<number, () => void>()
      let nextFrame = 1
      const work = vi.fn()
      const scheduler = createResumeWorkScheduler(work, {
        delayMs: 300,
        isVisible: () => true,
        requestFrame: (cb) => {
          const id = nextFrame++
          frames.set(id, cb)
          return id
        },
        cancelFrame: (id) => {
          frames.delete(id)
        },
      })

      const flushFrames = () => {
        const pending = [...frames.values()]
        frames.clear()
        for (const cb of pending) cb()
      }

      scheduler.schedule()
      scheduler.schedule()
      expect(frames.size).toBe(1)
      flushFrames()
      vi.advanceTimersByTime(150)
      scheduler.schedule()
      flushFrames()
      vi.advanceTimersByTime(300)
      expect(work).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('shouldTriggerResumeAutoSync', () => {
  const now = 1_700_000_100_000

  it('allows paired auto-sync when idle and outside cooldown', () => {
    expect(
      shouldTriggerResumeAutoSync(
        { paired: true, autoSync: true, running: false, lastSuccessAt: now - RESUME_SYNC_COOLDOWN_MS },
        now,
        0,
      ),
    ).toBe(true)
  })

  it('skips when unpaired, autoSync disabled, already running, or within cooldown', () => {
    expect(
      shouldTriggerResumeAutoSync({ paired: false, autoSync: true, running: false }, now, 0),
    ).toBe(false)
    expect(
      shouldTriggerResumeAutoSync({ paired: true, autoSync: false, running: false }, now, 0),
    ).toBe(false)
    expect(
      shouldTriggerResumeAutoSync({ paired: true, autoSync: true, running: true }, now, 0),
    ).toBe(false)
    expect(
      shouldTriggerResumeAutoSync(
        { paired: true, autoSync: true, running: false },
        now,
        now - RESUME_SYNC_COOLDOWN_MS + 1,
      ),
    ).toBe(false)
    expect(
      shouldTriggerResumeAutoSync(
        { paired: true, autoSync: true, running: false, lastSuccessAt: now - 5_000 },
        now,
        0,
      ),
    ).toBe(false)
  })
})
