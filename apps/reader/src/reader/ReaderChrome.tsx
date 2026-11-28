import { Bookmark, ChevronLeft, PanelRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { BookmarkPull } from './readerTouch'

type Props = {
  title: string
  chapter: string
  progress: number
  visible: boolean
  preview: boolean
  bookmarked: boolean
  bookmarkPull: BookmarkPull | null
  canBookmark: boolean
  mobile: boolean
  onBack: () => void
  onToggleBookmark: () => void
  onOpenSidebar: () => void
  onKeepVisible: () => void
  onRequestHide: () => void
}

export function ReaderChrome({
  title,
  chapter,
  progress,
  visible,
  preview,
  bookmarked,
  bookmarkPull,
  canBookmark,
  mobile,
  onBack,
  onToggleBookmark,
  onOpenSidebar,
  onKeepVisible,
  onRequestHide,
}: Props) {
  return (
    <>
      <p
        className={cn(
          'reader-band pointer-events-none absolute z-3 max-w-[70%] truncate opacity-55',
          mobile
            ? 'top-[max(env(safe-area-inset-top,0px),0.25rem)] left-[max(env(safe-area-inset-left,0px),0.75rem)] h-4 text-[0.65rem] leading-4'
            : 'top-2 left-4 text-[0.7rem]',
        )}
      >
        {chapter || title}
      </p>
      <p
        className={cn(
          'reader-band pointer-events-none absolute z-3 max-w-[70%] truncate tabular-nums opacity-55',
          mobile
            ? 'right-[max(env(safe-area-inset-right,0px),0.75rem)] bottom-[max(env(safe-area-inset-bottom,0px),0.25rem)] h-4 text-[0.65rem] leading-4'
            : 'right-4 bottom-2 text-[0.7rem]',
        )}
      >
        {(progress * 100).toFixed(1)}%
      </p>
      {bookmarked || bookmarkPull ? (
        <span
          className={cn(
            'pointer-events-none absolute top-0 right-5 z-5 h-6.5 w-1.25 origin-top rounded-b-xs bg-primary transition-[opacity,transform] duration-150',
            !bookmarked && bookmarkPull === 'pulling' && 'scale-y-65 opacity-40',
          )}
          aria-hidden
        />
      ) : null}

      {!mobile ? (
        <>
          <div
            className="absolute inset-x-0 top-0 z-11 h-11"
            onMouseEnter={onKeepVisible}
          />
          <div
            className="absolute inset-x-0 bottom-0 z-11 h-11"
            onMouseEnter={onKeepVisible}
          />
        </>
      ) : null}

      <header
        className={cn(
          'reader-chrome-surface absolute inset-x-0 top-0 z-12 flex items-center gap-1 border-b px-2 pt-[max(env(safe-area-inset-top,0px),0.4rem)] pb-1.5 transition-[opacity,transform] duration-200 ease-out',
          !visible && 'pointer-events-none -translate-y-1.5 opacity-0',
        )}
        onMouseEnter={!mobile ? onKeepVisible : undefined}
        onMouseLeave={!mobile ? onRequestHide : undefined}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-current hover:bg-current/10 hover:text-current"
          onClick={onBack}
        >
          <ChevronLeft />
          {preview ? '退出回看' : '书架'}
        </Button>
        <strong className="min-w-0 flex-1 truncate text-sm font-medium">{title}</strong>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-current hover:bg-current/10 hover:text-current"
          disabled={!canBookmark}
          aria-label={bookmarked ? '取消书签' : '添加书签'}
          onClick={onToggleBookmark}
        >
          <Bookmark className={bookmarked ? 'fill-current' : undefined} />
        </Button>
        {!mobile ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-current hover:bg-current/10 hover:text-current"
            aria-label="目录、书摘与书签"
            aria-haspopup="dialog"
            onClick={onOpenSidebar}
          >
            <PanelRight />
          </Button>
        ) : null}
      </header>
    </>
  )
}
