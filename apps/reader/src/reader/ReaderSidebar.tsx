import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Bookmark as BookmarkIcon, ChevronDown, ChevronLeft, ChevronRight, List, NotebookPen, Search, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import {
  excerptChapterHeadings,
  excerptChapterTitle,
  hasNestedExcerptChapters,
  sortExcerptsByBookOrder,
} from '../lib/excerptOrder'
import { isMacOS, type Bookmark, type Excerpt, type Settings } from '../api'
import { t, useI18n } from '../i18n'
import { labelOf } from './bookStyles'
import type { SidebarTab } from './useReaderChrome'

export type SearchHit = { cfi: string; excerpt: FoliateSearchExcerpt; chapter?: string }

type Props = {
  open: boolean
  tab: SidebarTab
  onTabChange: (tab: SidebarTab) => void
  mobile: boolean
  title: string
  author?: string | null
  toc: TocItem[]
  currentToc?: TocItem
  locator: string
  progress: number
  bookmarks: Bookmark[]
  excerpts: Excerpt[]
  activeExcerptId?: string | null
  settings?: Settings
  canBookmark: boolean
  onPatch?: (partial: Partial<Settings>) => void
  onSearch: (query: string, signal: AbortSignal) => Promise<SearchHit[]>
  onClearSearch: () => void
  searchSeed?: { id: number; query: string } | null
  onPickSearch?: (hits: SearchHit[], index: number) => void
  onPickExcerpt?: (excerpts: Excerpt[], index: number) => void
  onGo: (locator: string) => void
  onAddBookmark: () => void
  onDeleteBookmark: (id: string) => void
  onClose: () => void
  onRestoreFocus: () => void
}

const navigationTabs = [
  { value: 'toc', get label() { return t('reader.sidebar.tabToc') }, Icon: List },
  { value: 'excerpts', get label() { return t('reader.sidebar.tabExcerpts') }, Icon: NotebookPen },
  { value: 'bookmarks', get label() { return t('reader.sidebar.tabBookmarks') }, Icon: BookmarkIcon },
] as const

function currentPath(items: TocItem[], current: TocItem | undefined): TocItem[] {
  if (!current) return []
  for (const item of items) {
    if (item === current || (item.id !== undefined && item.id === current.id)) return [item]
    const children = currentPath(item.subitems ?? [], current)
    if (children.length) return [item, ...children]
  }
  return []
}

export function defaultExpandedTocItems(toc: TocItem[], currentToc: TocItem | undefined): Set<TocItem> {
  const expanded = currentPath(toc, currentToc).filter((item) => Boolean(item.subitems?.length))
  const root = toc[0]
  if (!expanded.length && toc.length === 1 && root?.subitems?.length) expanded.push(root)
  return new Set(expanded)
}

export function activateTocItem(
  item: TocItem,
  onToggle: (item: TocItem) => void,
  onGo: (locator: string) => void,
): void {
  if (item.subitems?.length) {
    onToggle(item)
    return
  }
  if (item.href) {
    onGo(item.href)
  }
}

