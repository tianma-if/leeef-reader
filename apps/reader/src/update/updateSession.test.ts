import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyUpdate,
  backgroundCheckIntervalMs,
  checkForUpdate,
  configureUpdatePorts,
  formatByteSize,
  formatPercent,
  resetUpdateSession,
  shouldRecheckUpdateOnResume,
  stopUpdateSession,
  subscribeUpdate,
  updateSnapshot,
  updateStatusView,
  type DesktopUpdate,
  type UpdatePorts,
  type UpdateSnapshot,
} from './updateSession'

const base = (): UpdateSnapshot => ({ phase: 'idle', platform: 'desktop' })

function ports(overrides: Partial<UpdatePorts> = {}): UpdatePorts {
  return {
    platform: () => 'desktop',
    sleep: async () => {},
    now: () => 1_700_000_000_000,
    checkDesktop: async () => null,
    relaunch: async () => {},
    checkMobile: async () => ({ state: 'idle' }),
    startMobile: async () => ({ state: 'idle' }),
    completeMobile: async () => {},
    openStore: async () => {},
    ...overrides,
  }
}

function usePorts(overrides: Partial<UpdatePorts> = {}) {
  const active = ports(overrides)
  configureUpdatePorts(active)
  return active
}

describe('update status copy', () => {
  it('formats transfer sizes and percents', () => {
    expect(formatByteSize(0)).toBe('0 B')
    expect(formatByteSize(1024)).toBe('1 KB')
    expect(formatByteSize(1536)).toBe('1.5 KB')
    expect(formatByteSize(10 * 1024 * 1024)).toBe('10 MB')
    expect(formatPercent(40)).toBe('40%')
    expect(formatPercent(37.5)).toBe('37.5%')
  })

  it('describes each phase the settings card can show', () => {
    expect(updateStatusView(base()).detail).toBe('应用运行时会自动检查更新。')
    expect(updateStatusView({ phase: 'current', platform: 'desktop' }).detail).toBe('当前已是最新版本。')
    const downloading = updateStatusView({
      phase: 'downloading',
      platform: 'desktop',
      version: '2.14.0',
      progress: { transferred: 1536, total: 4096, percent: 37.5, bytesPerSecond: 1024 },
    })
    expect(downloading.detail).toBe('正在下载 2.14.0…')
    expect(downloading.percentLabel).toBe('37.5%')
    expect(downloading.bytes).toBe('1.5 KB / 4 KB · 1 KB/s')
    expect(downloading.actionDisabled).toBe(true)
    expect(updateStatusView({
      phase: 'downloading',
      platform: 'desktop',
      progress: { transferred: 10, total: 10, percent: 100, bytesPerSecond: null },
    }).detail).toBe('正在校验安装包…')
    const ready = updateStatusView({ phase: 'ready', platform: 'desktop', version: '2.14.0' })
    expect(ready.actionLabel).toBe('立即重启')
    expect(ready.showReleaseNotes).toBe(true)
    expect(updateStatusView({ phase: 'store', platform: 'ios', version: '2.14.0' }).actionLabel).toBe('前往 App Store')
    const failed = updateStatusView({ phase: 'failed', platform: 'desktop', error: '离线' })
    expect(failed.detail).toBe('更新失败，请稍后重试。')
    expect(failed.showManualDownload).toBe(true)
    expect(updateStatusView({ phase: 'unsupported', platform: 'android' }).actionKind).toBe('store')
  })
})

