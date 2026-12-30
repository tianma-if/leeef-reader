import { useEffect, useState } from 'react'
import { ChevronDown, Copy, Network, Power, RefreshCw, ShieldAlert, Terminal } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { api, type McpBindHostOption, type McpStatus } from '../api'
import {
  fetchMcpStatus,
  readCachedMcpStatus,
  writeCachedMcpStatus,
} from '../lib/runtimeCache'
import { SettingGroup, SettingRow } from './SettingControls'
import { useI18n } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

const MCP_SERVER_NAME = import.meta.env.DEV ? 'leeef-reader-dev' : 'leeef-reader'
const CUSTOM_BIND_OPTION = '__custom__'
const FIELD_INPUT_CLASSNAME = 'h-9 bg-card text-[13px] font-mono dark:bg-input/30'
const SELECT_TRIGGER_CLASSNAME =
  'w-full bg-card text-[13px] data-[size=default]:h-9 dark:bg-input/30'

export function buildMcpClientConfigJson(endpoint: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        [MCP_SERVER_NAME]: {
          type: 'http',
          url: endpoint,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2,
  )
}

function parsePreferredPortInput(raw: string): { valid: boolean; value: number | null } {
  const trimmed = raw.trim()
  if (!trimmed) return { valid: true, value: null }
  if (!/^\d+$/.test(trimmed)) return { valid: false, value: null }
  const num = Number(trimmed)
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    return { valid: false, value: null }
  }
  return { valid: true, value: num }
}

function formatBindOptionLabel(
  option: McpBindHostOption,
  t: ReturnType<typeof useI18n>['t'],
): string {
  switch (option.kind) {
    case 'loopback':
      return t('settings.mcp.bindOptionLoopback', { address: option.address })
    case 'tailscale':
      return t('settings.mcp.bindOptionTailscale', {
        address: option.address,
        iface: option.interfaceName,
      })
    case 'lan':
      return t('settings.mcp.bindOptionLan', {
        address: option.address,
        iface: option.interfaceName,
      })
    case 'wildcard':
      return t('settings.mcp.bindOptionWildcard', { address: option.address })
    default:
      return t('settings.mcp.bindOptionOther', {
        address: option.address,
        iface: option.interfaceName,
      })
  }
}