function TocList({ toc, currentToc, locator, progress, onGo }: Pick<Props, 'toc' | 'currentToc' | 'locator' | 'progress' | 'onGo'>) {
  const [expanded, setExpanded] = useState(() => defaultExpandedTocItems(toc, currentToc))
  const activeRow = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'center' })
  }, [toc, currentToc])

  const toggle = (item: TocItem) => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (!next.delete(item)) next.add(item)
      return next
    })
  }

  const renderItems = (items: TocItem[], depth = 0) => (
    <ul>
      {items.map((item, index) => {
        const label = labelOf(item.label) || item.href || t('reader.sidebar.untitledChapter')
        const hasChildren = Boolean(item.subitems?.length)
        const isExpanded = expanded.has(item)
        const indent = Math.min(depth, 6) * 14
        const active = Boolean(currentToc && (item === currentToc || (item.id !== undefined && item.id === currentToc.id)))
        return (
          <li key={item.id ?? index}>
            <button
              ref={active ? activeRow : undefined}
              type="button"
              className={cn(
                'flex min-h-11 w-full min-w-0 items-start rounded-lg text-start text-sm transition-colors [overflow-wrap:anywhere] enabled:cursor-pointer disabled:opacity-50',
                active ? 'bg-accent text-primary' : 'enabled:hover:bg-muted',
              )}
              style={{ paddingInlineStart: indent }}
              aria-current={active ? 'location' : undefined}
              aria-expanded={hasChildren ? isExpanded : undefined}
              disabled={!item.href && !hasChildren}
              onClick={() => activateTocItem(item, toggle, onGo)}
            >
              <span className="grid min-h-11 min-w-0 flex-1 content-center gap-1 px-3 py-2.5">
                {label}
              </span>
              {hasChildren ? (
                <span
                  aria-hidden="true"
                  className="grid size-11 shrink-0 place-items-center [&_svg]:size-4.5"
                >
                  {isExpanded ? <ChevronDown /> : <ChevronRight />}
                </span>
              ) : null}
            </button>
            {active && locator ? (
              <button
                type="button"
                className="block min-h-11 cursor-pointer px-2 text-start text-xs text-primary"
                style={{ marginInlineStart: indent + 12 }}
                onClick={() => onGo(locator)}
              >
                {t('reader.sidebar.currentPosition', { percent: (progress * 100).toFixed(1) })}
              </button>
            ) : null}
            {isExpanded && item.subitems?.length ? renderItems(item.subitems, depth + 1) : null}
          </li>
        )
      })}
    </ul>
  )

  return toc.length ? renderItems(toc) : (
    <p className="grid min-h-full content-center justify-items-center p-4 text-center text-sm text-muted-foreground">
      {t('reader.sidebar.noToc')}
    </p>
  )
}

