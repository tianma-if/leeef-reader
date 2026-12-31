import { describe, expect, it, vi } from 'vitest'
import { RADIX_DISMISSABLE_LAYER_UPDATE } from '../lib/androidBack'
import {
  createVolumeKeyPagingController,
  resolveVolumeKeyTurnForward,
  shouldActivateVolumeKeyPaging,
  type VolumeKeyControllerDocument,
  type VolumeKeyDirection,
} from './volumeKeyPaging'

function createFakeDocument() {
  let overlayOpen = false
  let activeElement: unknown = null
  const listeners = new Map<string, Set<() => void>>()

  const doc: VolumeKeyControllerDocument = {
    querySelector: (selector: string) => {
      if (!overlayOpen || !selector) return null
      return { selector }
    },
    addEventListener: (type: string, listener: () => void) => {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener: (type: string, listener: () => void) => {
      listeners.get(type)?.delete(listener)
    },
    get activeElement() {
      return activeElement
    },
  }

  return {
    doc,
    setOverlayOpen(next: boolean) {
      overlayOpen = next
      for (const listener of listeners.get(RADIX_DISMISSABLE_LAYER_UPDATE) ?? []) {
        listener()
      }
    },
    setActiveElement(el: unknown) {
      activeElement = el
    },
  }
}

describe('resolveVolumeKeyTurnForward', () => {
  it('maps Volume Down to next and Volume Up to previous by default', () => {
    expect(resolveVolumeKeyTurnForward('down', false)).toBe(true)
    expect(resolveVolumeKeyTurnForward('up', false)).toBe(false)
  })

  it('swaps direction when reversed is enabled', () => {
    expect(resolveVolumeKeyTurnForward('down', true)).toBe(false)
    expect(resolveVolumeKeyTurnForward('up', true)).toBe(true)
  })
})

describe('shouldActivateVolumeKeyPaging', () => {
  it('requires supported Android platform, enabled setting, and no overlays or active TTS', () => {
    const base = {
      isSupported: true,
      settingEnabled: true,
      sidebarOpen: false,
      hasFooterPanel: false,
      hasModalOverlay: false,
      hasDomOverlay: false,
      ttsActive: false,
    }
    expect(shouldActivateVolumeKeyPaging(base)).toBe(true)
    expect(shouldActivateVolumeKeyPaging({ ...base, isSupported: false })).toBe(false)
    expect(shouldActivateVolumeKeyPaging({ ...base, settingEnabled: false })).toBe(false)
    expect(shouldActivateVolumeKeyPaging({ ...base, sidebarOpen: true })).toBe(false)
    expect(shouldActivateVolumeKeyPaging({ ...base, hasFooterPanel: true })).toBe(false)
    expect(shouldActivateVolumeKeyPaging({ ...base, hasModalOverlay: true })).toBe(false)
    expect(shouldActivateVolumeKeyPaging({ ...base, hasDomOverlay: true })).toBe(false)
    expect(shouldActivateVolumeKeyPaging({ ...base, ttsActive: true })).toBe(false)
  })
})

describe('createVolumeKeyPagingController', () => {
  it('subscribes and enables native interception only while unblocked, and pauses on overlays or TTS', async () => {
    const fakeDoc = createFakeDocument()
    const nativeCalls: boolean[] = []
    let nativeHandler = null as ((key: VolumeKeyDirection) => void) | null
    let subscribeCount = 0
    let unregisterCount = 0
    const turned: VolumeKeyDirection[] = []

    const controller = createVolumeKeyPagingController({
      isSupported: () => true,
      getDocument: () => fakeDoc.doc,
      schedulePostCheck: (cb) => cb(),
      setNativeEnabled: async (enabled) => {
        nativeCalls.push(enabled)
      },
      subscribeNative: async (handler) => {
        subscribeCount += 1
        nativeHandler = handler
        return {
          unregister: async () => {
            unregisterCount += 1
            if (nativeHandler === handler) nativeHandler = null
          },
        }
      },
      onTurn: (key) => {
        turned.push(key)
      },
    })

    controller.update({
      settingEnabled: true,
      sidebarOpen: false,
      hasFooterPanel: false,
      hasModalOverlay: false,
      ttsActive: false,
    })
    await controller.flush()

    expect(subscribeCount).toBe(1)
    expect(nativeCalls).toEqual([true])

    nativeHandler?.('down')
    nativeHandler?.('up')
    expect(turned).toEqual(['down', 'up'])

    // Editable focus drops stray event even before state sync.
    fakeDoc.setActiveElement({ tagName: 'TEXTAREA', closest: () => ({}) })
    nativeHandler?.('down')
    expect(turned).toEqual(['down', 'up'])
    fakeDoc.setActiveElement(null)

    // Opening a Radix popover/dialog disables native interception.
    fakeDoc.setOverlayOpen(true)
    await controller.flush()
    expect(nativeCalls).toEqual([true, false])
    expect(unregisterCount).toBe(1)

    // Closing the overlay restores interception.
    fakeDoc.setOverlayOpen(false)
    await controller.flush()
    expect(subscribeCount).toBe(2)
    expect(nativeCalls).toEqual([true, false, true])

    // Starting TTS disables native interception so volume keys adjust TTS volume.
    controller.update({
      settingEnabled: true,
      sidebarOpen: false,
      hasFooterPanel: false,
      hasModalOverlay: false,
      ttsActive: true,
    })
    await controller.flush()
    expect(nativeCalls).toEqual([true, false, true, false])
    expect(unregisterCount).toBe(2)

    // Re-enabling after TTS stops and disposing cleans up cleanly.
    controller.update({
      settingEnabled: true,
      sidebarOpen: false,
      hasFooterPanel: false,
      hasModalOverlay: false,
      ttsActive: false,
    })
    await controller.flush()
    expect(nativeCalls).toEqual([true, false, true, false, true])

    controller.dispose()
    await controller.flush()
    expect(nativeCalls).toEqual([true, false, true, false, true, false])
    expect(unregisterCount).toBe(3)
  })

  it('skips native IPC when disposed before sync runs', async () => {
    const setNativeEnabled = vi.fn(async () => {})
    const subscribeNative = vi.fn(async () => ({ unregister: async () => {} }))

    const controller = createVolumeKeyPagingController({
      isSupported: () => true,
      getDocument: () => null,
      setNativeEnabled,
      subscribeNative,
    })

    controller.update({
      settingEnabled: true,
      sidebarOpen: false,
      hasFooterPanel: false,
      hasModalOverlay: false,
      ttsActive: false,
    })
    controller.dispose()
    await controller.flush()

    expect(subscribeNative).not.toHaveBeenCalled()
    expect(setNativeEnabled).not.toHaveBeenCalled()
  })
})
