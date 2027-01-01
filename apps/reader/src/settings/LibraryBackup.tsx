import { useState } from 'react'
import { Check, Download, FileArchive, KeyRound, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { api, type BackupPreview } from '../api'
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
import { PasswordInput, SettingChoices, SettingGroup, SettingRow } from './SettingControls'
import { useI18n } from '../i18n'

export function LibraryBackup() {
  const { t } = useI18n()
  const [password, setPassword] = useState('')
  const [backupToken, setBackupToken] = useState('')
  const [fileName, setFileName] = useState('')
  const [preview, setPreview] = useState<BackupPreview | null>(null)
  const [preferBackup, setPreferBackup] = useState(false)
  const [busy, setBusy] = useState(false)

  const passwordValid = [...password].length >= 12

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <SettingGroup title={t('settings.backup.groupTitle')}>
        <SettingRow
          title={t('settings.backup.passwordTitle')}
          icon={<KeyRound />}
          htmlFor="library-backup-password"
          vertical
        >
          <div className="space-y-1.5">
            <PasswordInput
              id="library-backup-password"
              autoComplete="new-password"
              disabled={busy}
              value={password}
              placeholder={t('settings.backup.passwordPlaceholder')}
              onChange={(event) => {
                setPassword(event.target.value)
                setPreview(null)
              }}
            />
            <div className="flex items-center justify-between text-[11px]">
              <span className={passwordValid ? 'inline-flex items-center gap-1 text-primary' : 'text-muted-foreground'}>
                {passwordValid ? (
                  <>
                    <Check className="size-3" />
                    {t('settings.backup.passwordValid')}
                  </>
                ) : (
                  t('settings.backup.passwordNeedMore', {
                    count: Math.max(0, 12 - [...password].length),
                  })
                )}
              </span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {[...password].length} / 12+
              </span>
            </div>
          </div>
        </SettingRow>

        <SettingRow title={t('settings.backup.exportRowTitle')} icon={<Download />}>
          <Button
            size="sm"
            disabled={busy || !passwordValid}
            onClick={() =>
              void run(async () => {
                const { saved } = await api.libraryBackupExportToFile(
                  password,
                  `Leeef-${new Date().toISOString().slice(0, 10)}.leeef-backup`,
                )
                if (saved) toast.success(t('settings.backup.savedToast'))
              })
            }
          >
            <Download className="size-3.5" />
            {busy ? t('settings.backup.processing') : t('settings.backup.exportButton')}
          </Button>
        </SettingRow>

        <SettingRow
          title={t('settings.backup.restoreRowTitle')}
          icon={<Upload />}
          vertical={Boolean(fileName)}
        >
          <div className="flex flex-wrap items-center gap-2">
            {fileName && (
              <Badge variant="secondary" className="max-w-full gap-1.5 py-1 font-normal">
                <FileArchive className="size-3 shrink-0 text-primary" />
                <span className="truncate">{fileName}</span>
              </Badge>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const picked = await api.pickBackupFile()
                  if (!picked) return
                  setPreview(null)
                  setBackupToken(picked.token)
                  setFileName(picked.name)
                })
              }
            >
              <Upload className="size-3.5" />
              {fileName ? t('settings.backup.reselectFile') : t('settings.backup.selectBackupFile')}
            </Button>
            {backupToken && (
              <Button
                size="sm"
                disabled={busy || !passwordValid}
                onClick={() =>
                  void run(async () => setPreview(await api.libraryBackupPreviewStaged(backupToken, password)))
                }
              >
                {t('settings.backup.verifyAndPreview')}
              </Button>
            )}
          </div>
        </SettingRow>
      </SettingGroup>

      <Dialog open={preview !== null} onOpenChange={(open) => { if (!open && !busy) setPreview(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('settings.backup.restoreDialogTitle')}</DialogTitle>
            <DialogDescription>
              {preview
                ? t('settings.backup.restoreDialogDesc', {
                    books: preview.books,
                    excerpts: preview.excerpts,
                    bookmarks: preview.bookmarks,
                    size: (preview.bytes / 1024 / 1024).toFixed(1),
                    matching: preview.matchingBooks,
                  })
                : ''}
            </DialogDescription>
          </DialogHeader>
          <SettingChoices
            label={t('settings.backup.conflictLabel')}
            layout="list"
            disabled={busy}
            value={preferBackup ? 'backup' : 'local'}
            onChange={(next) => setPreferBackup(next === 'backup')}
            options={[
              {
                value: 'local',
                label: t('settings.backup.mergeKeepNewer'),
                description: t('settings.backup.mergeKeepNewerDesc'),
              },
              {
                value: 'backup',
                label: t('settings.backup.preferBackup'),
                description: t('settings.backup.preferBackupDesc'),
              },
            ]}
          />
          <p className="text-xs text-muted-foreground">
            {t('settings.backup.syncNotice')}
          </p>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setPreview(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api.libraryBackupRestoreStaged(backupToken, password, preferBackup)
                  setPreview(null)
                  setBackupToken('')
                  setFileName('')
                  toast.success(t('settings.backup.restoredToast'))
                })
              }
            >
              {busy ? t('settings.backup.restoring') : t('settings.backup.confirmRestore')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