function SearchResults({ hits, searching, onGo, onPick }: { hits: SearchHit[] | null; searching: boolean; onGo: Props['onGo']; onPick?: Props['onPickSearch'] }) {
  if (searching) {
    return (
      <p role="status" className="grid min-h-full content-center justify-items-center p-4 text-center text-sm text-muted-foreground">
        {t('reader.sidebar.searching')}
      </p>
    )
  }
  if (!hits) return null
  if (!hits.length) {
    return (
      <p role="status" className="grid min-h-full content-center justify-items-center p-4 text-center text-sm text-muted-foreground">
        {t('reader.sidebar.noSearchHits')}
      </p>
    )
  }
  return (
    <ul className="grid gap-2">
      {hits.map(({ cfi, excerpt, chapter }, index) => (
        <li className="flex min-w-0 items-start rounded-lg bg-background transition-colors hover:bg-muted" key={cfi}>
          <button
            type="button"
            className="grid min-h-11 min-w-0 flex-1 cursor-pointer content-center gap-1 rounded-[inherit] px-3 py-2.5 text-start text-sm [overflow-wrap:anywhere]"
            onClick={() => onPick ? onPick(hits, index) : onGo(cfi)}
          >
            {chapter ? <span className="text-[13px] whitespace-pre-wrap text-muted-foreground">{chapter}</span> : null}
            <span>{excerpt.pre}<mark className="rounded-xs bg-highlight-gold/35 px-0.5 text-foreground">{excerpt.match}</mark>{excerpt.post}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function ExcerptsList({
  excerpts,
  activeExcerptId,
  term,
  onGo,
  onPick,
}: {
  excerpts: Excerpt[]
  activeExcerptId?: string | null
  term: string
  onGo: Props['onGo']
  onPick?: Props['onPickExcerpt']
}) {
  const activeRow = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'center' })
  }, [activeExcerptId])

  if (!excerpts.length) {
    return (
      <p className="grid min-h-full content-center justify-items-center p-4 text-center text-sm text-muted-foreground">
        {term ? t('reader.sidebar.noMatchedExcerpts') : t('reader.sidebar.noExcerptsYet')}
      </p>
    )
  }

  const hasChapters = excerpts.some((item) => Boolean(excerptChapterTitle(item)))
  const hasNestedChapters = hasChapters && hasNestedExcerptChapters(excerpts)

  return (
    <ul className="grid gap-2">
      {excerpts.map((item, index) => {
        const active = Boolean(activeExcerptId && item.id === activeExcerptId)
        const headings = hasChapters ? excerptChapterHeadings(excerpts, index) : []
        return (
          <Fragment key={item.id}>
            {headings.map((heading, headingIndex) => (
              <li
                key={`${heading.level}:${heading.label}`}
                role="presentation"
                className={cn(
                  'truncate text-xs',
                  heading.level === 0
                    ? cn(
                      'px-2',
                      hasNestedChapters
                        ? 'font-semibold text-foreground/85'
                        : 'font-medium text-muted-foreground',
                      index > 0 ? 'pt-2.5 pb-0.5' : 'py-0.5',
                    )
                    : cn(
                      'pr-2 pl-4 font-medium text-muted-foreground',
                      index > 0 && headingIndex === 0 ? 'pt-2 pb-0.5' : 'py-0.5',
                    ),
                )}
              >
                {heading.label}
              </li>
            ))}
            <li
              className={cn(
                'flex min-w-0 items-start rounded-lg transition-colors',
                active ? 'bg-accent text-primary' : 'bg-background hover:bg-muted',
              )}
            >
              <button
                ref={active ? activeRow : undefined}
                type="button"
                aria-current={active ? 'location' : undefined}
                className="grid min-h-11 min-w-0 flex-1 cursor-pointer content-center gap-1 rounded-[inherit] px-3 py-2.5 text-start text-sm [overflow-wrap:anywhere]"
                onClick={() => onPick ? onPick(excerpts, index) : onGo(item.locator)}
              >
                <span className="whitespace-pre-wrap">{item.quote}</span>
                {item.note ? <span className="text-[13px] whitespace-pre-wrap text-muted-foreground">{item.note}</span> : null}
              </button>
            </li>
          </Fragment>
        )
      })}
    </ul>
  )
}

export function ReaderSidebarBody(props: Props) {
  useI18n()
  const { onClearSearch, onTabChange, tab } = props
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const searchRequest = useRef<AbortController | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const searchInBook = searchOpen && (tab === 'toc' || tab === 'bookmarks')
  const searchExcerpts = searchOpen && tab === 'excerpts'
  const term = query.trim().toLowerCase()
  const orderedExcerpts = useMemo(() => sortExcerptsByBookOrder(props.excerpts), [props.excerpts])
  const shownExcerpts = searchExcerpts && term
    ? orderedExcerpts.filter((item) =>
      item.quote.toLowerCase().includes(term)
      || item.note?.toLowerCase().includes(term)
      || excerptChapterTitle(item).toLowerCase().includes(term))
    : orderedExcerpts

  useEffect(() => () => {
    if (!searchRequest.current) return
    searchRequest.current.abort()
    onClearSearch()
  }, [onClearSearch])

  useEffect(() => {
    if (searchOpen) searchInput.current?.focus()
  }, [searchOpen])

  useEffect(() => {
    const seed = props.searchSeed
    if (!seed) return
    searchRequest.current?.abort()
    const request = new AbortController()
    searchRequest.current = request
    onTabChange('toc')
    setSearchOpen(true)
    setQuery(seed.query)
    setHits(null)
    setSearching(true)
    void props.onSearch(seed.query, request.signal).then((results) => {
      if (!request.signal.aborted) setHits(results)
    }).catch(() => {
      if (!request.signal.aborted) {
        setHits(null)
        toast.error(t('reader.sidebar.searchFailed'))
      }
    }).finally(() => {
      if (!request.signal.aborted) setSearching(false)
    })
    return () => request.abort()
  }, [props.searchSeed, onTabChange])

  const closeSearch = () => {
    searchRequest.current?.abort()
    searchRequest.current = null
    if (searchInBook) onClearSearch()
    setSearchOpen(false)
    setQuery('')
    setHits(null)
    setSearching(false)
  }

  const changeTab = (value: string) => {
    closeSearch()
    onTabChange(value as SidebarTab)
  }

  const searchBook = async () => {
    if (!term) return
    searchRequest.current?.abort()
    const request = new AbortController()
    searchRequest.current = request
    setSearching(true)
    try {
      const results = await props.onSearch(query.trim(), request.signal)
      if (!request.signal.aborted) setHits(results)
    } catch {
      if (!request.signal.aborted) {
        setHits(null)
        toast.error(t('reader.sidebar.searchFailed'))
      }
    } finally {
      if (!request.signal.aborted) setSearching(false)
    }
  }

  return (
    <>
      <header className="flex flex-none items-center gap-2 border-b border-border px-2.5 pt-1 pb-2">
        <Button
          type="button"
          variant="ghost"
          className="size-11 shrink-0 p-0 [&_svg]:size-4.5"
          aria-label={t('reader.sidebar.backToReading')}
          data-reader-nav-close
          onClick={props.onClose}
        >
          <ChevronLeft />
        </Button>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <strong className="truncate text-sm font-medium">{props.title}</strong>
          {props.author ? <span className="truncate text-xs text-muted-foreground">{props.author}</span> : null}
        </div>
        <Button
          type="button"
          variant="ghost"
          className="size-11 shrink-0 p-0 [&_svg]:size-4.5"
          aria-label={
            searchOpen
              ? t('reader.sidebar.closeSearch')
              : tab === 'excerpts'
                ? t('reader.sidebar.searchExcerpts')
                : t('reader.sidebar.searchInBook')
          }
          aria-expanded={searchOpen}
          onClick={() => searchOpen ? closeSearch() : setSearchOpen(true)}
        >
          {searchOpen ? <X /> : <Search />}
        </Button>
      </header>
      {searchOpen ? (
        <form
          className="flex flex-none gap-2 px-4 pt-2.5 pb-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (searchInBook) void searchBook()
          }}
        >
          <Input
            ref={searchInput}
            className={props.mobile ? 'text-base' : undefined}
            aria-label={searchExcerpts ? t('reader.sidebar.searchExcerpts') : t('reader.sidebar.searchInBook')}
            placeholder={
              searchExcerpts
                ? t('reader.sidebar.searchExcerptsPlaceholder')
                : t('reader.sidebar.searchBookPlaceholder')
            }
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {searchInBook ? <Button type="submit" variant="secondary" disabled={!term}>{t('common.search')}</Button> : null}
        </form>
      ) : null}
      <Tabs value={tab} onValueChange={changeTab} activationMode="manual" className="min-h-0 flex-1 gap-0">
        <TabsContent value="toc" className="min-h-0 overflow-y-auto overscroll-contain px-3 py-2">
          {searchInBook ? <SearchResults hits={hits} searching={searching} onGo={props.onGo} onPick={props.onPickSearch} /> : (
            <TocList
              key={`${props.toc.length > 0 ? 1 : 0}:${props.currentToc?.id ?? props.currentToc?.href ?? ''}`}
              toc={props.toc}
              currentToc={props.currentToc}
              locator={props.locator}
              progress={props.progress}
              onGo={props.onGo}
            />
          )}
        </TabsContent>
        <TabsContent value="excerpts" className="min-h-0 overflow-y-auto overscroll-contain px-3 py-2">
          <ExcerptsList
            excerpts={shownExcerpts}
            activeExcerptId={props.activeExcerptId}
            term={term}
            onGo={props.onGo}
            onPick={props.onPickExcerpt}
          />
        </TabsContent>
        <TabsContent value="bookmarks" className="min-h-0 overflow-y-auto overscroll-contain px-3 py-2">
          {searchInBook ? <SearchResults hits={hits} searching={searching} onGo={props.onGo} onPick={props.onPickSearch} /> : props.bookmarks.length ? (
            <ul className="grid gap-2">
              {props.bookmarks.map((item) => {
                const label = item.title?.trim() || t('reader.sidebar.untitledBookmark')
                const active = item.locator === props.locator
                return (
                  <li
                    key={item.id}
                    className={cn(
                      'flex min-w-0 items-start rounded-lg transition-colors',
                      active ? 'bg-accent text-primary' : 'bg-background hover:bg-muted',
                    )}
                  >
                    <button
                      type="button"
                      className="grid min-h-11 min-w-0 flex-1 cursor-pointer content-center gap-1 rounded-[inherit] px-3 py-2.5 text-start text-sm [overflow-wrap:anywhere]"
                      onClick={() => props.onGo(item.locator)}
                    >
                      <span>{label}</span>
                      {item.note ? <span className="text-[13px] whitespace-pre-wrap text-muted-foreground">{item.note}</span> : null}
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="size-11 shrink-0 p-0 text-muted-foreground hover:text-destructive [&_svg]:size-4.5"
                      aria-label={t('reader.sidebar.deleteBookmarkAria', { label })}
                      onClick={() => props.onDeleteBookmark(item.id)}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="grid min-h-full content-center justify-items-center gap-3 p-4 text-center text-sm text-muted-foreground">
              <p>{t('reader.sidebar.noBookmarks')}</p>
              <Button type="button" variant="outline" disabled={!props.canBookmark} onClick={props.onAddBookmark}>
                <BookmarkIcon /> {t('reader.sidebar.addBookmarkForPage')}
              </Button>
            </div>
          )}
        </TabsContent>
        <TabsList
          className="h-auto w-full flex-none gap-1.5 rounded-none border-t border-border/60 bg-muted/55 p-1.5 px-2 group-data-horizontal/tabs:h-auto dark:bg-background/40"
          aria-label={t('reader.sidebar.navAria')}
        >
          {navigationTabs.map(({ value, label, Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              title={label}
              className={cn(
                'cursor-pointer rounded-lg font-normal text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground data-active:bg-accent/65 data-active:font-medium data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-none dark:hover:bg-accent/45 dark:data-active:border-transparent dark:data-active:bg-accent/85',
                props.mobile
                  ? 'h-11 flex-col gap-0.5 px-2 py-1 text-[11px]'
                  : 'h-8.5 px-2.5 py-1 text-xs',
              )}
              onMouseDown={(event) => {
                if (props.mobile && value === tab && event.button === 0 && !event.ctrlKey) props.onClose()
              }}
              onKeyDown={(event) => {
                if (props.mobile && value === tab && (event.key === 'Enter' || event.key === ' ')) props.onClose()
              }}
            >
              <Icon className={props.mobile ? 'size-4' : 'size-[15px]'} />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </>
  )
}

export const ReaderSidebar = memo(function ReaderSidebar(props: Props) {
  useI18n()
  const dragStart = useRef<number | null>(null)
  const [dragOffset, setDragOffset] = useState(0)
  const macDesktop = !props.mobile && isMacOS()

  return (
    <Sheet open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <SheetContent
        side={props.mobile ? 'bottom' : 'left'}
        className={cn(
          'reader-nav-sheet gap-0 overflow-hidden',
          props.mobile
            ? 'reader-nav-sheet-mobile rounded-t-2xl'
            : 'data-[side=left]:w-[min(22rem,86vw)] data-[side=left]:max-w-none',
        )}
        style={{ translate: dragOffset ? `0 ${dragOffset}px` : undefined }}
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          const closeButton = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLButtonElement>('[data-reader-nav-close]')
          if (!closeButton) return
          event.preventDefault()
          closeButton.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          props.onRestoreFocus()
        }}
      >
        <SheetTitle className="sr-only">{t('reader.sidebar.sheetTitle')}</SheetTitle>
        {macDesktop ? (
          <div data-tauri-drag-region="" className="h-7 shrink-0 select-none" aria-hidden="true" />
        ) : null}
        {props.mobile ? (
          <div
            className="grid min-h-6 flex-none cursor-grab touch-none place-items-center"
            aria-hidden="true"
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return
              dragStart.current = event.clientY
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => {
              if (!event.isPrimary || dragStart.current === null) return
              setDragOffset(Math.max(0, event.clientY - dragStart.current))
            }}
            onPointerUp={(event) => {
              if (!event.isPrimary || dragStart.current === null) return
              const distance = event.clientY - dragStart.current
              dragStart.current = null
              setDragOffset(0)
              if (distance >= Math.min(140, window.innerHeight * 0.24)) props.onClose()
            }}
            onLostPointerCapture={() => {
              dragStart.current = null
              setDragOffset(0)
            }}
          >
            <span className="h-1 w-8 rounded-full bg-muted-foreground/45" />
          </div>
        ) : null}
        <ReaderSidebarBody {...props} />
      </SheetContent>
    </Sheet>
  )
}, (prev, next) => {
  // While the sidebar sheet is closed, ignore page-turn location/progress updates.
  if (!prev.open && !next.open
    && prev.searchSeed === next.searchSeed
    && prev.mobile === next.mobile) {
    return true
  }
  return false
})
