import { useEffect, useEffectEvent, useRef } from 'react'
import { addPluginListener, invoke } from '@tauri-apps/api/core'
import { isAndroid, isTauriRuntime } from '../api'
import {
  hasOpenDismissableOverlay,
  OPEN_OVERLAY_SELECTOR,
  RADIX_DISMISSABLE_LAYER_UPDATE,
  type OverlayDocumentLike,
} from '../lib/androidBack'

export type VolumeKeyDirection = 'up' | 'down'

export type VolumeKeyPluginListener = {
  unregister: () => Promise<void>
}

export type VolumeKeyPagingGuardState = {
  settingEnabled: boolean
  sidebarOpen: boolean
  hasFooterPanel: boolean
  hasModalOverlay: boolean
  hasDomOverlay: boolean
  ttsActive: boolean
  isSupported?: boolean
}

export type VolumeKeyControllerDocument = Pick<
  OverlayDocumentLike,
  'querySelector' | 'addEventListener' | 'removeEventListener'
> & {
  activeElement?: unknown
}

export type VolumeKeyPagingControllerDeps = {
  isSupported?: () => boolean
  setNativeEnabled?: (enabled: boolean) => Promise<void>
  subscribeNative?: (handler: (key: VolumeKeyDirection) => void) => Promise<VolumeKeyPluginListener>
  getDocument?: () => VolumeKeyControllerDocument | null
  schedulePostCheck?: (callback: () => void) => void
  onTurn?: (key: VolumeKeyDirection) => void
}

export function resolveVolumeKeyTurnForward(
  key: VolumeKeyDirection,
  reversed: boolean,
): boolean {
  const defaultForward = key === 'down'
  return reversed ? !defaultForward : defaultForward
}

export function shouldActivateVolumeKeyPaging(state: VolumeKeyPagingGuardState): boolean {
  const supported = state.isSupported ?? (isTauriRuntime() && isAndroid())
  if (!supported || !state.settingEnabled) return false
  return (
    !state.sidebarOpen &&
    !state.hasFooterPanel &&
    !state.hasModalOverlay &&
    !state.hasDomOverlay &&
    !state.ttsActive
  )
}

function defaultGetDocument(): VolumeKeyControllerDocument | null {
  if (typeof document === 'undefined') return null
  return document as unknown as VolumeKeyControllerDocument
}

function defaultSchedulePostCheck(callback: () => void) {
  queueMicrotask(callback)
  setTimeout(callback, 0)
}

