import { Bookmark, ChevronLeft, NotebookPen, PanelRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { isMacOS } from '../api'
import { resolvePageMargin } from './bookStyles'
import type { BookmarkPull } from './readerTouch'

type Props = {
  title: string
  chapter: string
  progress: number
  locationCurrent?: number | null
  locationTotal?: number | null
  pageMargin?: number
  visible: boolean
  preview: boolean
  backLabel?: string
  bookmarked: boolean
  bookmarkPull: BookmarkPull | null
  canBookmark: boolean
  mobile: boolean
  onBack: () => void
  onToggleBookmark: () => void
  onOpenExcerpts: () => void
  onOpenSidebar: () => void
  onKeepVisible: () => void
  onRequestHide: () => void
}

export function ReaderChrome({
  title,
  chapter,
  progress,
  locationCurrent,
  locationTotal,
  pageMargin,
  visible,
  preview,
  backLabel = '书架',
  bookmarked,
  bookmarkPull,
  canBookmark,
  mobile,
  onBack,
  onToggleBookmark,
  onOpenExcerpts,
  onOpenSidebar,
  onKeepVisible,
  onRequestHide,
}: Props) {
  const macDesktop = !mobile && isMacOS()
  const horizontalMargin = resolvePageMargin(pageMargin)

  return (
    <>
      <p
        className={cn(
          'reader-band pointer-events-none absolute z-3 max-w-[75%] truncate tracking-wide opacity-50',
          mobile
            ? 'top-1.5 h-4 text-[0.7rem] leading-4'
            : macDesktop
              ? 'top-3 left-1/2 max-w-[55%] -translate-x-1/2 text-[0.7rem]'
              : 'top-3 left-5 text-[0.7rem]',
        )}
        style={mobile ? { left: `max(env(safe-area-inset-left, 0px), ${horizontalMargin}%)` } : undefined}
      >
        {chapter || title}
      </p>
      <p
        className={cn(
          'reader-band pointer-events-none absolute z-3 max-w-[70%] truncate tabular-nums tracking-wide opacity-50',
          mobile
            ? 'bottom-1 h-4 text-[0.7rem] leading-4'
            : 'right-5 bottom-3 text-[0.7rem]',
        )}
        style={mobile ? { right: `max(env(safe-area-inset-right, 0px), ${horizontalMargin}%)` } : undefined}
      >
        {locationCurrent && locationTotal
          ? `${locationCurrent} / ${locationTotal}`
          : `${(progress * 100).toFixed(1)}%`}
      </p>
      {bookmarked || bookmarkPull ? (
        <span
          className={cn(
            'pointer-events-none absolute top-0 right-6 z-5 h-7 w-1.5 origin-top rounded-b-xs bg-highlight-gold shadow-xs transition-[opacity,transform] duration-200',
            !bookmarked && bookmarkPull === 'pulling' && 'scale-y-65 opacity-40',
          )}
          aria-hidden
        />
      ) : null}

      {!mobile ? (
        <>
          <div
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className="absolute inset-x-0 top-0 z-11 h-11"
            onMouseEnter={onKeepVisible}
          />
          <div
            className="absolute inset-x-0 bottom-0 z-11 h-14"
            onMouseEnter={onKeepVisible}
          />
        </>
      ) : null}

      <header
        data-tauri-drag-region={macDesktop ? '' : undefined}
        className={cn(
          'reader-chrome-surface absolute inset-x-0 top-0 z-12 flex items-center gap-1.5 border-b px-3 pt-[max(env(safe-area-inset-top,0px),0.45rem)] pb-2 transition-[opacity,transform] duration-200 ease-out',
          macDesktop && 'pl-[4.75rem]',
          !visible && 'pointer-events-none -translate-y-2 opacity-0',
        )}
        onMouseEnter={!mobile ? onKeepVisible : undefined}
        onMouseLeave={!mobile ? onRequestHide : undefined}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="rounded-full text-current hover:bg-current/10 hover:text-current"
          onClick={onBack}
        >
          <ChevronLeft />
          {preview ? '退出回看' : backLabel}
        </Button>
        <strong
          data-tauri-drag-region={macDesktop ? '' : undefined}
          className="font-heading min-w-0 flex-1 truncate text-center text-sm font-medium tracking-tight"
        >
          {title}
        </strong>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="rounded-full text-current hover:bg-current/10 hover:text-current"
            disabled={!canBookmark}
            aria-label={bookmarked ? '取消书签' : '添加书签'}
            onClick={onToggleBookmark}
          >
            <Bookmark className={bookmarked ? 'fill-highlight-gold text-highlight-gold' : undefined} />
          </Button>
          {!mobile ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="rounded-full text-current hover:bg-current/10 hover:text-current"
                aria-label="书摘"
                title="书摘"
                aria-haspopup="dialog"
                onClick={onOpenExcerpts}
              >
                <NotebookPen />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="rounded-full text-current hover:bg-current/10 hover:text-current"
                aria-label="目录、书摘与书签"
                title="目录、书摘与书签"
                aria-haspopup="dialog"
                onClick={onOpenSidebar}
              >
                <PanelRight />
              </Button>
            </>
          ) : null}
        </div>
      </header>
    </>
  )
}
