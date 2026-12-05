/** Keep one follow-up intent: rapid input must not interrupt a turn or build
 * a long backlog that keeps flipping after the reader stops. */
export class TurnQueue {
  private pending: { action: () => Promise<void>; settle: () => void } | null = null
  busy = false

  constructor(private readonly onError: (error: unknown) => void) {}

  run(action: () => Promise<void>): Promise<void> {
    return new Promise<void>((resolve) => {
      if (this.pending) this.pending.settle()
      this.pending = { action, settle: resolve }
      if (!this.busy) void this.drain()
    })
  }

  clear() {
    if (this.pending) {
      this.pending.settle()
      this.pending = null
    }
  }

  private async drain() {
    this.busy = true
    try {
      while (this.pending) {
        const next = this.pending
        this.pending = null
        try {
          await next.action()
        } catch (error) {
          this.clear()
          this.onError(error)
        } finally {
          next.settle()
        }
      }
    } finally {
      this.busy = false
    }
  }
}
