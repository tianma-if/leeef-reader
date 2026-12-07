export type ProgressSnapshot = {
  locator: string
  progress: number
  chapterTitle?: string
}

export const PROGRESS_SAVE_DEBOUNCE_MS = 1800

/**
 * Debounce high-frequency reading progress writes so swiping thousands of
 * pages per day does not trigger synchronous SQLite disk commits on every turn,
 * while guaranteeing immediate persistence on chapter boundaries, page hide,
 * or reader close.
 */
export class ProgressSaver {
  private pending: ProgressSnapshot | null = null
  private lastSavedKey = ''
  private lastChapter: string | undefined
  private timer = 0
  private inflight: Promise<void> | null = null

  constructor(
    private readonly save: (snapshot: ProgressSnapshot) => Promise<unknown> | void,
    private readonly delayMs = PROGRESS_SAVE_DEBOUNCE_MS,
  ) {}

  schedule(snapshot: ProgressSnapshot) {
    const key = this.keyOf(snapshot)
    if (key === this.lastSavedKey && !this.pending) return
    const chapterChanged = this.lastChapter !== undefined && snapshot.chapterTitle !== this.lastChapter
    this.pending = snapshot
    if (chapterChanged) {
      void this.flush()
      return
    }
    this.clearTimer()
    this.timer = globalThis.setTimeout(() => {
      this.timer = 0
      void this.flush()
    }, this.delayMs) as unknown as number
  }

  flush(): Promise<void> | null {
    this.clearTimer()
    const next = this.pending
    this.pending = null
    if (!next) return this.inflight
    const key = this.keyOf(next)
    if (key === this.lastSavedKey) return this.inflight
    this.lastSavedKey = key
    this.lastChapter = next.chapterTitle
    let result: Promise<unknown> | void
    try {
      result = this.save(next)
    } catch {
      if (this.lastSavedKey === key) this.lastSavedKey = ''
      return this.inflight
    }
    const run = Promise.resolve(result)
      .then(
        () => undefined,
        () => {
          // Allow a subsequent schedule/flush to retry if persistence failed.
          if (this.lastSavedKey === key) this.lastSavedKey = ''
        },
      )
      .finally(() => {
        if (this.inflight === run) this.inflight = null
      })
    this.inflight = run
    return run
  }

  dispose() {
    void this.flush()
  }

  private clearTimer() {
    if (this.timer) {
      globalThis.clearTimeout(this.timer)
      this.timer = 0
    }
  }

  private keyOf(snapshot: ProgressSnapshot) {
    return `${snapshot.locator}\u0000${snapshot.progress.toFixed(6)}\u0000${snapshot.chapterTitle ?? ''}`
  }
}