function isEditableElementFocused(doc: VolumeKeyControllerDocument | null): boolean {
  const active = doc?.activeElement as {
    isContentEditable?: boolean
    closest?: (selector: string) => unknown | null
    tagName?: string
  } | null
  if (!active) return false
  if (active.isContentEditable) return true
  if (typeof active.closest === 'function') {
    return Boolean(active.closest('input, textarea, select'))
  }
  const tag = active.tagName?.toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function createVolumeKeyPagingController(deps: VolumeKeyPagingControllerDeps = {}) {
  const isSupported = deps.isSupported ?? (() => isTauriRuntime() && isAndroid())
  const setNativeEnabled =
    deps.setNativeEnabled ??
    ((enabled: boolean) =>
      invoke<void>('plugin:native-bridge|set_volume_key_paging', { payload: { enabled } }))
  const subscribeNative =
    deps.subscribeNative ??
    ((handler: (key: VolumeKeyDirection) => void) =>
      addPluginListener<{ key?: string }>('native-bridge', 'volumeKey', (event) => {
        if (event?.key === 'up' || event?.key === 'down') {
          handler(event.key)
        }
      }))
  const getDocument = deps.getDocument ?? defaultGetDocument
  const schedulePostCheck = deps.schedulePostCheck ?? defaultSchedulePostCheck

  let guardState: Omit<VolumeKeyPagingGuardState, 'hasDomOverlay' | 'isSupported'> = {
    settingEnabled: false,
    sidebarOpen: false,
    hasFooterPanel: false,
    hasModalOverlay: false,
    ttsActive: false,
  }
  let onTurnHandler: ((key: VolumeKeyDirection) => void) | undefined = deps.onTurn
  let disposed = false
  let activeListener: VolumeKeyPluginListener | null = null
  let nativeEnabled = false
  let syncPending = false
  let syncChain = Promise.resolve()
  let detachDocumentListener: (() => void) | null = null

  const wantsActivation = (): boolean => {
    if (disposed || !isSupported()) return false
    const doc = getDocument()
    const hasDomOverlay = hasOpenDismissableOverlay(doc, OPEN_OVERLAY_SELECTOR)
    return shouldActivateVolumeKeyPaging({
      ...guardState,
      hasDomOverlay,
      isSupported: true,
    })
  }

  const handleVolumeKey = (key: VolumeKeyDirection) => {
    if (!wantsActivation()) return
    if (isEditableElementFocused(getDocument())) return
    onTurnHandler?.(key)
  }

  const scheduleSync = () => {
    if (!isSupported()) return
    if (syncPending) return
    syncPending = true
    syncChain = syncChain
      .then(async () => {
        syncPending = false
        while (true) {
          const shouldActivate = wantsActivation()
          if (shouldActivate && !activeListener) {
            activeListener = await subscribeNative(handleVolumeKey)
          } else if (shouldActivate && !nativeEnabled) {
            await setNativeEnabled(true)
            nativeEnabled = true
          } else if (!shouldActivate && nativeEnabled) {
            nativeEnabled = false
            await setNativeEnabled(false)
          } else if (!shouldActivate && activeListener) {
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
        console.error('Failed to synchronize Android volume key paging', error)
      })
  }

  const ensureDocumentWatcher = () => {
    if (disposed || detachDocumentListener || !isSupported()) return
    const doc = getDocument()
    if (!doc) return
    const onLayerUpdate = () => {
      scheduleSync()
      schedulePostCheck(scheduleSync)
    }
    doc.addEventListener(RADIX_DISMISSABLE_LAYER_UPDATE, onLayerUpdate)
    detachDocumentListener = () => {
      doc.removeEventListener(RADIX_DISMISSABLE_LAYER_UPDATE, onLayerUpdate)
    }
  }

  const update = (
    nextState: Omit<VolumeKeyPagingGuardState, 'hasDomOverlay' | 'isSupported'>,
    onTurn?: (key: VolumeKeyDirection) => void,
  ) => {
    if (disposed) return
    guardState = nextState
    if (onTurn !== undefined) {
      onTurnHandler = onTurn
    }
    if (nextState.settingEnabled) {
      ensureDocumentWatcher()
    }
    scheduleSync()
  }

  const dispose = () => {
    if (disposed) return
    disposed = true
    detachDocumentListener?.()
    detachDocumentListener = null
    scheduleSync()
  }

  const flush = () => syncChain

  return {
    update,
    dispose,
    flush,
  }
}

export function useVolumeKeyPaging({
  enabled,
  reversed,
  sidebarOpen,
  hasFooterPanel,
  hasModalOverlay,
  ttsActive,
  onStepPage,
}: {
  enabled: boolean
  reversed: boolean
  sidebarOpen: boolean
  hasFooterPanel: boolean
  hasModalOverlay: boolean
  ttsActive: boolean
  onStepPage: (forward: boolean) => void
}) {
  const onTurnKey = useEffectEvent((key: VolumeKeyDirection) => {
    onStepPage(resolveVolumeKeyTurnForward(key, reversed))
  })
  const controllerRef = useRef<ReturnType<typeof createVolumeKeyPagingController> | null>(null)

  useEffect(() => {
    const controller = createVolumeKeyPagingController({
      onTurn: (key) => onTurnKey(key),
    })
    controllerRef.current = controller
    return () => {
      controllerRef.current = null
      controller.dispose()
    }
  }, [])

  useEffect(() => {
    controllerRef.current?.update({
      settingEnabled: enabled,
      sidebarOpen,
      hasFooterPanel,
      hasModalOverlay,
      ttsActive,
    })
  }, [enabled, sidebarOpen, hasFooterPanel, hasModalOverlay, ttsActive])
}
