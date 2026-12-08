import { invoke } from '@tauri-apps/api/core'
import {
  configureUpdatePorts,
  detectUpdatePlatform,
  type DesktopUpdate,
  type MobileUpdateStatus,
} from './updateSession'

configureUpdatePorts({
  platform: detectUpdatePlatform,
  sleep: (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms) }),
  now: () => Date.now(),
  checkDesktop: async () => {
    const { check } = await import('@tauri-apps/plugin-updater')
    const update = await check({ timeout: 15_000 })
    if (!update) return null
    const wrapped: DesktopUpdate = {
      version: update.version,
      download: (onEvent) => update.download((event) => {
        if (event.event === 'Started') onEvent({ event: 'Started', contentLength: event.data.contentLength })
        else if (event.event === 'Progress') onEvent({ event: 'Progress', chunkLength: event.data.chunkLength })
        else onEvent({ event: 'Finished' })
      }),
      install: () => update.install(),
      close: () => update.close(),
    }
    return wrapped
  },
  relaunch: async () => {
    const { relaunch } = await import('@tauri-apps/plugin-process')
    await relaunch()
  },
  checkMobile: () => invoke<MobileUpdateStatus>('plugin:native-bridge|check_mobile_update'),
  startMobile: () => invoke<MobileUpdateStatus>('plugin:native-bridge|start_mobile_update'),
  completeMobile: () => invoke('plugin:native-bridge|complete_mobile_update'),
  openStore: () => invoke('plugin:native-bridge|open_mobile_store'),
})

export {
  applyUpdate,
  backgroundCheckIntervalMs,
  checkForUpdate,
  detectUpdatePlatform,
  shouldRecheckUpdateOnResume,
  stopUpdateSession,
  subscribeUpdate,
  updateErrorMessage,
  updateSnapshot,
  updateStatusView,
} from './updateSession'
export type { UpdateSnapshot } from './updateSession'
