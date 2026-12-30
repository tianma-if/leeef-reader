import { invoke } from '@tauri-apps/api/core'
import type { SettleCurve } from './turnCommit'

export type CaptureRect = {
  x: number
  y: number
  width: number
  height: number
}

export const isMobileShell = () =>
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

export const captureWebviewRegion = async (rect: CaptureRect, cover = false, prepare = false) => {
  const payload = prepare ? { ...rect, cover, prepare } : { ...rect, cover }
  const raw = await invoke<ArrayBuffer | number[]>('plugin:native-bridge|capture_webview_region', {
    payload,
  })
  return raw instanceof ArrayBuffer ? new Uint8Array(raw) : new Uint8Array(raw)
}

export const setCoverProgress = (
  progress: number,
  forward: boolean,
  duration = 0,
  fromProgress?: number,
  curve?: SettleCurve,
) => {
  const roundedDuration = Math.max(0, Math.round(duration))
  const payload: {
    progress: number
    forward: boolean
    duration: number
    fromProgress?: number
    controlX1?: number
    controlY1?: number
    controlX2?: number
    controlY2?: number
  } = {
    progress,
    forward,
    duration: roundedDuration,
  }
  if (typeof fromProgress === 'number') payload.fromProgress = fromProgress
  if (roundedDuration > 0 && curve) {
    payload.controlX1 = curve[0]
    payload.controlY1 = curve[1]
    payload.controlX2 = curve[2]
    payload.controlY2 = curve[3]
  }
  return invoke('plugin:native-bridge|set_cover_progress', { payload })
}

export const uncoverWebview = () => invoke('plugin:native-bridge|uncover_webview')

export const probeWebviewReady = async () => {
  const result = await invoke<{ ready?: boolean }>('plugin:native-bridge|probe_webview_ready')
  return result?.ready === true
}
