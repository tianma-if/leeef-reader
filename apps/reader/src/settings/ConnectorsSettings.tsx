import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  BarChart3,
  BookMarked,
  CheckCircle2,
  Cloud,
  Database,
  FileCode2,
  FileText,
  FolderOpen,
  Laptop,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  AlertCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  api,
  type ConnectorProvider,
  type ConnectorStatus,
  type ConnectorTarget,
  type EdgeEverConnectorConfig,
  type NoteConnectorConfig,
  type NotionConnectorConfig,
  type NotionTargetType,
  type ObsidianConnectorConfig,
  type ObsidianFilenameTemplate,
} from '../api'
import {
  fetchConnectorStatus,
  readCachedConnectorStatus,
  writeCachedConnectorStatus,
} from '../lib/runtimeCache'
import { prepareExcerptChaptersForSync } from '../reader/excerptChapters'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
import { PasswordInput, SettingGroup, SettingSwitchRow } from './SettingControls'
import { useI18n } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

const FIELD_INPUT_CLASSNAME = 'h-9 bg-card text-[13px] dark:bg-input/30'
const SELECT_TRIGGER_CLASSNAME =
  'w-full bg-card text-[13px] data-[size=default]:h-9 dark:bg-input/30'

const PROVIDER_ORDER: readonly ConnectorProvider[] = ['edgeever', 'obsidian', 'notion']

