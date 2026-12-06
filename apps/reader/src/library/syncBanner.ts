import type { Book, SettingsSyncStatus } from '../api'

export type LibrarySyncBanner = {
  mode: 'syncing' | 'pending'
  title: string
  detail: string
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

    let title = '正在同步书库…'
    if (phase === 'downloading') {
      title = total > 0 ? `正在同步书籍文件（${completed} / ${total}）` : '正在同步书籍文件…'
    } else if (phase === 'uploading') {
      title = total > 0 ? `正在上传书籍文件（${completed} / ${total}）` : '正在上传书籍文件…'
    } else if (phase === 'discovering' || phase === 'merging') {
      title = '正在同步书架目录…'
    } else if (phase === 'publishing') {
      title = '正在发布书架目录…'
    }

    const detail = currentItem
      ? `当前：${currentItem}`
      : pendingFileCount > 0
        ? `书名已同步到书架，还有 ${pendingFileCount} 本等待文件`
        : '书名与目录会优先同步到书架，文件随后在后台传输'

    return { mode: 'syncing', title, detail, percent }
  }

  if (pendingFileCount > 0) {
    return {
      mode: 'pending',
      title: `有 ${pendingFileCount} 本书等待同步文件`,
      detail: syncStatus?.lastError
        ? '书名已同步到书架，点击书籍可优先下载，或重试同步补全文件'
        : '书名已同步到书架，点击书籍可优先下载阅读',
      percent: null,
    }
  }

  return null
}
