import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Copy, FileUp, KeyRound, Link2, Monitor, ScanLine, Wifi } from 'lucide-react'
import { toast } from 'sonner'
import {
  api,
  isMobile,
  type PairingHostStatus,
  type PairingOffer,
  type PairingPeer,
  type SettingsSyncStatus,
} from '../api'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { PasswordInput } from './SettingControls'
import { useI18n } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

type JoinAction =
  | { kind: 'peer'; peer: PairingPeer }
  | { kind: 'scan' }
  | { kind: 'code' }
  | { kind: 'import' }
type Operation = JoinAction['kind'] | 'host' | 'decision' | 'export'

function PairingQr({ qr }: { qr: NonNullable<PairingOffer['qr']> }) {
  const { t } = useI18n()
  const canvas = useRef<HTMLCanvasElement>(null)
  const margin = 4
  const scale = 4
  const size = (qr.width + 2 * margin) * scale

  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    context.fillStyle = '#fff'
    context.fillRect(0, 0, size, size)
    context.fillStyle = '#000'
    for (let row = 0; row < qr.width; row++) {
      for (let col = 0; col < qr.width; col++) {
        if (qr.modules[row * qr.width + col] === '1') {
          context.fillRect((col + margin) * scale, (row + margin) * scale, scale, scale)
        }
      }
    }
  }, [qr, size])

  return (
    <canvas
      ref={canvas}
      width={size}
      height={size}
      className="mx-auto block h-auto w-52 max-w-full rounded-lg border bg-white p-1.5 shadow-xs [image-rendering:pixelated]"
      role="img"
      aria-label={t('settings.pairing.qrAria')}
    />
  )
}

