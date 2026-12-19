import { describe, expect, it, vi } from 'vitest'
import {
  subscribeExternalFilesOpened,
  supportsExternalFileOpen,
  type ExternalOpenEnvironment,
} from './externalOpen'

function makeEnv(overrides: Partial<ExternalOpenEnvironment> = {}): ExternalOpenEnvironment {
  return {
    isTauriRuntime: () => true,
    isMobile: () => false,
    isAndroid: () => false,
    listenDesktop: vi.fn(async () => vi.fn()),
    listenAndroid: vi.fn(async () => vi.fn()),
    ...overrides,
  }
}

describe('externalOpen', () => {
  it('enables external file open on desktop and Android Tauri runtimes only', () => {
    expect(supportsExternalFileOpen(makeEnv())).toBe(true)
    expect(
      supportsExternalFileOpen(makeEnv({ isMobile: () => true, isAndroid: () => true })),
    ).toBe(true)
    expect(
      supportsExternalFileOpen(makeEnv({ isMobile: () => true, isAndroid: () => false })),
    ).toBe(false)
    expect(supportsExternalFileOpen(makeEnv({ isTauriRuntime: () => false }))).toBe(false)
  })

  it('uses native-bridge plugin listener on Android and triggers initial drain', async () => {
    let emitted: (() => void) | undefined
    const unregister = vi.fn()
    const env = makeEnv({
      isMobile: () => true,
      isAndroid: () => true,
      listenAndroid: vi.fn(async (handler) => {
        emitted = handler
        return unregister
      }),
    })
    const onOpened = vi.fn()
    const stop = subscribeExternalFilesOpened(onOpened, env)

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(env.listenAndroid).toHaveBeenCalledTimes(1)
    expect(env.listenDesktop).not.toHaveBeenCalled()
    expect(onOpened).toHaveBeenCalledTimes(1)

    emitted?.()
    expect(onOpened).toHaveBeenCalledTimes(2)

    stop()
    expect(unregister).toHaveBeenCalledTimes(1)
    emitted?.()
    expect(onOpened).toHaveBeenCalledTimes(2)
  })

  it('still drains cold-start files if listener registration rejects', async () => {
    const env = makeEnv({
      isMobile: () => true,
      isAndroid: () => true,
      listenAndroid: vi.fn(async () => {
        throw new Error('listener unavailable')
      }),
    })
    const onOpened = vi.fn()
    subscribeExternalFilesOpened(onOpened, env)

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onOpened).toHaveBeenCalledTimes(1)
  })
})
