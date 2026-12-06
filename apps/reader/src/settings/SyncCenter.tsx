import { useState } from 'react'
import { AlertCircle, CheckCircle2, CloudOff, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { api, type SettingsSyncStatus } from '../api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'

const phases: Record<string, string> = {
  configuration: '同步配置',
  preparing: '检查本机书库',
  uploading: '上传文件',
  publishing: '发布书架目录',
  discovering: '读取其它设备的书库',
  downloading: '下载文件',
  merging: '同步书架目录与阅读数据',
  complete: '同步完成',
}

export function SyncCenter({
  status,
  onStatus,
}: {
  status: SettingsSyncStatus | null
  onStatus: (status: SettingsSyncStatus) => void
}) {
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
      if (!next.running) toast.success('同步完成')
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

  const state = !status
    ? { tone: 'muted', label: '读取状态中', detail: '尚未取得同步状态，可点击“读取状态”重试。' }
    : !status.paired
      ? { tone: 'muted', label: '未配对', detail: '数据目前仅保存在本机。配对另一台设备或导入恢复包后可开启同步。' }
      : !status.configured
        ? { tone: 'muted', label: '未配置后端', detail: '尚未配置云端存储，请先在桌面端保存 S3 或 WebDAV 设置。' }
        : busy
          ? { tone: 'active', label: phases[progress?.phase ?? ''] ?? '同步中', detail: status.libraryEnabled ? '配置、书籍与阅读数据' : '仅同步配置' }
          : status.lastError
            ? { tone: 'error', label: '同步未完成', detail: `${status.libraryEnabled ? '配置、书籍与阅读数据' : '仅同步配置'} · ${status.autoSync ? '自动同步' : '手动同步'}` }
            : status.lastSuccessAt
              ? { tone: 'ok', label: '已同步', detail: `最近成功：${new Date(status.lastSuccessAt).toLocaleString()}` }
              : { tone: 'muted', label: '等待首次同步', detail: `${status.libraryEnabled ? '配置、书籍与阅读数据' : '仅同步配置'} · ${status.autoSync ? '自动同步' : '手动同步'}` }

  return (
    <section
      aria-label="同步状态"
      className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-2xs"
    >
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3" role="status" aria-live="polite">
          <div
            className={cn(
              'mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg border',
              state.tone === 'ok' && 'border-primary/25 bg-primary/10 text-primary',
              state.tone === 'active' && 'border-primary/25 bg-primary/10 text-primary',
              state.tone === 'error' && 'border-destructive/30 bg-destructive/10 text-destructive',
              state.tone === 'muted' && 'border-border/70 bg-muted/60 text-muted-foreground',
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
              <span className="text-sm font-medium text-foreground">{state.label}</span>
              {status?.paired && status.configured && (
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {status.autoSync ? '自动同步' : '手动同步'}
                </Badge>
              )}
              {status?.libraryEnabled && (status.pendingRecords ?? 0) > 0 && (
                <Badge variant="outline" className="text-[11px] font-normal tabular-nums">
                  待发布 {status.pendingRecords} 条
                </Badge>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{state.detail}</p>
            {status?.lastAttemptAt && status.lastAttemptAt !== status.lastSuccessAt && (
              <p className="text-[11px] text-muted-foreground">
                最近尝试：{new Date(status.lastAttemptAt).toLocaleString()}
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
          {busy ? '同步中…' : !status ? '读取状态' : status.lastError ? '重试同步' : '立即同步'}
        </Button>
      </div>

      {((busy || status?.lastError) && (progress?.currentItem || transfer)) && (
        <div className="space-y-2 border-t border-border/60 bg-muted/25 px-4 py-3 text-xs">
          {progress?.currentItem && (
            <p className="truncate text-muted-foreground">当前文件：{progress.currentItem}</p>
          )}
          {transfer && (
            <>
              <div className="flex items-center justify-between gap-2 text-muted-foreground tabular-nums">
                <span>
                  {phases[progress.phase]}：已完成 {progress.completed} / {progress.total}（含封面）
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
                  aria-label={phases[progress.phase]}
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
            {phases[progress?.phase ?? ''] ?? '同步'}失败：{status.lastError}
          </p>
          <p className="mt-1 text-destructive/85">
            书名与目录已优先同步到书架，已传完的文件会复用，失败的文件将在下一轮重试。
          </p>
        </div>
      )}
    </section>
  )
}
