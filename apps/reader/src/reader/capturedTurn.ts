/**
 * Capture the outgoing page, jump the live iframe underneath, scrub the
 * overlay. Same pipeline as Readest #555 (AGPL-3.0): do not snapshot the
 * incoming page. Idle prepare mounts a near-invisible compositor surface
 * so the gesture's first frame is already a GPU texture.
 */
import { PageSlideRenderer } from './pageSlide'
import {
  captureWebviewRegion,
  probeWebviewReady,
  setCoverProgress,
  uncoverWebview,
  type CaptureRect,
} from './nativeCapture'
import { resolveSettleMotion } from './turnCommit'

const waitForNextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })

const waitForPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })

/** Zero-opacity layers are skipped by some mobile compositors. */
const PREPARED_SURFACE_WARM_OPACITY = '0.004'

type PreparedSurface = {
  overlay: HTMLDivElement
  renderer: PageSlideRenderer
  width: number
  height: number
}

const usesNativeCover = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
const isAndroidShell = () => /Android/i.test(navigator.userAgent)

type DragSession = {
  forward: boolean
  progress: number
  overlay: HTMLDivElement | null
  renderer: PageSlideRenderer | null
  ready: Promise<boolean>
  settled: boolean
  completing: boolean
  liveReady: boolean
  nativeCover: boolean
  moved: boolean
  progressFrame: number
  progressQueued: boolean
  progressWork: Promise<unknown> | null
}

export class CapturedPageTurn {
  private prepared: PreparedSurface | null = null
  private preparing: Promise<PreparedSurface | null> | null = null
  private nativePreparedRevision = -1
  private nativePreparedRect: CaptureRect | null = null
  private nativePreparing: Promise<void> | null = null
  private disposing: Promise<void> | null = null
  private drag: DragSession | null = null
  private revision = 0

  constructor(
    private readonly host: {
      getHostElement: () => HTMLElement | null
      getContentRect: () => DOMRect | null
      navigate: (forward: boolean) => Promise<boolean>
    },
  ) {}

  invalidate() {
    this.revision++
    this.nativePreparedRevision = -1
    this.nativePreparedRect = null
    this.closePrepared()
  }

  dispose() {
    this.revision++
    this.nativePreparedRevision = -1
    this.nativePreparedRect = null
    void this.disposeDrag()
    this.closePrepared()
  }

  canInterruptSettle() {
    const drag = this.drag
    return Boolean(drag && drag.settled && drag.completing && drag.liveReady && drag.moved)
  }

  interruptSettle() {
    if (!this.canInterruptSettle()) return false
    const work = this.disposeDrag()
    this.disposing = work.finally(() => {
      if (this.disposing === work) this.disposing = null
    })
    return true
  }

  async prepare() {
    if (this.drag) return
    const rect = this.host.getContentRect()
    if (!rect || rect.width < 8 || rect.height < 8) return
    if (usesNativeCover()) {
      const captureRect = this.toCaptureRect(rect)
      if (
        this.nativePreparedRevision === this.revision
        && this.nativePreparedRect
        && this.rectMatches(this.nativePreparedRect, captureRect)
      ) {
        return
      }
      if (this.nativePreparing) return this.nativePreparing
      const revision = this.revision
      const work = (async () => {
        if (this.disposing) await this.disposing
        if (this.drag || revision !== this.revision) return
        try {
          await captureWebviewRegion(captureRect, true, true)
          if (revision === this.revision && !this.drag) {
            this.nativePreparedRevision = revision
            this.nativePreparedRect = captureRect
          }
        } catch {
          // Live capture remains the fallback on drag start.
        }
      })()
      this.nativePreparing = work
      try {
        await work
      } finally {
        if (this.nativePreparing === work) this.nativePreparing = null
      }
      return
    }
    if (this.preparing) return this.preparing.then(() => undefined)
    if (this.prepared && this.surfaceMatches(this.prepared, rect)) return
    const revision = this.revision
    const work = this.buildSurface(true, revision)
    this.preparing = work
    try {
      const surface = await work
      if (revision !== this.revision) {
        if (surface) this.disposeSurface(surface)
        return
      }
      if (this.prepared && this.prepared !== surface) this.disposeSurface(this.prepared)
      this.prepared = surface
    } finally {
      if (this.preparing === work) this.preparing = null
    }
  }

