export type RemoteProgressUpdate = {
  bookId: string
  locator: string
  progress: number
  chapterTitle?: string | null
}

export function pickRemoteProgressPrompt(input: {
  updates: readonly RemoteProgressUpdate[]
  bookId: string
  preview: boolean
  currentLocator: string
  lastSuggestedLocator: string
}): RemoteProgressUpdate | null {
  if (input.preview) return null
  for (const update of input.updates) {
    if (update.bookId !== input.bookId) continue
    const locator = update.locator.trim()
    if (!locator) continue
    if (locator === input.currentLocator || locator === input.lastSuggestedLocator) {
      return null
    }
    return update
  }
  return null
}
