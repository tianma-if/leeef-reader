import { beforeEach, describe, expect, it, vi } from 'vitest'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))

vi.mock('@tauri-apps/api/core', () => ({ invoke }))

import { captureWebviewRegion, setCoverProgress } from './nativeCapture'

describe('nativeCapture', () => {
  beforeEach(() => invoke.mockReset())

  it('sends an integer animation duration to the native u64 command', async () => {
    await setCoverProgress(0.4, true, 102.9365)

    expect(invoke).toHaveBeenCalledWith('plugin:native-bridge|set_cover_progress', {
      payload: { progress: 0.4, forward: true, duration: 103 },
    })
  })

  it('includes fromProgress for single-IPC native settle transitions', async () => {
    await setCoverProgress(1, true, 168.4, 0.4)

    expect(invoke).toHaveBeenCalledWith('plugin:native-bridge|set_cover_progress', {
      payload: { progress: 1, forward: true, duration: 168, fromProgress: 0.4 },
    })
  })

  it('passes prepare flag when warming a native cover snapshot', async () => {
    invoke.mockResolvedValueOnce(new ArrayBuffer(0))
    await captureWebviewRegion({ x: 0, y: 0, width: 390, height: 844 }, true, true)

    expect(invoke).toHaveBeenCalledWith('plugin:native-bridge|capture_webview_region', {
      payload: { x: 0, y: 0, width: 390, height: 844, cover: true, prepare: true },
    })
  })
})
