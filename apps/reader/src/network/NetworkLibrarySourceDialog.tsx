import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Globe, HardDrive, Loader2, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import {
  api,
  type NetworkLibraryAuthType,
  type NetworkLibraryConfig,
  type NetworkLibraryKind,
  type NetworkLibraryTestResult,
} from '../api'
import { useI18n } from '../i18n'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { PasswordInput } from '../settings/SettingControls'
import {
  createDefaultNetworkLibrary,
  isLocalOnlyUrl,
  isNetworkLibraryConfigured,
  normalizeSourceDraft,
} from './networkLibraryModel'

const FIELD_INPUT_CLASSNAME = 'h-9 bg-card text-[13px] dark:bg-input/30'
const SELECT_TRIGGER_CLASSNAME =
  'w-full bg-card text-[13px] data-[size=default]:h-9 dark:bg-input/30'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialSource: NetworkLibraryConfig | null
  existingSources: readonly NetworkLibraryConfig[]
  onSave: (source: NetworkLibraryConfig) => Promise<void> | void
}

export function NetworkLibrarySourceDialog({
  open,
  onOpenChange,
  initialSource,
  existingSources,
  onSave,
}: Props) {
  const { t } = useI18n()
  const isEditing = initialSource !== null
  const [draft, setDraft] = useState<NetworkLibraryConfig>(() =>
    initialSource ?? createDefaultNetworkLibrary('opds', existingSources),
  )
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testResult, setTestResult] = useState<NetworkLibraryTestResult | null>(null)

  useEffect(() => {
    if (!open) return
    setDraft(
      initialSource
        ? { ...initialSource }
        : createDefaultNetworkLibrary('opds', existingSources),
    )
    setTestResult(null)
    setTesting(false)
    setSaving(false)
  }, [open, initialSource, existingSources])

  const updateDraft = (patch: Partial<NetworkLibraryConfig>) => {
    setDraft((prev) => ({ ...prev, ...patch }))
    setTestResult(null)
  }

  const handleKindChange = (nextKind: NetworkLibraryKind) => {
    const defaultAuth: NetworkLibraryAuthType =
      !isEditing && draft.authType === (nextKind === 'webdav' ? 'none' : 'basic')
        ? nextKind === 'webdav'
          ? 'basic'
          : 'none'
        : draft.authType
    updateDraft({ kind: nextKind, authType: defaultAuth })
  }

  const handleTest = async () => {
    const normalized = normalizeSourceDraft(draft)
    if (!isNetworkLibraryConfigured(normalized)) {
      toast.error(t('networkLibrary.editor.incompleteFields'))
      return
    }
    setTesting(true)
    setTestResult(null)
    try {
      const result = await api.networkLibraryTest(normalized)
      setTestResult(result)
      if (result.ok) {
        if (!draft.name.trim() && result.title) {
          setDraft((prev) => ({ ...prev, name: result.title ?? prev.name }))
        }
        toast.success(result.message)
      } else {
        toast.error(result.message)
      }
    } catch (error) {
      const message = String(error)
      setTestResult({ ok: false, entryCount: 0, message })
      toast.error(message)
    } finally {
      setTesting(false)
    }
  }

  const handleSubmit = async () => {
    const normalized = normalizeSourceDraft(draft)
    if (!isNetworkLibraryConfigured(normalized)) {
      toast.error(t('networkLibrary.editor.incompleteFields'))
      return
    }
    setSaving(true)
    try {
      await onSave(normalized)
      onOpenChange(false)
    } catch (error) {
      toast.error(String(error))
    } finally {
      setSaving(false)
    }
  }

  const localOnly = Boolean(draft.url.trim()) && isLocalOnlyUrl(draft.url)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditing
              ? t('networkLibrary.editor.editTitle')
              : t('networkLibrary.editor.addTitle')}
          </DialogTitle>
          <DialogDescription>{t('networkLibrary.editor.description')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-1">
          <div className="grid gap-1.5">
            <Label htmlFor="netlib-kind" className="text-xs font-normal text-muted-foreground">
              {t('networkLibrary.editor.protocolLabel')}
            </Label>
            <Select
              value={draft.kind}
              onValueChange={(value) => handleKindChange(value as NetworkLibraryKind)}
            >
              <SelectTrigger id="netlib-kind" className={SELECT_TRIGGER_CLASSNAME}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="opds">
                  <span className="flex items-center gap-2">
                    <Globe className="size-3.5 text-muted-foreground" />
                    <span>{t('networkLibrary.protocol.opdsOption')}</span>
                  </span>
                </SelectItem>
                <SelectItem value="webdav">
                  <span className="flex items-center gap-2">
                    <HardDrive className="size-3.5 text-muted-foreground" />
                    <span>{t('networkLibrary.protocol.webdavOption')}</span>
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {draft.kind === 'opds'
                ? t('networkLibrary.editor.opdsHint')
                : t('networkLibrary.editor.webdavHint')}
            </p>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="netlib-name" className="text-xs font-normal text-muted-foreground">
              {t('networkLibrary.editor.nameLabel')}
            </Label>
            <Input
              id="netlib-name"
              className={FIELD_INPUT_CLASSNAME}
              value={draft.name}
              onChange={(event) => updateDraft({ name: event.target.value })}
              placeholder={
                draft.kind === 'opds'
                  ? t('networkLibrary.editor.opdsNamePlaceholder')
                  : t('networkLibrary.editor.webdavNamePlaceholder')
              }
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="netlib-url" className="text-xs font-normal text-muted-foreground">
              {t('networkLibrary.editor.urlLabel')}
            </Label>
            <Input
              id="netlib-url"
              type="url"
              className={`${FIELD_INPUT_CLASSNAME} font-mono`}
              value={draft.url}
              onChange={(event) => updateDraft({ url: event.target.value })}
              placeholder={
                draft.kind === 'opds'
                  ? 'https://books.example.com/opds'
                  : 'https://nas.example.com/dav/books/'
              }
            />
            {localOnly ? (
              <p className="flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                <ShieldAlert className="size-3.5 shrink-0" />
                <span>{t('networkLibrary.editor.localhostNotice')}</span>
              </p>
            ) : null}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="netlib-auth" className="text-xs font-normal text-muted-foreground">
              {t('networkLibrary.editor.authLabel')}
            </Label>
            <Select
              value={draft.authType}
              onValueChange={(value) =>
                updateDraft({ authType: value as NetworkLibraryAuthType })
              }
            >
              <SelectTrigger id="netlib-auth" className={SELECT_TRIGGER_CLASSNAME}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t('networkLibrary.auth.none')}</SelectItem>
                <SelectItem value="basic">{t('networkLibrary.auth.basic')}</SelectItem>
                <SelectItem value="bearer">{t('networkLibrary.auth.bearer')}</SelectItem>
                <SelectItem value="header">{t('networkLibrary.auth.header')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {draft.authType === 'basic' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label
                  htmlFor="netlib-username"
                  className="text-xs font-normal text-muted-foreground"
                >
                  {t('networkLibrary.editor.usernameLabel')}
                </Label>
                <Input
                  id="netlib-username"
                  className={FIELD_INPUT_CLASSNAME}
                  value={draft.username ?? ''}
                  onChange={(event) => updateDraft({ username: event.target.value })}
                  autoComplete="username"
                />
              </div>
              <div className="grid gap-1.5">
                <Label
                  htmlFor="netlib-password"
                  className="text-xs font-normal text-muted-foreground"
                >
                  {t('networkLibrary.editor.passwordLabel')}
                </Label>
                <PasswordInput
                  id="netlib-password"
                  value={draft.password ?? ''}
                  onChange={(event) => updateDraft({ password: event.target.value })}
                />
              </div>
            </div>
          ) : null}

          {draft.authType === 'bearer' ? (
            <div className="grid gap-1.5">
              <Label htmlFor="netlib-token" className="text-xs font-normal text-muted-foreground">
                Bearer Token
              </Label>
              <PasswordInput
                id="netlib-token"
                value={draft.token ?? ''}
                onChange={(event) => updateDraft({ token: event.target.value })}
                placeholder="eyJ..."
              />
            </div>
          ) : null}

          {draft.authType === 'header' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label
                  htmlFor="netlib-header-name"
                  className="text-xs font-normal text-muted-foreground"
                >
                  {t('networkLibrary.editor.headerNameLabel')}
                </Label>
                <Input
                  id="netlib-header-name"
                  className={`${FIELD_INPUT_CLASSNAME} font-mono`}
                  value={draft.headerName ?? ''}
                  onChange={(event) => updateDraft({ headerName: event.target.value })}
                  placeholder="X-API-Key"
                />
              </div>
              <div className="grid gap-1.5">
                <Label
                  htmlFor="netlib-header-value"
                  className="text-xs font-normal text-muted-foreground"
                >
                  {t('networkLibrary.editor.headerValueLabel')}
                </Label>
                <PasswordInput
                  id="netlib-header-value"
                  value={draft.headerValue ?? ''}
                  onChange={(event) => updateDraft({ headerValue: event.target.value })}
                />
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/25 px-3.5 py-2.5">
            <div className="min-w-0 space-y-0.5">
              <Label htmlFor="netlib-insecure-tls" className="text-xs font-medium text-foreground">
                {t('networkLibrary.editor.allowInsecureTlsLabel')}
              </Label>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {t('networkLibrary.editor.allowInsecureTlsHint')}
              </p>
            </div>
            <Switch
              id="netlib-insecure-tls"
              checked={Boolean(draft.allowInsecureTls)}
              onCheckedChange={(checked) => updateDraft({ allowInsecureTls: checked })}
            />
          </div>

          {testResult ? (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
                testResult.ok
                  ? 'border-emerald-500/30 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300'
                  : 'border-destructive/30 bg-destructive/8 text-destructive'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{testResult.message}</span>
                  {testResult.protocolVersion ? (
                    <Badge variant="secondary" className="text-[10px] font-normal uppercase">
                      {testResult.protocolVersion}
                    </Badge>
                  ) : null}
                </div>
                {testResult.ok && testResult.title ? (
                  <p className="text-[11px] opacity-85">{testResult.title}</p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={testing || saving}
            onClick={() => void handleTest()}
          >
            {testing ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {testing
              ? t('networkLibrary.editor.testing')
              : t('networkLibrary.editor.testConnection')}
          </Button>
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || testing}
              onClick={() => void handleSubmit()}
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
