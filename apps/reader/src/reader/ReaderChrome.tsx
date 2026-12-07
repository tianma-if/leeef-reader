import { memo } from 'react'
import { Bookmark, ChevronLeft, NotebookPen } from 'lucide-react'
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
  compactHeight?: boolean
  microHeight?: boolean
  narrowWidth?: boolean
  onBack: () => void
  onToggleBookmark: () => void
  onOpenExcerpts: () => void
  onKeepVisible: () => void
  onRequestHide: () => void
}

const ReaderHeaderBar = memo(function ReaderHeaderBar({
  title,
  visible,
  preview,
  backLabel,
  bookmarked,
  canBookmark,
  mobile,
  narrowWidth,
  macDesktop,
  onBack,
  onToggleBookmark,
  onOpenExcerpts,
  onKeepVisible,
  onRequestHide,
}: {
  title: string
  visible: boolean
  preview: boolean
  backLabel: string
  bookmarked: boolean
  canBookmark: boolean
  mobile: boolean
  narrowWidth: boolean
  macDesktop: boolean
  onBack: () => void
  onToggleBookmark: () => void
  onOpenExcerpts: () => void
  onKeepVisible: () => void
  onRequestHide: () => void
}) {
  return (
    <header
      data-tauri-drag-region={macDesktop ? '' : undefined}
      className={cn(
        'reader-chrome-surface absolute inset-x-0 top-0 z-12 flex items-center gap-1.5 border-b px-3 pt-[max(env(safe-area-inset-top,0px),0.45rem)] pb-2 shadow-[0_6px_22px_-12px_rgba(20,16,10,0.18),inset_0_-1px_0_rgba(255,255,255,0.16)] transition-[opacity,transform] duration-200 ease-out',
        narrowWidth && 'gap-1 px-2',
        macDesktop && 'pl-[4.75rem]',
        !visible && 'is-hidden pointer-events-none -translate-y-2 opacity-0',
      )}
      onMouseEnter={!mobile ? onKeepVisible : undefined}
      onMouseLeave={!mobile ? onRequestHide : undefined}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={preview ? '退出回看' : backLabel}
        title={preview ? '退出回看' : backLabel}
        className="rounded-full text-current hover:bg-current/10 hover:text-current max-[260px]:px-1.5"
        onClick={onBack}
      >
        <ChevronLeft />
        <span className="max-[260px]:hidden">{preview ? '退出回看' : backLabel}</span>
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
          disabled={!canBookmark}
          aria-label={bookmarked ? '取消书签' : '添加书签'}
          onClick={onToggleBookmark}
        >
          <Bookmark className={bookmarked ? 'fill-highlight-gold text-highlight-gold' : undefined} />
        </Button>
      </div>
    </header>
  )
}, (prev, next) => {
  if (!prev.visible && !next.visible
    && prev.mobile === next.mobile
    && prev.narrowWidth === next.narrowWidth
    && prev.macDesktop === next.macDesktop) {
    return true
  }
  return prev.visible === next.visible
    && prev.title === next.title
    && prev.preview === next.preview
    && prev.backLabel === next.backLabel
    && prev.bookmarked === next.bookmarked
    && prev.canBookmark === next.canBookmark
    && prev.mobile === next.mobile
    && prev.narrowWidth === next.narrowWidth
    && prev.macDesktop === next.macDesktop
})

export const ReaderChrome = memo(function ReaderChrome({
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
  compactHeight = false,
  microHeight = false,
  narrowWidth = false,
  onBack,
  onToggleBookmark,
  onOpenExcerpts,
  onKeepVisible,
  onRequestHide,
}: Props) {
  const macDesktop = !mobile && isMacOS()
  const horizontalMargin = resolvePageMargin(pageMargin)

  return (
    <>
      {!microHeight ? (
        <>
          <p
            className={cn(
              'reader-band pointer-events-none absolute z-3 max-w-[75%] truncate tracking-wide opacity-50',
              mobile
                ? 'top-1.5 h-4 text-[0.7rem] leading-4'
                : macDesktop
                  ? narrowWidth
                    ? compactHeight
                      ? 'top-1.5 right-10 left-[4.75rem] h-4 max-w-none text-[0.7rem] leading-4'
                      : 'top-3 right-10 left-[4.75rem] max-w-none text-[0.7rem]'
                    : compactHeight
                      ? 'top-1.5 left-1/2 h-4 max-w-[55%] -translate-x-1/2 text-[0.7rem] leading-4'
                      : 'top-3 left-1/2 max-w-[55%] -translate-x-1/2 text-[0.7rem]'
                  : compactHeight
                    ? 'top-1.5 left-4 h-4 text-[0.7rem] leading-4'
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
                : compactHeight
                  ? 'right-4 bottom-1 h-4 text-[0.7rem] leading-4'
                  : 'right-5 bottom-3 text-[0.7rem]',
            )}
            style={mobile ? { right: `max(env(safe-area-inset-right, 0px), ${horizontalMargin}%)` } : undefined}
          >
            {locationCurrent && locationTotal
              ? `${locationCurrent} / ${locationTotal}`
              : `${(progress * 100).toFixed(1)}%`}
          </p>
        </>
      ) : null}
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
            className={cn(
              'absolute inset-x-0 top-0 z-11',
              microHeight ? 'h-4' : compactHeight ? 'h-8' : 'h-11',
            )}
            onMouseEnter={onKeepVisible}
          />
          <div
            className={cn(
              'absolute inset-x-0 bottom-0 z-11',
              microHeight ? 'h-3' : compactHeight ? 'h-8' : 'h-14',
            )}
            onMouseEnter={onKeepVisible}
          />
        </>
      ) : null}

      <ReaderHeaderBar
        title={title}
        visible={visible}
        preview={preview}
        backLabel={backLabel}
        bookmarked={bookmarked}
        canBookmark={canBookmark}
        mobile={mobile}
        narrowWidth={narrowWidth}
        macDesktop={macDesktop}
        onBack={onBack}
        onToggleBookmark={onToggleBookmark}
        onOpenExcerpts={onOpenExcerpts}
        onKeepVisible={onKeepVisible}
        onRequestHide={onRequestHide}
      />
    </>
  )
})
