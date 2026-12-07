import type { Book, SettingsSyncStatus } from '../api'

export type LibrarySyncBanner = {
  mode: 'syncing' | 'pending'
  title: string
  detail: string | null
  percent: number | null
}

export function isBookDownloading(
  book: Pick<Book, 'id' | 'sha256' | 'isAvailableLocally'>,
  syncStatus: SettingsSyncStatus | null,
  downloadingBookIds: ReadonlySet<string>,
): boolean {
  if (book.isAvailableLocally) return false
  if (downloadingBookIds.has(book.id)) return true
  return Boolean(
    syncStatus?.running &&
      syncStatus.progress.phase === 'downloading' &&
      syncStatus.progress.currentBookHash === book.sha256,
  )
}

export function resolveLibrarySyncBanner(
  syncStatus: SettingsSyncStatus | null,
  pendingFileCount: number,
): LibrarySyncBanner | null {
  if (syncStatus?.running && syncStatus.libraryEnabled) {
    const { phase, completed, total, currentItem } = syncStatus.progress
    const transfer = phase === 'downloading' || phase === 'uploading'
    const percent =
      transfer && total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : null

    const title =
      transfer && total > 0 ? `正在同步书架书籍（${completed} / ${total}）` : '正在同步书架书籍…'

    const detail = currentItem
      ? `当前：${currentItem}`
      : pendingFileCount > 0
        ? `还有 ${pendingFileCount} 本书等待同步`
        : null

    return { mode: 'syncing', title, detail, percent }
  }

  if (pendingFileCount > 0) {
    return {
      mode: 'pending',
      title: `有 ${pendingFileCount} 本书等待同步`,
      detail: syncStatus?.lastError
        ? '点击书籍可立即下载，或重试同步'
        : '点击书籍可立即下载阅读',
      percent: null,
    }
  }

  return null
}