export function DevicePairing({
  status,
  onStatus,
  onImported,
  triggerVariant = 'outline',
  triggerSize = 'sm',
  triggerLabel,
}: {
  status: SettingsSyncStatus | null
  onStatus: (status: SettingsSyncStatus) => void
  onImported: () => void
  triggerVariant?: 'default' | 'outline' | 'secondary'
  triggerSize?: 'default' | 'sm'
  triggerLabel?: string
}) {
  const { t } = useI18n()
  const resolvedTriggerLabel = triggerLabel ?? t('settings.pairing.triggerDefault')
  const mobile = isMobile()
  const [open, setOpen] = useState(false)
  const [peers, setPeers] = useState<PairingPeer[]>([])
  const [searchError, setSearchError] = useState('')
  const [searching, setSearching] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const [offer, setOffer] = useState<PairingOffer | null>(null)
  const [pending, setPending] = useState<PairingHostStatus['pending']>(null)
  const [code, setCode] = useState('')
  const [verification, setVerification] = useState('')
  const [replacement, setReplacement] = useState<JoinAction | null>(null)
  const [busy, setBusy] = useState<Operation | null>(null)
  const [error, setError] = useState('')
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [cipherOpen, setCipherOpen] = useState(false)
  const [codeOpen, setCodeOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [packageText, setPackageText] = useState('')
  const [filename, setFilename] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const startingHost = useRef(false)
  const onStatusRef = useRef(onStatus)
  onStatusRef.current = onStatus
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => () => { startingHost.current = false }, [])

  useEffect(() => {
    if (!open || offer || busy) return
    let stopped = false
    let timer: number | undefined
    const search = async () => {
      try {
        const found = await api.pairingNearby()
        if (stopped) return
        setPeers(found)
        setSearchError('')
      } catch (cause) {
        if (stopped) return
        setPeers([])
        setSearchError(String(cause))
      }
      setSearching(false)
      timer = window.setTimeout(() => void search(), 2500)
    }
    void search()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [open, offer, busy, refresh])

  const sessionId = offer?.sessionId
  useEffect(() => {
    if (!open || !sessionId) return
    let stopped = false
    let timer: number | undefined
    const poll = async () => {
      try {
        const current = await api.pairingStatus(sessionId)
        if (stopped) return
        setPending(current.pending)
        if (!current.active) {
          setOffer(null)
          if (current.completed) {
            toast.success(tRef.current('settings.pairing.pairedToast'))
            void api
              .settingsSyncStatus()
              .then((latest) => onStatusRef.current(latest))
              .catch(() => undefined)
          } else {
            setError(tRef.current('settings.pairing.inviteEnded'))
          }
          return
        }
      } catch (cause) {
        if (!stopped) setError(String(cause))
      }
      if (!stopped) timer = window.setTimeout(() => void poll(), 600)
    }
    void poll()
    return () => {
      stopped = true
      window.clearTimeout(timer)
      void api.pairingStop(sessionId).catch(() => undefined)
    }
  }, [open, sessionId])

  const finishJoin = (latest: SettingsSyncStatus, imported: boolean) => {
    onStatus(latest)
    onImported()
    toast.success(
      imported ? t('settings.pairing.configImportedToast') : t('settings.pairing.pairedToast'),
    )
  }

  const execute = async (action: JoinAction, replaceExisting: boolean) => {
    setReplacement(null)
    setError('')
    setVerification('')
    setBusy(action.kind)
    try {
      if (action.kind === 'import') {
        const latest = await api.settingsRecoveryImport(packageText, password, replaceExisting)
        setPassword('')
        setPackageText('')
        setFilename('')
        finishJoin(latest, true)
        void api.settingsSyncNow().then(onStatus).catch(() => undefined)
      } else {
        const latest = action.kind === 'peer'
          ? await api.pairingJoinPeer(action.peer, replaceExisting, setVerification)
          : action.kind === 'scan'
            ? await api.pairingScanQr(replaceExisting)
            : await api.pairingJoin(code, replaceExisting)
        if (latest) {
          setCode('')
          finishJoin(latest, false)
        }
      }
    } catch (cause) {
      setError(String(cause))
    } finally {
      setVerification('')
      setBusy(null)
    }
  }

  const requestJoin = (action: JoinAction) => {
    setError('')
    if (status?.paired) setReplacement(action)
    else void execute(action, false)
  }

  const beginHosting = async () => {
    if (startingHost.current) return
    startingHost.current = true
    setPending(null)
    setBusy('host')
    setError('')
    try {
      const invite = await api.pairingStart()
      if (!startingHost.current) {
        void api.pairingStop(invite.sessionId).catch(() => undefined)
        return
      }
      setOffer(invite)
      void api
        .settingsSyncStatus()
        .then((latest) => onStatusRef.current(latest))
        .catch(() => undefined)
    } catch (cause) {
      if (startingHost.current) setError(String(cause))
    } finally {
      if (startingHost.current) {
        startingHost.current = false
        setBusy(null)
      }
    }
  }

  const confirmNearby = async (approve: boolean) => {
    if (!offer || !pending) return
    setBusy('decision')
    setError('')
    try {
      await api.pairingDecide(offer.sessionId, pending.id, approve)
      setPending(null)
    } catch (cause) {
      setError(String(cause))
    } finally {
      setBusy(null)
    }
  }

  const exportPackage = async () => {
    setBusy('export')
    setError('')
    try {
      const content = await api.settingsRecoveryExport(password)
      setFilename('')
      setPackageText(content)
      void api.settingsSyncStatus().then(onStatus).catch(() => undefined)
      const name = `leeef-recovery-${new Date().toISOString().slice(0, 10)}.leeef-recovery`
      const result = await api.saveTextFile(name, content)
      if (result.saved) toast.success(t('settings.pairing.configExportedToast'))
    } catch (cause) {
      setError(String(cause))
    } finally {
      setBusy(null)
    }
  }

  const changeOpen = (next: boolean) => {
    if (!next && (busy || startingHost.current)) return
    if (next && !open && !mobile) void beginHosting()
    if (!next) {
      setOffer(null)
      setPending(null)
      setPeers([])
      setSearchError('')
      setSearching(true)
      setCode('')
      setError('')
      setRecoveryOpen(false)
      setCipherOpen(false)
      setCodeOpen(false)
      setReplacement(null)
      setPassword('')
      setPackageText('')
      setFilename('')
    }
    setOpen(next)
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button variant={triggerVariant} size={triggerSize}>
          <Link2 className="size-3.5" />
          {resolvedTriggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[86dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('settings.pairing.dialogTitle')}</DialogTitle>
          <DialogDescription>
            {mobile
              ? t('settings.pairing.dialogDescMobile')
              : t('settings.pairing.dialogDescDesktop')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          <Wifi className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <p>{t('settings.pairing.sameLanPrerequisite')}</p>
        </div>

        {!mobile && !offer && busy !== 'host' && (
          <Button onClick={() => void beginHosting()} disabled={!!busy}>
            <Monitor className="size-4" />
            {t('settings.pairing.restartPairing')}
          </Button>
        )}

        {busy === 'host' ? (
          <p className="py-4 text-center text-sm text-muted-foreground" role="status">
            {t('settings.pairing.startingPairing')}
          </p>
        ) : offer ? (
          <section className="grid gap-3 rounded-xl border border-border/80 bg-muted/20 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">{t('settings.pairing.waitingOtherDevice')}</h3>
              <Button
                size="sm"
                variant="outline"
                disabled={!!busy}
                onClick={() => {
                  setPending(null)
                  setOffer(null)
                }}
              >
                {t('settings.pairing.stopPairing')}
              </Button>
            </div>
            {pending && (
              <div className="grid gap-2.5 rounded-lg border border-primary/25 bg-primary/5 p-3">
                <p className="text-sm break-words">
                  {t('settings.pairing.joinRequestPrompt', {
                    device: translateBackendMessage(pending.deviceName),
                  })}
                </p>
                <strong className="font-mono text-lg tracking-wider text-foreground">
                  {pending.verification}
                </strong>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => void confirmNearby(true)} disabled={!!busy}>
                    {t('settings.pairing.approveJoin')}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void confirmNearby(false)} disabled={!!busy}>
                    {t('settings.pairing.rejectJoin')}
                  </Button>
                </div>
              </div>
            )}
            {offer.qr ? (
              <PairingQr qr={offer.qr} />
            ) : (
              <p className="text-center text-xs text-muted-foreground">
                {t('settings.pairing.connectLanForQr')}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2 rounded-lg bg-background/80 px-3 py-2 text-sm">
              <span className="text-xs text-muted-foreground">
                {t('settings.pairing.pairingCodeLabel')}
              </span>
              <strong className="select-all font-mono tracking-wider">{offer.code}</strong>
            </div>
          </section>
        ) : (
          <section className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">{t('settings.pairing.nearbyWaitingDevices')}</h3>
              <Button
                size="sm"
                variant="ghost"
                disabled={!!busy}
                onClick={() => {
                  setSearching(true)
                  setRefresh((v) => v + 1)
                }}
              >
                {t('common.refresh')}
              </Button>
            </div>
            {peers.map((peer) => (
              <Button
                key={peer.sessionId}
                variant="outline"
                className="h-auto justify-start py-2.5 whitespace-normal break-all"
                disabled={!!busy}
                onClick={() => requestJoin({ kind: 'peer', peer })}
              >
                <Monitor className="size-4 shrink-0" />
                {translateBackendMessage(peer.name)}
              </Button>
            ))}
            {!peers.length && (
              <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground" role="status">
                {searching
                  ? t('settings.pairing.searchingNearby')
                  : searchError || t('settings.pairing.noNearbyDevices')}
              </p>
            )}
            {busy === 'peer' && (
              <div className="grid gap-2 rounded-lg border p-3">
                <p className="text-sm" role="status">
                  {verification
                    ? t('settings.pairing.verifyOnHostPrompt')
                    : t('settings.pairing.connectingPeer')}
                </p>
                {verification && <strong className="font-mono text-lg tracking-wider">{verification}</strong>}
                <Button
                  size="sm"
                  variant="outline"
                  className="w-fit"
                  onClick={() => void api.pairingCancelJoin().catch((cause) => setError(String(cause)))}
                >
                  {t('settings.pairing.cancelConnect')}
                </Button>
              </div>
            )}
          </section>
        )}

        <div className="flex flex-wrap gap-2">
          {mobile && !offer && (
            <Button variant="outline" size="sm" disabled={!!busy} onClick={() => requestJoin({ kind: 'scan' })}>
              <ScanLine className="size-3.5" />
              {t('settings.pairing.scanQrDirect')}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={!!busy}
            onClick={() => setRecoveryOpen((v) => !v)}
            aria-expanded={recoveryOpen}
          >
            <FileUp className="size-3.5" />
            {mobile
              ? t('settings.pairing.importRecoveryBtn')
              : t('settings.pairing.recoveryImportExportBtn')}
          </Button>
        </div>

        {replacement && (
          <section className="grid gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
            <p className="text-xs leading-relaxed">
              {t('settings.pairing.replaceExistingWarning')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void execute(replacement, true)}>
                {t('settings.pairing.confirmContinue')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setReplacement(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </section>
        )}

        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

        {recoveryOpen && (
          <section className="grid gap-3 rounded-xl border border-border/80 bg-muted/20 p-3.5">
            <div>
              <h3 className="text-sm font-medium">{t('settings.pairing.recoveryTitle')}</h3>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                {t('settings.pairing.recoveryDesc')}
              </p>
            </div>
            <Input
              ref={fileInput}
              type="file"
              className="hidden"
              aria-label={t('settings.pairing.recoveryFileAria')}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (!file) return
                setError('')
                void file
                  .text()
                  .then((text) => {
                    setPackageText(text)
                    setFilename(file.name)
                  })
                  .catch((cause) => setError(String(cause)))
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={!!busy} onClick={() => fileInput.current?.click()}>
                {t('settings.pairing.chooseLocalFile')}
              </Button>
              {filename && <span className="truncate text-xs text-muted-foreground">{filename}</span>}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pairing-recovery-password" className="text-xs">
                {t('settings.pairing.recoveryPasswordLabel')}
              </Label>
              <PasswordInput
                id="pairing-recovery-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="off"
                disabled={!!busy}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={!!busy || !packageText.trim() || password.length < 12}
                onClick={() => requestJoin({ kind: 'import' })}
              >
                {busy === 'import'
                  ? t('settings.pairing.importing')
                  : t('settings.pairing.importConfig')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!!busy || password.length < 12 || !(status?.paired || status?.configured)}
                onClick={() => void exportPackage()}
              >
                {busy === 'export'
                  ? t('settings.pairing.exporting')
                  : t('settings.pairing.exportEncryptedRecovery')}
              </Button>
            </div>

            <Collapsible open={cipherOpen} onOpenChange={setCipherOpen}>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="xs" className="px-1 text-muted-foreground">
                  <ChevronDown className={cn('size-3.5 transition-transform', cipherOpen && 'rotate-180')} />
                  {t('settings.pairing.recoveryCiphertext')}
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 space-y-2">
                <Textarea
                  className="font-mono text-xs"
                  aria-label={t('settings.pairing.recoveryCiphertext')}
                  value={packageText}
                  onChange={(event) => {
                    setPackageText(event.target.value)
                    setFilename('')
                  }}
                  disabled={!!busy}
                />
                <Button
                  variant="outline"
                  size="xs"
                  disabled={!packageText.trim()}
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(packageText)
                      .then(() => toast.success(t('settings.pairing.recoveryCopiedToast')))
                      .catch((cause) => setError(String(cause)))
                  }
                >
                  <Copy className="size-3" />
                  {t('settings.pairing.copyRecoveryPackage')}
                </Button>
              </CollapsibleContent>
            </Collapsible>
          </section>
        )}

        {!offer && (
          <Collapsible open={codeOpen} onOpenChange={setCodeOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="xs" className="px-1 text-muted-foreground">
                <KeyRound className="size-3.5" />
                {t('settings.pairing.enter12DigitToggle')}
                <ChevronDown className={cn('size-3.5 transition-transform', codeOpen && 'rotate-180')} />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 flex gap-2">
              <Input
                aria-label={t('settings.pairing.code12Aria')}
                placeholder={t('settings.pairing.code12Placeholder')}
                value={code}
                maxLength={12}
                disabled={!!busy}
                className="font-mono uppercase tracking-wider"
                onChange={(event) => {
                  setCode(event.target.value.toUpperCase())
                  setError('')
                }}
              />
              <Button disabled={!!busy || code.trim().length !== 12} onClick={() => requestJoin({ kind: 'code' })}>
                {t('settings.pairing.joinButton')}
              </Button>
            </CollapsibleContent>
          </Collapsible>
        )}

        {mobile && !offer && (
          <Button
            variant="ghost"
            size="sm"
            className="justify-self-start text-muted-foreground"
            disabled={!!busy}
            onClick={() => void beginHosting()}
          >
            {busy === 'host'
              ? t('settings.pairing.startingPairing')
              : t('settings.pairing.hostFromThisDevice')}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}
