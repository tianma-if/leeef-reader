import { useLayoutEffect, useRef, useState } from 'react'
import { BookA, Bot, Copy, Headphones, Highlighter, MessageSquarePlus, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { Excerpt, ExcerptChapter } from '../api'
import { useI18n } from '../i18n'
import { DEFAULT_HIGHLIGHT_COLOR, HIGHLIGHT_COLORS } from '../lib/highlights'

export { DEFAULT_HIGHLIGHT_COLOR }

export function resolveSelectionPopupLayout(
  actionCount: number,
  editing = false,
): { popupWidthClass: string; actionsGridClass: string } {
  if (editing) {
    return {
      popupWidthClass: 'w-[min(22rem,calc(100vw-1rem))]',
      actionsGridClass: 'grid-cols-4',
    }
  }
  if (actionCount >= 7) {
    return {
      popupWidthClass:
        'w-[min(18rem,calc(100vw-1rem))] min-[440px]:w-[min(25rem,calc(100vw-1rem))]',
      actionsGridClass: 'grid-cols-4 min-[440px]:grid-cols-7',
    }
  }
  if (actionCount === 6) {
    return {
      popupWidthClass:
        'w-[min(18rem,calc(100vw-1rem))] min-[440px]:w-[min(22rem,calc(100vw-1rem))]',
      actionsGridClass: 'grid-cols-4 min-[440px]:grid-cols-6',
    }
  }
  if (actionCount === 5) {
    return {
      popupWidthClass: 'w-[min(19.5rem,calc(100vw-1rem))]',
      actionsGridClass: 'grid-cols-5',
    }
  }
  return {
    popupWidthClass: 'w-[min(16.5rem,calc(100vw-1rem))]',
    actionsGridClass: 'grid-cols-4',
  }
}

export type SelectionState = {
  text: string
  cfi: string
  range?: Range
  chapter?: ExcerptChapter
  x: number
  y: number
  bottom: number
}

export type ViewportBounds = {
  left: number
  top: number
  right: number
  bottom: number
}

export function selectionAtRange(
  frame: HTMLElement,
  range: Range,
  cfi: string,
  text: string,
  viewportRect?: ViewportBounds | null,
): SelectionState | null {
  const frameRect = frame.getBoundingClientRect()
  const scaleX = frameRect.width / (frame.clientWidth || 1)
  const scaleY = frameRect.height / (frame.clientHeight || 1)
  const toScreen = (rect: {
    left: number
    top: number
    right: number
    bottom: number
    width: number
    height: number
  }) => ({
    left: frameRect.left + rect.left * scaleX,
    right: frameRect.left + rect.right * scaleX,
    top: frameRect.top + rect.top * scaleY,
    bottom: frameRect.top + rect.bottom * scaleY,
    width: rect.width * scaleX,
    height: rect.height * scaleY,
  })

  let left = Infinity
  let right = -Infinity
  let top = Infinity
  let bottom = -Infinity
  const clientRects = typeof range.getClientRects === 'function' ? Array.from(range.getClientRects()) : []
  for (const raw of clientRects) {
    if (raw.width <= 0 || raw.height <= 0) continue
    const mapped = toScreen(raw)
    if (viewportRect) {
      const overlapX = Math.min(mapped.right, viewportRect.right) - Math.max(mapped.left, viewportRect.left)
      const overlapY = Math.min(mapped.bottom, viewportRect.bottom) - Math.max(mapped.top, viewportRect.top)
      if (overlapX <= Math.min(4, mapped.width * 0.25) || overlapY <= 1) continue
    }
    left = Math.min(left, mapped.left)
    right = Math.max(right, mapped.right)
    top = Math.min(top, mapped.top)
    bottom = Math.max(bottom, mapped.bottom)
  }

  if (!Number.isFinite(left) || right <= left || bottom <= top) {
    const fallback = range.getBoundingClientRect()
    if (!fallback.width || !fallback.height) return null
    const mapped = toScreen(fallback)
    left = mapped.left
    right = mapped.right
    top = mapped.top
    bottom = mapped.bottom
  }

  if (viewportRect) {
    const clampedLeft = Math.max(viewportRect.left, left)
    const clampedRight = Math.min(viewportRect.right, right)
    const clampedTop = Math.max(viewportRect.top, top)
    const clampedBottom = Math.min(viewportRect.bottom, bottom)
    if (clampedRight > clampedLeft && clampedBottom > clampedTop) {
      left = clampedLeft
      right = clampedRight
      top = clampedTop
      bottom = clampedBottom
    }
  }

  return {
    text,
    cfi,
    x: (left + right) / 2,
    y: top,
    bottom,
  }
}

export function computeSelectionPopupPosition({
  x,
  y,
  bottom,
  popupWidth,
  popupHeight,
  viewportWidth,
  viewportHeight,
  safeTop = 0,
  safeBottom = 0,
  safeLeft = 0,
  safeRight = 0,
  mobile = false,
}: {
  x: number
  y: number
  bottom: number
  popupWidth: number
  popupHeight: number
  viewportWidth: number
  viewportHeight: number
  safeTop?: number
  safeBottom?: number
  safeLeft?: number
  safeRight?: number
  mobile?: boolean
}): { left: number; top: number } {
  const margin = 8
  const gap = mobile ? 26 : 18
  const minTop = safeTop + margin
  const maxTop = Math.max(minTop, viewportHeight - safeBottom - popupHeight - margin)
  const minLeft = safeLeft + margin
  const maxLeft = Math.max(minLeft, viewportWidth - safeRight - popupWidth - margin)
  const above = y - gap - popupHeight
  const below = bottom + gap
  const roomAbove = y - gap - minTop
  const roomBelow = viewportHeight - safeBottom - below - margin
  const preferredTop = above >= minTop || roomBelow < roomAbove ? above : below
  return {
    left: Math.max(minLeft, Math.min(maxLeft, x - popupWidth / 2)),
    top: Math.max(minTop, Math.min(maxTop, preferredTop)),
  }
}

function readSafeAreaInsets() {
  if (typeof document === 'undefined') {
    return { safeTop: 0, safeBottom: 0, safeLeft: 0, safeRight: 0 }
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
  return { safeTop, safeBottom, safeLeft, safeRight }
}

type Props = {
  selection: SelectionState
  excerpt?: Excerpt
  defaultColor: string
  mobile: boolean
  onCopy: () => void
  onColor: (color: string) => Promise<boolean>
  onOpenNote: () => void
  onSaveNote: (note: string) => Promise<boolean>
  onRemove: () => Promise<void>
  onDismiss: () => void
  onSearch: () => void
  onAiExplain: () => void
  onReadAloud?: () => void
  onLookupDictionary?: () => void
}

export function SelectionPopup({
  selection,
  excerpt,
  defaultColor,
  mobile,
  onCopy,
  onColor,
  onOpenNote,
  onSaveNote,
  onRemove,
  onDismiss,
  onSearch,
  onAiExplain,
  onReadAloud,
  onLookupDictionary,
}: Props) {
  const { t } = useI18n()
  const popupRef = useRef<HTMLDivElement>(null)
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const prevCfiRef = useRef(selection.cfi)
  if (prevCfiRef.current !== selection.cfi) {
    prevCfiRef.current = selection.cfi
    if (draft !== null) setDraft(null)
  }
  const editing = draft !== null
  const inSheet = mobile && editing
  const { x, y, bottom } = selection

  useLayoutEffect(() => {
    const popup = popupRef.current
    if (!popup) return
    const place = () => {
      const { width, height } = popup.getBoundingClientRect()
      const { safeTop, safeBottom, safeLeft, safeRight } = readSafeAreaInsets()
      const pos = computeSelectionPopupPosition({
        x,
        y,
        bottom,
        popupWidth: width,
        popupHeight: height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        safeTop,
        safeBottom,
        safeLeft,
        safeRight,
        mobile,
      })
      popup.style.left = `${pos.left}px`
      popup.style.top = `${pos.top}px`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(popup)
    const rootObserver = new MutationObserver(place)
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class'],
    })
    const viewport = window.visualViewport
    window.addEventListener('resize', place)
    viewport?.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      rootObserver.disconnect()
      window.removeEventListener('resize', place)
      viewport?.removeEventListener('resize', place)
    }
  }, [bottom, inSheet, mobile, x, y])

  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!sheet || !viewport) return
    const update = () => {
      const bottom = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      sheet.style.setProperty('--reader-viewport-bottom', `${bottom}px`)
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [sheet])

  const run = async (operation: () => Promise<unknown>) => {
    setSaving(true)
    try {
      await operation()
    } finally {
      setSaving(false)
    }
  }

  const saveAndDismiss = (save: () => Promise<boolean>) => run(async () => {
    if (await save()) onDismiss()
  })

  const editNote = () => {
    setDraft(excerpt?.note ?? '')
    onOpenNote()
  }

  const editor = editing ? (
    <form className="flex min-h-0 flex-col gap-3" onSubmit={(event) => {
      event.preventDefault()
      if (!saving) void saveAndDismiss(() => onSaveNote(draft.trim()))
    }}>
      <blockquote className="line-clamp-2 border-s-2 border-primary ps-2.5 text-sm whitespace-pre-wrap text-muted-foreground">
        {selection.text}
      </blockquote>
      <Textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        className="min-h-[clamp(3rem,18dvh,8rem)] resize-none [field-sizing:fixed]"
        aria-label={t('reader.selection.noteContentAria')}
        placeholder={t('reader.selection.notePlaceholder')}
        autoFocus
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !mobile && !event.nativeEvent.isComposing) {
            event.stopPropagation()
            if (!saving) onDismiss()
          }
        }}
      />
      <div className="flex shrink-0 justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDismiss} disabled={saving}>{t('common.cancel')}</Button>
        <Button type="submit" disabled={saving}>
          {draft.trim() ? t('reader.selection.saveNote') : t('reader.selection.saveHighlightOnly')}
        </Button>
      </div>
    </form>
  ) : null

  if (inSheet) {
    return (
      <Sheet open onOpenChange={(open) => { if (!open && !saving) onDismiss() }}>
        <SheetContent ref={setSheet} side="bottom" showCloseButton={false} className="reader-note-sheet gap-3 rounded-t-2xl p-4" aria-describedby={undefined}>
          <SheetTitle>{excerpt?.note ? t('reader.selection.editNoteTitle') : t('reader.selection.writeNoteTitle')}</SheetTitle>
          {editor}
        </SheetContent>
      </Sheet>
    )
  }

  const actionCount =
    5 +
    (onReadAloud ? 1 : 0) +
    (onLookupDictionary ? 1 : 0)
  const { popupWidthClass, actionsGridClass } = resolveSelectionPopupLayout(actionCount, editing)

  return (
    <div
      ref={popupRef}
      className={cn(
        'fixed z-30 grid gap-1.5 rounded-2xl border border-white/65 bg-popover/82 p-2 text-popover-foreground shadow-[0_18px_48px_-12px_rgba(20,24,36,0.28),0_2px_8px_-2px_rgba(20,24,36,0.08),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/12 dark:bg-popover/80 dark:shadow-[0_20px_52px_-12px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.1)]',
        popupWidthClass,
      )}
      aria-label={editor ? t('reader.selection.excerptNoteAria') : t('reader.selection.actionsAria')}
      onMouseDown={(event) => {
        if ((event.target as Element).closest('button')) event.preventDefault()
      }}
    >
      {editor ?? (
        <>
          <div
            className="flex items-center justify-evenly border-b border-border/50 px-1 pb-1.5"
            role="group"
            aria-label={excerpt ? t('reader.selection.changeColorGroupAria') : t('reader.selection.pickColorGroupAria')}
          >
            {HIGHLIGHT_COLORS.map(({ id, label }) => {
              const pressed = excerpt?.color === id
              const actionTitle = excerpt
                ? t('reader.selection.changeToColor', { color: label })
                : t('reader.selection.saveAsColor', { color: label })
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={actionTitle}
                  aria-pressed={pressed}
                  title={actionTitle}
                  className="grid size-8 cursor-pointer place-items-center rounded-full transition-colors hover:bg-muted/80 disabled:opacity-50"
                  disabled={saving}
                  onClick={() => void run(() => onColor(id))}
                >
                  <span
                    className={cn(
                      'block size-4.5 rounded-full shadow-2xs transition-transform',
                      pressed && 'scale-110 ring-2 ring-foreground/80 ring-offset-2 ring-offset-popover',
                    )}
                    style={{ backgroundColor: id }}
                  />
                </button>
              )
            })}
          </div>
          {excerpt?.note ? (
            <p className="mx-1.5 line-clamp-2 rounded-lg bg-muted/50 px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
              {excerpt.note}
            </p>
          ) : null}
          <div className={cn('grid gap-0.5', actionsGridClass)}>
            {excerpt ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-destructive hover:bg-destructive/10 hover:text-destructive"
                disabled={saving}
                onClick={() => void run(onRemove)}
                aria-label={t('reader.selection.removeExcerptAria')}
                title={t('reader.selection.removeExcerptAria')}
              >
                <Trash2 className="size-3.5" />
                <span className="max-w-full truncate">{t('reader.selection.remove')}</span>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-medium whitespace-nowrap text-primary hover:bg-primary/10 hover:text-primary"
                disabled={saving}
                onClick={() => void saveAndDismiss(() => onColor(defaultColor))}
              >
                <Highlighter className="size-3.5" />
                <span className="max-w-full truncate">{t('reader.selection.saveExcerpt')}</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-foreground/85 hover:bg-muted/80"
              onClick={editNote}
              disabled={saving}
              aria-label={excerpt?.note ? t('reader.selection.editNoteTitle') : t('reader.selection.writeNoteTitle')}
              title={excerpt?.note ? t('reader.selection.editNoteTitle') : t('reader.selection.writeNoteTitle')}
            >
              <MessageSquarePlus className="size-3.5" />
              <span className="max-w-full truncate">{excerpt?.note ? t('common.edit') : t('reader.selection.note')}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-foreground/85 hover:bg-muted/80"
              onClick={onCopy}
              disabled={saving}
              aria-label={t('reader.selection.copyTextAria')}
              title={t('reader.selection.copyTextAria')}
            >
              <Copy className="size-3.5" />
              <span className="max-w-full truncate">{t('common.copy')}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-foreground/85 hover:bg-muted/80"
              onClick={onSearch}
              disabled={saving}
              aria-label={t('reader.selection.searchInBookAria')}
              title={t('reader.selection.searchInBookAria')}
            >
              <Search className="size-3.5" />
              <span className="max-w-full truncate">{t('common.search')}</span>
            </Button>
            {onReadAloud ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-foreground/85 hover:bg-muted/80"
                onClick={onReadAloud}
                disabled={saving}
                aria-label={t('reader.tts.readFromHere')}
                title={t('reader.tts.readFromHere')}
              >
                <Headphones className="size-3.5" />
                <span className="max-w-full truncate">{t('reader.tts.shortLabel')}</span>
              </Button>
            ) : null}
            {onLookupDictionary ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-foreground/85 hover:bg-muted/80"
                onClick={onLookupDictionary}
                disabled={saving}
                aria-label={t('reader.selection.lookupDictionaryAria')}
                title={t('reader.selection.lookupDictionaryAria')}
              >
                <BookA className="size-3.5" />
                <span className="max-w-full truncate">{t('reader.selection.lookupShort')}</span>
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-primary hover:bg-primary/10 hover:text-primary"
              onClick={onAiExplain}
              disabled={saving}
              aria-label={t('reader.selection.aiExplainAria')}
              title={t('reader.selection.aiExplainAria')}
            >
              <Bot className="size-3.5" />
              <span className="max-w-full truncate">{t('reader.selection.aiShort')}</span>
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
