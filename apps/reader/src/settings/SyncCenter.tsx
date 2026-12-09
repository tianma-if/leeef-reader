import { useState } from 'react'
import { AlertCircle, CheckCircle2, CloudOff, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { api, type SettingsSyncStatus } from '../api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { useI18n, type MessageKey } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

const PHASE_KEYS: Record<string, MessageKey> = {
  configuration: 'settings.syncCenter.phase.configuration',
  preparing: 'settings.syncCenter.phase.preparing',
  uploading: 'settings.syncCenter.phase.uploading',
  publishing: 'settings.syncCenter.phase.publishing',
  discovering: 'settings.syncCenter.phase.discovering',
  downloading: 'settings.syncCenter.phase.downloading',
  merging: 'settings.syncCenter.phase.merging',
  complete: 'settings.syncCenter.phase.complete',
}

export function SyncCenter({
  status,
  onStatus,
}: {
  status: SettingsSyncStatus | null
  onStatus: (status: SettingsSyncStatus) => void
}) {
  const { t, formatDateTime } = useI18n()
  const phaseLabel = (phase?: string) => (phase && PHASE_KEYS[phase] ? t(PHASE_KEYS[phase]) : undefined)
  const [requesting, setRequesting] = useState(false)
  const busy = requesting || Boolean(status?.running)
  const progress = status?.progress
  const transfer = progress && ['uploading', 'downloading'].includes(progress.phase)
  const canSync = Boolean(status && status.paired && status.configured)

  const retry = async () => {
    setRequesting(true)
    try {
      if (!status) {
        onStatus(await api.settingsSyncStatus())
        return
      }
      const next = await api.settingsSyncNow()
      onStatus(next)
      if (!next.running) toast.success(t('settings.syncCenter.completedToast'))
    } catch (cause) {
      toast.error(String(cause))
      try {
        onStatus(await api.settingsSyncStatus())
      } catch {
        /* Keep the visible last outcome. */
      }
    } finally {
      setRequesting(false)
    }
  }

  const scopeText = status?.libraryEnabled
    ? t('settings.syncCenter.scopeFull')
    : t('settings.syncCenter.scopeSettingsOnly')
  const modeText = status?.autoSync
    ? t('settings.syncCenter.modeAuto')
    : t('settings.syncCenter.modeManual')

  const state = !status
    ? {
        tone: 'muted',
        label: t('settings.syncCenter.readingStatusLabel'),
        detail: t('settings.syncCenter.readingStatusDetail'),
      }
    : !status.paired
      ? {
          tone: 'muted',
          label: t('settings.syncCenter.unpairedLabel'),
          detail: t('settings.syncCenter.unpairedDetail'),
        }
      : !status.configured
        ? {
            tone: 'muted',
            label: t('settings.syncCenter.unconfiguredLabel'),
            detail: t('settings.syncCenter.unconfiguredDetail'),
          }
        : busy
          ? {
              tone: 'active',
              label: phaseLabel(progress?.phase) ?? t('settings.syncCenter.syncingFallback'),
              detail: scopeText,
            }
          : status.lastError
            ? {
                tone: 'error',
                label: t('settings.syncCenter.incompleteLabel'),
                detail: `${scopeText} · ${modeText}`,
              }
            : status.lastSuccessAt
              ? {
                  tone: 'ok',
                  label: t('settings.syncCenter.syncedLabel'),
                  detail: t('settings.syncCenter.lastSuccessDetail', {
                    time: formatDateTime(status.lastSuccessAt),
                  }),
                }
              : {
                  tone: 'muted',
                  label: t('settings.syncCenter.waitingFirstLabel'),
                  detail: `${scopeText} · ${modeText}`,
                }

  return (
    <section
      aria-label={t('settings.syncCenter.sectionAria')}
      className="overflow-hidden rounded-xl border border-border/80 bg-card"
    >
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3" role="status" aria-live="polite">
          <div
            className={cn(
              'mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg',
              state.tone === 'ok' && 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
              state.tone === 'active' && 'bg-primary/10 text-primary',
              state.tone === 'error' && 'bg-destructive/10 text-destructive',
              state.tone === 'muted' && 'bg-muted text-muted-foreground',
            )}
          >
            {state.tone === 'error' ? (
              <AlertCircle className="size-4" />
            ) : state.tone === 'ok' ? (
              <CheckCircle2 className="size-4" />
            ) : state.tone === 'active' ? (
              <RefreshCw className="size-4 animate-spin" />
            ) : (
              <CloudOff className="size-4" />
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-normal text-foreground">{state.label}</span>
              {status?.paired && status.configured && (
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {modeText}
                </Badge>
              )}
              {status?.libraryEnabled && (status.pendingRecords ?? 0) > 0 && (
                <Badge variant="outline" className="text-[11px] font-normal tabular-nums">
                  {t('settings.syncCenter.pendingRecords', {
                    count: status.pendingRecords ?? 0,
                  })}
                </Badge>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{state.detail}</p>
            {status?.lastAttemptAt && status.lastAttemptAt !== status.lastSuccessAt && (
              <p className="text-[11px] text-muted-foreground">
                {t('settings.syncCenter.lastAttempt', {
                  time: formatDateTime(status.lastAttemptAt),
                })}
              </p>
            )}
          </div>
        </div>

        <Button
          variant={status?.lastError ? 'default' : 'outline'}
          size="sm"
          className="shrink-0 self-start sm:self-center"
          disabled={busy || (status !== null && !canSync)}
          onClick={() => void retry()}
        >
          <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
          {busy
            ? t('settings.syncCenter.btnSyncing')
            : !status
              ? t('settings.syncCenter.btnReadStatus')
              : status.lastError
                ? t('settings.syncCenter.btnRetrySync')
                : t('settings.syncCenter.btnSyncNow')}
        </Button>
      </div>

      {((busy || status?.lastError) && (progress?.currentItem || transfer)) && (
        <div className="space-y-2 border-t border-border/45 bg-muted/25 px-4 py-3 text-xs">
          {progress?.currentItem && (
            <p className="truncate text-muted-foreground">
              {t('settings.syncCenter.currentFile', {
                item: translateBackendMessage(progress.currentItem),
              })}
            </p>
          )}
          {transfer && (
            <>
              <div className="flex items-center justify-between gap-2 text-muted-foreground tabular-nums">
                <span>
                  {t('settings.syncCenter.transferProgress', {
                    phase: phaseLabel(progress.phase) ?? t('settings.syncCenter.syncWord'),
                    completed: progress.completed,
                    total: progress.total,
                  })}
                </span>
                {progress.total > 0 && (
                  <span className="font-mono">
                    {Math.round((progress.completed / progress.total) * 100)}%
                  </span>
                )}
              </div>
              {progress.total > 0 && (
                <Progress
                  className="h-1.5"
                  aria-label={phaseLabel(progress.phase) ?? t('settings.syncCenter.syncWord')}
                  value={Math.round((progress.completed / progress.total) * 100)}
                />
              )}
            </>
          )}
        </div>
      )}

      {status?.lastError && (
        <div className="border-t border-destructive/20 bg-destructive/8 px-4 py-3 text-xs text-destructive">
          <p className="font-medium break-words">
            {t('settings.syncCenter.phaseFailed', {
              phase: phaseLabel(progress?.phase) ?? t('settings.syncCenter.syncWord'),
              error: translateBackendMessage(status.lastError),
            })}
          </p>
          <p className="mt-1 text-destructive/85">
            {t('settings.syncCenter.errorRecoveryHint')}
          </p>
        </div>
      )}
    </section>
  )
}
