import { useLayoutEffect, useRef, useState } from 'react'
import { Bookmark, Bot, Copy, Highlighter, MessageSquarePlus, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { Excerpt, ExcerptChapter } from '../api'
import { DEFAULT_HIGHLIGHT_COLOR, HIGHLIGHT_COLORS } from '../lib/highlights'

export { DEFAULT_HIGHLIGHT_COLOR }

export type SelectionState = {
  text: string
  cfi: string
  chapter?: ExcerptChapter
  x: number
  y: number
  bottom: number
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
  onBookmark: () => void
  onSearch: () => void
  onAiExplain: () => void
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
  onBookmark,
  onSearch,
  onAiExplain,
}: Props) {
  const popupRef = useRef<HTMLDivElement>(null)
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const editing = draft !== null
  const inSheet = mobile && editing
  const { x, y, bottom } = selection

  useLayoutEffect(() => {
    const popup = popupRef.current
    if (!popup) return
    const place = () => {
      const margin = 8
      const gap = 18
      const { width, height } = popup.getBoundingClientRect()
      const above = y - gap - height
      const below = bottom + gap
      const roomBelow = window.innerHeight - below - margin
      const top = above >= margin || roomBelow < y - gap - margin ? above : below
      popup.style.left = `${Math.max(margin, Math.min(window.innerWidth - width - margin, x - width / 2))}px`
      popup.style.top = `${Math.max(margin, Math.min(window.innerHeight - height - margin, top))}px`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(popup)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [bottom, inSheet, x, y])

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
        aria-label="批注内容"
        placeholder="写下你的想法…"
        autoFocus
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !mobile && !event.nativeEvent.isComposing) {
            event.stopPropagation()
            if (!saving) onDismiss()
          }
        }}
      />
      <div className="flex shrink-0 justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDismiss} disabled={saving}>取消</Button>
        <Button type="submit" disabled={saving}>
          {draft.trim() ? '保存批注' : '仅存书摘'}
        </Button>
      </div>
    </form>
  ) : null

  if (inSheet) {
    return (
      <Sheet open onOpenChange={(open) => { if (!open && !saving) onDismiss() }}>
        <SheetContent ref={setSheet} side="bottom" showCloseButton={false} className="reader-note-sheet gap-3 rounded-t-2xl p-4" aria-describedby={undefined}>
          <SheetTitle>{excerpt?.note ? '编辑批注' : '写批注'}</SheetTitle>
          {editor}
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <div
      ref={popupRef}
      className="fixed z-30 grid w-[min(21.5rem,calc(100vw-1rem))] gap-1.5 rounded-2xl border border-white/65 bg-popover/82 p-2 text-popover-foreground shadow-[0_18px_48px_-12px_rgba(20,24,36,0.28),0_2px_8px_-2px_rgba(20,24,36,0.08),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/12 dark:bg-popover/80 dark:shadow-[0_20px_52px_-12px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.1)]"
      aria-label={editor ? '书摘批注' : '选中文字操作'}
      onMouseDown={(event) => {
        if ((event.target as Element).closest('button')) event.preventDefault()
      }}
    >
      {editor ?? (
        <>
          <div
            className="flex items-center justify-evenly border-b border-border/50 px-1 pb-1.5"
            role="group"
            aria-label={excerpt ? '修改书摘颜色' : '选择颜色并保存书摘'}
          >
            {HIGHLIGHT_COLORS.map(({ id, label }) => {
              const pressed = excerpt?.color === id
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={excerpt ? `改成${label}高亮` : `存为${label}书摘`}
                  aria-pressed={pressed}
                  title={excerpt ? `改成${label}高亮` : `存为${label}书摘`}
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
          <div className="grid grid-cols-6 gap-0.5">
            {excerpt ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-destructive hover:bg-destructive/10 hover:text-destructive"
                disabled={saving}
                onClick={() => void run(onRemove)}
                aria-label="移除书摘"
                title="移除书摘"
              >
                <Trash2 className="size-3.5" />
                <span>移除</span>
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
                <span>存书摘</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-foreground/85 hover:bg-muted/80"
              onClick={editNote}
              disabled={saving}
            >
              <MessageSquarePlus className="size-3.5" />
              <span>{excerpt?.note ? '编辑' : '批注'}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-foreground/85 hover:bg-muted/80"
              onClick={onCopy}
              disabled={saving}
              aria-label="复制文字"
              title="复制文字"
            >
              <Copy className="size-3.5" />
              <span>复制</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-foreground/85 hover:bg-muted/80"
              onClick={onBookmark}
              disabled={saving}
              aria-label="添加书签"
              title="添加书签"
            >
              <Bookmark className="size-3.5" />
              <span>书签</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-foreground/85 hover:bg-muted/80"
              onClick={onSearch}
              disabled={saving}
              aria-label="在书中搜索"
              title="在书中搜索"
            >
              <Search className="size-3.5" />
              <span>搜索</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto flex-col gap-1 rounded-xl px-1 py-1.5 text-[11px] font-normal whitespace-nowrap text-primary hover:bg-primary/10 hover:text-primary"
              onClick={onAiExplain}
              disabled={saving}
              aria-label="AI 解释"
              title="AI 解释"
            >
              <Bot className="size-3.5" />
              <span>AI</span>
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
