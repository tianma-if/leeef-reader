import { t } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

export type UpdatePlatform = 'desktop' | 'android' | 'ios'

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'current'
  | 'available'
  | 'waiting'
  | 'downloading'
  | 'ready'
  | 'store'
  | 'installing'
  | 'failed'
  | 'unsupported'

export type UpdateProgress = {
  transferred: number
  total: number | null
  percent: number | null
  bytesPerSecond: number | null
}

export type UpdateSnapshot = {
  phase: UpdatePhase
  platform: UpdatePlatform
  version?: string
  progress?: UpdateProgress
  error?: string
  checkedAt?: number
}

export type DownloadProgressEvent =
  | { event: 'Started'; contentLength?: number }
  | { event: 'Progress'; chunkLength: number }
  | { event: 'Finished' }

export type DesktopUpdate = {
  version: string
  download: (onEvent: (event: DownloadProgressEvent) => void) => Promise<void>
  install: () => Promise<void>
  close: () => Promise<void>
}

type HeldUpdate = DesktopUpdate & {
  installed: boolean
  closed: boolean
}

export type MobileUpdateState =
  | 'available'
  | 'awaitingConsent'
  | 'pending'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'failed'
  | 'canceled'
  | 'idle'
  | 'unavailable'

export type MobileUpdateStatus = {
  platform?: string
  state: MobileUpdateState | string
  currentVersion?: string
  availableVersion?: string
  bytesDownloaded?: number
  totalBytes?: number
}

export type UpdatePorts = {
  platform: () => UpdatePlatform
  sleep: (ms: number) => Promise<void>
  now: () => number
  checkDesktop: () => Promise<DesktopUpdate | null>
  relaunch: () => Promise<void>
  checkMobile: () => Promise<MobileUpdateStatus>
  startMobile: () => Promise<MobileUpdateStatus>
  completeMobile: () => Promise<void>
  openStore: () => Promise<void>
}

export type UpdateStatusView = {
  detail: string
  actionLabel: string
  actionKind: 'check' | 'restart' | 'store'
  actionDisabled: boolean
  spinning: boolean
  percent: number | null
  percentLabel: string | null
  showProgress: boolean
  indeterminate: boolean
  bytes: string | null
  error: string | null
  showManualDownload: boolean
  showReleaseNotes: boolean
}

const ANDROID_POLL_MS = 2_000
const ANDROID_CONSENT_POLLS = 60

let ports: UpdatePorts | null = null
let runId = 0
let inflight: Promise<void> | null = null
let held: HeldUpdate | undefined
let speedOrigin: { at: number; bytes: number } | undefined
let snapshot: UpdateSnapshot = { phase: 'idle', platform: 'desktop' }
const listeners = new Set<(snapshot: UpdateSnapshot) => void>()

export function configureUpdatePorts(next: UpdatePorts) {
  ports = next
}

export function resetUpdateSession() {
  runId += 1
  inflight = null
  held = undefined
  speedOrigin = undefined
  snapshot = { phase: 'idle', platform: 'desktop' }
}

export function updateSnapshot() {
  return snapshot
}

export function subscribeUpdate(listener: (snapshot: UpdateSnapshot) => void) {
  listeners.add(listener)
  listener(snapshot)
  return () => { listeners.delete(listener) }
}

export function detectUpdatePlatform(): UpdatePlatform {
  const nav = globalThis.navigator
  const agent = nav?.userAgent ?? ''
  if (/Android/i.test(agent)) return 'android'
  if (
    /iPhone|iPad|iPod/i.test(agent) ||
    (nav?.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1)
  ) {
    return 'ios'
  }
  return 'desktop'
}

export function backgroundCheckIntervalMs(platform = detectUpdatePlatform()) {
  return platform === 'desktop' ? 5 * 60 * 1000 : 6 * 60 * 60 * 1000
}

export function shouldRecheckUpdateOnResume(
  current: UpdateSnapshot = snapshot,
  nowMs = Date.now(),
): boolean {
  if (current.phase === 'checking' || current.phase === 'installing') return false
  if (
    current.phase === 'idle' ||
    current.phase === 'available' ||
    current.phase === 'waiting' ||
    current.phase === 'downloading'
  ) {
    return true
  }
  if (!current.checkedAt) return true
  return nowMs - current.checkedAt >= backgroundCheckIntervalMs(current.platform)
}

export function updateErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) return translateBackendMessage(error.message)
  if (typeof error === 'string' && error) return translateBackendMessage(error)
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return translateBackendMessage(error.message)
  }
  return t('update.error.tryLater')
}

export function formatByteSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** index
  const text = value.toFixed(index === 0 ? 0 : 1).replace(/\.0$/, '')
  return `${text} ${units[index]}`
}