describe('update session', () => {
  beforeEach(() => {
    resetUpdateSession()
  })

  it('keeps a settled desktop check quiet', async () => {
    usePorts()
    const phases: string[] = []
    const stop = subscribeUpdate((snapshot) => phases.push(snapshot.phase))
    await checkForUpdate({ interactive: true })
    expect(updateSnapshot().phase).toBe('current')
    phases.length = 0
    await checkForUpdate({ interactive: false })
    expect(phases).toEqual(['current'])
    phases.length = 0
    await checkForUpdate({ interactive: true })
    expect(phases[0]).toBe('checking')
    stop()
  })

  it('downloads a desktop update and reports progress before it is ready', async () => {
    const percents: Array<number | null | undefined> = []
    usePorts({
      checkDesktop: async () => ({
        version: '2.14.0',
        download: async (onEvent) => {
          onEvent({ event: 'Started', contentLength: 100 })
          onEvent({ event: 'Progress', chunkLength: 40 })
          onEvent({ event: 'Finished' })
        },
        install: async () => {},
        close: async () => {},
      }),
    })
    const stop = subscribeUpdate((snapshot) => {
      if (snapshot.phase === 'downloading') percents.push(snapshot.progress?.percent)
    })
    await checkForUpdate({ interactive: true })
    expect(percents).toEqual([0, 0, 40, 100])
    expect(updateSnapshot()).toMatchObject({ phase: 'ready', version: '2.14.0', platform: 'desktop' })
    stop()
  })

  it('does not download the same prepared update again', async () => {
    const download = vi.fn(async (onEvent: (event: { event: 'Finished' }) => void) => {
      onEvent({ event: 'Finished' })
    })
    const close = vi.fn(async () => {})
    usePorts({
      checkDesktop: async () => ({ version: '2.14.0', download, install: async () => {}, close }),
    })
    await checkForUpdate({ interactive: true })
    await checkForUpdate({ interactive: false })
    expect(download).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
    expect(updateSnapshot().phase).toBe('ready')
  })

  it('keeps a prepared update when a later check cannot reach the server', async () => {
    let fail = false
    usePorts({
      checkDesktop: async () => {
        if (fail) throw new Error('离线')
        return {
          version: '2.14.0',
          download: async (onEvent) => { onEvent({ event: 'Finished' }) },
          install: async () => {},
          close: async () => {},
        }
      },
    })
    await checkForUpdate({ interactive: true })
    fail = true
    await checkForUpdate({ interactive: false })
    expect(updateSnapshot().phase).toBe('ready')
    expect(updateSnapshot().error).toBe('离线')
  })

  it('reports a failed download and closes that package', async () => {
    const close = vi.fn(async () => {})
    usePorts({
      checkDesktop: async () => ({
        version: '2.14.0',
        download: async () => { throw new Error('网络中断') },
        install: async () => {},
        close,
      }),
    })
    await checkForUpdate({ interactive: true })
    expect(updateSnapshot()).toMatchObject({ phase: 'failed', error: '网络中断' })
    expect(close).toHaveBeenCalledOnce()
  })

  it('retries relaunch without installing the package twice', async () => {
    const install = vi.fn(async () => {})
    const relaunch = vi.fn(async () => { throw new Error('仍在运行') })
    usePorts({
      relaunch,
      checkDesktop: async () => ({
        version: '2.14.0',
        download: async (onEvent) => { onEvent({ event: 'Finished' }) },
        install,
        close: async () => {},
      }),
    })
    await checkForUpdate({ interactive: true })
    await expect(applyUpdate()).rejects.toThrow('仍在运行')
    await expect(applyUpdate()).rejects.toThrow('仍在运行')
    expect(install).toHaveBeenCalledOnce()
    expect(relaunch).toHaveBeenCalledTimes(2)
    expect(updateSnapshot().phase).toBe('ready')
  })

  it('closes an in-flight desktop package when the session stops', async () => {
    let finish = () => {}
    const close = vi.fn(async () => {})
    const download = vi.fn((_onEvent: Parameters<DesktopUpdate['download']>[0]) => new Promise<void>((resolve) => {
      finish = resolve
    }))
    usePorts({
      checkDesktop: async () => ({ version: '2.14.0', download, install: async () => {}, close }),
    })
    const pending = checkForUpdate({ interactive: true })
    await vi.waitFor(() => expect(updateSnapshot().phase).toBe('downloading'))
    stopUpdateSession()
    finish()
    await pending
    expect(close).toHaveBeenCalledOnce()
    expect(updateSnapshot().phase).not.toBe('ready')
  })

  it('follows an Android update until Play has the package', async () => {
    const startMobile = vi.fn(async () => ({ state: 'awaitingConsent', availableVersion: '2.14.0' }))
    const completeMobile = vi.fn(async () => {})
    let calls = 0
    usePorts({
      platform: () => 'android',
      startMobile,
      completeMobile,
      checkMobile: async () => {
        calls += 1
        if (calls === 1) return { state: 'available', availableVersion: '2.14.0' }
        if (calls === 2) {
          return { state: 'downloading', availableVersion: '2.14.0', bytesDownloaded: 50, totalBytes: 100 }
        }
        return { state: 'downloaded', availableVersion: '2.14.0' }
      },
    })
    const phases: string[] = []
    const stop = subscribeUpdate((snapshot) => phases.push(snapshot.phase))
    await checkForUpdate({ interactive: true })
    expect(startMobile).toHaveBeenCalledOnce()
    expect(updateSnapshot()).toMatchObject({ phase: 'ready', platform: 'android', version: '2.14.0' })
    await applyUpdate()
    expect(completeMobile).toHaveBeenCalledOnce()
    expect(phases).toContain('installing')
    expect(updateSnapshot().phase).toBe('ready')
    stop()
  })

  it('stops asking Play to start when the update flow does not begin', async () => {
    const startMobile = vi.fn(async () => ({ state: 'available', availableVersion: '2.14.0' }))
    usePorts({
      platform: () => 'android',
      startMobile,
      checkMobile: async () => ({ state: 'available', availableVersion: '2.14.0' }),
    })
    await checkForUpdate({ interactive: true })
    expect(startMobile).toHaveBeenCalledOnce()
    expect(updateStatusView(updateSnapshot()).actionLabel).toBe('继续更新')
  })

  it('sends iOS to the App Store and explains a missing Play update', async () => {
    const openStore = vi.fn(async () => {})
    usePorts({
      platform: () => 'ios',
      openStore,
      checkMobile: async () => ({ state: 'available', availableVersion: '2.14.0' }),
    })
    await checkForUpdate({ interactive: true })
    expect(updateSnapshot()).toMatchObject({ phase: 'store', platform: 'ios', version: '2.14.0' })
    await applyUpdate()
    expect(openStore).toHaveBeenCalledOnce()

    resetUpdateSession()
    usePorts({
      platform: () => 'android',
      checkMobile: async () => ({ state: 'unavailable' }),
    })
    await checkForUpdate({ interactive: true })
    expect(updateSnapshot().phase).toBe('unsupported')
    expect(updateStatusView(updateSnapshot()).detail).toContain('Google Play')
  })

  it('throttles resume update checks within the platform interval unless an update is active', () => {
    const checkedAt = 1_700_000_000_000
    const androidInterval = backgroundCheckIntervalMs('android')

    expect(
      shouldRecheckUpdateOnResume(
        { phase: 'current', platform: 'android', checkedAt },
        checkedAt + 60_000,
      ),
    ).toBe(false)
    expect(
      shouldRecheckUpdateOnResume(
        { phase: 'unsupported', platform: 'android', checkedAt },
        checkedAt + androidInterval - 1,
      ),
    ).toBe(false)
    expect(
      shouldRecheckUpdateOnResume(
        { phase: 'current', platform: 'android', checkedAt },
        checkedAt + androidInterval,
      ),
    ).toBe(true)
    expect(
      shouldRecheckUpdateOnResume(
        { phase: 'available', platform: 'android', checkedAt },
        checkedAt + 5_000,
      ),
    ).toBe(true)
    expect(
      shouldRecheckUpdateOnResume(
        { phase: 'downloading', platform: 'android', checkedAt },
        checkedAt + 5_000,
      ),
    ).toBe(true)
    expect(
      shouldRecheckUpdateOnResume(
        { phase: 'checking', platform: 'android', checkedAt },
        checkedAt + androidInterval * 2,
      ),
    ).toBe(false)
  })
})
