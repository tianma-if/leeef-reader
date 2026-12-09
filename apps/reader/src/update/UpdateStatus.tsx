import { useEffect, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { ExternalLink, RefreshCw, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { t as translate, useI18n } from '../i18n'
import {
  applyUpdate,
  checkForUpdate,
  subscribeUpdate,
  updateErrorMessage,
  updateSnapshot,
  updateStatusView,
} from './updateRuntime'

const latestReleaseUrl = 'https://github.com/tianma-if/leeef-reader/releases/latest'

function releaseNotesUrl(version: string) {
  return `https://github.com/tianma-if/leeef-reader/releases/tag/v${encodeURIComponent(version)}`
}

async function openRelease(url: string) {
  try {
    await openUrl(url)
  } catch (error) {
    toast.error(translate('update.toast.openUrlFailed', { error: updateErrorMessage(error) }))
  }
}

export function UpdateStatus() {
  const { t, formatDateTime } = useI18n()
  const [snapshot, setSnapshot] = useState(() => updateSnapshot())
  useEffect(() => subscribeUpdate(setSnapshot), [])
  const view = updateStatusView(snapshot)
  const version = snapshot.version

  const onAction = () => {
    if (view.actionKind === 'check') {
      void checkForUpdate({ interactive: true })
      return
    }
    void applyUpdate().catch((error) => {
      toast.error(t('update.toast.applyFailed', { error: updateErrorMessage(error) }))
    })
  }

  return (
    <div aria-label={t('update.status.sectionAria')} className="space-y-3 px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5" role="status" aria-live="polite">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-normal text-foreground">{view.detail}</span>
            {view.percentLabel && (
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {view.percentLabel}
              </span>
            )}
          </div>
          {view.bytes ? (
            <p className="text-xs text-muted-foreground tabular-nums">{view.bytes}</p>
          ) : snapshot.checkedAt ? (
            <p className="text-xs text-muted-foreground">
              {t('update.status.lastChecked', { time: formatDateTime(snapshot.checkedAt) })}
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          variant={view.actionKind === 'check' ? 'outline' : 'default'}
          size="sm"
          disabled={view.actionDisabled}
          onClick={onAction}
        >
          {view.actionKind === 'restart' ? (
            <RotateCcw className={cn('size-3.5', view.spinning && 'animate-spin')} />
          ) : (
            <RefreshCw className={cn('size-3.5', view.spinning && 'animate-spin')} />
          )}
          {view.actionLabel}
        </Button>
      </div>

      {view.showProgress && (
        <Progress
          className={cn('h-1.5', view.indeterminate && 'animate-pulse')}
          aria-label={view.detail}
          value={view.indeterminate ? 60 : (view.percent ?? 0)}
        />
      )}

      {view.error && (
        <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs break-words text-destructive">
          {view.error}
        </p>
      )}

      {(view.showReleaseNotes && version) || view.showManualDownload ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {view.showReleaseNotes && version && (
            <Button
              type="button"
              variant="link"
              size="xs"
              className="h-auto px-0 text-xs"
              onClick={() => void openRelease(releaseNotesUrl(version))}
            >
              {t('update.status.viewReleaseNotes')}
              <ExternalLink className="size-3" />
            </Button>
          )}
          {view.showManualDownload && (
            <Button
              type="button"
              variant="link"
              size="xs"
              className="h-auto px-0 text-xs"
              onClick={() => void openRelease(latestReleaseUrl)}
            >
              {t('update.status.downloadFromGitHub')}
              <ExternalLink className="size-3" />
            </Button>
          )}
        </div>
      ) : null}
    </div>
  )
}
