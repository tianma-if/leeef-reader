import { useRef, useState } from 'react'
import { Check, Download, FileArchive, Upload } from 'lucide-react'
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
import { Input } from '@/components/ui/input'
import { PasswordInput, SettingChoices, SettingGroup, SettingRow } from './SettingControls'

export function LibraryBackup() {
  const [password, setPassword] = useState('')
  const [packageText, setPackageText] = useState('')
  const [fileName, setFileName] = useState('')
  const [preview, setPreview] = useState<BackupPreview | null>(null)
  const [preferBackup, setPreferBackup] = useState(false)
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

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
      <SettingGroup
        title="书库加密备份"
        description="离线打包书籍、封面、分类、进度、书摘、书签和阅读时长（上限 128 MiB）。服务凭据可在多端同步的配对窗口中单独导出。"
      >
        <SettingRow
          title="独立备份密码"
          description="导出和恢复都需要同一密码（至少 12 位），请与备份文件分开妥善保管。"
          htmlFor="library-backup-password"
          vertical
        >
          <div className="space-y-1.5">
            <PasswordInput
              id="library-backup-password"
              autoComplete="new-password"
              disabled={busy}
              value={password}
              placeholder="输入至少 12 位密码"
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
                    密码长度已满足要求
                  </>
                ) : (
                  `还需 ${Math.max(0, 12 - [...password].length)} 个字符`
                )}
              </span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {[...password].length} / 12+
              </span>
            </div>
          </div>
        </SettingRow>

        <SettingRow
          title="导出本地备份"
          description="将当前书库加密保存为 .leeef-backup 文件，无需云服务或设备配对。"
        >
          <Button
            size="sm"
            disabled={busy || !passwordValid}
            onClick={() =>
              void run(async () => {
                const content = await api.libraryBackupExport(password)
                const { saved } = await api.saveTextFile(
                  `Leeef-${new Date().toISOString().slice(0, 10)}.leeef-backup`,
                  content,
                )
                if (saved) toast.success('书库备份已保存')
              })
            }
          >
            <Download className="size-3.5" />
            {busy ? '正在处理…' : '导出备份'}
          </Button>
        </SettingRow>

        <SettingRow
          title="从备份恢复"
          description={
            fileName
              ? undefined
              : '选择本地 .leeef-backup 文件，输入上方密码后可先预览内容再决定合并策略。'
          }
          vertical={Boolean(fileName)}
        >
          <Input
            ref={fileInputRef}
            id="library-backup-file"
            type="file"
            accept=".leeef-backup"
            disabled={busy}
            className="hidden"
            aria-label="选择要恢复的备份"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              setPreview(null)
              setPackageText('')
              setFileName('')
              if (file) {
                void run(async () => {
                  if (file.size > 384 * 1024 * 1024) throw new Error('备份文件超过当前支持大小')
                  const content = await file.text()
                  setPackageText(content)
                  setFileName(file.name)
                })
              }
            }}
          />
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
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="size-3.5" />
              {fileName ? '重新选择文件' : '选择备份文件'}
            </Button>
            {packageText && (
              <Button
                size="sm"
                disabled={busy || !passwordValid}
                onClick={() =>
                  void run(async () => setPreview(await api.libraryBackupPreview(packageText, password)))
                }
              >
                校验并预览
              </Button>
            )}
          </div>
        </SettingRow>
      </SettingGroup>

      <Dialog open={preview !== null} onOpenChange={(open) => { if (!open && !busy) setPreview(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>恢复书库备份</DialogTitle>
            <DialogDescription>
              {preview
                ? `${preview.books} 本书、${preview.excerpts} 条书摘、${preview.bookmarks} 个书签，共 ${(preview.bytes / 1024 / 1024).toFixed(1)} MiB。其中 ${preview.matchingBooks} 本已在本机。`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <SettingChoices
            label="已有记录的处理方式"
            layout="list"
            disabled={busy}
            value={preferBackup ? 'backup' : 'local'}
            onChange={(next) => setPreferBackup(next === 'backup')}
            options={[
              {
                value: 'local',
                label: '合并，保留较新的记录',
                description: '不覆盖本机较新的修改；同一书籍文件不会重复导入。',
              },
              {
                value: 'backup',
                label: '匹配记录以备份版本为准',
                description: '覆盖本机对应记录，可用于找回误删书摘或旧进度；本机独有书籍保留。',
              },
            ]}
          />
          <p className="text-xs text-muted-foreground">
            开启书库同步后，恢复结果也会同步到其它设备。
          </p>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setPreview(null)}>取消</Button>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api.libraryBackupRestore(packageText, password, preferBackup)
                  setPreview(null)
                  setPackageText('')
                  setFileName('')
                  toast.success('书库恢复完成')
                })
              }
            >
              {busy ? '恢复中…' : '确认恢复'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
