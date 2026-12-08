import { useEffect, useEffectEvent } from 'react'
import { onBackButtonPress } from '@tauri-apps/api/app'
import { isAndroid } from '../api'

export const OPEN_OVERLAY_SELECTOR = [
  '[role="dialog"]:not([data-state="closed"])',
  '[role="alertdialog"]:not([data-state="closed"])',
  '[role="menu"]:not([data-state="closed"])',
  '[role="listbox"]:not([data-state="closed"])',
  '[data-slot="popover-content"]:not([data-state="closed"])',
].join(', ')

export const READER_POPUP_OVERLAY_SELECTOR = [
  '[role="menu"]:not([data-state="closed"])',
  '[role="listbox"]:not([data-state="closed"])',
  '[data-slot="popover-content"]:not([data-state="closed"])',
].join(', ')

export const RADIX_DISMISSABLE_LAYER_UPDATE = 'dismissableLayer.update'

export type EscapeEventLike = {
  readonly defaultPrevented: boolean
}

export type OverlayDocumentLike = {
  querySelector: (selector: string) => unknown | null
  dispatchEvent: (event: EscapeEventLike) => boolean
  addEventListener: (type: string, listener: () => void) => void
  removeEventListener: (type: string, listener: () => void) => void
}

export type BackPluginListener = {
  unregister: () => Promise<void>
}

export type AndroidBackOptions = {
  overlaySelector?: string | false
}

export type AndroidBackControllerDeps = {
  isSupported?: () => boolean
  subscribe?: (handler: () => void) => Promise<BackPluginListener>
  getDocument?: () => OverlayDocumentLike | null
  createEscapeEvent?: () => EscapeEventLike
  schedulePostDismissCheck?: (callback: () => void) => void
}

export function hasOpenDismissableOverlay(
  doc: Pick<OverlayDocumentLike, 'querySelector'> | null | undefined,
  selector: string = OPEN_OVERLAY_SELECTOR,
): boolean {
  if (!doc || !selector) return false
  return doc.querySelector(selector) !== null
}

export function dismissTopOverlay(
  doc: Pick<OverlayDocumentLike, 'querySelector' | 'dispatchEvent'> | null | undefined,
  selector: string = OPEN_OVERLAY_SELECTOR,
  createEscapeEvent: () => EscapeEventLike = defaultCreateEscapeEvent,
): boolean {
  if (!hasOpenDismissableOverlay(doc, selector) || !doc) return false
  const event = createEscapeEvent()
  doc.dispatchEvent(event)
  return event.defaultPrevented
}

function defaultGetDocument(): OverlayDocumentLike | null {
  if (typeof document === 'undefined') return null
  return document as unknown as OverlayDocumentLike
}

function defaultCreateEscapeEvent(): EscapeEventLike {
  return new KeyboardEvent('keydown', {
    key: 'Escape',
    code: 'Escape',
    bubbles: true,
    cancelable: true,
  })
}

function defaultSchedulePostDismissCheck(callback: () => void) {
  queueMicrotask(callback)
  setTimeout(callback, 0)
}

export function createAndroidBackController(deps: AndroidBackControllerDeps = {}) {
  const isSupported = deps.isSupported ?? isAndroid
  const subscribe =
    deps.subscribe ?? ((handler: () => void) => onBackButtonPress(() => handler()))
  const getDocument = deps.getDocument ?? defaultGetDocument
  const createEscapeEvent = deps.createEscapeEvent ?? defaultCreateEscapeEvent
  const schedulePostDismissCheck =
    deps.schedulePostDismissCheck ?? defaultSchedulePostDismissCheck

  type BackEntry = {
    id: number
    onBack: () => void
    overlaySelector?: string | false
  }

  let nextId = 1
  const entries: BackEntry[] = []
  let overlayWatchers = 0
  let detachDocumentListener: (() => void) | null = null

  let activeListener: BackPluginListener | null = null
  let syncPending = false
  let syncChain = Promise.resolve()

  const wantsNativeListener = (): boolean => {
    if (entries.length > 0) return true
    if (overlayWatchers > 0 && hasOpenDismissableOverlay(getDocument(), OPEN_OVERLAY_SELECTOR)) {
      return true
    }
    return false
  }

  const handleNativeBackPress = () => {
    const doc = getDocument()
    const top = entries[entries.length - 1]
    const selector = top
      ? top.overlaySelector === undefined
        ? OPEN_OVERLAY_SELECTOR
        : top.overlaySelector
      : OPEN_OVERLAY_SELECTOR

    if (selector && dismissTopOverlay(doc, selector, createEscapeEvent)) {
      scheduleSync()
      schedulePostDismissCheck(scheduleSync)
      return
    }

    if (top) {
      top.onBack()
      scheduleSync()
      schedulePostDismissCheck(scheduleSync)
      return
    }

    scheduleSync()
  }

  const scheduleSync = () => {
    if (!isSupported()) return
    if (syncPending) return
    syncPending = true
    syncChain = syncChain
      .then(async () => {
        syncPending = false
        while (true) {
          const shouldListen = wantsNativeListener()
          if (shouldListen && !activeListener) {
            activeListener = await subscribe(handleNativeBackPress)
          } else if (!shouldListen && activeListener) {
            const current = activeListener
            activeListener = null
            await current.unregister()
          } else {
            break
          }
        }
      })
      .catch((error) => {
        syncPending = false
        console.error('Failed to synchronize Android back handler', error)
      })
  }

  const registerHandler = (onBack: () => void, options?: AndroidBackOptions): (() => void) => {
    const id = nextId++
    entries.push({
      id,
      onBack,
      overlaySelector: options?.overlaySelector,
    })
    scheduleSync()

    let removed = false
    return () => {
      if (removed) return
      removed = true
      const index = entries.findIndex((entry) => entry.id === id)
      if (index !== -1) {
        entries.splice(index, 1)
        scheduleSync()
      }
    }
  }

  const watchOverlays = (): (() => void) => {
    overlayWatchers += 1
    if (overlayWatchers === 1 && !detachDocumentListener) {
      const doc = getDocument()
      if (doc) {
        const onLayerUpdate = () => {
          scheduleSync()
          schedulePostDismissCheck(scheduleSync)
        }
        doc.addEventListener(RADIX_DISMISSABLE_LAYER_UPDATE, onLayerUpdate)
        detachDocumentListener = () => {
          doc.removeEventListener(RADIX_DISMISSABLE_LAYER_UPDATE, onLayerUpdate)
        }
      }
    }
    scheduleSync()

    let disposed = false
    return () => {
      if (disposed) return
      disposed = true
      overlayWatchers = Math.max(0, overlayWatchers - 1)
      if (overlayWatchers === 0 && detachDocumentListener) {
        detachDocumentListener()
        detachDocumentListener = null
      }
      scheduleSync()
    }
  }

  const flush = () => syncChain

  return {
    registerHandler,
    watchOverlays,
    flush,
  }
}

const defaultAndroidBackController = createAndroidBackController()

export function useAndroidBackHandler(
  enabled: boolean,
  onBack: () => void,
  options?: AndroidBackOptions,
) {
  const onBackEvent = useEffectEvent(onBack)
  const overlaySelector = options?.overlaySelector

  useEffect(() => {
    if (!enabled || !isAndroid()) return
    return defaultAndroidBackController.registerHandler(() => onBackEvent(), {
      overlaySelector,
    })
  }, [enabled, overlaySelector])
}

export function useAndroidOverlayBackSupport() {
  useEffect(() => {
    if (!isAndroid()) return
    return defaultAndroidBackController.watchOverlays()
  }, [])
}