  startDrag(forward: boolean) {
    if (this.drag) return false
    const session: DragSession = {
      forward,
      progress: 0,
      overlay: null,
      renderer: null,
      settled: false,
      completing: false,
      liveReady: false,
      nativeCover: false,
      moved: false,
      progressFrame: 0,
      progressQueued: false,
      progressWork: null,
      ready: Promise.resolve(false),
    }
    this.drag = session
    session.ready = this.setupDrag(session)
    // A setup failure may precede pointerup; keep it observed until endDrag.
    void session.ready.catch(() => undefined)
    return true
  }

  setProgress(progress: number) {
    const drag = this.drag
    if (!drag) return
    drag.progress = Math.min(1, Math.max(0, progress))
    if (drag.settled || !drag.liveReady || !drag.moved) return
    this.scheduleProgress(drag)
  }

  async endDrag(complete: boolean, velocityPxPerMs = 0) {
    const drag = this.drag
    if (!drag || drag.settled) return false
    drag.settled = true
    drag.completing = complete
    drag.progressQueued = false
    cancelAnimationFrame(drag.progressFrame)
    try {
      const started = await drag.ready
      if (this.drag !== drag) return true // disposed: never retry navigation
      if (!started) return false // capture failed before navigation
      if (!drag.moved) return true // first/last page: no reverse navigation
      await drag.progressWork
      if (this.drag !== drag) return true
      const target = complete ? 1 : 0
      const width = this.host.getContentRect()?.width ?? 0
      const motion = resolveSettleMotion({
        from: drag.progress,
        target,
        width,
        velocityPxPerMs,
      })
      if (drag.nativeCover) {
        if (drag.progress > 0) {
          await setCoverProgress(target, drag.forward, motion.duration, drag.progress, motion.curve)
        } else {
          await setCoverProgress(target, drag.forward, motion.duration, undefined, motion.curve)
        }
      } else if (drag.renderer) {
        await this.animate(drag.renderer, drag.progress, target, !drag.forward, motion)
      }
      if (this.drag !== drag) return true
      if (!complete) {
        await this.host.navigate(!drag.forward)
        await this.waitForLivePage(drag)
      }
      return true
    } finally {
      if (this.drag === drag) await this.disposeDrag()
    }
  }

  async turn(forward: boolean) {
    if (!this.startDrag(forward)) return true
    return this.endDrag(true)
  }

  private scheduleProgress(drag: DragSession) {
    if (drag.nativeCover) {
      // Coalesce same-tick pointer moves via microtask and drain immediately
      // when the in-flight IPC settles instead of adding a full rAF gap on both ends.
      if (drag.progressQueued || drag.progressWork) return
      drag.progressQueued = true
      queueMicrotask(() => {
        drag.progressQueued = false
        if (this.drag !== drag || drag.settled || drag.progressWork) return
        const sent = drag.progress
        drag.progressWork = setCoverProgress(sent, drag.forward).catch(() => undefined).finally(() => {
          drag.progressWork = null
          if (this.drag === drag && !drag.settled && drag.progress !== sent) {
            this.scheduleProgress(drag)
          }
        })
      })
      return
    }
    if (drag.progressFrame || drag.progressWork) return
    drag.progressFrame = requestAnimationFrame(() => {
      drag.progressFrame = 0
      if (this.drag !== drag || drag.settled) return
      drag.renderer?.render(drag.progress, !drag.forward)
    })
  }

