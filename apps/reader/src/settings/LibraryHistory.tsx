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

function VersionContent({ record }: { record: LibraryHistoryRecord | null }) {
  if (!record) return <p className="text-xs text-muted-foreground">当前记录不存在</p>
  const deleted = record.deleted || record.data.is_deleted === 1
  return (
    <div className="space-y-2 text-sm break-words">
      <p className="text-xs text-muted-foreground">
        {new Date(record.modifiedAt).toLocaleString()} · 设备 {record.deviceId.slice(0, 8)}
        {deleted ? ' · 已删除' : ''}
      </p>
      {record.table === 'excerpts' ? (
        <>
          <p className="whitespace-pre-wrap leading-relaxed">{record.data.quote || '（无原文）'}</p>
          <p className="whitespace-pre-wrap text-xs text-muted-foreground">
            笔记：{record.data.note || '（无笔记）'}
          </p>
        </>
      ) : (
        <p className="tabular-nums">
          {record.data.chapter_title || '阅读位置'} · {((record.data.progress ?? 0) * 100).toFixed(1)}%
        </p>
      )}
    </div>
  )
}

export function LibraryHistory({
  onRestored,
  buttonLabel = '查看历史记录',
}: {
  onRestored: () => void
  buttonLabel?: string
}) {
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
      toast.success('已恢复为新版本，原版本仍可在历史中查看')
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
        {buttonLabel}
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
            <DialogTitle>历史版本与误删恢复</DialogTitle>
            <DialogDescription>
              查看本机保留的书摘和阅读位置历史，包括同步冲突与本机修改。恢复结果会作为新版本参与已开启的书库同步。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {!selected ? (
              <SettingSegmented
                ariaLabel="历史类型"
                value={kind ?? ''}
                disabled={loading || restoring}
                options={[
                  { value: '', label: '全部' },
                  { value: 'excerpts', label: '书摘与笔记' },
                  { value: 'reading_progresses', label: '阅读位置' },
                ] as const}
                onChange={(choice) => {
                  const filter = choice || null
                  setKind(filter)
                  void load(null, filter)
                }}
              />
            ) : (
              <span className="text-xs text-muted-foreground">对比所选版本与当前记录</span>
            )}
            <Button variant="outline" size="sm" disabled={loading || restoring} onClick={() => void load()}>
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </Button>
          </div>

          {error ? <p role="alert" className="text-sm text-destructive break-words">{error}</p> : null}

          {selected ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium break-words">{selected.bookTitle}</h3>
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {selected.record.table === 'excerpts' ? '书摘' : '阅读位置'}
                </Badge>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <section className="space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3.5">
                  <h4 className="text-xs font-medium text-primary">准备恢复的版本</h4>
                  <VersionContent record={selected.record} />
                </section>
                <section className="space-y-2 rounded-xl border bg-muted/20 p-3.5">
                  <h4 className="text-xs font-medium text-muted-foreground">当前版本</h4>
                  <VersionContent record={selected.current} />
                </section>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                确认后将以所选内容替换当前记录，已删除的书摘会重新显示。当前版本仍会保留；若期间发生新修改，请刷新后重新选择。
              </p>
              {!selected.restorable ? (
                <p className="text-xs text-destructive">请先恢复或重新导入这本书。</p>
              ) : null}
              <DialogFooter>
                <Button variant="outline" disabled={restoring} onClick={() => setSelected(null)}>
                  返回列表
                </Button>
                <Button disabled={restoring || !selected.restorable} onClick={() => void restore()}>
                  {restoring ? '正在恢复…' : '确认恢复此版本'}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              {!loading && !error && entries.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">暂无可恢复的历史版本</p>
              ) : null}
              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80">
                {entries.map((entry) => (
                  <li key={entry.id} className="bg-card px-3.5 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium break-words">{entry.bookTitle}</span>
                          <Badge variant="secondary" className="text-[10px] font-normal">
                            {entry.record.table === 'excerpts' ? '书摘' : '阅读位置'}
                          </Badge>
                          {(entry.current?.deleted || entry.current?.data.is_deleted === 1) && (
                            <Badge variant="destructive" className="text-[10px] font-normal">
                              已删除
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {new Date(entry.record.modifiedAt).toLocaleString()}
                        </p>
                        <p className="line-clamp-2 text-xs text-muted-foreground break-words">
                          {entry.record.table === 'excerpts'
                            ? entry.record.data.note || entry.record.data.quote
                            : `${entry.record.data.chapter_title || '阅读位置'} · ${((entry.record.data.progress ?? 0) * 100).toFixed(1)}%`}
                        </p>
                      </div>
                      <Button variant="outline" size="xs" className="shrink-0" onClick={() => setSelected(entry)}>
                        对比恢复
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              {loading ? (
                <p role="status" className="text-center text-xs text-muted-foreground">正在加载历史…</p>
              ) : hasMore ? (
                <Button variant="outline" size="sm" onClick={() => void load(entries[entries.length - 1]?.id ?? null)}>
                  加载更多
                </Button>
              ) : null}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
