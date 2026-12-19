import { addPluginListener } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { isAndroid, isMobile, isTauriRuntime } from '../api'

export type ExternalOpenEnvironment = {
  isTauriRuntime: () => boolean
  isMobile: () => boolean
  isAndroid: () => boolean
  listenDesktop: (handler: () => void) => Promise<() => void>
  listenAndroid: (handler: () => void) => Promise<() => Promise<void> | void>
}

const defaultEnv: ExternalOpenEnvironment = {
  isTauriRuntime,
  isMobile,
  isAndroid,
  listenDesktop: (handler) => listen('external-files-opened', handler),
  listenAndroid: async (handler) => {
    const listener = await addPluginListener('native-bridge', 'externalFilesOpened', handler)
    return () => listener.unregister()
  },
}

export function supportsExternalFileOpen(
  env: Pick<ExternalOpenEnvironment, 'isTauriRuntime' | 'isMobile' | 'isAndroid'> = defaultEnv,
): boolean {
  if (!env.isTauriRuntime()) return false
  return !env.isMobile() || env.isAndroid()
}

export function subscribeExternalFilesOpened(
  onOpened: () => void,
  env: ExternalOpenEnvironment = defaultEnv,
): () => void {
  if (!supportsExternalFileOpen(env)) return () => undefined

  let disposed = false
  let cleanup: (() => Promise<void> | void) | undefined

  const trigger = () => {
    if (!disposed) onOpened()
  }

  const subscribe = env.isAndroid() ? env.listenAndroid : env.listenDesktop
  void subscribe(trigger)
    .then((unlisten) => {
      if (disposed) {
        void Promise.resolve(unlisten()).catch(() => undefined)
      } else {
        cleanup = unlisten
      }
    })
    .catch(() => undefined)
    .finally(() => {
      trigger()
    })

  return () => {
    disposed = true
    if (cleanup) {
      const stop = cleanup
      cleanup = undefined
      void Promise.resolve(stop()).catch(() => undefined)
    }
  }
}