  private async setupDrag(session: DragSession) {
    if (usesNativeCover()) return this.setupNativeCover(session)
    let surface = this.takePrepared()
    if (!surface && this.preparing) {
      await this.preparing
      if (this.drag !== session) return false
      surface = this.takePrepared()
    }
    if (!surface) {
      surface = await this.buildSurface(false, this.revision)
      if (this.drag !== session) {
        if (surface) this.disposeSurface(surface)
        return false
      }
    }
    if (!surface) return false
    session.overlay = surface.overlay
    session.renderer = surface.renderer
    surface.overlay.style.opacity = '1'
    surface.renderer.render(0, !session.forward)
    await waitForPaint()
    if (this.drag !== session) return false
    session.moved = await this.host.navigate(session.forward)
    if (this.drag !== session) return false
    await this.waitForLivePage(session)
    if (this.drag !== session) return false
    session.liveReady = true
    surface.renderer.render(session.moved ? session.progress : 0, !session.forward)
    return true
  }

  private async buildSurface(warm: boolean, revision: number): Promise<PreparedSurface | null> {
    const hostElement = this.host.getHostElement()
    const rect = this.host.getContentRect()
    if (!hostElement || !rect || rect.width < 8 || rect.height < 8) return null
    const shell = hostElement.closest('.reader-shell')
    shell?.classList.add('is-capturing')
    await waitForPaint()
    let bytes: Uint8Array
    try {
      bytes = await captureWebviewRegion(this.toCaptureRect(rect))
    } catch {
      shell?.classList.remove('is-capturing')
      return null
    } finally {
      shell?.classList.remove('is-capturing')
    }
    if (revision !== this.revision) return null
    let bitmap: ImageBitmap
    try {
      bitmap = await this.decode(bytes)
    } catch {
      return null
    }
    if (!hostElement.isConnected || revision !== this.revision) {
      bitmap.close()
      return null
    }
    const overlay = this.mountOverlay(hostElement, rect, warm)
    const renderer = new PageSlideRenderer()
    try {
      // Native snapshots are capped at 2x. Keep that resolution instead of
      // allocating and uploading an upscaled 3x canvas on high-density phones.
      renderer.attach(overlay, rect.width, rect.height, bitmap.width / rect.width)
      renderer.setTexture(bitmap)
      renderer.render(0, false)
    } catch {
      renderer.dispose()
      overlay.remove()
      return null
    } finally {
      bitmap.close()
    }
    const surface: PreparedSurface = {
      overlay,
      renderer,
      width: rect.width,
      height: rect.height,
    }
    if (warm) {
      await waitForPaint()
      if (revision !== this.revision) {
        this.disposeSurface(surface)
        return null
      }
    }
    return surface
  }

  private takePrepared() {
    const rect = this.host.getContentRect()
    const surface = this.prepared
    this.prepared = null
    if (!surface || !rect || !this.surfaceMatches(surface, rect)) {
      if (surface) this.disposeSurface(surface)
      return null
    }
    return surface
  }

  private surfaceMatches(surface: PreparedSurface, rect: DOMRect) {
    return (
      surface.overlay.isConnected &&
      Math.abs(surface.width - rect.width) < 1 &&
      Math.abs(surface.height - rect.height) < 1
    )
  }

  private closePrepared() {
    if (this.prepared) this.disposeSurface(this.prepared)
    this.prepared = null
  }

  private disposeSurface(surface: PreparedSurface) {
    surface.renderer.dispose()
    surface.overlay.remove()
  }

  private async disposeDrag() {
    const drag = this.drag
    this.drag = null
    if (!drag) return
    drag.settled = true
    drag.progressQueued = false
    cancelAnimationFrame(drag.progressFrame)
    await drag.progressWork
    if (drag.nativeCover) await uncoverWebview().catch(() => undefined)
    if (drag.renderer || drag.overlay) {
      drag.renderer?.dispose()
      drag.overlay?.remove()
    }
  }

