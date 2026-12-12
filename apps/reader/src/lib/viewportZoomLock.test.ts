import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'
import { installViewportZoomLock } from './viewportZoomLock'

describe('viewport zoom lock', () => {
  it('locks viewport scale in index.html', () => {
    const match = indexHtml.match(/<meta\s+name="viewport"\s+content="([^"]+)"/i)
    expect(match).not.toBeNull()
    const tokens = new Set(
      match![1]
        .split(',')
        .map((part) => part.trim().toLowerCase()),
    )
    expect(tokens.has('width=device-width')).toBe(true)
    expect(tokens.has('initial-scale=1.0')).toBe(true)
    expect(tokens.has('minimum-scale=1.0')).toBe(true)
    expect(tokens.has('maximum-scale=1.0')).toBe(true)
    expect(tokens.has('user-scalable=no')).toBe(true)
    expect(tokens.has('viewport-fit=cover')).toBe(true)
  })

  it('prevents default on WebKit pinch gesture events and cleans up on dispose or abort', () => {
    const target = new EventTarget()
    const dispose = installViewportZoomLock(target)

    const startEvent = new Event('gesturestart', { cancelable: true })
    target.dispatchEvent(startEvent)
    expect(startEvent.defaultPrevented).toBe(true)

    const changeEvent = new Event('gesturechange', { cancelable: true })
    target.dispatchEvent(changeEvent)
    expect(changeEvent.defaultPrevented).toBe(true)

    dispose()

    const afterDispose = new Event('gesturestart', { cancelable: true })
    target.dispatchEvent(afterDispose)
    expect(afterDispose.defaultPrevented).toBe(false)

    const controller = new AbortController()
    installViewportZoomLock(target, { signal: controller.signal })
    const withSignal = new Event('gesturestart', { cancelable: true })
    target.dispatchEvent(withSignal)
    expect(withSignal.defaultPrevented).toBe(true)

    controller.abort()
    const afterAbort = new Event('gesturestart', { cancelable: true })
    target.dispatchEvent(afterAbort)
    expect(afterAbort.defaultPrevented).toBe(false)
  })
})
