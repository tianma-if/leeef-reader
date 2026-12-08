import { describe, expect, it, vi } from 'vitest'
import {
  createAndroidBackController,
  RADIX_DISMISSABLE_LAYER_UPDATE,
  type EscapeEventLike,
  type OverlayDocumentLike,
} from './androidBack'

function createFakeOverlayDocument() {
  let overlayOpen = false
  let consumeEscape = true
  const listeners = new Map<string, Set<() => void>>()
  let escapeDispatches = 0

  const doc: OverlayDocumentLike = {
    querySelector: (selector: string) => {
      if (!overlayOpen || !selector) return null
      return { selector }
    },
    dispatchEvent: (event: EscapeEventLike) => {
      escapeDispatches += 1
      if (overlayOpen && consumeEscape) {
        ;(event as { defaultPrevented: boolean }).defaultPrevented = true
        overlayOpen = false
      }
      return !event.defaultPrevented
    },
    addEventListener: (type: string, listener: () => void) => {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener: (type: string, listener: () => void) => {
      listeners.get(type)?.delete(listener)
    },
  }

  return {
    doc,
    get escapeDispatches() {
      return escapeDispatches
    },
    get isOverlayOpen() {
      return overlayOpen
    },
    setOverlayOpen(next: boolean, shouldConsumeEscape = true) {
      overlayOpen = next
      consumeEscape = shouldConsumeEscape
      for (const listener of listeners.get(RADIX_DISMISSABLE_LAYER_UPDATE) ?? []) {
        listener()
      }
    },
  }
}

describe('androidBack controller', () => {
  it('subscribes only while non-root handlers exist and unsubscribes at root', async () => {
    const nativeRef: { handler: (() => void) | null } = { handler: null }
    let subscribeCount = 0
    let unregisterCount = 0

    const controller = createAndroidBackController({
      isSupported: () => true,
      getDocument: () => null,
      schedulePostDismissCheck: (cb) => cb(),
      subscribe: async (handler) => {
        subscribeCount += 1
        nativeRef.handler = handler
        return {
          unregister: async () => {
            unregisterCount += 1
            if (nativeRef.handler === handler) nativeRef.handler = null
          },
        }
      },
    })

    const visited: string[] = []
    let activeShelf: string | null = 'mystery'
    let stopLibrary = controller.registerHandler(() => {
      if (activeShelf === 'mystery') {
        visited.push('mystery->genre')
        activeShelf = 'genre'
      } else if (activeShelf === 'genre') {
        visited.push('genre->root')
        activeShelf = null
        stopLibrary()
      }
    })

    await controller.flush()
    expect(subscribeCount).toBe(1)
    expect(unregisterCount).toBe(0)

    nativeRef.handler?.()
    await controller.flush()
    expect(visited).toEqual(['mystery->genre'])
    expect(activeShelf).toBe('genre')
    // Still inside level-1 folder: keeps the same single subscription alive.
    expect(subscribeCount).toBe(1)
    expect(unregisterCount).toBe(0)

    nativeRef.handler?.()
    await controller.flush()
    expect(visited).toEqual(['mystery->genre', 'genre->root'])
    expect(activeShelf).toBeNull()
    // Reached root: unregisters native listener so Android system back can exit app.
    expect(unregisterCount).toBe(1)
    expect(nativeRef.handler).toBeNull()
  })

  it('dispatches only the topmost LIFO handler without duplicating native listeners', async () => {
    const nativeRef: { handler: (() => void) | null } = { handler: null }
    let subscribeCount = 0
    let unregisterCount = 0

    const controller = createAndroidBackController({
      isSupported: () => true,
      getDocument: () => null,
      schedulePostDismissCheck: (cb) => cb(),
      subscribe: async (handler) => {
        subscribeCount += 1
        nativeRef.handler = handler
        return {
          unregister: async () => {
            unregisterCount += 1
          },
        }
      },
    })

    const order: string[] = []
    const stopLibrary = controller.registerHandler(() => order.push('library-folder-up'))
    let stopAiSheet = () => {}
    stopAiSheet = controller.registerHandler(() => {
      order.push('close-ai-sheet')
      stopAiSheet()
    })

    await controller.flush()
    expect(subscribeCount).toBe(1)

    // 1st back closes AI sheet only; library folder handler must not run.
    nativeRef.handler?.()
    await controller.flush()
    expect(order).toEqual(['close-ai-sheet'])
    expect(subscribeCount).toBe(1)
    expect(unregisterCount).toBe(0)

    // 2nd back steps library folder up.
    nativeRef.handler?.()
    expect(order).toEqual(['close-ai-sheet', 'library-folder-up'])

    stopLibrary()
    await controller.flush()
    expect(unregisterCount).toBe(1)
  })

  it('dismisses open Radix overlays via Escape before invoking screen back handlers or exiting at root', async () => {
    const nativeRef: { handler: (() => void) | null } = { handler: null }
    let subscribeCount = 0
    let unregisterCount = 0
    const fakeDoc = createFakeOverlayDocument()

    const controller = createAndroidBackController({
      isSupported: () => true,
      getDocument: () => fakeDoc.doc,
      createEscapeEvent: () => ({ defaultPrevented: false }),
      schedulePostDismissCheck: (cb) => cb(),
      subscribe: async (handler) => {
        subscribeCount += 1
        nativeRef.handler = handler
        return {
          unregister: async () => {
            unregisterCount += 1
            nativeRef.handler = null
          },
        }
      },
    })

    const stopWatch = controller.watchOverlays()
    await controller.flush()
    // At root with no open overlay: no native listener registered.
    expect(subscribeCount).toBe(0)

    // Open a dialog/menu at root: dismissableLayer.update triggers native listener registration.
    fakeDoc.setOverlayOpen(true)
    await controller.flush()
    expect(subscribeCount).toBe(1)
    expect(unregisterCount).toBe(0)

    // Pressing back closes the overlay via Escape and immediately releases the native listener.
    nativeRef.handler?.()
    await controller.flush()
    expect(fakeDoc.escapeDispatches).toBe(1)
    expect(fakeDoc.isOverlayOpen).toBe(false)
    expect(unregisterCount).toBe(1)

    // Now enter a subfolder AND open a dialog: back must close dialog without popping subfolder.
    const onFolderBack = vi.fn()
    const stopFolder = controller.registerHandler(onFolderBack)
    fakeDoc.setOverlayOpen(true)
    await controller.flush()

    nativeRef.handler?.()
    await controller.flush()
    expect(fakeDoc.isOverlayOpen).toBe(false)
    expect(onFolderBack).not.toHaveBeenCalled()

    // Next back pops the subfolder.
    nativeRef.handler?.()
    expect(onFolderBack).toHaveBeenCalledTimes(1)

    stopFolder()
    stopWatch()
    await controller.flush()
    expect(unregisterCount).toBe(2)
  })

  it('skips native IPC altogether if handler is added and removed in the same tick', async () => {
    const subscribe = vi.fn(async () => ({ unregister: async () => {} }))

    const controller = createAndroidBackController({
      isSupported: () => true,
      getDocument: () => null,
      subscribe,
    })

    const stop = controller.registerHandler(() => {})
    stop()

    await controller.flush()
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('unregisters cleanly if handler is removed while async subscribe is still in flight', async () => {
    let resolveSubscribe!: (listener: { unregister: () => Promise<void> }) => void
    const unregister = vi.fn(async () => {})

    const controller = createAndroidBackController({
      isSupported: () => true,
      getDocument: () => null,
      subscribe: () =>
        new Promise((resolve) => {
          resolveSubscribe = resolve
        }),
    })

    const stop = controller.registerHandler(() => {})
    await Promise.resolve()
    stop()

    resolveSubscribe({ unregister })
    await controller.flush()
    expect(unregister).toHaveBeenCalledTimes(1)
  })
})
