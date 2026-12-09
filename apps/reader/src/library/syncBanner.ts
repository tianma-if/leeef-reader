import type { Book, SettingsSyncStatus } from '../api'
import { t } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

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
      transfer && total > 0
        ? t('library.syncBanner.syncingProgress', { completed, total })
        : t('library.syncBanner.syncing')

    const detail = currentItem
      ? t('library.syncBanner.currentItem', { item: translateBackendMessage(currentItem) })
      : pendingFileCount > 0
        ? t('library.syncBanner.remainingPending', { count: pendingFileCount })
        : null

    return { mode: 'syncing', title, detail, percent }
  }

  if (pendingFileCount > 0) {
    return {
      mode: 'pending',
      title: t('library.syncBanner.pendingTitle', { count: pendingFileCount }),
      detail: syncStatus?.lastError
        ? t('library.syncBanner.pendingDetailRetry')
        : t('library.syncBanner.pendingDetailDownload'),
      percent: null,
    }
  }

  return null
}