function generateConnectorId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `conn-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function isConnectorConfigured(config: NoteConnectorConfig): boolean {
  switch (config.provider) {
    case 'edgeever':
      return Boolean(config.endpoint.trim() && config.token.trim())
    case 'obsidian':
      return Boolean(config.vaultPath.trim())
    case 'notion':
      return Boolean(config.token.trim() && config.targetId.trim())
  }
}

export function isConnectorEnabled(config: NoteConnectorConfig): boolean {
  return Boolean(config.syncExcerpts || config.syncStats)
}

export function isPortableConnector(config: NoteConnectorConfig): boolean {
  return config.provider !== 'obsidian'
}

export function providerDisplayName(provider: ConnectorProvider): string {
  switch (provider) {
    case 'edgeever':
      return 'EdgeEver'
    case 'obsidian':
      return 'Obsidian'
    case 'notion':
      return 'Notion'
  }
}

export function createDefaultConnector(
  provider: 'edgeever',
  existing: readonly NoteConnectorConfig[],
): EdgeEverConnectorConfig
export function createDefaultConnector(
  provider: 'obsidian',
  existing: readonly NoteConnectorConfig[],
): ObsidianConnectorConfig
export function createDefaultConnector(
  provider: 'notion',
  existing: readonly NoteConnectorConfig[],
): NotionConnectorConfig
export function createDefaultConnector(
  provider: ConnectorProvider,
  existing: readonly NoteConnectorConfig[],
): NoteConnectorConfig
export function createDefaultConnector(
  provider: ConnectorProvider,
  existing: readonly NoteConnectorConfig[],
): NoteConnectorConfig {
  const baseName = providerDisplayName(provider)
  const sameCount = existing.filter((item) => item.provider === provider).length
  const name = sameCount === 0 ? baseName : `${baseName} ${sameCount + 1}`
  const id = generateConnectorId()
  switch (provider) {
    case 'edgeever':
      return {
        id,
        provider: 'edgeever',
        name,
        syncExcerpts: true,
        syncStats: false,
        endpoint: '',
        token: '',
        notebookId: '',
      }
    case 'obsidian':
      return {
        id,
        provider: 'obsidian',
        name,
        syncExcerpts: true,
        syncStats: false,
        vaultPath: '',
        excerptsFolder: 'Leeef Reader',
        statsFilePath: 'Leeef Reader/阅读统计.md',
        filenameTemplate: 'title',
        includeFrontmatter: true,
      }
    case 'notion':
      return {
        id,
        provider: 'notion',
        name,
        syncExcerpts: true,
        syncStats: false,
        token: '',
        targetType: 'database',
        targetId: '',
      }
  }
}

function ProviderIcon({ provider, className }: { provider: ConnectorProvider; className?: string }) {
  switch (provider) {
    case 'edgeever':
      return <Cloud className={className} />
    case 'obsidian':
      return <FolderOpen className={className} />
    case 'notion':
      return <FileText className={className} />
  }
}

function resolveTargetSummary(config: NoteConnectorConfig, status?: ConnectorStatus): string | null {
  if (status?.targetSummary) {
    return translateBackendMessage(status.targetSummary)
  }
  switch (config.provider) {
    case 'edgeever':
      return config.notebookId.trim()
        ? config.notebookName?.trim() || config.notebookId.trim()
        : translateBackendMessage('等待分类')
    case 'obsidian': {
      const vault = config.vaultPath.trim()
      if (!vault) return null
      const segments = vault.split(/[/\\]/).filter(Boolean)
      const vaultName = segments[segments.length - 1] ?? vault
      const folder = config.excerptsFolder.trim().replace(/^[/\\]+|[/\\]+$/g, '')
      return folder ? `${vaultName} / ${folder}` : vaultName
    }
    case 'notion':
      return config.targetName?.trim() || config.targetId.trim() || null
  }
}

export function ConnectorsSettings({
  portableConnectors,
  localConnectors,
  onSaveConnectors,
}: {
  portableConnectors: readonly NoteConnectorConfig[]
  localConnectors: readonly NoteConnectorConfig[]
  onSaveConnectors: (
    nextPortable: NoteConnectorConfig[],
    nextLocal: NoteConnectorConfig[],
  ) => Promise<void>
}) {
  const { t, formatDateTime } = useI18n()
  const [statuses, setStatuses] = useState<ConnectorStatus[]>(
    () => readCachedConnectorStatus() ?? [],
  )
  const [editing, setEditing] = useState<{
    draft: NoteConnectorConfig
    isNew: boolean
  } | null>(null)
  const [discoveredTargets, setDiscoveredTargets] = useState<ConnectorTarget[]>([])
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [syncingIds, setSyncingIds] = useState<Record<string, boolean>>({})
  const [syncingAll, setSyncingAll] = useState(false)

  const allConnectors = useMemo(
    () => [...portableConnectors, ...localConnectors],
    [portableConnectors, localConnectors],
  )

  const statusById = useMemo(
    () => new Map(statuses.map((item) => [item.id, item])),
    [statuses],
  )

  const refreshStatus = useCallback(async () => {
    try {
      const next = await fetchConnectorStatus({ force: true })
      writeCachedConnectorStatus(next)
      setStatuses(next)
    } catch {
      // Non-fatal: status badges fall back to local config.
    }
  }, [])

  useEffect(() => {
    void refreshStatus()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshStatus()
      }
    }, 8000)
    return () => window.clearInterval(timer)
  }, [refreshStatus])

  const hasRunnableConnector = allConnectors.some(
    (item) => isConnectorEnabled(item) && isConnectorConfigured(item),
  )

  const openCreateDialog = (provider: ConnectorProvider) => {
    setDiscoveredTargets([])
    setEditing({
      draft: createDefaultConnector(provider, allConnectors),
      isNew: true,
    })
  }

  const openEditDialog = (connector: NoteConnectorConfig) => {
    setDiscoveredTargets([])
    setEditing({
      draft: { ...connector },
      isNew: false,
    })
  }

  const updateDraft = (updater: (current: NoteConnectorConfig) => NoteConnectorConfig) => {
    setEditing((prev) => (prev ? { ...prev, draft: updater(prev.draft) } : null))
  }

  const commitConnectorList = async (nextAll: NoteConnectorConfig[]) => {
    const nextPortable = nextAll.filter(isPortableConnector)
    const nextLocal = nextAll.filter((item) => !isPortableConnector(item))
    await onSaveConnectors(nextPortable, nextLocal)
    await refreshStatus()
  }

  const handleDialogSave = async () => {
    if (!editing) return
    setSaving(true)
    try {
      const cleanedName = editing.draft.name.trim() || providerDisplayName(editing.draft.provider)
      const nextDraft: NoteConnectorConfig = { ...editing.draft, name: cleanedName }
      const nextAll = editing.isNew
        ? [...allConnectors, nextDraft]
        : allConnectors.map((item) => (item.id === nextDraft.id ? nextDraft : item))
      await commitConnectorList(nextAll)
      setEditing(null)
      toast.success(t('settings.connectors.savedToast'))
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setSaving(false)
    }
  }

  const handleDialogDelete = async () => {
    if (!editing || editing.isNew) return
    setSaving(true)
    try {
      const nextAll = allConnectors.filter((item) => item.id !== editing.draft.id)
      await commitConnectorList(nextAll)
      setEditing(null)
      toast.success(t('settings.connectors.deletedToast'))
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setSaving(false)
    }
  }

  const handleTestAndDiscover = async () => {
    if (!editing) return
    setTesting(true)
    try {
      const draft = editing.draft
      if (draft.provider === 'edgeever' || draft.provider === 'notion') {
        const targets = await api.connectorDiscoverTargets(draft)
        setDiscoveredTargets(targets)
        if (draft.provider === 'edgeever' && draft.notebookId.trim()) {
          const matched = targets.find((nb) => nb.id === draft.notebookId.trim())
          if (matched) {
            updateDraft((cur) =>
              cur.provider === 'edgeever' ? { ...cur, notebookName: matched.name } : cur,
            )
          }
        }
        if (draft.provider === 'notion' && draft.targetId.trim()) {
          const matched = targets.find((item) => item.id === draft.targetId.trim())
          if (matched) {
            updateDraft((cur) =>
              cur.provider === 'notion' ? { ...cur, targetName: matched.name } : cur,
            )
          }
        }
      }
      const res = await api.connectorTest(draft)
      toast.success(res.message)
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setTesting(false)
    }
  }

  const runSync = async (connectorId?: string) => {
    if (connectorId) {
      setSyncingIds((prev) => ({ ...prev, [connectorId]: true }))
    } else {
      setSyncingAll(true)
    }
    try {
      const targets = connectorId
        ? allConnectors.filter((item) => item.id === connectorId)
        : allConnectors
      const needsExcerpts = targets.some(
        (item) => item.syncExcerpts && isConnectorConfigured(item),
      )
      if (needsExcerpts) {
        await prepareExcerptChaptersForSync()
      }
      const result = await api.connectorSyncAll(connectorId)
      await refreshStatus()
      if (result.errors.length) {
        toast.error(result.errors.join('\n'))
      } else {
        toast.success(
          t('settings.connectors.syncedResult', {
            synced: result.synced,
            skipped: result.skipped,
          }),
        )
      }
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      if (connectorId) {
        setSyncingIds((prev) => ({ ...prev, [connectorId]: false }))
      } else {
        setSyncingAll(false)
      }
    }
  }

  const statsDescriptionFor = (provider: ConnectorProvider) => {
    switch (provider) {
      case 'edgeever':
        return t('settings.connectors.statsDescEdgeEver')
      case 'obsidian':
        return t('settings.connectors.statsDescObsidian')
      case 'notion':
        return t('settings.connectors.statsDescNotion')
    }
  }

  return (
    <>
      <SettingGroup
        title={t('settings.connectors.groupTitle')}
        description={t('settings.connectors.groupDescription')}
        action={
          <div className="flex items-center gap-1.5">
            {hasRunnableConnector && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={syncingAll}
                onClick={() => void runSync()}
              >
                <RefreshCw className={cn('size-3', syncingAll && 'animate-spin')} />
                {t('settings.connectors.syncAllButton')}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="xs">
                  <Plus className="size-3.5" />
                  {t('settings.connectors.addButton')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                {PROVIDER_ORDER.map((provider) => (
                  <DropdownMenuItem
                    key={provider}
                    className="flex items-start gap-2.5 py-2"
                    onClick={() => openCreateDialog(provider)}
                  >
                    <ProviderIcon
                      provider={provider}
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium leading-tight text-foreground">
                        {providerDisplayName(provider)}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                        {provider === 'edgeever'
                          ? t('settings.connectors.providerDescEdgeEver')
                          : provider === 'obsidian'
                            ? t('settings.connectors.providerDescObsidian')
                            : t('settings.connectors.providerDescNotion')}
                      </span>
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      >
        {allConnectors.length === 0 ? (
          <div className="space-y-3 px-4 py-4">
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t('settings.connectors.emptyHint')}
            </p>
            <div className="flex flex-wrap gap-2">
              {PROVIDER_ORDER.map((provider) => (
                <Button
                  key={provider}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openCreateDialog(provider)}
                >
                  <ProviderIcon provider={provider} className="size-3.5 text-muted-foreground" />
                  {t('settings.connectors.addProviderButton', {
                    provider: providerDisplayName(provider),
                  })}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          allConnectors.map((connector) => {
            const status = statusById.get(connector.id)
            const enabled = isConnectorEnabled(connector)
            const configured = status?.configured ?? isConnectorConfigured(connector)
            const runnable = enabled && configured
            const isSyncing = Boolean(syncingIds[connector.id] || syncingAll)
            const target = resolveTargetSummary(connector, status)
            const attempt = status?.lastAttempt

            const scopeLabels: string[] = []
            if (connector.syncExcerpts) scopeLabels.push(t('settings.connectors.scopeExcerpts'))
            if (connector.syncStats) scopeLabels.push(t('settings.connectors.scopeStats'))

            const badgeLabel = !enabled
              ? t('settings.connectors.statusDisabled')
              : configured
                ? t('settings.connectors.statusEnabled')
                : t('settings.connectors.statusIncomplete')

            return (
              <div
                key={connector.id}
                className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/50 text-foreground"
                  >
                    <ProviderIcon provider={connector.provider} className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[13px] font-medium text-foreground">
                        {connector.name || providerDisplayName(connector.provider)}
                      </span>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {providerDisplayName(connector.provider)}
                      </span>
                      <span className="inline-flex items-center gap-0.5 rounded bg-muted/60 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {isPortableConnector(connector) ? (
                          <>
                            <Cloud className="size-2.5" />
                            {t('settings.connectors.localityCloud')}
                          </>
                        ) : (
                          <>
                            <Laptop className="size-2.5" />
                            {t('settings.connectors.localityLocal')}
                          </>
                        )}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      {target && <span className="truncate">{target}</span>}
                      {target && scopeLabels.length > 0 && <span aria-hidden="true">·</span>}
                      {scopeLabels.length > 0 && <span>{scopeLabels.join(' · ')}</span>}
                    </div>
                    {attempt && (
                      <div className="mt-1 flex items-center gap-1.5 text-[11px]">
                        {attempt.succeeded ? (
                          <CheckCircle2 className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <AlertCircle className="size-3 shrink-0 text-destructive" />
                        )}
                        <span
                          className={cn(
                            'truncate',
                            attempt.succeeded ? 'text-muted-foreground' : 'text-destructive',
                          )}
                          title={attempt.error ? translateBackendMessage(attempt.error) : undefined}
                        >
                          {attempt.succeeded
                            ? t('settings.connectors.lastSyncSuccess', {
                                time: formatDateTime(attempt.finishedAt, {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                }),
                              })
                            : attempt.error
                              ? translateBackendMessage(attempt.error)
                              : t('settings.connectors.lastSyncFailed')}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-end gap-1.5">
                  <Badge
                    variant={runnable ? 'default' : 'secondary'}
                    className="text-[11px] font-normal"
                  >
                    {badgeLabel}
                  </Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={!runnable || isSyncing}
                    title={t('settings.connectors.syncOneTitle')}
                    aria-label={t('settings.connectors.syncOneTitle')}
                    onClick={() => void runSync(connector.id)}
                  >
                    <RefreshCw className={cn('size-3.5', isSyncing && 'animate-spin')} />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => openEditDialog(connector)}
                  >
                    <Settings2 className="size-3.5" />
                    {t('settings.connectors.configureButton')}
                  </Button>
                </div>
              </div>
            )
          })
        )}
      </SettingGroup>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setEditing(null)
            setDiscoveredTargets([])
          }
        }}
      >
        {editing && (
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-medium">
                <ProviderIcon provider={editing.draft.provider} className="size-4 text-muted-foreground" />
                {editing.isNew
                  ? t('settings.connectors.dialogAddTitle', {
                      provider: providerDisplayName(editing.draft.provider),
                    })
                  : t('settings.connectors.dialogEditTitle', {
                      name: editing.draft.name || providerDisplayName(editing.draft.provider),
                    })}
              </DialogTitle>
              <DialogDescription className="text-xs">
                {editing.draft.provider === 'edgeever'
                  ? t('settings.connectors.providerDescEdgeEver')
                  : editing.draft.provider === 'obsidian'
                    ? t('settings.connectors.providerDescObsidian')
                    : t('settings.connectors.providerDescNotion')}
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-1">
              <div className="grid gap-1.5">
                <Label htmlFor="connector-name" className="text-xs font-normal text-muted-foreground">
                  {t('settings.connectors.nameLabel')}
                </Label>
                <Input
                  id="connector-name"
                  className={FIELD_INPUT_CLASSNAME}
                  value={editing.draft.name}
                  onChange={(event) =>
                    updateDraft((cur) => ({ ...cur, name: event.target.value }))
                  }
                  placeholder={providerDisplayName(editing.draft.provider)}
                />
              </div>

              <div className="divide-y divide-border/45 overflow-hidden rounded-xl border border-border/80 bg-card">
                <SettingSwitchRow
                  title={t('settings.connectors.syncExcerptsSwitch')}
                  icon={<BookMarked />}
                  checked={editing.draft.syncExcerpts}
                  onChange={(syncExcerpts) => updateDraft((cur) => ({ ...cur, syncExcerpts }))}
                />
                <SettingSwitchRow
                  title={t('settings.connectors.syncStatsSwitch')}
                  description={statsDescriptionFor(editing.draft.provider)}
                  icon={<BarChart3 />}
                  checked={editing.draft.syncStats}
                  onChange={(syncStats) => updateDraft((cur) => ({ ...cur, syncStats }))}
                />
              </div>

              {editing.draft.provider === 'edgeever' && (
                <EdgeEverFields
                  config={editing.draft}
                  targets={discoveredTargets}
                  testing={testing}
                  onChange={(next) => updateDraft(() => next)}
                  onTest={() => void handleTestAndDiscover()}
                />
              )}

              {editing.draft.provider === 'obsidian' && (
                <ObsidianFields
                  config={editing.draft}
                  testing={testing}
                  onChange={(next) => updateDraft(() => next)}
                  onTest={() => void handleTestAndDiscover()}
                />
              )}

              {editing.draft.provider === 'notion' && (
                <NotionFields
                  config={editing.draft}
                  targets={discoveredTargets}
                  testing={testing}
                  onChange={(next) => updateDraft(() => next)}
                  onTest={() => void handleTestAndDiscover()}
                />
              )}
            </div>

            <DialogFooter className="items-center">
              {!editing.isNew && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={saving}
                  className="mr-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => void handleDialogDelete()}
                >
                  <Trash2 className="size-3.5" />
                  {t('settings.connectors.deleteButton')}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => setEditing(null)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={() => void handleDialogSave()}
              >
                {t('common.save')}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}

function EdgeEverFields({
  config,
  targets,
  testing,
  onChange,
  onTest,
}: {
  config: EdgeEverConnectorConfig
  targets: readonly ConnectorTarget[]
  testing: boolean
  onChange: (next: EdgeEverConnectorConfig) => void
  onTest: () => void
}) {
  const { t } = useI18n()
  const hasSavedNotebookInTargets =
    !config.notebookId.trim() || targets.some((nb) => nb.id === config.notebookId.trim())

  return (
    <div className="space-y-3.5">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="conn-ee-endpoint" className="text-xs font-normal text-muted-foreground">
            {t('settings.integrations.edgeEverEndpointLabel')}
          </Label>
          <Input
            id="conn-ee-endpoint"
            type="url"
            className={FIELD_INPUT_CLASSNAME}
            value={config.endpoint}
            onChange={(event) =>
              onChange({
                ...config,
                endpoint: event.target.value,
                notebookName: undefined,
              })
            }
            placeholder="https://notes.example.com"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="conn-ee-token" className="text-xs font-normal text-muted-foreground">
            API Token
          </Label>
          <PasswordInput
            id="conn-ee-token"
            value={config.token}
            onChange={(event) => onChange({ ...config, token: event.target.value })}
          />
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground">
        {t('settings.integrations.edgeEverTokenScopesPrefix')}
        <code className="font-mono">read:notebooks</code>
        {t('settings.integrations.edgeEverTokenScopesSep')}
        <code className="font-mono">read:memos</code>
        {t('settings.integrations.edgeEverTokenScopesAnd')}
        <code className="font-mono">write:memos</code>
        {t('settings.integrations.edgeEverTokenScopesSuffix')}
      </p>

      <div className="grid gap-1.5">
        <Label htmlFor="conn-ee-notebook" className="text-xs font-normal text-muted-foreground">
          {t('settings.integrations.targetNotebookLabel')}
        </Label>
        <Select
          value={config.notebookId.trim() || 'inbox-default'}
          onValueChange={(id) =>
            onChange({
              ...config,
              notebookId: id === 'inbox-default' ? '' : id,
              notebookName:
                id === 'inbox-default'
                  ? undefined
                  : targets.find((nb) => nb.id === id)?.name ?? config.notebookName,
            })
          }
        >
          <SelectTrigger id="conn-ee-notebook" className={SELECT_TRIGGER_CLASSNAME}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="inbox-default" className="text-[13px]">
              {t('settings.integrations.defaultInboxOption')}
            </SelectItem>
            {!hasSavedNotebookInTargets && (
              <SelectItem value={config.notebookId.trim()} className="text-[13px]">
                {config.notebookName?.trim() || config.notebookId.trim()}
              </SelectItem>
            )}
            {targets.map((nb) => (
              <SelectItem key={nb.id} value={nb.id} className="text-[13px]">
                {nb.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div>
        <Button type="button" variant="outline" size="sm" disabled={testing} onClick={onTest}>
          {t('settings.integrations.testAndLoadNotebooks')}
        </Button>
      </div>
    </div>
  )
}

function ObsidianFields({
  config,
  testing,
  onChange,
  onTest,
}: {
  config: ObsidianConnectorConfig
  testing: boolean
  onChange: (next: ObsidianConnectorConfig) => void
  onTest: () => void
}) {
  const { t } = useI18n()
  const [picking, setPicking] = useState(false)

  const handlePickFolder = async () => {
    setPicking(true)
    try {
      const picked = await api.connectorPickDirectory(t('settings.connectors.obsidianPickTitle'))
      if (picked) {
        onChange({ ...config, vaultPath: picked })
      }
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setPicking(false)
    }
  }

  return (
    <div className="space-y-3.5">
      <div className="grid gap-1.5">
        <Label htmlFor="conn-obs-vault" className="text-xs font-normal text-muted-foreground">
          {t('settings.connectors.obsidianVaultLabel')}
        </Label>
        <div className="flex gap-2">
          <Input
            id="conn-obs-vault"
            className={cn(FIELD_INPUT_CLASSNAME, 'flex-1')}
            value={config.vaultPath}
            onChange={(event) => onChange({ ...config, vaultPath: event.target.value })}
            placeholder="/Users/you/ObsidianVault"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 shrink-0"
            disabled={picking}
            onClick={() => void handlePickFolder()}
          >
            <FolderOpen className="size-3.5" />
            {t('settings.connectors.obsidianBrowseButton')}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="conn-obs-folder" className="text-xs font-normal text-muted-foreground">
            {t('settings.connectors.obsidianFolderLabel')}
          </Label>
          <Input
            id="conn-obs-folder"
            className={FIELD_INPUT_CLASSNAME}
            value={config.excerptsFolder}
            onChange={(event) => onChange({ ...config, excerptsFolder: event.target.value })}
            placeholder="Leeef Reader"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="conn-obs-template" className="text-xs font-normal text-muted-foreground">
            {t('settings.connectors.obsidianFilenameLabel')}
          </Label>
          <Select
            value={config.filenameTemplate}
            onValueChange={(val) =>
              onChange({ ...config, filenameTemplate: val as ObsidianFilenameTemplate })
            }
          >
            <SelectTrigger id="conn-obs-template" className={SELECT_TRIGGER_CLASSNAME}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="title" className="text-[13px]">
                {t('settings.connectors.obsidianFilenameTitle')}
              </SelectItem>
              <SelectItem value="title-author" className="text-[13px]">
                {t('settings.connectors.obsidianFilenameTitleAuthor')}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="conn-obs-stats" className="text-xs font-normal text-muted-foreground">
          {t('settings.connectors.obsidianStatsPathLabel')}
        </Label>
        <Input
          id="conn-obs-stats"
          className={FIELD_INPUT_CLASSNAME}
          value={config.statsFilePath}
          onChange={(event) => onChange({ ...config, statsFilePath: event.target.value })}
          placeholder="Leeef Reader/阅读统计.md"
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-border/80 bg-card">
        <SettingSwitchRow
          title={t('settings.connectors.obsidianFrontmatterSwitch')}
          description={t('settings.connectors.obsidianFrontmatterDesc')}
          icon={<FileCode2 />}
          checked={config.includeFrontmatter}
          onChange={(includeFrontmatter) => onChange({ ...config, includeFrontmatter })}
        />
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {t('settings.connectors.obsidianLocalOnlyHint')}
      </p>

      <div>
        <Button type="button" variant="outline" size="sm" disabled={testing} onClick={onTest}>
          {t('settings.connectors.obsidianTestButton')}
        </Button>
      </div>
    </div>
  )
}

function NotionFields({
  config,
  targets,
  testing,
  onChange,
  onTest,
}: {
  config: NotionConnectorConfig
  targets: readonly ConnectorTarget[]
  testing: boolean
  onChange: (next: NotionConnectorConfig) => void
  onTest: () => void
}) {
  const { t } = useI18n()

  return (
    <div className="space-y-3.5">
      <div className="grid gap-1.5">
        <Label htmlFor="conn-notion-token" className="text-xs font-normal text-muted-foreground">
          Internal Integration Token
        </Label>
        <PasswordInput
          id="conn-notion-token"
          value={config.token}
          onChange={(event) => onChange({ ...config, token: event.target.value })}
          placeholder="ntn_... / secret_..."
        />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {t('settings.connectors.notionTokenHint')}
        </p>
      </div>

      <div>
        <Button type="button" variant="outline" size="sm" disabled={testing} onClick={onTest}>
          {t('settings.connectors.notionTestAndLoadButton')}
        </Button>
      </div>

      {targets.length > 0 && (
        <div className="grid gap-1.5">
          <Label htmlFor="conn-notion-discovered" className="text-xs font-normal text-muted-foreground">
            {t('settings.connectors.notionDiscoveredLabel')}
          </Label>
          <Select
            value={targets.some((item) => item.id === config.targetId) ? config.targetId : ''}
            onValueChange={(id) => {
              const matched = targets.find((item) => item.id === id)
              if (!matched) return
              onChange({
                ...config,
                targetId: matched.id,
                targetName: matched.name,
                targetType: matched.kind === 'page' ? 'page' : 'database',
              })
            }}
          >
            <SelectTrigger id="conn-notion-discovered" className={SELECT_TRIGGER_CLASSNAME}>
              <SelectValue placeholder={t('settings.connectors.notionSelectTargetPlaceholder')} />
            </SelectTrigger>
            <SelectContent position="popper">
              {targets.map((item) => (
                <SelectItem key={item.id} value={item.id} className="text-[13px]">
                  <span className="inline-flex items-center gap-1.5">
                    {item.kind === 'database' ? (
                      <Database className="size-3.5 text-muted-foreground" />
                    ) : (
                      <FileText className="size-3.5 text-muted-foreground" />
                    )}
                    <span>{item.name}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="conn-notion-type" className="text-xs font-normal text-muted-foreground">
            {t('settings.connectors.notionTargetTypeLabel')}
          </Label>
          <Select
            value={config.targetType}
            onValueChange={(val) => onChange({ ...config, targetType: val as NotionTargetType })}
          >
            <SelectTrigger id="conn-notion-type" className={SELECT_TRIGGER_CLASSNAME}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="database" className="text-[13px]">
                {t('settings.connectors.notionTargetDatabase')}
              </SelectItem>
              <SelectItem value="page" className="text-[13px]">
                {t('settings.connectors.notionTargetPage')}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="conn-notion-target-id" className="text-xs font-normal text-muted-foreground">
            {t('settings.connectors.notionTargetIdLabel')}
          </Label>
          <Input
            id="conn-notion-target-id"
            className={FIELD_INPUT_CLASSNAME}
            value={config.targetId}
            onChange={(event) =>
              onChange({
                ...config,
                targetId: event.target.value,
                targetName: undefined,
              })
            }
            placeholder={t('settings.connectors.notionTargetIdPlaceholder')}
          />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="conn-notion-stats-parent" className="text-xs font-normal text-muted-foreground">
          {t('settings.connectors.notionStatsParentLabel')}
        </Label>
        <Input
          id="conn-notion-stats-parent"
          className={FIELD_INPUT_CLASSNAME}
          value={config.statsParentPageId ?? ''}
          onChange={(event) =>
            onChange({
              ...config,
              statsParentPageId: event.target.value.trim() ? event.target.value : undefined,
            })
          }
          placeholder={t('settings.connectors.notionStatsParentPlaceholder')}
        />
      </div>
    </div>
  )
}