export function McpSettings() {
  const { t } = useI18n()
  const [status, setStatus] = useState<McpStatus | null>(() => readCachedMcpStatus())
  const [busy, setBusy] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)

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

  const applyStatus = (next: McpStatus) => {
    writeCachedMcpStatus(next)
    setStatus(next)
    setLoadFailed(false)
  }

  const changeService = async (enable: boolean) => {
    setBusy(true)
    try {
      const next = await (enable ? api.mcpStart() : api.mcpStop())
      applyStatus(next)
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

  const updateNetworkConfig = async (bindHost: string, preferredPort: number | null) => {
    setBusy(true)
    try {
      const next = await api.mcpUpdateConfig(bindHost, preferredPort)
      applyStatus(next)
      if (!next.error) {
        toast.success(t('settings.mcp.configSavedToast'))
      }
    } catch (cause) {
      toast.error(t('settings.mcp.updateFailed', { error: String(cause) }))
    } finally {
      setBusy(false)
    }
  }

  const rotateToken = async () => {
    setBusy(true)
    try {
      const next = await api.mcpRotateToken()
      applyStatus(next)
      if (!next.error) {
        toast.success(t('settings.mcp.tokenRotatedToast'))
      }
    } catch (cause) {
      toast.error(t('settings.mcp.rotateTokenFailed', { error: String(cause) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <McpSettingsCard
      status={status}
      busy={busy}
      loadFailed={loadFailed}
      onChangeService={changeService}
      onUpdateNetworkConfig={updateNetworkConfig}
      onRotateToken={rotateToken}
    />
  )
}

export function McpSettingsCard({
  status,
  busy,
  loadFailed,
  onChangeService,
  onUpdateNetworkConfig,
  onRotateToken,
}: {
  status: McpStatus | null
  busy: boolean
  loadFailed: boolean
  onChangeService: (enable: boolean) => void | Promise<void>
  onUpdateNetworkConfig: (bindHost: string, preferredPort: number | null) => void | Promise<void>
  onRotateToken: () => void | Promise<void>
}) {
  const { t } = useI18n()
  const [configOpen, setConfigOpen] = useState(false)
  const [networkOpen, setNetworkOpen] = useState(() =>
    Boolean(status?.isRemoteBind || status?.preferredPort != null || status?.error),
  )
  const [bindHostInput, setBindHostInput] = useState(() => status?.bindHost ?? '127.0.0.1')
  const [portInput, setPortInput] = useState(() =>
    status?.preferredPort != null ? String(status.preferredPort) : '',
  )
  const [customMode, setCustomMode] = useState(false)
  const [selectedReachable, setSelectedReachable] = useState('')

  useEffect(() => {
    if (!status) return
    setBindHostInput(status.bindHost)
    setPortInput(status.preferredPort != null ? String(status.preferredPort) : '')
    const matchesPreset = status.availableBindHosts.some((opt) => opt.address === status.bindHost)
    setCustomMode(!matchesPreset)
    if (status.isRemoteBind || status.preferredPort != null || status.error) {
      setNetworkOpen(true)
    }
  }, [status])

  useEffect(() => {
    const endpoints = status?.reachableEndpoints ?? []
    if (endpoints.length === 0) {
      setSelectedReachable('')
      return
    }
    if (!endpoints.includes(selectedReachable)) {
      setSelectedReachable(endpoints[0])
    }
  }, [status?.reachableEndpoints, selectedReachable])

  const reachableEndpoints = status?.reachableEndpoints ?? []
  const copyEndpoint = status?.running
    ? (status.endpoint ?? (reachableEndpoints.includes(selectedReachable) ? selectedReachable : reachableEndpoints[0] ?? null))
    : null
  const previewEndpoint =
    copyEndpoint ??
    (status?.running && status.isWildcardBind && status.activePort
      ? `http://<device-ip>:${status.activePort}/mcp`
      : null)

  const copyableConfig =
    status?.running && copyEndpoint && status.token
      ? buildMcpClientConfigJson(copyEndpoint, status.token)
      : null
  const previewConfig =
    status?.running && previewEndpoint && status.token
      ? buildMcpClientConfigJson(previewEndpoint, status.token)
      : null

  const copyConfig = async () => {
    if (!copyableConfig) return
    try {
      await navigator.clipboard.writeText(copyableConfig)
      toast.success(t('settings.mcp.copiedToast'))
    } catch {
      toast.error(t('settings.mcp.copyFailedToast'))
    }
  }

  const availableOptions = status?.availableBindHosts ?? []
  const matchedOption = availableOptions.find((opt) => opt.address === bindHostInput.trim())
  const selectValue = customMode ? CUSTOM_BIND_OPTION : (matchedOption?.address ?? CUSTOM_BIND_OPTION)

  const parsedPort = parsePreferredPortInput(portInput)
  const normalizedInputHost = bindHostInput.trim() || '127.0.0.1'
  const isDirty =
    status != null &&
    (normalizedInputHost !== status.bindHost || parsedPort.value !== status.preferredPort)
  const isCustomLocal =
    status != null && (status.bindHost !== '127.0.0.1' || status.preferredPort != null)

  const statusBadge = loadFailed
    ? { variant: 'destructive' as const, text: t('settings.mcp.badgeLoadFailed') }
    : status?.running
      ? { variant: 'default' as const, text: t('settings.mcp.badgeRunning') }
      : status?.error
        ? { variant: 'destructive' as const, text: t('settings.mcp.badgeStartFailed') }
        : status
          ? { variant: 'secondary' as const, text: t('settings.mcp.badgeStopped') }
          : { variant: 'secondary' as const, text: t('settings.mcp.badgeLoading') }

  const portSummary = status?.activePort
    ? String(status.activePort)
    : status?.preferredPort != null
      ? String(status.preferredPort)
      : t('settings.mcp.portAuto')

  const statusDescription = status?.running && status.endpoint
    ? status.endpoint
    : status?.running && status.isWildcardBind
      ? t('settings.mcp.wildcardListeningDesc', {
          host: status.bindHost,
          port: String(status.activePort ?? ''),
        })
      : loadFailed
        ? t('settings.mcp.cannotReadStatus')
        : status
          ? t('settings.mcp.configuredBindDesc', {
              host: status.bindHost,
              port: status.preferredPort != null ? String(status.preferredPort) : t('settings.mcp.portAuto'),
            })
          : undefined

  return (
    <SettingGroup
      title={t('settings.mcp.groupTitle')}
      action={
        <div className="flex items-center gap-1.5">
          {status?.isRemoteBind && (
            <Badge
              variant="outline"
              className="border-amber-500/40 text-[11px] font-normal text-amber-600 dark:text-amber-400"
            >
              {t('settings.mcp.badgeRemoteBind')}
            </Badge>
          )}
          <Badge variant={statusBadge.variant} className="text-[11px] font-normal">
            {statusBadge.text}
          </Badge>
        </div>
      }
    >
      <SettingRow title={t('settings.mcp.serviceStatus')} icon={<Terminal />} description={statusDescription}>
        <div className="flex flex-wrap items-center gap-2">
          {copyableConfig && (
            <Button size="sm" disabled={busy} onClick={() => void copyConfig()}>
              <Copy className="size-3.5" />
              {t('settings.mcp.copyConfig')}
            </Button>
          )}
          {status && !status.running && (
            <Button size="sm" disabled={busy} onClick={() => void onChangeService(true)}>
              <Power className="size-3.5" />
              {status.error ? t('settings.mcp.retryStart') : t('settings.mcp.enableMcp')}
            </Button>
          )}
          {(status?.running || status?.error) && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void onChangeService(false)}>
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

      {status?.isRemoteBind && (
        <div
          className="flex items-start gap-2.5 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300"
          role="note"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="min-w-0 space-y-0.5 leading-relaxed">
            <div className="font-medium">{t('settings.mcp.remoteWarningTitle')}</div>
            <p className="text-amber-800/90 dark:text-amber-300/90">{t('settings.mcp.remoteWarningBody')}</p>
          </div>
        </div>
      )}

      {status?.running && status.isWildcardBind && (
        <div className="px-4 py-3 text-xs space-y-2">
          {reachableEndpoints.length > 0 ? (
            <div className="grid gap-1.5">
              <Label htmlFor="mcp-reachable-endpoint" className="text-xs font-normal text-muted-foreground">
                {t('settings.mcp.reachableEndpointLabel')}
              </Label>
              <Select value={copyEndpoint ?? ''} onValueChange={setSelectedReachable}>
                <SelectTrigger id="mcp-reachable-endpoint" className={SELECT_TRIGGER_CLASSNAME}>
                  <SelectValue>{copyEndpoint}</SelectValue>
                </SelectTrigger>
                <SelectContent position="popper">
                  {reachableEndpoints.map((url) => (
                    <SelectItem key={url} value={url} className="font-mono text-xs">
                      {url}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <p className="text-amber-700 dark:text-amber-400">{t('settings.mcp.wildcardNoIpHint')}</p>
          )}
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

      {status && (
        <div className="px-4 py-3">
          <Collapsible open={networkOpen} onOpenChange={setNetworkOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="xs" className="px-1 text-muted-foreground hover:text-foreground">
                <Network className="size-3.5" />
                {t('settings.mcp.networkSectionToggle', {
                  host: status.bindHost,
                  port: portSummary,
                })}
                <ChevronDown className={cn('size-3.5 transition-transform', networkOpen && 'rotate-180')} />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="mcp-bind-host-select" className="text-xs font-normal text-muted-foreground">
                    {t('settings.mcp.bindHostLabel')}
                  </Label>
                  <Select
                    value={selectValue}
                    disabled={busy}
                    onValueChange={(value) => {
                      if (value === CUSTOM_BIND_OPTION) {
                        setCustomMode(true)
                      } else {
                        setCustomMode(false)
                        setBindHostInput(value)
                      }
                    }}
                  >
                    <SelectTrigger id="mcp-bind-host-select" className={SELECT_TRIGGER_CLASSNAME}>
                      <SelectValue>
                        {selectValue === CUSTOM_BIND_OPTION
                          ? t('settings.mcp.bindOptionCustom')
                          : matchedOption
                            ? formatBindOptionLabel(matchedOption, t)
                            : undefined}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {availableOptions.map((option) => (
                        <SelectItem key={option.address} value={option.address} className="text-[13px]">
                          {formatBindOptionLabel(option, t)}
                        </SelectItem>
                      ))}
                      <SelectItem value={CUSTOM_BIND_OPTION} className="text-[13px]">
                        {t('settings.mcp.bindOptionCustom')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  {(customMode || !matchedOption) && (
                    <Input
                      id="mcp-bind-host-input"
                      aria-label={t('settings.mcp.bindHostLabel')}
                      value={bindHostInput}
                      disabled={busy}
                      placeholder={t('settings.mcp.bindHostPlaceholder')}
                      onChange={(event) => setBindHostInput(event.target.value)}
                      className={FIELD_INPUT_CLASSNAME}
                    />
                  )}
                </div>

                <div className="grid gap-1.5 content-start">
                  <Label htmlFor="mcp-port-input" className="text-xs font-normal text-muted-foreground">
                    {t('settings.mcp.portLabel')}
                  </Label>
                  <Input
                    id="mcp-port-input"
                    type="text"
                    inputMode="numeric"
                    value={portInput}
                    disabled={busy}
                    placeholder={t('settings.mcp.portAutoPlaceholder')}
                    onChange={(event) => setPortInput(event.target.value)}
                    className={FIELD_INPUT_CLASSNAME}
                  />
                  {!parsedPort.valid && (
                    <p className="text-[11px] text-destructive">{t('settings.mcp.invalidPortHint')}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  disabled={busy || !parsedPort.valid || !isDirty}
                  onClick={() => void onUpdateNetworkConfig(normalizedInputHost, parsedPort.value)}
                >
                  {t('settings.mcp.applyNetworkConfig')}
                </Button>
                {isCustomLocal && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void onUpdateNetworkConfig('127.0.0.1', null)}
                  >
                    {t('settings.mcp.resetLocalBind')}
                  </Button>
                )}
                {status.running && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void onRotateToken()}
                  >
                    <RefreshCw className="size-3.5" />
                    {t('settings.mcp.rotateToken')}
                  </Button>
                )}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}

      {previewConfig && (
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
                {previewConfig}
              </pre>
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}
    </SettingGroup>
  )
}
