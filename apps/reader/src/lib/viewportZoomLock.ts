const WEBKIT_ZOOM_GESTURE_EVENTS = ['gesturestart', 'gesturechange'] as const

const preventDefault = (event: Event) => {
  if (event.cancelable) event.preventDefault()
}

export function installViewportZoomLock(
  target: EventTarget | null | undefined,
  options?: { signal?: AbortSignal },
): () => void {
  if (!target) return () => undefined
  const listenerOptions: AddEventListenerOptions = {
    passive: false,
    ...(options?.signal ? { signal: options.signal } : {}),
  }
  for (const type of WEBKIT_ZOOM_GESTURE_EVENTS) {
    target.addEventListener(type, preventDefault, listenerOptions)
  }
  return () => {
    for (const type of WEBKIT_ZOOM_GESTURE_EVENTS) {
      target.removeEventListener(type, preventDefault)
    }
  }
}
