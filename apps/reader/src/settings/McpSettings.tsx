import { useEffect, useState } from 'react'
import { ChevronDown, Copy, Power, Terminal } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { api, type McpStatus } from '../api'
import {
  fetchMcpStatus,
  readCachedMcpStatus,
  writeCachedMcpStatus,
} from '../lib/runtimeCache'
import { SettingGroup, SettingRow } from './SettingControls'

const MCP_SERVER_NAME = import.meta.env.DEV ? 'leeef-reader-dev' : 'leeef-reader'

export function McpSettings() {
  const [status, setStatus] = useState<McpStatus | null>(() => readCachedMcpStatus())
  const [busy, setBusy] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)

  useEffect(() => {
    let active = true
    void fetchMcpStatus({ force: true })
      .then((next) => {
        if (!active) return
        setStatus(next)
        setLoadFailed(false)
      })
      .catch(() => {
        if (active && !readCachedMcpStatus()) setLoadFailed(true)
      })
    return () => {
      active = false
    }
  }, [])

  const config =
    status?.running && status.endpoint && status.token
      ? JSON.stringify(
          {
            mcpServers: {
              [MCP_SERVER_NAME]: {
                type: 'http',
                url: status.endpoint,
                headers: { Authorization: `Bearer ${status.token}` },
              },
            },
          },
          null,
          2,
        )
      : null

  const changeService = async (enable: boolean) => {
    setBusy(true)
    try {
      const next = await (enable ? api.mcpStart() : api.mcpStop())
      writeCachedMcpStatus(next)
      setStatus(next)
    } catch (cause) {
      toast.error(`${enable ? '无法启动' : '无法停用'} MCP 服务：${String(cause)}`)
    } finally {
      setBusy(false)
    }
  }

  const copyConfig = async () => {
    if (!config) return
    try {
      await navigator.clipboard.writeText(config)
      toast.success('已复制 MCP 连接配置')
    } catch {
      toast.error('复制失败，请展开连接配置后手动复制')
    }
  }

  const statusBadge = loadFailed
    ? { variant: 'destructive' as const, text: '读取失败' }
    : status?.running
      ? { variant: 'default' as const, text: '运行中' }
      : status?.error
        ? { variant: 'destructive' as const, text: '启动失败' }
        : status
          ? { variant: 'secondary' as const, text: '已停用' }
          : { variant: 'secondary' as const, text: '读取中…' }

  return (
    <SettingGroup
      title="本机 MCP 服务"
      description="桌面端默认随应用自动启动，允许本机 AI Agent（如 Claude Code、Codex、Antigravity）通过 Streamable HTTP 管理书架并按需读取书籍与书摘。"
      action={
        <Badge variant={statusBadge.variant} className="text-[11px] font-normal">
          {statusBadge.text}
        </Badge>
      }
    >
      <SettingRow
        title="服务状态"
        description={
          status?.endpoint
            ? `Streamable HTTP · ${status.endpoint}`
            : loadFailed
              ? '无法读取本机 MCP 服务状态'
              : status?.running
                ? '本机服务运行正常'
                : '停用后外部 AI 工具将无法连接本地书库'
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {config && (
            <Button size="sm" disabled={busy} onClick={() => void copyConfig()}>
              <Copy className="size-3.5" />
              复制连接配置
            </Button>
          )}
          {status && !status.running && (
            <Button size="sm" disabled={busy} onClick={() => void changeService(true)}>
              <Power className="size-3.5" />
              {status.error ? '重试启动' : '启用 MCP'}
            </Button>
          )}
          {(status?.running || status?.error) && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void changeService(false)}>
              停用
            </Button>
          )}
        </div>
      </SettingRow>

      {status?.error && (
        <div className="bg-destructive/8 px-4 py-3 text-xs text-destructive break-words" role="alert">
          {status.error}
        </div>
      )}

      {status?.databasePath && (
        <div className="px-4 py-2.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground/80">本地数据库：</span>
          <code className="select-all break-all font-mono text-[11px]">{status.databasePath}</code>
        </div>
      )}

      {config && (
        <div className="px-4 py-3">
          <Collapsible open={configOpen} onOpenChange={setConfigOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="xs" className="px-1 text-muted-foreground hover:text-foreground">
                <Terminal className="size-3.5" />
                查看 MCP Server 连接 JSON
                <ChevronDown className={cn('size-3.5 transition-transform', configOpen && 'rotate-180')} />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2.5 space-y-2">
              <p className="text-xs text-muted-foreground">
                此配置适用于 Claude Code 等支持 HTTP MCP 的客户端，包含访问令牌，请勿公开分享。
              </p>
              <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-border/60 bg-muted/50 p-3 font-mono text-[11px] leading-relaxed">
                {config}
              </pre>
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}
    </SettingGroup>
  )
}
