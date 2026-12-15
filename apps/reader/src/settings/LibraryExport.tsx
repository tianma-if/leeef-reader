import { useState } from 'react'
import { CheckCircle2, FileText, FolderOutput, FolderTree, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, type PortableExportResult } from '../api'
import { useI18n } from '../i18n'
import { Button } from '@/components/ui/button'
import { SettingGroup, SettingRow, SettingSwitchRow } from './SettingControls'

export function LibraryExport() {
  const { t } = useI18n()
  const [preserveShelves, setPreserveShelves] = useState(true)
  const [includeMetadata, setIncludeMetadata] = useState(true)
  const [busy, setBusy] = useState(false)
  const [lastResult, setLastResult] = useState<PortableExportResult | null>(null)

  const handleExport = async () => {
    setBusy(true)
    try {
      const result = await api.exportPortableLibrary({
        preserveShelves,
        includeMetadata,
        revealAfter: true,
      })
      if (result.cancelled) return
      setLastResult(result)
      if (result.exportedBooks === 0 && result.skippedUnavailable > 0) {
        toast.info(
          t('library.toast.portableExportAllCloudOnly', { skipped: result.skippedUnavailable }),
        )
      } else if (result.skippedUnavailable > 0) {
        toast.success(
          t('library.toast.portableExportPartial', {
            books: result.exportedBooks,
            skipped: result.skippedUnavailable,
          }),
        )
      } else if (result.exportedNotes > 0) {
        toast.success(
          t('library.toast.portableExportDoneWithNotes', {
            books: result.exportedBooks,
            notes: result.exportedNotes,
          }),
        )
      } else {
        toast.success(t('library.toast.portableExportDone', { books: result.exportedBooks }))
      }
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingGroup
      title={t('settings.export.groupTitle')}
      description={t('settings.export.groupDesc')}
    >
      <SettingSwitchRow
        title={t('settings.export.preserveShelvesTitle')}
        description={t('settings.export.preserveShelvesDesc')}
        icon={<FolderTree />}
        checked={preserveShelves}
        disabled={busy}
        onChange={setPreserveShelves}
      />

      <SettingSwitchRow
        title={t('settings.export.includeMetadataTitle')}
        description={t('settings.export.includeMetadataDesc')}
        icon={<FileText />}
        checked={includeMetadata}
        disabled={busy}
        onChange={setIncludeMetadata}
      />

      <SettingRow
        title={t('settings.export.actionTitle')}
        description={t('settings.export.actionDesc')}
        icon={<FolderOutput />}
      >
        <Button size="sm" disabled={busy} onClick={() => void handleExport()}>
          {busy ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <FolderOutput className="size-3.5" />
          )}
          {busy ? t('settings.export.exporting') : t('settings.export.exportButton')}
        </Button>
      </SettingRow>

      {lastResult && !lastResult.cancelled && lastResult.outputDir && (
        <div className="space-y-1 px-4 py-3 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-foreground">
            <CheckCircle2 className="size-3.5 shrink-0 text-primary" />
            <span>{t('settings.export.summaryExported', { books: lastResult.exportedBooks })}</span>
            {lastResult.exportedNotes > 0 && (
              <span className="text-muted-foreground">
                · {t('settings.export.summaryNotes', { notes: lastResult.exportedNotes })}
              </span>
            )}
          </div>
          {lastResult.skippedUnavailable > 0 && (
            <p className="text-amber-700 dark:text-amber-400">
              {t('settings.export.summarySkipped', { skipped: lastResult.skippedUnavailable })}
            </p>
          )}
          <p className="break-all font-mono text-[11px] text-muted-foreground/85">
            {lastResult.outputDir}
          </p>
        </div>
      )}
    </SettingGroup>
  )
}