  private mountOverlay(host: HTMLElement, rect: DOMRect, warm: boolean) {
    const overlay = document.createElement('div')
    overlay.dataset.pageTurn = ''
    const hostRect = host.getBoundingClientRect()
    Object.assign(overlay.style, {
      position: 'absolute',
      left: `${rect.left - hostRect.left}px`,
      top: `${rect.top - hostRect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      overflow: 'hidden',
      opacity: warm ? PREPARED_SURFACE_WARM_OPACITY : '0.01',
      zIndex: '50',
      pointerEvents: 'none',
      // Only the moving sheet is opaque; the incoming live page must show
      // through the space it vacates.
      background: 'transparent',
      transform: 'translateZ(0)',
      willChange: 'opacity',
    })
    host.append(overlay)
    return overlay
  }

  private toCaptureRect(rect: DOMRect): CaptureRect {
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
  }

  private rectMatches(a: CaptureRect, b: CaptureRect) {
    return (
      Math.abs(a.x - b.x) < 1 &&
      Math.abs(a.y - b.y) < 1 &&
      Math.abs(a.width - b.width) < 1 &&
      Math.abs(a.height - b.height) < 1
    )
  }

  private async setupNativeCover(session: DragSession) {
    if (this.disposing) {
      await this.disposing
      if (this.drag !== session) return false
    }
    const rect = this.host.getContentRect()
    if (!rect || rect.width < 8 || rect.height < 8) return false
    const captureRect = this.toCaptureRect(rect)
    const hasWarm =
      this.nativePreparedRevision === this.revision
      && this.nativePreparedRect !== null
      && this.rectMatches(this.nativePreparedRect, captureRect)
    this.nativePreparedRevision = -1
    this.nativePreparedRect = null
    if (!hasWarm && this.nativePreparing) {
      await this.nativePreparing
      if (this.drag !== session) return false
      this.nativePreparedRevision = -1
      this.nativePreparedRect = null
    }
    try {
      await captureWebviewRegion(captureRect, true)
    } catch {
      return false
    }
    if (this.drag !== session) {
      await uncoverWebview().catch(() => undefined)
      return false
    }
    session.nativeCover = true
    session.moved = await this.host.navigate(session.forward)
    if (this.drag !== session) return false
    await this.waitForLivePage(session)
    if (this.drag !== session) return false
    session.liveReady = true
    // Skip redundant 0-progress or post-release IPC so fast flicks settle in one shot.
    if (!session.settled && session.moved && session.progress > 0) {
      this.scheduleProgress(session)
    }
    return true
  }

  private async waitForLivePage(session: DragSession) {
    if (this.drag !== session) return
    if (session.nativeCover) {
      const ready = await probeWebviewReady()
      if (this.drag !== session) return
      // Android's probe already awaits WebView VisualStateCallback + postOnAnimation
      // (next vsync); only wait an extra rAF on iOS or when the probe timed out.
      if (!ready || !isAndroidShell()) {
        await waitForNextFrame()
      }
      return
    }
    await waitForPaint()
  }

  private async decode(bytes: Uint8Array) {
    const view = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const blob = new Blob([view.slice()], { type: 'image/jpeg' })
    return createImageBitmap(blob)
  }

  private animate(
    renderer: PageSlideRenderer,
    from: number,
    target: number,
    rtl: boolean,
    motion?: { duration: number; easing: string },
  ) {
    const resolved = motion ?? resolveSettleMotion({ from, target })
    const duration = resolved.duration
    const easing = (t: number) => 1 - (1 - t) ** 3
    const animation = renderer.animateSettle({
      from,
      target,
      rtl,
      duration,
      easing,
      cssEasing: resolved.easing,
    })
    if (animation) {
      return new Promise<void>((resolve) => {
        const finish = () => {
          renderer.render(target, rtl)
          animation.cancel()
          resolve()
        }
        animation.onfinish = finish
        animation.oncancel = () => resolve()
      })
    }
    const start = performance.now()
    return new Promise<void>((resolve) => {
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration)
        renderer.render(from + (target - from) * easing(t), rtl)
        if (t < 1) requestAnimationFrame(tick)
        else resolve()
      }
      requestAnimationFrame(tick)
    })
  }
}
