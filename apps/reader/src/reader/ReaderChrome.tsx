import { memo, useRef, type Ref } from 'react'
import { Bookmark, ChevronLeft, Headphones, NotebookPen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { isMacOS } from '../api'
import { t, useI18n } from '../i18n'
import { resolvePageMargin } from './bookStyles'
import type { BookmarkPull } from './readerTouch'

type Props = {
  title: string
  visible: boolean
  preview: boolean
  backLabel?: string
  bookmarked: boolean
  canBookmark: boolean
  ttsActive?: boolean
  ttsSupported?: boolean
  mobile: boolean
  compactHeight?: boolean
  microHeight?: boolean
  narrowWidth?: boolean
  onBack: () => void
  onToggleBookmark: () => void
  onOpenExcerpts: () => void
  onToggleTts?: () => void
  onKeepVisible: () => void
  onRequestHide: () => void
}

export function resolveBookmarkPullLabel(bookmarked: boolean, pull: BookmarkPull): {
  label: string
  filled: boolean
  ready: boolean
} {
  if (pull === 'ready') {
    return bookmarked
      ? { label: t('reader.bookmarkPull.releaseRemove'), filled: false, ready: true }
      : { label: t('reader.bookmarkPull.releaseAdd'), filled: true, ready: true }
  }
  return bookmarked
    ? { label: t('reader.bookmarkPull.pullRemove'), filled: true, ready: false }
    : { label: t('reader.bookmarkPull.pullAdd'), filled: false, ready: false }
}

export const ReaderBookmarkPullTray = memo(function ReaderBookmarkPullTray({
  trayRef,
  bookmarked,
  bookmarkPull,
}: {
  trayRef: Ref<HTMLDivElement>
  bookmarked: boolean
  bookmarkPull: BookmarkPull | null
}) {
  const { t: translate } = useI18n()
  const lastDisplayRef = useRef<{ label: string; filled: boolean; ready: boolean }>({
    label: bookmarked
      ? translate('reader.bookmarkPull.pullRemove')
      : translate('reader.bookmarkPull.pullAdd'),
    filled: bookmarked,
    ready: false,
  })
  if (bookmarkPull) {
    lastDisplayRef.current = resolveBookmarkPullLabel(bookmarked, bookmarkPull)
  }
  const display = bookmarkPull
    ? resolveBookmarkPullLabel(bookmarked, bookmarkPull)
    : lastDisplayRef.current

  return (
    <div
      ref={trayRef}
      aria-hidden="true"
      style={{ opacity: 0 }}
      className="pointer-events-none absolute inset-x-0 top-0 z-0 flex min-h-11 items-center justify-center bg-[color-mix(in_srgb,var(--reader-fg,var(--foreground))_5.5%,var(--reader-bg,var(--background)))] px-4 select-none"
    >
      <div
        className={cn(
          'flex items-center gap-1.5 text-xs tracking-wide transition-colors duration-150',
          display.ready && display.filled
            ? 'font-medium text-highlight-gold'
            : display.ready
              ? 'font-medium opacity-85'
              : 'opacity-65',
        )}
      >
        <Bookmark
          className={cn(
            'size-3.5 transition-transform duration-150',
            display.filled && 'fill-highlight-gold text-highlight-gold',
            display.ready && (display.filled ? 'scale-110' : 'scale-95 opacity-70'),
          )}
        />
        <span>{display.label}</span>
      </div>
    </div>
  )
})

export const ReaderPageBands = memo(function ReaderPageBands({
  title,
  chapter,
  progress,
  locationCurrent,
  locationTotal,
  pageMargin,
  bookmarked,
  bookmarkPull,
  mobile,
  compactHeight = false,
  microHeight = false,
  narrowWidth = false,
}: {
  title: string
  chapter: string
  progress: number
  locationCurrent?: number | null
  locationTotal?: number | null
  pageMargin?: number
  bookmarked: boolean
  bookmarkPull: BookmarkPull | null
  mobile: boolean
  compactHeight?: boolean
  microHeight?: boolean
  narrowWidth?: boolean
}) {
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
            'pointer-events-none absolute top-0 right-6 z-5 h-7 w-3 origin-top bg-highlight-gold shadow-xs transition-[opacity,transform] duration-200 [clip-path:polygon(0_0,100%_0,100%_100%,50%_76%,0_100%)]',
            !bookmarked && bookmarkPull === 'pulling' && 'scale-y-60 opacity-45',
            bookmarked && bookmarkPull === 'ready' && 'scale-y-45 opacity-30',
          )}
          aria-hidden
        />
      ) : null}
    </>
  )
})

