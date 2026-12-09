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
import { useI18n } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

const MCP_SERVER_NAME = import.meta.env.DEV ? 'leeef-reader-dev' : 'leeef-reader'

export function McpSettings() {
  const { t } = useI18n()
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
      toast.error(
        enable
          ? t('settings.mcp.startFailed', { error: String(cause) })
          : t('settings.mcp.stopFailed', { error: String(cause) }),
      )
    } finally {
      setBusy(false)
    }
  }

  const copyConfig = async () => {
    if (!config) return
    try {
      await navigator.clipboard.writeText(config)
      toast.success(t('settings.mcp.copiedToast'))
    } catch {
      toast.error(t('settings.mcp.copyFailedToast'))
    }
  }

  const statusBadge = loadFailed
    ? { variant: 'destructive' as const, text: t('settings.mcp.badgeLoadFailed') }
    : status?.running
      ? { variant: 'default' as const, text: t('settings.mcp.badgeRunning') }
      : status?.error
        ? { variant: 'destructive' as const, text: t('settings.mcp.badgeStartFailed') }
        : status
          ? { variant: 'secondary' as const, text: t('settings.mcp.badgeStopped') }
          : { variant: 'secondary' as const, text: t('settings.mcp.badgeLoading') }

  return (
    <SettingGroup
      title={t('settings.mcp.groupTitle')}
      action={
        <Badge variant={statusBadge.variant} className="text-[11px] font-normal">
          {statusBadge.text}
        </Badge>
      }
    >
      <SettingRow
        title={t('settings.mcp.serviceStatus')}
        icon={<Terminal />}
        description={
          status?.endpoint
            ? status.endpoint
            : loadFailed
              ? t('settings.mcp.cannotReadStatus')
              : undefined
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {config && (
            <Button size="sm" disabled={busy} onClick={() => void copyConfig()}>
              <Copy className="size-3.5" />
              {t('settings.mcp.copyConfig')}
            </Button>
          )}
          {status && !status.running && (
            <Button size="sm" disabled={busy} onClick={() => void changeService(true)}>
              <Power className="size-3.5" />
              {status.error ? t('settings.mcp.retryStart') : t('settings.mcp.enableMcp')}
            </Button>
          )}
          {(status?.running || status?.error) && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void changeService(false)}>
              {t('settings.mcp.stopService')}
            </Button>
          )}
        </div>
      </SettingRow>

      {status?.error && (
        <div className="bg-destructive/8 px-4 py-3 text-xs text-destructive break-words" role="alert">
          {translateBackendMessage(status.error)}
        </div>
      )}

      {status?.databasePath && (
        <div className="px-4 py-2.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground/80">
            {t('settings.mcp.localDatabaseLabel')}
          </span>
          <code className="select-all break-all font-mono text-[11px]">{status.databasePath}</code>
        </div>
      )}

      {config && (
        <div className="px-4 py-3">
          <Collapsible open={configOpen} onOpenChange={setConfigOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="xs" className="px-1 text-muted-foreground hover:text-foreground">
                <Terminal className="size-3.5" />
                {t('settings.mcp.viewJson')}
                <ChevronDown className={cn('size-3.5 transition-transform', configOpen && 'rotate-180')} />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2.5">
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
