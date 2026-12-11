import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { type EdgeEverStatus } from '../api'
import {
  fetchEdgeEverNotebooks,
  fetchEdgeEverStatus,
  readCachedEdgeEverStatus,
} from '../lib/runtimeCache'
import { SettingGroup } from './SettingControls'
import { useI18n } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

export function EdgeEverStatusCard() {
  const { t, formatDateTime } = useI18n()
  const [status, setStatus] = useState<EdgeEverStatus | undefined>(
    () => readCachedEdgeEverStatus() ?? undefined,
  )
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    let stopped = false
    let revision = 0
    let requestedTarget: string | null = null

    const refresh = async () => {
      if (stopped) return
      const current = ++revision
      try {
        const next = await fetchEdgeEverStatus({ force: true })
        if (stopped || current !== revision) return
        setStatus(next)
        setUnavailable(false)
        if (requestedTarget === next.targetKey) return
        requestedTarget = next.targetKey
        if (next.targetKey && next.notebookSelected) {
          void fetchEdgeEverNotebooks().then(() => refresh()).catch(() => undefined)
        }
      } catch {
        if (!stopped && current === revision && !readCachedEdgeEverStatus()) setUnavailable(true)
      }
    }
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const refreshAfterReconnect = () => {
      requestedTarget = null
      void refresh()
    }

    void refresh()
    const timer = window.setInterval(refreshWhenVisible, 5000)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('online', refreshAfterReconnect)
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('online', refreshAfterReconnect)
    }
  }, [])

  const attempt = status?.lastAttempt
  const resolveSyncLabel = (flag: boolean | undefined) =>
    flag
      ? status?.configured
        ? t('settings.edgeeverCard.enabled')
        : t('settings.edgeeverCard.incomplete')
      : t('settings.edgeeverCard.disabled')
  const enabledLabel = resolveSyncLabel(status?.enabled)
  const excerptsLabel = resolveSyncLabel(status?.excerptsEnabled)
  const statsLabel = resolveSyncLabel(status?.statsEnabled)
  const resolvedNotebookName = status?.notebookName
    ? status.notebookSelected
      ? status.notebookName
      : translateBackendMessage(status.notebookName)
    : t('settings.edgeeverCard.notebookNameUnavailable')

  return (
    <SettingGroup
      title={t('settings.edgeeverCard.groupTitle')}
      action={
        status ? (
          <Badge variant={status.enabled && status.configured ? 'default' : 'secondary'} className="text-[11px] font-normal">
            {enabledLabel}
          </Badge>
        ) : undefined
      }
    >
      <div aria-live="polite">
        {status ? (
          <dl className="divide-y divide-border/45 text-[13px]">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="shrink-0 text-muted-foreground">
                {t('settings.edgeeverCard.excerptSyncLabel')}
              </dt>
              <dd className="text-right font-normal text-foreground">{excerptsLabel}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="shrink-0 text-muted-foreground">
                {t('settings.edgeeverCard.statsSyncLabel')}
              </dt>
              <dd className="text-right font-normal text-foreground">{statsLabel}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="shrink-0 text-muted-foreground">
                {t('settings.edgeeverCard.targetNotebookLabel')}
              </dt>
              <dd className="min-w-0 break-words text-right font-normal text-foreground">
                {resolvedNotebookName}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="shrink-0 text-muted-foreground">
                {t('settings.edgeeverCard.lastSyncLabel')}
              </dt>
              <dd className="text-right">
                <span className={attempt && !attempt.succeeded ? 'font-normal text-destructive' : 'font-normal text-foreground'}>
                  {attempt
                    ? attempt.succeeded
                      ? t('settings.edgeeverCard.syncSuccess')
                      : t('settings.edgeeverCard.syncFailed')
                    : t('settings.edgeeverCard.noSyncRecord')}
                </span>
                {attempt && (
                  <time
                    className="block text-xs text-muted-foreground"
                    dateTime={new Date(attempt.finishedAt).toISOString()}
                  >
                    {formatDateTime(attempt.finishedAt, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                )}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="px-4 py-3.5 text-xs text-muted-foreground">
            {unavailable
              ? t('settings.edgeeverCard.statusUnavailable')
              : t('settings.edgeeverCard.statusLoading')}
          </p>
        )}
      </div>
    </SettingGroup>
  )
}
