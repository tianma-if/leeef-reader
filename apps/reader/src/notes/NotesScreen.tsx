import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Image as ImageIcon,
  Layers,
  MoreHorizontal,
  Pencil,
  Search,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, isMacOS, type Book, type Excerpt } from '../api'
import { useAndroidBackHandler } from '../lib/androidBack'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { CoverImage } from '../library/CoverImage'
import { fetchBooks, readLibrarySnapshot } from '../library/libraryCache'
import { fetchExcerpts, readCachedExcerpts } from '../lib/runtimeCache'
import { DEFAULT_HIGHLIGHT_COLOR, HIGHLIGHT_COLORS } from '../lib/highlights'
import { useLibraryRefresh } from '../lib/useLibraryRefresh'
import {
  compareExcerptsByBookOrder,
  compareExcerptsByTime,
  excerptChapterHeadings,
  excerptChapterTitle,
  hasNestedExcerptChapters,
  type ExcerptSortOrder,
} from '../lib/excerptOrder'
import {
  excerptDate,
  excerptExportContent,
  safeExportFilename,
  type BookExcerptDocument,
  type ExcerptExportFormat,
} from './exportExcerpts'
import {
  buildBookSummaries,
  filterBookSummaries,
  matchesExcerptContent,
  sliceDocumentsByLimit,
  type BookSortOrder,
  type BookSummary,
} from './notesModel'
import { saveTextExport } from './saveExport'
import { QuoteShareDialog, type QuoteCardData } from './QuoteShareDialog'
import { createExcerptNav, type ExcerptNavState } from '../reader/excerptNav'
import { useI18n } from '../i18n'

type Props = {
  initialBookId?: string
  onSelectedBookChange?: (bookId: string | undefined) => void
  onBack?: () => void
  onOpenAi?: () => void
  onOpenBook: (bookId: string, locator?: string, excerptNav?: ExcerptNavState | null) => void
}

type Scope = string | null
type SortOrder = ExcerptSortOrder
type NoteFilter = 'all' | 'with-note'

type EditingState = {
  id: string
  quote: string
  note: string
  color: string
}

const DEFAULT_COLOR = DEFAULT_HIGHLIGHT_COLOR
const EXCERPT_PAGE_SIZE = 80

function useIsDesktopLayout(): boolean {
  const [desktop, setDesktop] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 768px)').matches
      : true,
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(min-width: 768px)')
    const onChange = (event: MediaQueryListEvent) => setDesktop(event.matches)
    setDesktop(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  return desktop
}

function BookMiniCover({
  book,
  size = 'sm',
}: {
  book?: Book
  size?: 'xs' | 'sm' | 'list' | 'md'
}) {
  const sizeClass =
    size === 'md'
      ? 'h-16 w-11 rounded-md shadow-xs'
      : size === 'list'
        ? 'h-14 w-10 rounded-[5px] shadow-2xs'
        : size === 'xs'
          ? 'h-7 w-5 rounded-[2px]'
          : 'h-10 w-7 rounded-[3px] shadow-2xs'

  if (!book) {
    return (
      <div
        className={cn(
          sizeClass,
          'grid shrink-0 place-items-center bg-muted text-muted-foreground ring-1 ring-inset ring-border/60',
        )}
      >
        <BookOpen className={size === 'xs' ? 'size-3' : size === 'list' ? 'size-4' : 'size-3.5'} />
      </div>
    )
  }

  return (
    <div
      className={cn(
        sizeClass,
        'shrink-0 overflow-hidden ring-1 ring-inset ring-black/8 dark:ring-white/10',
      )}
    >
      <CoverImage book={book} compact />
    </div>
  )
}

