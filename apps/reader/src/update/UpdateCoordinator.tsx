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
      toast.error(`无法应用更新：${updateErrorMessage(error)}`)
    } finally {
      setApplying(false)
    }
  }

  const isStore = snapshot.phase === 'store'
  const version = snapshot.version ?? '新版本'

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closePrompt()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isStore ? '发现新版本' : '更新已准备好'}</DialogTitle>
          <DialogDescription>
            {isStore
              ? `Leeef Reader ${version} 已在 App Store 提供。iOS 会按系统的自动更新设置下载安装，也可以现在前往 App Store。`
              : `Leeef Reader ${version} 已下载并完成安装准备，重启应用即可使用。设置里的应用更新可以随时查看进度。`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={applying} onClick={closePrompt}>
            稍后
          </Button>
          <Button type="button" disabled={applying} onClick={() => void apply()}>
            {applying ? '正在处理…' : isStore ? '前往 App Store' : '立即重启'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
