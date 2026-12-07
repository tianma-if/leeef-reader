import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { type EdgeEverStatus } from '../api'
import {
  fetchEdgeEverNotebooks,
  fetchEdgeEverStatus,
  readCachedEdgeEverStatus,
} from '../lib/runtimeCache'
import { SettingGroup } from './SettingControls'

const attemptDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

export function EdgeEverStatusCard() {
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
  const enabledLabel = status?.enabled
    ? status.configured
      ? '已开启'
      : '配置未完成'
    : '未开启'

  return (
    <SettingGroup
      title="EdgeEver 笔记同步"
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
              <dt className="shrink-0 text-muted-foreground">书摘同步</dt>
              <dd className="text-right font-normal text-foreground">{enabledLabel}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="shrink-0 text-muted-foreground">目标笔记本</dt>
              <dd className="min-w-0 break-words text-right font-normal text-foreground">
                {status.notebookName ?? '名称暂不可用'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="shrink-0 text-muted-foreground">本机最近一次同步</dt>
              <dd className="text-right">
                <span className={attempt && !attempt.succeeded ? 'font-normal text-destructive' : 'font-normal text-foreground'}>
                  {attempt ? (attempt.succeeded ? '成功' : '失败') : '暂无同步记录'}
                </span>
                {attempt && (
                  <time
                    className="block text-xs text-muted-foreground"
                    dateTime={new Date(attempt.finishedAt).toISOString()}
                  >
                    {attemptDate.format(attempt.finishedAt)}
                  </time>
                )}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="px-4 py-3.5 text-xs text-muted-foreground">
            {unavailable ? '暂时无法读取同步状态' : '正在读取同步状态…'}
          </p>
        )}
      </div>
    </SettingGroup>
  )
}
