import { useCallback, useLayoutEffect, useRef, type Ref } from 'react'

export const VIEWPORT_MENU_MARGIN = 12

export type MenuCollisionPadding = {
  top: number
  right: number
  bottom: number
  left: number
}

export type MenuBoxRect = {
  left: number
  top: number
  width: number
  height: number
}

export type ViewportSize = {
  width: number
  height: number
}

export function readMenuCollisionPadding(margin = VIEWPORT_MENU_MARGIN): MenuCollisionPadding {
  if (typeof document === 'undefined') {
    return { top: margin, right: margin, bottom: margin, left: margin }
  }
  const rootStyle = getComputedStyle(document.documentElement)
  const safeTop = Math.max(
    parseFloat(rootStyle.paddingTop) || 0,
    parseFloat(rootStyle.getPropertyValue('--leeef-safe-top')) || 0,
  )
  const safeBottom = Math.max(
    parseFloat(rootStyle.paddingBottom) || 0,
    parseFloat(rootStyle.getPropertyValue('--leeef-safe-bottom')) || 0,
  )
  const safeLeft = parseFloat(rootStyle.paddingLeft) || 0
  const safeRight = parseFloat(rootStyle.paddingRight) || 0
  return {
    top: safeTop + margin,
    right: safeRight + margin,
    bottom: safeBottom + margin,
    left: safeLeft + margin,
  }
}

/**
 * Computes the relative (x, y) offset needed on a Popper content node so that
 * its outer `[data-radix-popper-content-wrapper]` box stays inside the safe
 * viewport bounds — including when Radix hardcodes `side="right"` on
 * ContextMenuContent / MenuSubContent and Floating UI only flips without
 * clamping the horizontal cross-axis on narrow mobile screens.
 */
export function computeViewportClampOffset(
  wrapperRect: MenuBoxRect,
  viewport: ViewportSize,
  padding: MenuCollisionPadding,
): { x: number; y: number } {
  if (viewport.width <= 0 || viewport.height <= 0 || wrapperRect.width <= 0 || wrapperRect.height <= 0) {
    return { x: 0, y: 0 }
  }

  const minLeft = padding.left
  const maxLeft = Math.max(minLeft, viewport.width - padding.right - wrapperRect.width)
  const clampedLeft = Math.min(Math.max(wrapperRect.left, minLeft), maxLeft)

  const minTop = padding.top
  const maxTop = Math.max(minTop, viewport.height - padding.bottom - wrapperRect.height)
  const clampedTop = Math.min(Math.max(wrapperRect.top, minTop), maxTop)

  const round = (delta: number) => {
    const rounded = Math.round(delta * 100) / 100
    return Math.abs(rounded) < 0.5 ? 0 : rounded
  }

  return {
    x: round(clampedLeft - wrapperRect.left),
    y: round(clampedTop - wrapperRect.top),
  }
}

export function isUnpositionedPopperTransform(transform: string): boolean {
  return transform.includes('-200%')
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return
  if (typeof ref === 'function') {
    ref(value)
  } else {
    ;(ref as { current: T | null }).current = value
  }
}

export function useMenuViewportClamp<T extends HTMLElement = HTMLDivElement>(
  externalRef?: Ref<T>,
  margin = VIEWPORT_MENU_MARGIN,
) {
  const nodeRef = useRef<T | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)

  const attach = useCallback(
    (node: T | null) => {
      cleanupRef.current?.()
      cleanupRef.current = null
      nodeRef.current = node
      assignRef(externalRef, node)
      if (!node || typeof window === 'undefined') return

      const wrapper = node.closest<HTMLElement>('[data-radix-popper-content-wrapper]')
      if (!wrapper) return

      const sync = () => {
        if (isUnpositionedPopperTransform(wrapper.style.transform)) {
          if (node.style.left) node.style.left = ''
          if (node.style.top) node.style.top = ''
          return
        }
        const rect = wrapper.getBoundingClientRect()
        const { x, y } = computeViewportClampOffset(
          {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          },
          {
            width: window.innerWidth,
            height: window.innerHeight,
          },
          readMenuCollisionPadding(margin),
        )
        const nextLeft = x !== 0 ? `${x}px` : ''
        const nextTop = y !== 0 ? `${y}px` : ''
        if (node.style.left !== nextLeft) node.style.left = nextLeft
        if (node.style.top !== nextTop) node.style.top = nextTop
      }

      sync()

      const mutationObserver =
        typeof MutationObserver !== 'undefined'
          ? new MutationObserver(sync)
          : null
      mutationObserver?.observe(wrapper, {
        attributes: true,
        attributeFilter: ['style'],
      })

      const resizeObserver =
        typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver(sync)
          : null
      resizeObserver?.observe(node)

      window.addEventListener('resize', sync)
      const visualViewport = window.visualViewport
      visualViewport?.addEventListener('resize', sync)

      cleanupRef.current = () => {
        mutationObserver?.disconnect()
        resizeObserver?.disconnect()
        window.removeEventListener('resize', sync)
        visualViewport?.removeEventListener('resize', sync)
      }
    },
    [externalRef, margin],
  )

  useLayoutEffect(() => {
    return () => {
      cleanupRef.current?.()
      cleanupRef.current = null
    }
  }, [])

  return {
    contentRef: attach,
    collisionPadding: readMenuCollisionPadding(margin),
  }
}
