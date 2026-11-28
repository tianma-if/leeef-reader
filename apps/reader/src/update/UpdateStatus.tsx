import { useEffect, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { RefreshCw, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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
    toast.error(`无法打开链接：${updateErrorMessage(error)}`)
  }
}

export function UpdateStatus() {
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
      toast.error(`无法应用更新：${updateErrorMessage(error)}`)
    })
  }

  return (
    <section aria-label="应用更新" className="space-y-2 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">应用更新</h3>
        <Button
          type="button"
          variant={view.actionKind === 'check' ? 'outline' : 'default'}
          size="sm"
          disabled={view.actionDisabled}
          onClick={onAction}
        >
          {view.actionKind === 'restart'
            ? <RotateCcw className={view.spinning ? 'size-3 animate-spin' : 'size-3'} />
            : <RefreshCw className={view.spinning ? 'size-3 animate-spin' : 'size-3'} />}
          {view.actionLabel}
        </Button>
      </div>
      <div className="space-y-1 text-xs" role="status" aria-live="polite">
        <div className="flex items-start justify-between gap-3">
          <p>{view.detail}</p>
          {view.percentLabel ? <p className="shrink-0 tabular-nums">{view.percentLabel}</p> : null}
        </div>
        {view.bytes ? <p className="text-muted-foreground tabular-nums">{view.bytes}</p> : null}
        {view.showProgress ? (
          <progress
            className="h-2 w-full accent-primary"
            aria-label={view.detail}
            max={100}
            value={view.indeterminate ? undefined : view.percent ?? undefined}
          />
        ) : null}
        {view.error ? (
          <p className="rounded-md bg-destructive/10 p-2 break-words text-destructive">{view.error}</p>
        ) : null}
        {snapshot.checkedAt ? (
          <p className="text-muted-foreground">最近检查：{new Date(snapshot.checkedAt).toLocaleString()}</p>
        ) : null}
      </div>
      {view.showReleaseNotes && version ? (
        <button
          type="button"
          className="text-xs text-primary underline underline-offset-2"
          onClick={() => void openRelease(releaseNotesUrl(version))}
        >
          查看发布说明
        </button>
      ) : null}
      {view.showManualDownload ? (
        <button
          type="button"
          className="block text-xs text-primary underline underline-offset-2"
          onClick={() => void openRelease(latestReleaseUrl)}
        >
          从 GitHub 下载最新版
        </button>
      ) : null}
    </section>
  )
}