export function formatPercent(value: number) {
  const rounded = Math.round(value * 10) / 10
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`
}

export function updateStatusView(current: UpdateSnapshot): UpdateStatusView {
  const versionName = current.version
    ? `Leeef Reader ${current.version}`
    : t('update.newVersionFallback')
  const verifying = current.phase === 'downloading' && current.progress?.percent === 100
  const spinning = current.phase === 'checking'
    || current.phase === 'downloading'
    || current.phase === 'waiting'
    || current.phase === 'installing'
  const percent = current.progress?.percent
  let detail = t('update.status.idleDetail')
  let actionLabel = t('update.status.checkAction')
  let actionKind: UpdateStatusView['actionKind'] = 'check'
  if (current.phase === 'checking') {
    detail = t('update.status.checkingDetail')
    actionLabel = t('update.status.checkingAction')
  } else if (current.phase === 'current') {
    detail = t('update.status.currentDetail')
  } else if (verifying) {
    detail = t('update.status.verifyingDetail')
    actionLabel = t('update.status.verifyingAction')
  } else if (current.phase === 'downloading') {
    detail = current.version
      ? t('update.status.downloadingVersionDetail', { version: current.version })
      : t('update.status.downloadingDetail')
    actionLabel = t('update.status.downloadingAction')
  } else if (current.phase === 'waiting') {
    detail = t('update.status.waitingPlayDetail')
    actionLabel = t('update.status.waitingAction')
  } else if (current.phase === 'available') {
    detail = t('update.status.availableDetail', { versionName })
    actionLabel = t('update.status.continueAction')
  } else if (current.phase === 'ready') {
    detail = t('update.status.readyDetail', { versionName })
    actionLabel = t('update.status.restartNowAction')
    actionKind = 'restart'
  } else if (current.phase === 'store') {
    detail = current.platform === 'ios'
      ? t('update.status.storeIosDetail', { versionName })
      : t('update.status.storeOtherDetail', { versionName })
    actionLabel = current.platform === 'ios'
      ? t('update.status.openAppStore')
      : t('update.status.openGooglePlay')
    actionKind = 'store'
  } else if (current.phase === 'installing') {
    detail = t('update.status.installingDetail')
    actionLabel = t('update.status.installingAction')
    actionKind = 'restart'
  } else if (current.phase === 'failed') {
    detail = t('update.status.failedDetail')
    actionLabel = t('update.status.recheckAction')
  } else if (current.phase === 'unsupported') {
    detail = current.platform === 'android'
      ? t('update.status.unsupportedAndroidDetail')
      : current.platform === 'ios'
        ? t('update.status.unsupportedIosDetail')
        : t('update.status.unsupportedOtherDetail')
    if (current.platform === 'android') {
      actionLabel = t('update.status.openGooglePlay')
      actionKind = 'store'
    } else {
      actionLabel = t('update.status.recheckAction')
    }
  }
  return {
    detail,
    actionLabel,
    actionKind,
    actionDisabled: spinning,
    spinning,
    percent: current.phase === 'downloading' && percent != null ? percent : null,
    percentLabel: current.phase === 'downloading' && percent != null ? formatPercent(percent) : null,
    showProgress: current.phase === 'downloading',
    indeterminate: current.phase === 'downloading' && percent == null,
    bytes: formatTransfer(current.phase === 'downloading' ? current.progress : undefined),
    error: current.error ? translateBackendMessage(current.error) : null,
    showManualDownload: (current.platform === 'desktop' || current.platform === 'android')
      && (current.phase === 'failed' || current.phase === 'unsupported'),
    showReleaseNotes: Boolean(current.version) && (
      current.phase === 'ready' || current.phase === 'store' || current.phase === 'available'
    ),
  }
}

export function checkForUpdate(options?: { interactive?: boolean }) {
  if (snapshot.phase === 'installing') return Promise.resolve()
  const interactive = options?.interactive ?? false
  if (inflight) {
    if (interactive && snapshot.phase !== 'downloading' && snapshot.phase !== 'waiting') {
      publish({ ...snapshot, phase: 'checking', error: undefined, progress: undefined })
    }
    return inflight
  }
  const gen = runId
  const previous = snapshot
  const task = runCheck(gen, previous, interactive).finally(() => {
    if (inflight === task) inflight = null
  })
  inflight = task
  return task
}

export async function applyUpdate() {
  const current = snapshot
  if (current.phase === 'store' || (current.phase === 'unsupported' && current.platform === 'android')) {
    await requirePorts().openStore()
    return
  }
  if (current.phase !== 'ready') return
  publish({ ...current, phase: 'installing', error: undefined })
  try {
    if (current.platform === 'android') {
      await requirePorts().completeMobile()
    } else {
      if (!held || held.closed) throw new Error(t('update.error.notReady'))
      if (!held.installed) {
        await held.install()
        held.installed = true
      }
      await requirePorts().relaunch()
    }
    // Play and the desktop relauncher usually kill the process. If this line still runs,
    // the install did not take over, so leave the restart action available.
    publish({ ...current, phase: 'ready' })
  } catch (error) {
    publish({ ...current, phase: 'ready', error: updateErrorMessage(error) })
    throw error
  }
}

export function stopUpdateSession() {
  runId += 1
  inflight = null
  speedOrigin = undefined
  const pending = held
  held = undefined
  if (!pending) return
  void pending.close().catch(() => undefined)
}

function requirePorts() {
  if (!ports) throw new Error(t('update.error.notInitialized'))
  return ports
}

function publish(next: UpdateSnapshot) {
  snapshot = next
  for (const listener of listeners) listener(snapshot)
}

async function runCheck(gen: number, previous: UpdateSnapshot, interactive: boolean) {
  const active = requirePorts()
  const platform = active.platform()
  // A quiet recheck keeps the current/ready/store state on screen instead of flashing checking.
  const quiet = !interactive && (
    previous.phase === 'current' || previous.phase === 'ready' || previous.phase === 'store'
  )
  if (!quiet) {
    publish({
      phase: 'checking',
      platform,
      version: previous.version,
      checkedAt: previous.checkedAt,
    })
  }
  try {
    if (platform === 'android') await followAndroid(gen)
    else if (platform === 'ios') await followIos(gen)
    else await followDesktop(gen)
  } catch (error) {
    if (gen !== runId) return
    const message = updateErrorMessage(error)
    if (previous.phase === 'ready' || previous.phase === 'store') {
      publish({ ...previous, error: message })
      return
    }
    publish({
      phase: 'failed',
      platform,
      version: previous.version,
      error: message,
      checkedAt: active.now(),
    })
  }
}

async function followDesktop(gen: number) {
  const active = requirePorts()
  const found = await active.checkDesktop()
  if (gen !== runId) {
    await found?.close().catch(() => undefined)
    return
  }
  if (!found) {
    await discardHeld()
    publish({ phase: 'current', platform: 'desktop', checkedAt: active.now() })
    return
  }
  if (held && !held.closed && held.version === found.version && snapshot.phase === 'ready') {
    await found.close().catch(() => undefined)
    publish({ ...snapshot, platform: 'desktop', version: found.version, checkedAt: active.now(), error: undefined })
    return
  }
  await discardHeld()
  const update = hold(found)
  held = update
  speedOrigin = undefined
  let progress: UpdateProgress = { transferred: 0, total: null, percent: 0, bytesPerSecond: null }
  publish({
    phase: 'downloading',
    platform: 'desktop',
    version: update.version,
    progress,
    checkedAt: active.now(),
  })
  try {
    await update.download((event) => {
      if (gen !== runId) return
      if (event.event === 'Started') speedOrigin = undefined
      progress = withSpeed(applyDownloadEvent(progress, event), active.now())
      publish({
        phase: 'downloading',
        platform: 'desktop',
        version: update.version,
        progress,
        checkedAt: snapshot.checkedAt,
      })
    })
  } catch (error) {
    await discard(update)
    if (gen !== runId) return
    publish({
      phase: 'failed',
      platform: 'desktop',
      version: update.version,
      error: updateErrorMessage(error),
      checkedAt: active.now(),
    })
    return
  }
  if (gen !== runId) {
    await discard(update)
    return
  }
  publish({
    phase: 'ready',
    platform: 'desktop',
    version: update.version,
    checkedAt: active.now(),
  })
}

async function followAndroid(gen: number) {
  speedOrigin = undefined
  let started = false
  let consentPolls = 0
  for (;;) {
    if (gen !== runId) return
    const status = await requirePorts().checkMobile()
    if (gen !== runId) return
    if (status.state === 'available' && !started) {
      started = true
      consentPolls = 0
      const startedStatus = await requirePorts().startMobile()
      if (gen !== runId) return
      if (publishMobile(startedStatus) === 'done') return
      await requirePorts().sleep(ANDROID_POLL_MS)
      continue
    }
    if (status.state === 'available' && started) {
      consentPolls += 1
      publish({
        phase: 'waiting',
        platform: 'android',
        version: status.availableVersion,
        checkedAt: requirePorts().now(),
      })
      if (consentPolls >= ANDROID_CONSENT_POLLS) {
        publish({
          phase: 'available',
          platform: 'android',
          version: status.availableVersion,
          checkedAt: requirePorts().now(),
        })
        return
      }
      await requirePorts().sleep(ANDROID_POLL_MS)
      continue
    }
    if (publishMobile(status) === 'done') return
    await requirePorts().sleep(ANDROID_POLL_MS)
  }
}

async function followIos(gen: number) {
  const status = await requirePorts().checkMobile()
  if (gen !== runId) return
  const checkedAt = requirePorts().now()
  if (status.state === 'available') {
    publish({ phase: 'store', platform: 'ios', version: status.availableVersion, checkedAt })
    return
  }
  if (status.state === 'idle') {
    publish({ phase: 'current', platform: 'ios', checkedAt })
    return
  }
  publish({ phase: 'unsupported', platform: 'ios', checkedAt })
}

function publishMobile(status: MobileUpdateStatus): 'continue' | 'done' {
  const checkedAt = requirePorts().now()
  const version = status.availableVersion
  const base = { platform: 'android' as const, version, checkedAt }
  switch (status.state) {
    case 'idle':
      publish({ phase: 'current', platform: 'android', checkedAt })
      return 'done'
    case 'unavailable':
      publish({ phase: 'unsupported', platform: 'android', checkedAt })
      return 'done'
    case 'downloaded':
      publish({ ...base, phase: 'ready' })
      return 'done'
    case 'failed':
      publish({ ...base, phase: 'failed', error: t('update.error.downloadFailed') })
      return 'done'
    case 'canceled':
      publish({ ...base, phase: 'failed', error: t('update.error.canceled') })
      return 'done'
    case 'awaitingConsent':
      publish({ ...base, phase: 'waiting' })
      return 'continue'
    case 'pending':
    case 'downloading':
      publish({
        ...base,
        phase: 'downloading',
        progress: withSpeed(progressFrom(status.bytesDownloaded, status.totalBytes), checkedAt),
      })
      return 'continue'
    case 'installing':
      publish({ ...base, phase: 'installing' })
      return 'continue'
    case 'available':
      publish({ ...base, phase: 'available' })
      return 'done'
    default:
      publish({ ...base, phase: 'failed', error: t('update.error.unknownState') })
      return 'done'
  }
}

function progressFrom(transferred?: number, total?: number): UpdateProgress {
  const got = transferred ?? 0
  const knownTotal = total && total > 0 ? total : null
  return {
    transferred: got,
    total: knownTotal,
    percent: knownTotal ? Math.min(100, (got / knownTotal) * 100) : null,
    bytesPerSecond: null,
  }
}

function applyDownloadEvent(progress: UpdateProgress, event: DownloadProgressEvent): UpdateProgress {
  if (event.event === 'Started') {
    const total = event.contentLength && event.contentLength > 0 ? event.contentLength : null
    return { transferred: 0, total, percent: total ? 0 : null, bytesPerSecond: null }
  }
  if (event.event === 'Progress') {
    const transferred = progress.transferred + event.chunkLength
    const percent = progress.total ? Math.min(100, (transferred / progress.total) * 100) : null
    return { ...progress, transferred, percent }
  }
  return { ...progress, percent: 100 }
}

function withSpeed(progress: UpdateProgress, now: number): UpdateProgress {
  if (!speedOrigin) speedOrigin = { at: now, bytes: progress.transferred }
  const elapsed = (now - speedOrigin.at) / 1000
  const bytesPerSecond = elapsed >= 0.5 ? (progress.transferred - speedOrigin.bytes) / elapsed : null
  return { ...progress, bytesPerSecond }
}

function formatTransfer(progress?: UpdateProgress) {
  if (!progress || (progress.transferred <= 0 && !progress.total)) return null
  const amount = progress.total
    ? `${formatByteSize(progress.transferred)} / ${formatByteSize(progress.total)}`
    : formatByteSize(progress.transferred)
  return progress.bytesPerSecond && progress.bytesPerSecond > 0
    ? `${amount} · ${formatByteSize(progress.bytesPerSecond)}/s`
    : amount
}

function hold(update: DesktopUpdate): HeldUpdate {
  const heldUpdate: HeldUpdate = {
    ...update,
    installed: false,
    closed: false,
    close: async () => {
      if (heldUpdate.closed) return
      heldUpdate.closed = true
      await update.close()
    },
  }
  return heldUpdate
}

async function discardHeld() {
  if (!held) return
  const pending = held
  held = undefined
  await discard(pending)
}

async function discard(update: HeldUpdate) {
  if (held === update) held = undefined
  try {
    await update.close()
  } catch {
    // The plugin closes the same handle when a check is cancelled.
  }
}
