import { useState } from 'react'
import { Check, Pencil, X } from 'lucide-react'
import { toast } from 'sonner'
import { api, type PairedDevice, type SettingsSyncStatus } from '../api'
import { DeviceIcon } from './DeviceIcon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatDateTime, t as translate, useI18n } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

const PLATFORM_LABELS: Record<string, string> = {
  macos: 'macOS',
  ios: 'iOS',
  android: 'Android',
  windows: 'Windows',
  linux: 'Linux',
}

function formatPlatform(device: PairedDevice): string | null {
  const platform = device.platform?.toLowerCase()
  if (!platform) return null
  const label = PLATFORM_LABELS[platform] ?? device.platform!
  return device.osVersion ? `${label} ${device.osVersion}` : label
}

function formatLastSeen(timestamp: number): string {
  const diff = Date.now() - timestamp
  if (diff < 60_000) return translate('settings.paired.lastSeenJustNow')
  if (diff < 3_600_000) {
    return translate('settings.paired.lastSeenMinutesAgo', {
      count: Math.floor(diff / 60_000),
    })
  }
  if (diff < 86_400_000) {
    return translate('settings.paired.lastSeenHoursAgo', {
      count: Math.floor(diff / 3_600_000),
    })
  }
  const date = new Date(timestamp)
  const now = new Date()
  const sameYear = date.getFullYear() === now.getFullYear()
  const formatted = formatDateTime(date, {
    year: sameYear ? undefined : 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  return translate('settings.paired.lastSeenAt', { time: formatted })
}

function buildDeviceDetails(device: PairedDevice, isCurrent: boolean): string[] {
  const parts: string[] = []
  const displayName = device.name?.trim() ?? ''
  const model = device.model?.trim() ?? ''
  if (model && model.toLowerCase() !== displayName.toLowerCase()) {
    parts.push(model)
  }
  const platformText = formatPlatform(device)
  if (platformText && platformText.toLowerCase() !== displayName.toLowerCase()) {
    parts.push(platformText)
  }
  if (!isCurrent && device.lastSeenAt) {
    parts.push(formatLastSeen(device.lastSeenAt))
  }
  return parts
}

export function PairedDevicesList({
  status,
  onStatus,
}: {
  status: SettingsSyncStatus | null
  onStatus: (status: SettingsSyncStatus) => void
}) {
  const { t } = useI18n()
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [saving, setSaving] = useState(false)

  if (!status) {
    return (
      <p className="px-4 py-4 text-xs text-muted-foreground">{t('settings.paired.loading')}</p>
    )
  }

  const currentDevice = status.currentDevice ?? null
  const pairedDevices = status.pairedDevices

  const startEditing = () => {
    setDraftName(currentDevice?.name ?? '')
    setEditing(true)
  }

  const cancelEditing = () => {
    setEditing(false)
    setDraftName('')
  }

  const saveName = async () => {
    if (saving) return
    setSaving(true)
    try {
      const trimmed = draftName.trim()
      const updated = await api.setDeviceName(trimmed ? trimmed : null)
      onStatus(updated)
      setEditing(false)
      toast.success(
        updated.paired
          ? t('settings.paired.nameUpdatedSynced')
          : t('settings.paired.nameUpdated'),
      )
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setSaving(false)
    }
  }

  const renderRow = (device: PairedDevice, isCurrent: boolean) => {
    const details = buildDeviceDetails(device, isCurrent)
    const rawName = device.name || device.model
    const displayName = rawName
      ? translateBackendMessage(rawName)
      : t('backend.pairing.unknownDevice')

    return (
      <li key={device.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <DeviceIcon device={device} />
          <div className="min-w-0 flex-1">
            {isCurrent && editing ? (
              <div className="flex items-center gap-1.5">
                <Input
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void saveName()
                    } else if (e.key === 'Escape') {
                      cancelEditing()
                    }
                  }}
                  placeholder={t('settings.paired.namePlaceholder')}
                  maxLength={60}
                  autoFocus
                  disabled={saving}
                  className="h-7 max-w-60 text-sm"
                  aria-label={t('settings.paired.nameAria')}
                />
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 shrink-0"
                  disabled={saving}
                  onClick={() => void saveName()}
                  aria-label={t('settings.paired.saveNameAria')}
                >
                  <Check className="size-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 shrink-0"
                  disabled={saving}
                  onClick={cancelEditing}
                  aria-label={t('settings.paired.cancelRenameAria')}
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-[13px] font-normal text-foreground">{displayName}</span>
                {isCurrent && (
                  <Badge variant="secondary" className="h-5 shrink-0 px-1.5 text-[11px] font-normal">
                    {t('settings.paired.thisDeviceBadge')}
                  </Badge>
                )}
              </div>
            )}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
              {details.map((item, index) => (
                <span key={`${device.id}-meta-${index}`} className="inline-flex items-center gap-1.5">
                  {index > 0 && <span aria-hidden="true">·</span>}
                  <span>{item}</span>
                </span>
              ))}
              {details.length > 0 && <span aria-hidden="true">·</span>}
              <span
                className="font-mono text-[11px] text-muted-foreground/80"
                title={t('settings.paired.deviceIdTitle', { id: device.id })}
              >
                #{device.id.slice(0, 8)}
              </span>
            </div>
          </div>
        </div>
        {isCurrent && !editing && (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={startEditing}
          >
            <Pencil className="size-3" />
            {t('settings.paired.renameButton')}
          </Button>
        )}
      </li>
    )
  }

  return (
    <ul className="divide-y divide-border/45" aria-label={t('settings.paired.listAria')}>
      {currentDevice && renderRow(currentDevice, true)}
      {pairedDevices.map((device) => renderRow(device, false))}
      {pairedDevices.length === 0 && (
        <li className="px-4 py-3 text-xs text-muted-foreground">
          {t('settings.paired.noOtherDevices')}
        </li>
      )}
    </ul>
  )
}
