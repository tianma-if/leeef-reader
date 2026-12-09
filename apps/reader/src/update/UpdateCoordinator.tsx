import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { createResumeWorkScheduler } from '@/lib/resumeSchedule'
import { useI18n } from '../i18n'
import {
  applyUpdate,
  backgroundCheckIntervalMs,
  checkForUpdate,
  shouldRecheckUpdateOnResume,
  stopUpdateSession,
  subscribeUpdate,
  updateErrorMessage,
  updateSnapshot,
  type UpdateSnapshot,
} from './updateRuntime'

function promptKey(snapshot: UpdateSnapshot) {
  if (snapshot.phase !== 'ready' && snapshot.phase !== 'store') return undefined
  return snapshot.version ?? snapshot.phase
}

export function UpdateCoordinator() {
  const { t } = useI18n()
  const [snapshot, setSnapshot] = useState(() => updateSnapshot())
  const [open, setOpen] = useState(false)
  const [applying, setApplying] = useState(false)
  const dismissed = useRef<string | undefined>(undefined)

  useEffect(() => subscribeUpdate((next) => {
    setSnapshot(next)
    const key = promptKey(next)
    if (key && key !== dismissed.current) setOpen(true)
    else if (!key && next.phase !== 'installing') setOpen(false)
  }), [])

  useEffect(() => {
    let disposed = false
    const tick = () => {
      if (disposed || document.visibilityState !== 'visible') return
      void checkForUpdate({ interactive: false })
    }
    const timer = window.setInterval(tick, backgroundCheckIntervalMs())
    const resumeCheck = createResumeWorkScheduler(() => {
      if (shouldRecheckUpdateOnResume(updateSnapshot())) tick()
    })
    const onVisible = () => {
      if (document.visibilityState === 'visible') resumeCheck.schedule()
      else resumeCheck.cancel()
    }
    const onOnline = () => {
      if (updateSnapshot().phase === 'failed' || shouldRecheckUpdateOnResume(updateSnapshot())) {
        resumeCheck.schedule()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    tick()
    return () => {
      disposed = true
      resumeCheck.cancel()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      stopUpdateSession()
    }
  }, [])

  const closePrompt = () => {
    const key = promptKey(snapshot)
    if (key) dismissed.current = key
    setOpen(false)
  }

  const apply = async () => {
    if (applying) return
    setApplying(true)
    try {
      await applyUpdate()
      if (snapshot.phase === 'store') closePrompt()
    } catch (error) {
      toast.error(t('update.toast.applyFailed', { error: updateErrorMessage(error) }))
    } finally {
      setApplying(false)
    }
  }

  const isStore = snapshot.phase === 'store'
  const version = snapshot.version ?? t('update.newVersionFallback')

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closePrompt()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isStore ? t('update.dialog.storeTitle') : t('update.dialog.readyTitle')}
          </DialogTitle>
          <DialogDescription>
            {isStore
              ? t('update.dialog.storeDesc', { version })
              : t('update.dialog.readyDesc', { version })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={applying} onClick={closePrompt}>
            {t('update.dialog.later')}
          </Button>
          <Button type="button" disabled={applying} onClick={() => void apply()}>
            {applying
              ? t('update.dialog.processing')
              : isStore
                ? t('update.status.openAppStore')
                : t('update.status.restartNowAction')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
