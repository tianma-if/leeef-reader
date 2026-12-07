import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROGRESS_SAVE_DEBOUNCE_MS, ProgressSaver } from './progressSaver'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ProgressSaver', () => {
  it('debounces rapid page turns into a single save of the latest position', () => {
    const save = vi.fn()
    const saver = new ProgressSaver(save)

    saver.schedule({ locator: 'epubcfi(/6/2!/4/2/1:0)', progress: 0.1, chapterTitle: 'Ch 1' })
    vi.advanceTimersByTime(400)
    saver.schedule({ locator: 'epubcfi(/6/2!/4/4/1:0)', progress: 0.11, chapterTitle: 'Ch 1' })
    vi.advanceTimersByTime(400)
    saver.schedule({ locator: 'epubcfi(/6/2!/4/6/1:0)', progress: 0.12, chapterTitle: 'Ch 1' })

    expect(save).not.toHaveBeenCalled()
    vi.advanceTimersByTime(PROGRESS_SAVE_DEBOUNCE_MS)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith({
      locator: 'epubcfi(/6/2!/4/6/1:0)',
      progress: 0.12,
      chapterTitle: 'Ch 1',
    })
  })

  it('flushes immediately when crossing into a new chapter', () => {
    const save = vi.fn()
    const saver = new ProgressSaver(save)

    saver.schedule({ locator: 'c1-p1', progress: 0.1, chapterTitle: 'Ch 1' })
    vi.advanceTimersByTime(PROGRESS_SAVE_DEBOUNCE_MS)
    expect(save).toHaveBeenCalledTimes(1)

    saver.schedule({ locator: 'c2-p1', progress: 0.2, chapterTitle: 'Ch 2' })
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith({
      locator: 'c2-p1',
      progress: 0.2,
      chapterTitle: 'Ch 2',
    })
  })

  it('skips duplicate snapshots and flushes pending work on dispose', () => {
    const save = vi.fn()
    const saver = new ProgressSaver(save)

    saver.schedule({ locator: 'p1', progress: 0.25, chapterTitle: 'Ch 1' })
    saver.dispose()
    expect(save).toHaveBeenCalledTimes(1)

    saver.schedule({ locator: 'p1', progress: 0.25, chapterTitle: 'Ch 1' })
    vi.advanceTimersByTime(PROGRESS_SAVE_DEBOUNCE_MS)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('allows retry when a save promise rejects', async () => {
    const save = vi.fn()
      .mockRejectedValueOnce(new Error('db busy'))
      .mockResolvedValueOnce(undefined)
    const saver = new ProgressSaver(save)

    saver.schedule({ locator: 'p1', progress: 0.5, chapterTitle: 'Ch 1' })
    saver.flush()
    await Promise.resolve()
    await Promise.resolve()

    saver.schedule({ locator: 'p1', progress: 0.5, chapterTitle: 'Ch 1' })
    saver.flush()
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('returns the inflight promise from flush until persistence settles', async () => {
    let resolveSave!: () => void
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve
        }),
    )
    const saver = new ProgressSaver(save)

    expect(saver.flush()).toBeNull()
    saver.schedule({ locator: 'p1', progress: 0.3, chapterTitle: 'Ch 1' })
    const pending = saver.flush()
    expect(pending).not.toBeNull()
    expect(saver.flush()).toBe(pending)

    resolveSave()
    await pending
    expect(saver.flush()).toBeNull()
  })
})
