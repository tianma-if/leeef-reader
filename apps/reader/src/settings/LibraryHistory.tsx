import { useRef, useState } from 'react'
import { History, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { api, type LibraryHistoryEntry, type LibraryHistoryRecord } from '../api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SettingSegmented } from './SettingControls'
import { useI18n } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

function VersionContent({ record }: { record: LibraryHistoryRecord | null }) {
  const { t, formatDateTime } = useI18n()
  if (!record) return <p className="text-xs text-muted-foreground">{t('settings.history.recordMissing')}</p>
  const deleted = record.deleted || record.data.is_deleted === 1
  return (
    <div className="space-y-2 text-sm break-words">
      <p className="text-xs text-muted-foreground">
        {t('settings.history.recordMeta', {
          time: formatDateTime(record.modifiedAt),
          device: record.deviceId.slice(0, 8),
        })}
        {deleted ? t('settings.history.deletedSuffix') : ''}
      </p>
      {record.table === 'excerpts' ? (
        <>
          <p className="whitespace-pre-wrap leading-relaxed">
            {record.data.quote || t('settings.history.noQuote')}
          </p>
          <p className="whitespace-pre-wrap text-xs text-muted-foreground">
            {t('settings.history.noteLine', {
              note: record.data.note || t('settings.history.noNote'),
            })}
          </p>
        </>
      ) : (
        <p className="tabular-nums">
          {record.data.chapter_title || t('settings.history.readingPosition')} ·{' '}
          {((record.data.progress ?? 0) * 100).toFixed(1)}%
        </p>
      )}
    </div>
  )
}

export function LibraryHistory({
  onRestored,
  buttonLabel,
}: {
  onRestored: () => void
  buttonLabel?: string
}) {
  const { t, formatDateTime } = useI18n()
  const resolvedButtonLabel = buttonLabel ?? t('settings.history.viewButton')
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<LibraryHistoryEntry[]>([])
  const [selected, setSelected] = useState<LibraryHistoryEntry | null>(null)
  const [loading, setLoading] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [kind, setKind] = useState<'excerpts' | 'reading_progresses' | null>(null)
  const request = useRef(0)

  const load = async (beforeId: number | null = null, filter = kind) => {
    const sequence = ++request.current
    setLoading(true)
    setError('')
    if (beforeId === null) {
      setEntries([])
      setSelected(null)
      setHasMore(false)
    }
    try {
      const next = await api.libraryHistory(beforeId, filter)
      if (sequence !== request.current) return
      setEntries((current) => (beforeId === null ? next : [...current, ...next]))
      setHasMore(next.length === 30)
    } catch (cause) {
      if (sequence === request.current) setError(String(cause))
    } finally {
      if (sequence === request.current) setLoading(false)
    }
  }

  const restore = async () => {
    if (!selected) return
    setRestoring(true)
    setError('')
    try {
      const expected = selected.current
        ? { modifiedAt: selected.current.modifiedAt, deviceId: selected.current.deviceId }
        : null
      await api.libraryHistoryRestore(selected.id, expected)
      toast.success(t('settings.history.restoredToast'))
      onRestored()
      await load()
    } catch (cause) {
      setError(String(cause))
    } finally {
      setRestoring(false)
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true)
          void load()
        }}
      >
        <History className="size-3.5" />
        {resolvedButtonLabel}
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (restoring) return
          setOpen(next)
          if (!next) {
            request.current++
            setLoading(false)
            setSelected(null)
          }
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('settings.history.dialogTitle')}</DialogTitle>
            <DialogDescription>{t('settings.history.dialogDesc')}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {!selected ? (
              <SettingSegmented
                ariaLabel={t('settings.history.kindAria')}
                value={kind ?? ''}
                disabled={loading || restoring}
                options={[
                  { value: '', label: t('settings.history.kindAll') },
                  { value: 'excerpts', label: t('settings.history.kindExcerpts') },
                  { value: 'reading_progresses', label: t('settings.history.readingPosition') },
                ] as const}
                onChange={(choice) => {
                  const filter = choice || null
                  setKind(filter)
                  void load(null, filter)
                }}
              />
            ) : (
              <span className="text-xs text-muted-foreground">
                {t('settings.history.compareHint')}
              </span>
            )}
            <Button variant="outline" size="sm" disabled={loading || restoring} onClick={() => void load()}>
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              {t('common.refresh')}
            </Button>
          </div>

          {error ? <p role="alert" className="text-sm text-destructive break-words">{error}</p> : null}

          {selected ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium break-words">
                  {translateBackendMessage(selected.bookTitle)}
                </h3>
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {selected.record.table === 'excerpts'
                    ? t('settings.history.badgeExcerpt')
                    : t('settings.history.readingPosition')}
                </Badge>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <section className="space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3.5">
                  <h4 className="text-xs font-medium text-primary">
                    {t('settings.history.targetVersionHeading')}
                  </h4>
                  <VersionContent record={selected.record} />
                </section>
                <section className="space-y-2 rounded-xl border bg-muted/20 p-3.5">
                  <h4 className="text-xs font-medium text-muted-foreground">
                    {t('settings.history.currentVersionHeading')}
                  </h4>
                  <VersionContent record={selected.current} />
                </section>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t('settings.history.restoreExplain')}
              </p>
              {!selected.restorable ? (
                <p className="text-xs text-destructive">{t('settings.history.reimportBookFirst')}</p>
              ) : null}
              <DialogFooter>
                <Button variant="outline" disabled={restoring} onClick={() => setSelected(null)}>
                  {t('settings.history.backToList')}
                </Button>
                <Button disabled={restoring || !selected.restorable} onClick={() => void restore()}>
                  {restoring
                    ? t('settings.history.restoring')
                    : t('settings.history.confirmRestoreVersion')}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              {!loading && !error && entries.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {t('settings.history.empty')}
                </p>
              ) : null}
              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80">
                {entries.map((entry) => (
                  <li key={entry.id} className="bg-card px-3.5 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium break-words">
                            {translateBackendMessage(entry.bookTitle)}
                          </span>
                          <Badge variant="secondary" className="text-[10px] font-normal">
                            {entry.record.table === 'excerpts'
                              ? t('settings.history.badgeExcerpt')
                              : t('settings.history.readingPosition')}
                          </Badge>
                          {(entry.current?.deleted || entry.current?.data.is_deleted === 1) && (
                            <Badge variant="destructive" className="text-[10px] font-normal">
                              {t('settings.history.badgeDeleted')}
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {formatDateTime(entry.record.modifiedAt)}
                        </p>
                        <p className="line-clamp-2 text-xs text-muted-foreground break-words">
                          {entry.record.table === 'excerpts'
                            ? entry.record.data.note || entry.record.data.quote
                            : `${entry.record.data.chapter_title || t('settings.history.readingPosition')} · ${((entry.record.data.progress ?? 0) * 100).toFixed(1)}%`}
                        </p>
                      </div>
                      <Button variant="outline" size="xs" className="shrink-0" onClick={() => setSelected(entry)}>
                        {t('settings.history.compareAndRestore')}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              {loading ? (
                <p role="status" className="text-center text-xs text-muted-foreground">
                  {t('settings.history.loading')}
                </p>
              ) : hasMore ? (
                <Button variant="outline" size="sm" onClick={() => void load(entries[entries.length - 1]?.id ?? null)}>
                  {t('settings.history.loadMore')}
                </Button>
              ) : null}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