export function NotesScreen({ initialBookId, onSelectedBookChange, onBack, onOpenAi, onOpenBook }: Props) {
  const { t, locale, compareStrings } = useI18n()
  const isDesktop = useIsDesktopLayout()
  const macDesktop = isMacOS()
  const mainRef = useRef<HTMLElement>(null)
  const desktopContentRef = useRef<HTMLDivElement>(null)
  const bookListScrollTopRef = useRef(0)

  const [initialExcerpts] = useState(() => readCachedExcerpts())
  const [items, setItems] = useState<Excerpt[]>(() => initialExcerpts ?? [])
  const [books, setBooks] = useState<Book[]>(() => readLibrarySnapshot()?.books ?? [])
  const [loaded, setLoaded] = useState(() => initialExcerpts !== null)
  const [query, setQuery] = useState('')
  const [sidebarBookQuery, setSidebarBookQuery] = useState('')
  const [bookSortOrder, setBookSortOrder] = useState<BookSortOrder>('recent')
  const [selectedScope, setSelectedScopeState] = useState<Scope>(initialBookId ?? null)
  const [selectedColor, setSelectedColor] = useState<string>('all')
  const [noteFilter, setNoteFilter] = useState<NoteFilter>('all')
  const [sortOrder, setSortOrder] = useState<SortOrder>('book')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [visibleLimit, setVisibleLimit] = useState(EXCERPT_PAGE_SIZE)
  const [exporting, setExporting] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)
  const [editing, setEditing] = useState<EditingState | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Excerpt | null>(null)
  const [sharingQuote, setSharingQuote] = useState<QuoteCardData | null>(null)

  const getMobileScrollContainer = () => mainRef.current?.parentElement ?? null

  const setSelectedScope = (next: Scope, options?: { clearQuery?: boolean }) => {
    const previous = selectedScope
    if (!isDesktop) {
      const container = getMobileScrollContainer()
      if (previous === null && next !== null && container) {
        bookListScrollTopRef.current = container.scrollTop
        requestAnimationFrame(() => {
          container.scrollTop = 0
        })
      } else if (previous !== null && next === null && container) {
        const savedScrollTop = bookListScrollTopRef.current
        requestAnimationFrame(() => {
          container.scrollTop = savedScrollTop
        })
      }
    } else if (desktopContentRef.current && previous !== next) {
      desktopContentRef.current.scrollTop = 0
    }

    if (options?.clearQuery) {
      setQuery('')
      setFiltersOpen(false)
    }
    setSelectedScopeState(next)
    onSelectedBookChange?.(next ?? undefined)
  }

  const canHandleBack = Boolean(onBack) || (!isDesktop && selectedScope !== null)
  const handleBack = () => {
    if (!isDesktop && selectedScope !== null) {
      setSelectedScope(null, { clearQuery: true })
    } else {
      onBack?.()
    }
  }

  useAndroidBackHandler(canHandleBack, handleBack)

  useEffect(() => {
    if (!canHandleBack) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      if (editing || deleteTarget || sharingQuote) return
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]',
        )
      ) {
        return
      }
      event.preventDefault()
      handleBack()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [canHandleBack, deleteTarget, editing, isDesktop, onBack, selectedScope, sharingQuote])

  const reload = async (forceBooks = true) => {
    const [nextItems, nextBooks] = await Promise.all([
      fetchExcerpts({ force: true }),
      fetchBooks({ force: forceBooks }),
    ])
    setItems(nextItems)
    setBooks(nextBooks)
    setLoaded(true)
  }

  useEffect(() => {
    setSelectedScopeState(initialBookId ?? null)
  }, [initialBookId])

  useEffect(() => {
    setVisibleLimit(EXCERPT_PAGE_SIZE)
  }, [selectedScope, query, selectedColor, noteFilter, sortOrder])

  useEffect(() => {
    let active = true
    void Promise.all([fetchExcerpts({ force: true }), fetchBooks()])
      .then(([nextItems, nextBooks]) => {
        if (!active) return
        setItems(nextItems)
        setBooks(nextBooks)
      })
      .catch((cause) => {
        if (active) toast.error(String(cause))
      })
      .finally(() => {
        if (active) setLoaded(true)
      })
    return () => {
      active = false
    }
  }, [])

  useLibraryRefresh(() => reload(true))

  const booksById = useMemo(() => new Map(books.map((book) => [book.id, book])), [books])

  const bookSummaries = useMemo<BookSummary[]>(
    () => buildBookSummaries(items, booksById, bookSortOrder),
    [items, booksById, bookSortOrder, locale],
  )

  const summaryById = useMemo(
    () => new Map(bookSummaries.map((summary) => [summary.bookId, summary])),
    [bookSummaries],
  )

  const sidebarBooks = useMemo(
    () => filterBookSummaries(bookSummaries, sidebarBookQuery),
    [bookSummaries, sidebarBookQuery],
  )

  const selectedBook =
    selectedScope && selectedScope !== 'all' ? booksById.get(selectedScope) : undefined
  const effectiveScope: Scope =
    selectedScope === 'all'
      ? 'all'
      : selectedScope && (summaryById.has(selectedScope) || Boolean(selectedBook))
        ? selectedScope
        : null

  const activeBookId = effectiveScope && effectiveScope !== 'all' ? effectiveScope : null
  const showingMobileBookList = !isDesktop && effectiveScope === null

  const activeSummary: BookSummary | null =
    !activeBookId
      ? null
      : (summaryById.get(activeBookId) ??
        (selectedBook
          ? {
              bookId: selectedBook.id,
              title: selectedBook.title,
              author: selectedBook.author,
              book: selectedBook,
              totalCount: 0,
              noteCount: 0,
              latestAt: 0,
              latestDate: '',
            }
          : null))

  const filtersActive =
    selectedColor !== 'all' || noteFilter !== 'all' || sortOrder !== 'book'

  const hasSearchOrFilters =
    Boolean(query.trim()) || selectedColor !== 'all' || noteFilter !== 'all'

  const normalizedQuery = query.trim().toLowerCase()

  const mobileSearchBooks = useMemo(
    () => (showingMobileBookList && normalizedQuery ? filterBookSummaries(bookSummaries, query) : []),
    [showingMobileBookList, normalizedQuery, bookSummaries, query],
  )

  const visible = useMemo(() => {
    if (showingMobileBookList && !normalizedQuery) return []
    return items.filter((item) => {
      if (activeBookId && item.bookId !== activeBookId) return false
      if (!showingMobileBookList) {
        if (selectedColor !== 'all' && (item.color || DEFAULT_COLOR) !== selectedColor) return false
        if (noteFilter === 'with-note' && !item.note?.trim()) return false
      }
      if (!normalizedQuery) return true
      if (showingMobileBookList) {
        return matchesExcerptContent(item, normalizedQuery)
      }
      const book = booksById.get(item.bookId)
      const haystack = [
        item.quote,
        item.note ?? '',
        item.chapter?.title ?? '',
        book?.title ?? item.bookTitle ?? '',
        book?.author ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(normalizedQuery)
    })
  }, [
    showingMobileBookList,
    normalizedQuery,
    items,
    activeBookId,
    selectedColor,
    noteFilter,
    booksById,
  ])

  const documents = useMemo<BookExcerptDocument[]>(() => {
    const grouped = new Map<string, Excerpt[]>()
    for (const item of visible) {
      const list = grouped.get(item.bookId)
      if (list) list.push(item)
      else grouped.set(item.bookId, [item])
    }

    const compareExcerpt = (left: Excerpt, right: Excerpt) =>
      sortOrder === 'book'
        ? compareExcerptsByBookOrder(left, right)
        : compareExcerptsByTime(left, right, sortOrder)

    return [...grouped.entries()]
      .map(([bookId, excerpts]) => {
        const summary = summaryById.get(bookId)
        return {
          bookId,
          title: summary?.title ?? excerpts[0]?.bookTitle ?? t('library.untitledBook'),
          author: summary?.author,
          excerpts: [...excerpts].sort(compareExcerpt),
        }
      })
      .sort((a, b) => {
        const aTime = summaryById.get(a.bookId)?.latestAt ?? 0
        const bTime = summaryById.get(b.bookId)?.latestAt ?? 0
        return bTime - aTime || compareStrings(a.title, b.title)
      })
  }, [visible, sortOrder, summaryById, locale, t, compareStrings])

  const slicedDocuments = useMemo(
    () => sliceDocumentsByLimit(documents, visibleLimit),
    [documents, visibleLimit],
  )

  const allDocumentsForBook = (bookId?: string): BookExcerptDocument[] => {
    const source = bookId ? items.filter((item) => item.bookId === bookId) : items
    const grouped = new Map<string, Excerpt[]>()
    for (const item of source) {
      const list = grouped.get(item.bookId)
      if (list) list.push(item)
      else grouped.set(item.bookId, [item])
    }
    return [...grouped.entries()]
      .map(([id, excerpts]) => {
        const summary = summaryById.get(id)
        return {
          bookId: id,
          title: summary?.title ?? excerpts[0]?.bookTitle ?? t('library.untitledBook'),
          author: summary?.author,
          excerpts,
        }
      })
      .sort((a, b) => compareStrings(a.title, b.title))
  }

  const exportDocuments = async (
    selected: BookExcerptDocument[],
    format: ExcerptExportFormat,
  ) => {
    if (!selected.length) return
    setExporting(true)
    try {
      const title = selected.length === 1 ? selected[0].title : 'Leeef Reader'
      const saved = await saveTextExport(
        safeExportFilename(title, format),
        excerptExportContent(selected, format),
      )
      if (saved) toast.success(t('library.toast.excerptsExported'))
    } catch (cause) {
      toast.error(t('library.toast.exportFailed', { error: String(cause) }))
    } finally {
      setExporting(false)
    }
  }

  const copyExcerpt = async (item: Excerpt) => {
    const text = item.note?.trim()
      ? t('notes.copyWithNote', { quote: item.quote, note: item.note.trim() })
      : item.quote
    try {
      await navigator.clipboard.writeText(text)
      toast.success(t('notes.toast.copiedToClipboard'))
    } catch {
      toast.error(t('reader.view.copyFailed'))
    }
  }

  const openEditor = (item: Excerpt) => {
    setEditing({
      id: item.id,
      quote: item.quote,
      note: item.note ?? '',
      color: item.color || DEFAULT_COLOR,
    })
  }

  const handleSaveEdit = async () => {
    if (!editing || savingEdit) return
    if (!editing.quote.trim()) {
      toast.error(t('notes.toast.quoteRequired'))
      return
    }
    setSavingEdit(true)
    try {
      await api.updateExcerpt({
        id: editing.id,
        quote: editing.quote,
        note: editing.note.trim() || undefined,
        color: editing.color,
      })
      const next = await fetchExcerpts({ force: true })
      setItems(next)
      setEditing(null)
      toast.success(t('notes.toast.updated'))
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setSavingEdit(false)
    }
  }

  const handleDeleteConfirmed = async () => {
    if (!deleteTarget) return
    try {
      await api.deleteExcerpt(deleteTarget.id)
      const next = await fetchExcerpts({ force: true })
      setItems(next)
      setDeleteTarget(null)
      toast.success(t('notes.toast.deleted'))
    } catch (e) {
      toast.error(String(e))
    }
  }

  const resetFilters = () => {
    setQuery('')
    setSelectedColor('all')
    setNoteFilter('all')
    setSortOrder('book')
  }

  const exportTargetDocs = activeSummary
    ? allDocumentsForBook(activeSummary.bookId)
    : !showingMobileBookList && hasSearchOrFilters
      ? documents
      : allDocumentsForBook()

  const exportScopeKind: 'book' | 'filtered' | 'all' = activeSummary
    ? 'book'
    : !showingMobileBookList && hasSearchOrFilters
      ? 'filtered'
      : 'all'

  if (!loaded && items.length === 0 && !activeSummary) {
    return (
      <main aria-busy="true" aria-label={t('notes.loading.aria')} className="min-h-full">
        <div
          data-tauri-drag-region={macDesktop ? '' : undefined}
          className="sticky top-0 z-30 border-b border-black/[0.06] bg-background/72 shadow-[0_1px_12px_-4px_rgba(20,24,36,0.06),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/[0.08] dark:bg-background/68 dark:shadow-[0_1px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]"
        >
          <div
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className={cn(
              'mx-auto flex min-h-[58px] max-w-5xl items-center gap-1 py-2.5 pr-4 md:py-3 md:pr-8',
              macDesktop ? 'pl-[5.25rem] xl:pl-8' : 'pl-4 md:pl-8',
            )}
          >
            {onBack ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
                  onClick={onBack}
                  aria-label={t('notes.header.backToLibraryAria')}
                >
                  <ArrowLeft className="size-4" />
                  <span>{t('library.header.title')}</span>
                </Button>
                <span className="shrink-0 text-muted-foreground/50">/</span>
              </>
            ) : null}
            <h1
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className="font-heading text-lg font-semibold tracking-tight md:text-xl"
            >
              {t('notes.header.title')}
            </h1>
          </div>
        </div>
        <div className="mx-auto max-w-5xl px-4 pt-4 pb-10 md:px-8">
          <div className="grid gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
            <div className="hidden space-y-2.5 md:block" aria-hidden="true">
              {Array.from({ length: 6 }, (_, index) => (
                <Skeleton key={index} className="h-14 w-full rounded-xl bg-muted/65" />
              ))}
            </div>
            <div className="space-y-3" aria-hidden="true">
              {Array.from({ length: 5 }, (_, index) => (
                <Skeleton
                  key={index}
                  className="h-20 w-full rounded-2xl bg-muted/65 md:h-28"
                />
              ))}
            </div>
          </div>
        </div>
      </main>
    )
  }

  if (items.length === 0 && !activeSummary) {
    return (
      <main className="flex min-h-full flex-col">
        <div
          data-tauri-drag-region={macDesktop ? '' : undefined}
          className="sticky top-0 z-30 border-b border-black/[0.06] bg-background/72 shadow-[0_1px_12px_-4px_rgba(20,24,36,0.06),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/[0.08] dark:bg-background/68 dark:shadow-[0_1px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]"
        >
          <div
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className={cn(
              'mx-auto flex min-h-[58px] max-w-3xl items-center gap-1 py-2.5 pr-4 md:py-3 md:pr-8',
              macDesktop ? 'pl-[5.25rem] lg:pl-8' : 'pl-4 md:pl-8',
            )}
          >
            {onBack ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
                  onClick={onBack}
                  aria-label={t('notes.header.backToLibraryAria')}
                >
                  <ArrowLeft className="size-4" />
                  <span>{t('library.header.title')}</span>
                </Button>
                <span className="shrink-0 text-muted-foreground/50">/</span>
              </>
            ) : null}
            <h1
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className="font-heading text-lg font-semibold tracking-tight md:text-xl"
            >
              {t('notes.header.title')}
            </h1>
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-16 text-center">
          <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-muted/60 text-muted-foreground shadow-inner">
            <StickyNote className="size-8 stroke-[1.5]" />
          </div>
          <h2 className="mb-1 text-base font-semibold">{t('notes.empty.title')}</h2>
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
            {t('notes.empty.desc')}
          </p>
        </div>
      </main>
    )
  }

  const exportMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={exporting || exportTargetDocs.length === 0}>
          <Download className="size-3.5" />
          {t('notes.export.button')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={() => void exportDocuments(exportTargetDocs, 'markdown')}>
          {exportScopeKind === 'book'
            ? t('notes.export.bookMarkdown')
            : exportScopeKind === 'filtered'
              ? t('notes.export.filteredMarkdown')
              : t('notes.export.allMarkdown')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void exportDocuments(exportTargetDocs, 'txt')}>
          {exportScopeKind === 'book'
            ? t('notes.export.bookTxt')
            : exportScopeKind === 'filtered'
              ? t('notes.export.filteredTxt')
              : t('notes.export.allTxt')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const renderBookListRows = (list: BookSummary[], clearQueryOnOpen = false) => (
    <div className="divide-y divide-border/45 overflow-hidden rounded-2xl border border-border/55 bg-card/85 shadow-2xs">
      {list.map((summary) => (
        <button
          key={summary.bookId}
          type="button"
          onClick={() => setSelectedScope(summary.bookId, { clearQuery: clearQueryOnOpen })}
          className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/35 active:bg-muted/50 cursor-pointer"
        >
          <BookMiniCover book={summary.book} size="list" />
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 font-heading text-[15px] font-semibold leading-snug text-foreground">
              {summary.title}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
              {summary.author ? (
                <>
                  <span className="max-w-36 truncate">{summary.author}</span>
                  <span aria-hidden="true">·</span>
                </>
              ) : null}
              <span>{t('notes.count.excerpts', { count: summary.totalCount })}</span>
              {summary.noteCount > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{t('notes.count.notes', { count: summary.noteCount })}</span>
                </>
              ) : null}
              {summary.latestDate ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{summary.latestDate}</span>
                </>
              ) : null}
            </div>
          </div>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground/55" />
        </button>
      ))}
    </div>
  )

  const renderExcerptSections = (showBookHeaders: boolean, clearQueryOnBookOpen = false) => (
    <div className="space-y-7">
      {slicedDocuments.items.map(({ document, visibleExcerpts }) => {
        const summary = summaryById.get(document.bookId)
        const hasBook = Boolean(summary?.book)
        const groupByChapter =
          sortOrder === 'book' &&
          visibleExcerpts.some((item) => Boolean(excerptChapterTitle(item)))
        const hasNestedChapters =
          groupByChapter && hasNestedExcerptChapters(visibleExcerpts)

        return (
          <section key={document.bookId}>
            {showBookHeaders ? (
              <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedScope(document.bookId, { clearQuery: clearQueryOnBookOpen })
                  }
                  className="group/book flex min-w-0 items-center gap-2.5 text-left cursor-pointer"
                >
                  <BookMiniCover book={summary?.book} size="xs" />
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <h3 className="truncate font-heading text-sm font-semibold transition-colors group-hover/book:text-primary">
                      {document.title}
                    </h3>
                    {document.author ? (
                      <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                        · {document.author}
                      </span>
                    ) : null}
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      ({document.excerpts.length})
                    </span>
                  </div>
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover/book:translate-x-0.5 group-hover/book:text-primary" />
                </button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="shrink-0 text-muted-foreground hover:text-foreground"
                      aria-label={t('library.menu.moreActionsForBook', { title: document.title })}
                    >
                      <MoreHorizontal className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem
                      onSelect={() =>
                        setSelectedScope(document.bookId, { clearQuery: clearQueryOnBookOpen })
                      }
                    >
                      {t('notes.bookMenu.onlyThisBook')}
                    </DropdownMenuItem>
                    {hasBook ? (
                      <DropdownMenuItem onSelect={() => onOpenBook(document.bookId)}>
                        <BookOpen />
                        {t('notes.bookMenu.openBook')}
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={exporting}
                      onSelect={() => void exportDocuments([document], 'markdown')}
                    >
                      <Download />
                      {t('library.menu.exportMarkdown')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={exporting}
                      onSelect={() => void exportDocuments([document], 'txt')}
                    >
                      <Download />
                      {t('library.menu.exportTxt')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : null}

            <div className="divide-y divide-border/45 overflow-hidden rounded-2xl border border-border/55 bg-card/85 shadow-2xs">
              {visibleExcerpts.map((item, index) => {
                const chapterTitle = excerptChapterTitle(item)
                const headings = groupByChapter
                  ? excerptChapterHeadings(visibleExcerpts, index)
                  : []
                return (
                  <Fragment key={item.id}>
                    {headings.map((heading) => (
                      <div
                        key={`${heading.level}:${heading.label}`}
                        className={cn(
                          'text-xs',
                          heading.level === 0
                            ? hasNestedChapters
                              ? 'bg-muted/50 px-5 py-2 font-semibold text-foreground/85 sm:px-6'
                              : 'bg-muted/35 px-5 py-2 font-medium text-muted-foreground sm:px-6'
                            : 'bg-muted/25 py-1.5 pr-5 pl-7 font-medium text-muted-foreground sm:pr-6 sm:pl-8',
                        )}
                      >
                        {heading.label}
                      </div>
                    ))}
                    <article className="group px-5 py-5 transition-colors hover:bg-muted/25 sm:px-6">
                      <div className="flex gap-3.5">
                        <span
                          aria-hidden="true"
                          className="my-1 w-[3px] shrink-0 rounded-full"
                          style={{ backgroundColor: item.color || 'var(--highlight-gold)' }}
                        />
                        <blockquote className="min-w-0 flex-1 font-serif text-[15.5px] leading-[1.8] text-foreground whitespace-pre-wrap break-words">
                          {item.quote}
                        </blockquote>
                      </div>

                      {item.note ? (
                        <p className="mt-3 ml-4 rounded-xl border border-border/40 bg-muted/35 px-3.5 py-2.5 text-[13.5px] leading-relaxed text-foreground/85 whitespace-pre-wrap break-words">
                          {item.note}
                        </p>
                      ) : null}

                      <div className="mt-3 ml-4 flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                          {!groupByChapter && chapterTitle ? (
                            <>
                              <span className="truncate">{chapterTitle}</span>
                              <span aria-hidden="true">·</span>
                            </>
                          ) : null}
                          <time className="shrink-0 tabular-nums">
                            {excerptDate(item.createdAt)}
                          </time>
                        </div>

                        <div className="flex shrink-0 items-center gap-0.5 md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                          {hasBook ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              className="text-muted-foreground hover:text-foreground"
                              onClick={() =>
                                onOpenBook(
                                  item.bookId,
                                  item.locator,
                                  createExcerptNav(document.excerpts, index, 'close'),
                                )
                              }
                            >
                              <BookOpen className="size-3" />
                              {t('notes.item.locateShort')}
                            </Button>
                          ) : null}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                className="text-muted-foreground hover:text-foreground"
                                aria-label={t('notes.item.actionsAria')}
                              >
                                <MoreHorizontal className="size-3.5" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-40">
                              <DropdownMenuItem onSelect={() => openEditor(item)}>
                                <Pencil />
                                {t('common.edit')}
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => void copyExcerpt(item)}>
                                <Copy />
                                {t('common.copy')}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() =>
                                  setSharingQuote({
                                    quote: item.quote,
                                    note: item.note,
                                    bookTitle: document.title,
                                    author: document.author,
                                    chapter: item.chapter?.title,
                                    color: item.color || DEFAULT_COLOR,
                                  })
                                }
                              >
                                <ImageIcon />
                                {t('notes.item.shareCard')}
                              </DropdownMenuItem>
                              {hasBook ? (
                                <DropdownMenuItem
                                  onSelect={() =>
                                    onOpenBook(
                                      item.bookId,
                                      item.locator,
                                      createExcerptNav(document.excerpts, index, 'close'),
                                    )
                                  }
                                >
                                  <BookOpen />
                                  {t('notes.item.locateReading')}
                                </DropdownMenuItem>
                              ) : null}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onSelect={() => setDeleteTarget(item)}
                              >
                                <Trash2 />
                                {t('common.delete')}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    </article>
                  </Fragment>
                )
              })}
            </div>
          </section>
        )
      })}

      {slicedDocuments.remainingCount > 0 ? (
        <div className="flex justify-center pt-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-full px-5"
            onClick={() => setVisibleLimit((limit) => limit + EXCERPT_PAGE_SIZE)}
          >
            {t('notes.list.loadMore', { count: slicedDocuments.remainingCount })}
          </Button>
        </div>
      ) : null}
    </div>
  )

  return (
    <main
      ref={mainRef}
      className="flex min-h-full flex-col md:h-full md:flex-row md:overflow-hidden"
    >
      {/* Desktop Book Sidebar */}
      {isDesktop ? (
        <aside
          aria-label={t('notes.sidebar.aria')}
          className="flex w-64 shrink-0 flex-col border-r border-border/55 bg-sidebar/45 lg:w-72"
        >
          {macDesktop ? (
            <div data-tauri-drag-region="" className="h-7 shrink-0 select-none" aria-hidden="true" />
          ) : null}
          <div
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className="flex min-h-[52px] shrink-0 items-center justify-between gap-2 border-b border-border/45 px-4 py-2"
          >
            <div
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className="flex min-w-0 items-center gap-1"
            >
              {onBack ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
                    onClick={onBack}
                    aria-label={t('notes.header.backToLibraryAria')}
                  >
                    <ArrowLeft className="size-4" />
                    <span>{t('library.header.title')}</span>
                  </Button>
                  <span className="shrink-0 text-muted-foreground/50">/</span>
                </>
              ) : null}
              <h1
                data-tauri-drag-region={macDesktop ? '' : undefined}
                className="font-heading shrink-0 text-lg font-semibold tracking-tight"
              >
                {t('notes.header.title')}
              </h1>
            </div>
            <span
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className="truncate text-xs text-muted-foreground tabular-nums"
            >
              {t('notes.count.booksAndItems', {
                books: bookSummaries.length,
                items: items.length,
              })}
            </span>
          </div>

          {bookSummaries.length > 5 ? (
            <div className="px-3 pt-2.5 pb-1">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground/75" />
                <Input
                  className="h-8 rounded-lg border-border/60 bg-background/70 pr-7 pl-8 text-xs shadow-none"
                  value={sidebarBookQuery}
                  onChange={(event) => setSidebarBookQuery(event.target.value)}
                  placeholder={t('notes.sidebar.filterBooksPlaceholder')}
                  aria-label={t('notes.sidebar.filterBooksAria')}
                />
                {sidebarBookQuery ? (
                  <button
                    type="button"
                    aria-label={t('notes.sidebar.clearBookFilterAria')}
                    onClick={() => setSidebarBookQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <nav className="flex-1 overflow-y-auto px-2.5 pt-2.5 pb-4">
            <button
              type="button"
              onClick={() => setSelectedScope('all', { clearQuery: Boolean(activeBookId) })}
              aria-current={!activeBookId ? 'true' : undefined}
              className={cn(
                'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer',
                !activeBookId
                  ? 'bg-accent font-medium text-accent-foreground'
                  : 'text-foreground/85 hover:bg-muted/60',
              )}
            >
              <div className="grid h-10 w-7 shrink-0 place-items-center rounded-[3px] bg-muted/80 text-muted-foreground ring-1 ring-inset ring-border/60">
                <Layers className="size-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{t('notes.sidebar.allExcerpts')}</div>
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  {t('notes.count.books', { count: bookSummaries.length })}
                </div>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {items.length}
              </span>
            </button>

            <div className="mt-4 mb-1.5 flex items-center justify-between gap-2 px-2.5">
              <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                {t('notes.sidebar.booksHeading', { count: sidebarBooks.length })}
              </span>
              <Select
                value={bookSortOrder}
                onValueChange={(value) => setBookSortOrder(value as BookSortOrder)}
              >
                <SelectTrigger
                  className="h-6 w-auto gap-1 border-transparent bg-transparent px-1.5 text-[11px] text-muted-foreground shadow-none hover:bg-muted/60 hover:text-foreground"
                  aria-label={t('notes.sidebar.bookSortAria')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="recent">{t('notes.sidebar.sortRecent')}</SelectItem>
                  <SelectItem value="count">{t('notes.sidebar.sortMostCount')}</SelectItem>
                  <SelectItem value="title">{t('notes.sidebar.sortTitle')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {sidebarBooks.length === 0 ? (
              <p className="px-2.5 py-6 text-center text-xs text-muted-foreground">
                {t('notes.sidebar.noMatchedBooks')}
              </p>
            ) : (
              <ul className="space-y-1">
                {sidebarBooks.map((summary) => {
                  const active = activeBookId === summary.bookId
                  return (
                    <li key={summary.bookId}>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedScope(summary.bookId, {
                            clearQuery: activeBookId !== summary.bookId,
                          })
                        }
                        aria-current={active ? 'true' : undefined}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer',
                          active
                            ? 'bg-accent font-medium text-accent-foreground'
                            : 'text-foreground/85 hover:bg-muted/60',
                        )}
                      >
                        <BookMiniCover book={summary.book} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm leading-snug">{summary.title}</div>
                          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            {summary.author ||
                              (summary.noteCount > 0
                                ? t('notes.count.thoughts', { count: summary.noteCount })
                                : t('notes.header.title'))}
                          </div>
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {summary.totalCount}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </nav>
        </aside>
      ) : null}

      {/* Mobile Book List Landing View */}
      {showingMobileBookList ? (
        <div className="min-w-0 flex-1">
          <div
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className="sticky top-0 z-30 border-b border-black/[0.06] bg-background/72 shadow-[0_1px_12px_-4px_rgba(20,24,36,0.06),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/[0.08] dark:bg-background/68 dark:shadow-[0_1px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]"
          >
            <div className="mx-auto max-w-3xl space-y-2.5 px-4 py-2.5">
              <header
                data-tauri-drag-region={macDesktop ? '' : undefined}
                className={cn(
                  'flex items-center justify-between gap-3',
                  macDesktop && 'pl-[4.25rem]',
                )}
              >
                <div className="flex min-w-0 items-center gap-1">
                  {onBack ? (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
                        onClick={onBack}
                        aria-label={t('notes.header.backToLibraryAria')}
                      >
                        <ArrowLeft className="size-4" />
                        <span>{t('library.header.title')}</span>
                      </Button>
                      <span className="shrink-0 text-muted-foreground/50">/</span>
                    </>
                  ) : null}
                  <div className="flex min-w-0 items-baseline gap-2">
                    <h1 className="font-heading shrink-0 text-lg font-semibold tracking-tight">
                      {t('notes.header.title')}
                    </h1>
                    <p className="truncate text-xs text-muted-foreground tabular-nums">
                      {t('notes.count.booksAndItems', {
                        books: bookSummaries.length,
                        items: items.length,
                      })}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {onOpenAi ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('drawer.aiAssistant')}
                      title={t('drawer.aiAssistant')}
                      onClick={onOpenAi}
                    >
                      <Sparkles className="size-4" />
                    </Button>
                  ) : null}
                  {exportMenu}
                </div>
              </header>

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground/80" />
                <Input
                  className="h-8.5 rounded-full border-border/60 bg-card/85 pr-8 pl-8.5 text-sm shadow-2xs"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('notes.mobile.searchPlaceholder')}
                  aria-label={t('notes.mobile.searchAria')}
                />
                {query ? (
                  <button
                    type="button"
                    aria-label={t('library.header.clearSearchAria')}
                    onClick={() => setQuery('')}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="mx-auto max-w-3xl px-4 pt-3.5 pb-10">

            {normalizedQuery ? (
              mobileSearchBooks.length === 0 && documents.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 px-4 py-16 text-center">
                  <h2 className="mb-1 text-sm font-semibold">{t('notes.mobile.noMatchesTitle')}</h2>
                  <p className="mb-4 max-w-xs text-xs leading-relaxed text-muted-foreground">
                    {t('notes.mobile.noMatchesDesc')}
                  </p>
                  <Button type="button" size="sm" variant="outline" onClick={() => setQuery('')}>
                    {t('notes.mobile.clearSearch')}
                  </Button>
                </div>
              ) : (
                <div className="space-y-6">
                  {mobileSearchBooks.length > 0 ? (
                    <section aria-label={t('notes.mobile.relatedBooks')}>
                      <h2 className="mb-2 px-1 text-xs font-medium text-muted-foreground tabular-nums">
                        {t('notes.mobile.relatedBooksCount', { count: mobileSearchBooks.length })}
                      </h2>
                      {renderBookListRows(mobileSearchBooks, true)}
                    </section>
                  ) : null}

                  {documents.length > 0 ? (
                    <section aria-label={t('notes.mobile.relatedExcerpts')}>
                      <h2 className="mb-2 px-1 text-xs font-medium text-muted-foreground tabular-nums">
                        {t('notes.mobile.relatedExcerptsCount', { count: visible.length })}
                      </h2>
                      {renderExcerptSections(true, true)}
                    </section>
                  ) : null}
                </div>
              )
            ) : (
              <div>
                <div className="mb-2.5 flex items-center justify-between gap-2 px-0.5">
                  <Select
                    value={bookSortOrder}
                    onValueChange={(value) => setBookSortOrder(value as BookSortOrder)}
                  >
                    <SelectTrigger
                      className="h-8 w-auto gap-1.5 border-transparent bg-transparent px-1.5 text-xs font-medium text-muted-foreground shadow-none hover:bg-muted/60 hover:text-foreground"
                      aria-label={t('notes.sidebar.bookSortAria')}
                    >
                      <ArrowUpDown className="size-3.5" />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="start">
                      <SelectItem value="recent">{t('notes.sidebar.sortRecent')}</SelectItem>
                      <SelectItem value="count">{t('notes.sidebar.sortMostCount')}</SelectItem>
                      <SelectItem value="title">{t('notes.sidebar.sortTitle')}</SelectItem>
                    </SelectContent>
                  </Select>

                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="gap-1 text-muted-foreground hover:text-foreground"
                    onClick={() => setSelectedScope('all', { clearQuery: true })}
                  >
                    <Layers className="size-3.5" />
                    {t('notes.sidebar.allExcerpts')}
                    <ChevronRight className="size-3.5" />
                  </Button>
                </div>

                {renderBookListRows(bookSummaries, true)}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Detail Content (Desktop Right Pane or Mobile Book / All-Excerpts Detail) */
        <div ref={desktopContentRef} className="min-w-0 flex-1 md:overflow-y-auto">
          <div
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className="sticky top-0 z-30 border-b border-black/[0.06] bg-background/72 shadow-[0_1px_12px_-4px_rgba(20,24,36,0.06),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/[0.08] dark:bg-background/68 dark:shadow-[0_1px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]"
          >
            <div
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className="mx-auto flex min-h-[58px] max-w-3xl flex-col justify-center px-4 py-2.5 md:px-8 md:py-3"
            >
              {/* Mobile Top Back Bar */}
              {!isDesktop ? (
                <div
                  data-tauri-drag-region={macDesktop ? '' : undefined}
                  className={cn(
                    'mb-2 flex items-center justify-between gap-2',
                    macDesktop && 'pl-[4.25rem]',
                  )}
                >
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="-ml-2.5 h-8 gap-1 px-2 text-muted-foreground hover:text-foreground"
                    onClick={() => setSelectedScope(null, { clearQuery: true })}
                  >
                    <ChevronLeft className="size-4" />
                    {t('notes.header.title')}
                  </Button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {activeSummary?.book ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenBook(activeSummary.bookId)}
                      >
                        <BookOpen className="size-3.5" />
                        {t('notes.mobile.readButton')}
                      </Button>
                    ) : null}
                    {onOpenAi ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('drawer.aiAssistant')}
                        title={t('drawer.aiAssistant')}
                        onClick={onOpenAi}
                      >
                        <Sparkles className="size-4" />
                      </Button>
                    ) : null}
                    {exportMenu}
                  </div>
                </div>
              ) : null}

              <header
                data-tauri-drag-region={macDesktop ? '' : undefined}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-x-3 gap-y-2',
                  activeSummary ? 'lg:flex-nowrap' : 'md:flex-nowrap',
                )}
              >
                {activeSummary ? (
                  <div
                    data-tauri-drag-region={macDesktop ? '' : undefined}
                    className="flex min-w-0 flex-1 items-center gap-2.5"
                  >
                    <BookMiniCover book={activeSummary.book} size={isDesktop ? 'xs' : 'sm'} />
                    <div
                      data-tauri-drag-region={macDesktop ? '' : undefined}
                      className="min-w-0"
                    >
                      <h2
                        data-tauri-drag-region={macDesktop ? '' : undefined}
                        className="font-heading truncate text-sm font-semibold leading-tight sm:text-base"
                      >
                        {activeSummary.title}
                      </h2>
                      <p
                        data-tauri-drag-region={macDesktop ? '' : undefined}
                        className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground tabular-nums"
                      >
                        {activeSummary.author ? `${activeSummary.author} · ` : ''}
                        {t('notes.count.excerpts', { count: activeSummary.totalCount })}
                        {activeSummary.noteCount > 0
                          ? ` · ${t('notes.count.notes', { count: activeSummary.noteCount })}`
                          : ''}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div
                    data-tauri-drag-region={macDesktop ? '' : undefined}
                    className="flex min-w-0 items-baseline gap-2 md:flex-1"
                  >
                    <h2
                      data-tauri-drag-region={macDesktop ? '' : undefined}
                      className="font-heading shrink-0 text-lg font-semibold tracking-tight md:text-xl"
                    >
                      {t('notes.sidebar.allExcerpts')}
                    </h2>
                    {!isDesktop ? (
                      <span className="truncate text-xs text-muted-foreground tabular-nums">
                        {t('notes.count.booksAndExcerpts', {
                          books: bookSummaries.length,
                          items: items.length,
                        })}
                      </span>
                    ) : null}
                  </div>
                )}

                <div
                  className={cn(
                    'order-last flex w-full min-w-0 items-center gap-1.5',
                    activeSummary
                      ? 'lg:order-0 lg:w-48 xl:w-60'
                      : 'md:order-0 md:w-52 lg:w-68',
                  )}
                >
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground/80" />
                    <Input
                      className="h-8.5 rounded-full border-border/60 bg-card/85 pr-8 pl-8.5 text-sm shadow-2xs"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={
                        activeSummary
                          ? t('notes.detail.searchInBookPlaceholder')
                          : t('notes.detail.searchAllPlaceholder')
                      }
                      aria-label={t('notes.detail.searchAria')}
                    />
                    {query ? (
                      <button
                        type="button"
                        aria-label={t('library.header.clearSearchAria')}
                        onClick={() => setQuery('')}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant={filtersOpen || filtersActive ? 'secondary' : 'outline'}
                    className="relative size-8.5 shrink-0 rounded-full border-border/60 bg-card/85 shadow-2xs"
                    aria-expanded={filtersOpen}
                    aria-controls="notes-filters"
                    title={t('notes.detail.filterAndSort')}
                    onClick={() => setFiltersOpen((open) => !open)}
                  >
                    <SlidersHorizontal className="size-3.5" />
                    <span className="sr-only">
                      {filtersOpen
                        ? t('library.header.collapseFilters')
                        : t('notes.detail.filterAndSort')}
                    </span>
                    {filtersActive ? (
                      <span
                        className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-highlight-gold"
                        aria-hidden
                      />
                    ) : null}
                  </Button>
                </div>

                {isDesktop ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    {activeSummary?.book ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenBook(activeSummary.bookId)}
                      >
                        <BookOpen className="size-3.5" />
                        {t('notes.bookMenu.openBook')}
                      </Button>
                    ) : null}
                    {onOpenAi ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('drawer.aiAssistant')}
                        title={t('drawer.aiAssistant')}
                        onClick={onOpenAi}
                      >
                        <Sparkles className="size-4" />
                      </Button>
                    ) : null}
                    {exportMenu}
                  </div>
                ) : null}
              </header>

              {/* Collapsible Filter Strip */}
              {filtersOpen ? (
                <div
                  id="notes-filters"
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/80 px-3 py-2 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      size="sm"
                      spacing={0}
                      value={noteFilter}
                      onValueChange={(value) => {
                        if (value === 'all' || value === 'with-note') setNoteFilter(value)
                      }}
                      aria-label={t('notes.filter.recordTypeAria')}
                    >
                      <ToggleGroupItem value="all" className="h-7 px-2.5 text-xs">
                        {t('notes.filter.all')}
                      </ToggleGroupItem>
                      <ToggleGroupItem value="with-note" className="h-7 px-2.5 text-xs">
                        {t('notes.filter.withNoteOnly')}
                      </ToggleGroupItem>
                    </ToggleGroup>

                    <div
                      className="flex items-center gap-1.5"
                      role="group"
                      aria-label={t('notes.filter.colorGroupAria')}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedColor('all')}
                        aria-pressed={selectedColor === 'all'}
                        title={t('notes.filter.allColorsTitle')}
                        className={cn(
                          'h-6 rounded-full border px-2 text-[11px] transition-colors cursor-pointer',
                          selectedColor === 'all'
                            ? 'border-foreground/30 bg-secondary font-medium text-foreground'
                            : 'border-border/70 text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {t('notes.filter.allColorsShort')}
                      </button>
                      {HIGHLIGHT_COLORS.map(({ id, label }) => {
                        const active = selectedColor === id
                        const colorTitle = t('notes.filter.colorHighlight', { color: label })
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setSelectedColor(active ? 'all' : id)}
                            aria-label={colorTitle}
                            aria-pressed={active}
                            title={colorTitle}
                            className="grid size-6 place-items-center rounded-full transition-colors hover:bg-muted cursor-pointer"
                          >
                            <span
                              className={cn(
                                'block size-3.5 rounded-full transition-transform',
                                active &&
                                  'scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-card',
                              )}
                              style={{ backgroundColor: id }}
                            />
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Select
                      value={sortOrder}
                      onValueChange={(value) => setSortOrder(value as SortOrder)}
                    >
                      <SelectTrigger
                        className="h-7 w-36 text-xs"
                        aria-label={t('notes.filter.sortAria')}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="book">{t('notes.filter.sortByChapter')}</SelectItem>
                        <SelectItem value="newest">{t('notes.filter.sortNewest')}</SelectItem>
                        <SelectItem value="oldest">{t('notes.filter.sortOldest')}</SelectItem>
                      </SelectContent>
                    </Select>
                    {filtersActive ? (
                      <Button type="button" size="xs" variant="ghost" onClick={resetFilters}>
                        {t('library.filter.reset')}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : hasSearchOrFilters ? (
                <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {t('notes.filter.matchedRecords', { count: visible.length })}
                  </span>
                  <Button type="button" size="xs" variant="ghost" onClick={resetFilters}>
                    {t('notes.filter.clearFilters')}
                  </Button>
                </div>
              ) : null}
            </div>
          </div>

          <div className="mx-auto max-w-3xl px-4 pt-4 pb-10 md:px-8 md:pt-5 md:pb-12">

            {/* Excerpt List */}
            {documents.length === 0 ? (
              activeSummary && activeSummary.totalCount === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 px-4 py-16 text-center">
                  <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-muted/60 text-muted-foreground">
                    <StickyNote className="size-6 stroke-[1.5]" />
                  </div>
                  <h3 className="mb-1 text-sm font-semibold">{t('notes.emptyBook.title')}</h3>
                  <p className="mb-4 max-w-xs text-xs leading-relaxed text-muted-foreground">
                    {t('notes.emptyBook.desc')}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {activeSummary.book ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => onOpenBook(activeSummary.bookId)}
                      >
                        <BookOpen className="size-3.5" />
                        {t('notes.bookMenu.openBook')}
                      </Button>
                    ) : null}
                    {items.length > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedScope(isDesktop ? 'all' : null, { clearQuery: true })}
                      >
                        {isDesktop
                          ? t('notes.emptyBook.viewAllExcerpts')
                          : t('notes.emptyBook.backToBookList')}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 px-4 py-16 text-center">
                  <h3 className="mb-1 text-sm font-semibold">{t('notes.noMatches.title')}</h3>
                  <p className="mb-4 max-w-xs text-xs leading-relaxed text-muted-foreground">
                    {t('notes.noMatches.desc')}
                  </p>
                  <Button type="button" size="sm" variant="outline" onClick={resetFilters}>
                    {t('notes.filter.clearFilters')}
                  </Button>
                </div>
              )
            ) : (
              renderExcerptSections(!activeBookId, true)
            )}
          </div>
        </div>
      )}

      {/* Edit Excerpt Dialog */}
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open && !savingEdit) setEditing(null)
        }}
      >
        <DialogContent>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void handleSaveEdit()
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('notes.editDialog.title')}</DialogTitle>
              <DialogDescription>{t('notes.editDialog.desc')}</DialogDescription>
            </DialogHeader>
            {editing ? (
              <div className="grid gap-4 py-4">
                <div className="grid gap-1.5">
                  <Label>{t('notes.editDialog.colorLabel')}</Label>
                  <div
                    className="flex items-center gap-2"
                    role="group"
                    aria-label={t('notes.editDialog.pickColorAria')}
                  >
                    {HIGHLIGHT_COLORS.map(({ id, label }) => {
                      const active = editing.color === id
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-label={label}
                          aria-pressed={active}
                          title={label}
                          onClick={() => setEditing({ ...editing, color: id })}
                          className="grid size-8 place-items-center rounded-lg transition-colors hover:bg-muted cursor-pointer"
                        >
                          <span
                            className={cn(
                              'block size-4.5 rounded-full',
                              active && 'ring-2 ring-foreground ring-offset-2 ring-offset-background',
                            )}
                            style={{ backgroundColor: id }}
                          />
                        </button>
                      )
                    })}
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-excerpt-quote">{t('notes.editDialog.quoteLabel')}</Label>
                  <Textarea
                    id="edit-excerpt-quote"
                    value={editing.quote}
                    onChange={(event) => setEditing({ ...editing, quote: event.target.value })}
                    rows={4}
                    className="font-serif text-sm leading-relaxed"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-excerpt-note">{t('notes.editDialog.noteLabel')}</Label>
                  <Textarea
                    id="edit-excerpt-note"
                    value={editing.note}
                    onChange={(event) => setEditing({ ...editing, note: event.target.value })}
                    rows={3}
                    placeholder={t('notes.editDialog.notePlaceholder')}
                    className="text-sm leading-relaxed"
                  />
                </div>
              </div>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={savingEdit}
                onClick={() => setEditing(null)}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Excerpt Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('notes.deleteDialog.title')}</DialogTitle>
            <DialogDescription>{t('notes.deleteDialog.desc')}</DialogDescription>
          </DialogHeader>
          {deleteTarget ? (
            <blockquote className="line-clamp-3 border-l-2 border-border pl-3 font-serif text-sm text-muted-foreground">
              {deleteTarget.quote}
            </blockquote>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" onClick={() => void handleDeleteConfirmed()}>
              {t('library.deleteDialog.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <QuoteShareDialog data={sharingQuote} onClose={() => setSharingQuote(null)} />
    </main>
  )
}
