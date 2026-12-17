import { useState } from 'react'
import {
  ExternalLink,
  Globe,
  HardDrive,
  MonitorSmartphone,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import type { NetworkLibraryConfig } from '../api'
import { useI18n } from '../i18n'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SettingGroup } from './SettingControls'
import { NetworkLibrarySourceDialog } from '../network/NetworkLibrarySourceDialog'
import { isLocalOnlyUrl, sanitizeSourceHost } from '../network/networkLibraryModel'

type DesktopProps = {
  sources: readonly NetworkLibraryConfig[]
  onSaveSources: (next: NetworkLibraryConfig[]) => Promise<void>
  onOpenNetworkLibrary?: () => void
}

export function NetworkLibrarySettings({
  sources,
  onSaveSources,
  onOpenNetworkLibrary,
}: DesktopProps) {
  const { t } = useI18n()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<NetworkLibraryConfig | null>(null)

  const handleSaveOne = async (saved: NetworkLibraryConfig) => {
    const exists = sources.some((item) => item.id === saved.id)
    const next = exists
      ? sources.map((item) => (item.id === saved.id ? saved : item))
      : [...sources, saved]
    await onSaveSources(next)
    toast.success(
      exists ? t('networkLibrary.toast.sourceUpdated') : t('networkLibrary.toast.sourceAdded'),
    )
  }

  const handleDelete = async (id: string) => {
    try {
      await onSaveSources(sources.filter((item) => item.id !== id))
      toast.success(t('networkLibrary.toast.sourceDeleted'))
    } catch (cause) {
      toast.error(String(cause))
    }
  }

  return (
    <>
      <SettingGroup
        title={t('settings.networkLibrary.groupTitle')}
        description={t('settings.networkLibrary.groupDescription')}
        action={
          <div className="flex items-center gap-1.5">
            {sources.length > 0 && onOpenNetworkLibrary ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={onOpenNetworkLibrary}
              >
                <ExternalLink className="size-3.5" />
                {t('settings.networkLibrary.browseAction')}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2.5 text-xs"
              onClick={() => {
                setEditing(null)
                setDialogOpen(true)
              }}
            >
              <Plus className="size-3.5" />
              {t('networkLibrary.action.addSource')}
            </Button>
          </div>
        }
      >
        {sources.length === 0 ? (
          <div className="px-4 py-4 text-xs leading-relaxed text-muted-foreground">
            {t('settings.networkLibrary.emptyHint')}
          </div>
        ) : (
          <div className="divide-y divide-border/45">
            {sources.map((src) => (
              <div
                key={src.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                    {src.kind === 'webdav' ? (
                      <HardDrive className="size-4" />
                    ) : (
                      <Globe className="size-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[13px] font-medium text-foreground">
                        {src.name}
                      </span>
                      <Badge variant="secondary" className="text-[10px] font-normal uppercase">
                        {src.kind}
                      </Badge>
                      {isLocalOnlyUrl(src.url) ? (
                        <Badge
                          variant="outline"
                          className="border-amber-500/40 text-[10px] font-normal text-amber-600 dark:text-amber-400"
                        >
                          {t('networkLibrary.badge.localOnly')}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      {sanitizeSourceHost(src.url)}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('networkLibrary.action.editSource')}
                    onClick={() => {
                      setEditing(src)
                      setDialogOpen(true)
                    }}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="text-destructive hover:text-destructive"
                    aria-label={t('common.delete')}
                    onClick={() => void handleDelete(src.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingGroup>

      <NetworkLibrarySourceDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initialSource={editing}
        existingSources={sources}
        onSave={handleSaveOne}
      />
    </>
  )
}

type MobileProps = {
  sources: readonly NetworkLibraryConfig[]
  onOpenNetworkLibrary?: () => void
}

export function NetworkLibraryStatusCard({ sources, onOpenNetworkLibrary }: MobileProps) {
  const { t } = useI18n()

  return (
    <SettingGroup
      title={t('settings.networkLibrary.groupTitle')}
      action={
        <div className="flex items-center gap-1.5">
          <Badge
            variant={sources.length > 0 ? 'default' : 'secondary'}
            className="text-[11px] font-normal"
          >
            {sources.length > 0
              ? t('settings.networkLibrary.syncedCount', { count: sources.length })
              : t('settings.integrations.unconfigured')}
          </Badge>
          {sources.length > 0 && onOpenNetworkLibrary ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={onOpenNetworkLibrary}
            >
              <ExternalLink className="size-3.5" />
              {t('settings.networkLibrary.browseAction')}
            </Button>
          ) : null}
        </div>
      }
    >
      {sources.length === 0 ? (
        <div className="flex items-start gap-3 px-4 py-3.5 text-xs leading-relaxed text-muted-foreground">
          <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p>{t('settings.networkLibrary.mobileEmptyHint')}</p>
        </div>
      ) : (
        <div className="divide-y divide-border/45">
          {sources.map((src) => (
            <div key={src.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                {src.kind === 'webdav' ? (
                  <HardDrive className="size-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <Globe className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-foreground">{src.name}</p>
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    {sanitizeSourceHost(src.url)}
                  </p>
                </div>
              </div>
              <Badge variant="secondary" className="shrink-0 text-[10px] font-normal uppercase">
                {src.kind}
              </Badge>
            </div>
          ))}
          <div className="flex items-start gap-3 px-4 py-3 text-[11px] leading-relaxed text-muted-foreground">
            <MonitorSmartphone className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <p>{t('settings.networkLibrary.mobileManagedHint')}</p>
          </div>
        </div>
      )}
    </SettingGroup>
  )
}
