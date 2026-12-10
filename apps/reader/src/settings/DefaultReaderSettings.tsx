import { useCallback, useEffect, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import { BookCheck, Check, ExternalLink, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { api, isMobile, isTauriRuntime, type DefaultReaderStatus } from '../api'
import { useI18n } from '../i18n'
import { SettingGroup, SettingRow } from './SettingControls'

let cachedDefaultReaderStatus: DefaultReaderStatus | null = null

export function resetDefaultReaderStatusCacheForTest() {
  cachedDefaultReaderStatus = null
}

export function DefaultReaderSettingsCard({
  status,
  busy,
  onSetDefault,
  onOpenSystemSettings,
}: {
  status: DefaultReaderStatus | null
  busy: boolean
  onSetDefault: () => void
  onOpenSystemSettings: () => void
}) {
  const { t } = useI18n()

  const headerBadge = status
    ? status.allDefault
      ? {
          variant: 'default' as const,
          text: t('settings.defaultReader.badgeAllDefault'),
        }
      : status.defaultCount > 0
        ? {
            variant: 'secondary' as const,
            text: t('settings.defaultReader.badgePartial', {
              matched: status.defaultCount,
              total: status.totalCount,
            }),
          }
        : {
            variant: 'secondary' as const,
            text: t('settings.defaultReader.badgeNotDefault'),
          }
    : null

  return (
    <SettingGroup
      title={t('settings.defaultReader.groupTitle')}
      action={
        headerBadge ? (
          <Badge variant={headerBadge.variant} className="text-[11px] font-normal">
            {headerBadge.text}
          </Badge>
        ) : undefined
      }
    >
      <SettingRow
        title={t('settings.defaultReader.rowTitle')}
        description={t('settings.defaultReader.rowDescription')}
        icon={<BookCheck />}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={status?.allDefault ? 'outline' : 'default'}
            disabled={busy}
            onClick={onSetDefault}
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {status?.allDefault
              ? t('settings.defaultReader.reapplyButton')
              : t('settings.defaultReader.setButton')}
          </Button>
          {status?.canOpenSystemSettings && !status.allDefault ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={onOpenSystemSettings}
            >
              <ExternalLink className="size-3.5" />
              {t('settings.defaultReader.openSystemSettings')}
            </Button>
          ) : null}
        </div>
      </SettingRow>

      {status && status.formats.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 bg-muted/25 px-4 py-2.5">
          {status.formats.map((item) => (
            <Badge
              key={item.format}
              variant="outline"
              className={cn(
                'gap-1 font-mono text-[11px] font-normal',
                item.isDefault
                  ? 'border-primary/35 bg-primary/8 text-foreground'
                  : 'text-muted-foreground',
              )}
            >
              {item.isDefault ? <Check className="size-3 text-primary" /> : null}
              <span>{item.format}</span>
            </Badge>
          ))}
          {status.openWithOnlyFormats.length > 0 ? (
            <Badge
              variant="outline"
              className="border-dashed text-[11px] font-normal text-muted-foreground"
            >
              <span className="font-mono">{status.openWithOnlyFormats.join(' / ')}</span>
              <span>·</span>
              <span>{t('settings.defaultReader.openWithOnlyTag')}</span>
            </Badge>
          ) : null}
        </div>
      ) : null}
    </SettingGroup>
  )
}

export function DefaultReaderSettings() {
  const { t } = useI18n()
  const [status, setStatus] = useState<DefaultReaderStatus | null>(() => cachedDefaultReaderStatus)
  const [busy, setBusy] = useState(false)

  const supportedRuntime = isTauriRuntime() && !isMobile()

  const refreshStatus = useCallback(async () => {
    if (!supportedRuntime) return
    try {
      const next = await api.defaultReaderStatus()
      cachedDefaultReaderStatus = next
      setStatus(next)
    } catch {
      // Ignore transient status lookup failures.
    }
  }, [supportedRuntime])

  useEffect(() => {
    if (!supportedRuntime) return
    let disposed = false
    void refreshStatus()
    const onFocus = () => {
      void refreshStatus()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refreshStatus()
    }
    const sub = listen<DefaultReaderStatus>('default-reader-updated', (event) => {
      if (disposed || !event.payload) return
      cachedDefaultReaderStatus = event.payload
      setStatus(event.payload)
    }).catch(() => () => undefined)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      disposed = true
      void sub.then((unlisten) => unlisten()).catch(() => undefined)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [refreshStatus, supportedRuntime])

  if (!supportedRuntime || status?.supported === false) {
    return null
  }

  const handleSetDefault = async () => {
    setBusy(true)
    try {
      const next = await api.setDefaultReader()
      cachedDefaultReaderStatus = next
      setStatus(next)
      if (next.needsSystemSettingsConfirmation && !next.allDefault) {
        toast.info(t('settings.defaultReader.confirmInSystemSettingsToast'))
      } else {
        toast.success(t('settings.defaultReader.successToast'))
      }
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setBusy(false)
    }
  }

  const handleOpenSystemSettings = async () => {
    try {
      await api.openSystemDefaultApps()
    } catch (cause) {
      toast.error(String(cause))
    }
  }

  return (
    <DefaultReaderSettingsCard
      status={status}
      busy={busy}
      onSetDefault={() => void handleSetDefault()}
      onOpenSystemSettings={() => void handleOpenSystemSettings()}
    />
  )
}
