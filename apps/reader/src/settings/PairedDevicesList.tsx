import { useState } from 'react'
import { Check, Laptop, Monitor, MonitorSmartphone, Pencil, Smartphone, Tablet, X } from 'lucide-react'
import { toast } from 'sonner'
import { api, type PairedDevice, type SettingsSyncStatus } from '../api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

const PLATFORM_LABELS: Record<string, string> = {
  macos: 'macOS',
  ios: 'iOS',
  android: 'Android',
  windows: 'Windows',
  linux: 'Linux',
}

function DeviceIcon({ device }: { device: PairedDevice }) {
  const platform = device.platform?.toLowerCase()
  const model = device.model?.toLowerCase() ?? ''
  const name = device.name?.toLowerCase() ?? ''
  if (platform === 'ios') {
    if (model.includes('ipad') || name.includes('ipad')) {
      return <Tablet className="size-4" aria-hidden="true" />
    }
    return <Smartphone className="size-4" aria-hidden="true" />
  }
  if (platform === 'android') {
    if (model.includes('pad') || model.includes('tab') || name.includes('pad') || name.includes('tab')) {
      return <Tablet className="size-4" aria-hidden="true" />
    }
    return <Smartphone className="size-4" aria-hidden="true" />
  }
  if (platform === 'macos') {
    return <Laptop className="size-4" aria-hidden="true" />
  }
  if (platform === 'windows' || platform === 'linux') {
    return <Monitor className="size-4" aria-hidden="true" />
  }
  return <MonitorSmartphone className="size-4" aria-hidden="true" />
}

function formatPlatform(device: PairedDevice): string | null {
  const platform = device.platform?.toLowerCase()
  if (!platform) return null
  const label = PLATFORM_LABELS[platform] ?? device.platform!
  return device.osVersion ? `${label} ${device.osVersion}` : label
}

function formatLastSeen(timestamp: number): string {
  const diff = Date.now() - timestamp
  if (diff < 60_000) return '最近同步 刚刚'
  if (diff < 3_600_000) return `最近同步 ${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `最近同步 ${Math.floor(diff / 3_600_000)} 小时前`
  const date = new Date(timestamp)
  const now = new Date()
  const sameYear = date.getFullYear() === now.getFullYear()
  const formatted = date.toLocaleString('zh-CN', {
    year: sameYear ? undefined : 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  return `最近同步 ${formatted}`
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
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [saving, setSaving] = useState(false)

  if (!status) {
    return (
      <p className="px-4 py-4 text-xs text-muted-foreground">正在读取设备列表…</p>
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
      toast.success(updated.paired ? '设备名称已更新，将同步到其他设备' : '设备名称已更新')
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setSaving(false)
    }
  }

  const renderRow = (device: PairedDevice, isCurrent: boolean) => {
    const details = buildDeviceDetails(device, isCurrent)
    const displayName = device.name || device.model || '未知设备'

    return (
      <li key={device.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
            <DeviceIcon device={device} />
          </div>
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
                  placeholder="留空则恢复默认设备名"
                  maxLength={60}
                  autoFocus
                  disabled={saving}
                  className="h-7 max-w-60 text-sm"
                  aria-label="本机名称"
                />
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 shrink-0"
                  disabled={saving}
                  onClick={() => void saveName()}
                  aria-label="保存设备名称"
                >
                  <Check className="size-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 shrink-0"
                  disabled={saving}
                  onClick={cancelEditing}
                  aria-label="取消重命名"
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium text-foreground">{displayName}</span>
                {isCurrent && (
                  <Badge variant="secondary" className="h-5 shrink-0 px-1.5 text-[11px] font-normal">
                    本机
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
                title={`设备 ID: ${device.id}`}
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
            重命名
          </Button>
        )}
      </li>
    )
  }

  return (
    <ul className="divide-y divide-border/60" aria-label="已配对设备">
      {currentDevice && renderRow(currentDevice, true)}
      {pairedDevices.map((device) => renderRow(device, false))}
      {pairedDevices.length === 0 && (
        <li className="px-4 py-3 text-xs text-muted-foreground">
          暂无其他已配对设备，点击右上角「配对新设备」开始连接。
        </li>
      )}
    </ul>
  )
}