const ReaderHeaderBar = memo(function ReaderHeaderBar({
  title,
  visible,
  preview,
  backLabel,
  bookmarked,
  canBookmark,
  ttsActive,
  ttsSupported,
  mobile,
  narrowWidth,
  macDesktop,
  onBack,
  onToggleBookmark,
  onOpenExcerpts,
  onToggleTts,
  onKeepVisible,
  onRequestHide,
}: {
  title: string
  visible: boolean
  preview: boolean
  backLabel: string
  bookmarked: boolean
  canBookmark: boolean
  ttsActive: boolean
  ttsSupported: boolean
  mobile: boolean
  narrowWidth: boolean
  macDesktop: boolean
  onBack: () => void
  onToggleBookmark: () => void
  onOpenExcerpts: () => void
  onToggleTts?: () => void
  onKeepVisible: () => void
  onRequestHide: () => void
}) {
  const { t: translate } = useI18n()
  return (
    <header
      data-tauri-drag-region={macDesktop ? '' : undefined}
      className={cn(
        'reader-chrome-surface absolute inset-x-0 top-0 z-12 flex items-center gap-1.5 border-b px-3 pt-[max(env(safe-area-inset-top,0px),0.45rem)] pb-2 shadow-[0_4px_18px_-10px_rgba(20,16,10,0.16)] transition-[opacity,transform] duration-200 ease-out',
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
        aria-label={preview ? translate('reader.chrome.exitPreview') : backLabel}
        title={preview ? translate('reader.chrome.exitPreview') : backLabel}
        className="rounded-full text-current hover:bg-current/10 hover:text-current max-[260px]:px-1.5"
        onClick={onBack}
      >
        <ChevronLeft />
        <span className="max-[260px]:hidden">{preview ? translate('reader.chrome.exitPreview') : backLabel}</span>
      </Button>
      <strong
        data-tauri-drag-region={macDesktop ? '' : undefined}
        className="font-heading min-w-0 flex-1 truncate text-center text-sm font-medium tracking-tight"
      >
        {title}
      </strong>
      <div className="flex shrink-0 items-center gap-0.5">
        {ttsSupported && onToggleTts ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn(
              'rounded-full text-current hover:bg-current/10 hover:text-current',
              ttsActive && 'bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary',
            )}
            aria-label={ttsActive ? translate('reader.tts.stop') : translate('reader.tts.start')}
            title={ttsActive ? translate('reader.tts.stop') : translate('reader.tts.start')}
            aria-pressed={ttsActive}
            onClick={onToggleTts}
          >
            <Headphones />
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="rounded-full text-current hover:bg-current/10 hover:text-current"
          aria-label={translate('reader.chrome.excerpts')}
          title={translate('reader.chrome.excerpts')}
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
          aria-label={bookmarked ? translate('reader.chrome.removeBookmark') : translate('reader.chrome.addBookmark')}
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
    && prev.ttsActive === next.ttsActive
    && prev.ttsSupported === next.ttsSupported
    && prev.mobile === next.mobile
    && prev.narrowWidth === next.narrowWidth
    && prev.macDesktop === next.macDesktop
})

export const ReaderChrome = memo(function ReaderChrome({
  title,
  visible,
  preview,
  backLabel,
  bookmarked,
  canBookmark,
  ttsActive = false,
  ttsSupported = false,
  mobile,
  compactHeight = false,
  microHeight = false,
  narrowWidth = false,
  onBack,
  onToggleBookmark,
  onOpenExcerpts,
  onToggleTts,
  onKeepVisible,
  onRequestHide,
}: Props) {
  const { t: translate } = useI18n()
  const resolvedBackLabel = backLabel ?? translate('app.backToLibrary')
  const macDesktop = !mobile && isMacOS()

  return (
    <>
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
        backLabel={resolvedBackLabel}
        bookmarked={bookmarked}
        canBookmark={canBookmark}
        ttsActive={ttsActive}
        ttsSupported={ttsSupported}
        mobile={mobile}
        narrowWidth={narrowWidth}
        macDesktop={macDesktop}
        onBack={onBack}
        onToggleBookmark={onToggleBookmark}
        onOpenExcerpts={onOpenExcerpts}
        onToggleTts={onToggleTts}
        onKeepVisible={onKeepVisible}
        onRequestHide={onRequestHide}
      />
    </>
  )
})
