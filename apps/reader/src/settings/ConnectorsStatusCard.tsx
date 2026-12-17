import { useEffect, useState } from 'react'
import { Cloud, FileText, FolderOpen, MonitorSmartphone } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { type ConnectorProvider, type ConnectorStatus } from '../api'
import { fetchConnectorStatus, readCachedConnectorStatus } from '../lib/runtimeCache'
import { SettingGroup } from './SettingControls'
import { providerDisplayName } from './ConnectorsSettings'
import { useI18n } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

function ProviderIcon({ provider }: { provider: ConnectorProvider }) {
  switch (provider) {
    case 'edgeever':
      return <Cloud className="size-3.5 text-muted-foreground" />
    case 'obsidian':
      return <FolderOpen className="size-3.5 text-muted-foreground" />
    case 'notion':
      return <FileText className="size-3.5 text-muted-foreground" />
  }
}

export function ConnectorsStatusCard() {
  const { t, formatDateTime } = useI18n()
  const [statuses, setStatuses] = useState<ConnectorStatus[] | undefined>(
    () => readCachedConnectorStatus() ?? undefined,
  )
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    let stopped = false
    let revision = 0

    const refresh = async () => {
      if (stopped) return
      const current = ++revision
      try {
        const next = await fetchConnectorStatus({ force: true })
        if (stopped || current !== revision) return
        setStatuses(next)
        setUnavailable(false)
      } catch {
        if (!stopped && current === revision && !readCachedConnectorStatus()) {
          setUnavailable(true)
        }
      }
    }
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }

    void refresh()
    const timer = window.setInterval(refreshWhenVisible, 5000)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('online', refresh)
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('online', refresh)
    }
  }, [])

  const cloudStatuses = statuses?.filter((item) => item.portable)

  const resolveSyncLabel = (flag: boolean, configured: boolean) =>
    flag
      ? configured
        ? t('settings.connectors.statusEnabled')
        : t('settings.connectors.statusIncomplete')
      : t('settings.connectors.statusDisabled')

  if (!cloudStatuses) {
    return (
      <SettingGroup title={t('settings.connectors.groupTitle')}>
        <p className="px-4 py-3.5 text-xs text-muted-foreground">
          {unavailable
            ? t('settings.edgeeverCard.statusUnavailable')
            : t('settings.edgeeverCard.statusLoading')}
        </p>
      </SettingGroup>
    )
  }

  if (cloudStatuses.length === 0) {
    return (
      <SettingGroup title={t('settings.connectors.groupTitle')}>
        <div className="flex items-start gap-3 px-4 py-3.5 text-xs leading-relaxed text-muted-foreground">
          <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p>{t('settings.connectors.mobileEmptyHint')}</p>
        </div>
      </SettingGroup>
    )
  }

  return (
    <div className="grid gap-4">
      {cloudStatuses.map((status) => {
        const attempt = status.lastAttempt
        const enabledLabel = resolveSyncLabel(status.enabled, status.configured)
        const excerptsLabel = resolveSyncLabel(status.excerptsEnabled, status.configured)
        const statsLabel = resolveSyncLabel(status.statsEnabled, status.configured)
        const resolvedTarget = status.targetSummary
          ? translateBackendMessage(status.targetSummary)
          : t('settings.edgeeverCard.notebookNameUnavailable')

        return (
          <SettingGroup
            key={status.id}
            title={`${status.name} · ${providerDisplayName(status.provider)}`}
            action={
              <Badge
                variant={status.enabled && status.configured ? 'default' : 'secondary'}
                className="text-[11px] font-normal"
              >
                {enabledLabel}
              </Badge>
            }
          >
            <div aria-live="polite">
              <dl className="divide-y divide-border/45 text-[13px]">
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <dt className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                    <ProviderIcon provider={status.provider} />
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
                    {t('settings.connectors.mobileTargetLabel')}
                  </dt>
                  <dd className="min-w-0 break-words text-right font-normal text-foreground">
                    {resolvedTarget}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <dt className="shrink-0 text-muted-foreground">
                    {t('settings.edgeeverCard.lastSyncLabel')}
                  </dt>
                  <dd className="text-right">
                    <span
                      className={
                        attempt && !attempt.succeeded
                          ? 'font-normal text-destructive'
                          : 'font-normal text-foreground'
                      }
                    >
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
            </div>
          </SettingGroup>
        )
      })}
    </div>
  )
}
