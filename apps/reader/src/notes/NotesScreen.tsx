import { Fragment, useEffect, useMemo, useState } from 'react'
import {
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
  StickyNote,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, type Book, type Excerpt } from '../api'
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
  excerptChapterGroupKey,
  excerptChapterTitle,
  type ExcerptSortOrder,
} from '../lib/excerptOrder'
import {
  excerptDate,
  excerptExportContent,
  excerptTimestamp,
  safeExportFilename,
  type BookExcerptDocument,
  type ExcerptExportFormat,
} from './exportExcerpts'
import { saveTextExport } from './saveExport'
import { QuoteShareDialog, type QuoteCardData } from './QuoteShareDialog'
import { createExcerptNav, type ExcerptNavState } from '../reader/excerptNav'

type Props = {
  initialBookId?: string
  onSelectedBookChange?: (bookId: string | undefined) => void
  onOpenBook: (bookId: string, locator?: string, excerptNav?: ExcerptNavState | null) => void
}

type SortOrder = ExcerptSortOrder
type NoteFilter = 'all' | 'with-note'

type BookSummary = {
  bookId: string
  title: string
  author?: string | null
  book?: Book
  totalCount: number
  noteCount: number
  latestAt: number
}

type EditingState = {
  id: string
  quote: string
  note: string
  color: string
}

const DEFAULT_COLOR = DEFAULT_HIGHLIGHT_COLOR

function BookMiniCover({ book, size = 'sm' }: { book?: Book; size?: 'xs' | 'sm' | 'md' }) {
  const sizeClass =
    size === 'md'
      ? 'h-16 w-11 rounded-md shadow-xs'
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
        <BookOpen className={size === 'xs' ? 'size-3' : 'size-3.5'} />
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

export function NotesScreen({ initialBookId, onSelectedBookChange, onOpenBook }: Props) {
  const [initialExcerpts] = useState(() => readCachedExcerpts())
  const [items, setItems] = useState<Excerpt[]>(() => initialExcerpts ?? [])
  const [books, setBooks] = useState<Book[]>(() => readLibrarySnapshot()?.books ?? [])
  const [loaded, setLoaded] = useState(() => initialExcerpts !== null)
  const [query, setQuery] = useState('')
  const [selectedBookId, setSelectedBookIdState] = useState<string>(initialBookId ?? 'all')
  const setSelectedBookId = (next: string) => {
    setSelectedBookIdState(next)
    onSelectedBookChange?.(next === 'all' ? undefined : next)
  }
  const [selectedColor, setSelectedColor] = useState<string>('all')
  const [noteFilter, setNoteFilter] = useState<NoteFilter>('all')
  const [sortOrder, setSortOrder] = useState<SortOrder>('book')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)
  const [editing, setEditing] = useState<EditingState | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Excerpt | null>(null)
  const [sharingQuote, setSharingQuote] = useState<QuoteCardData | null>(null)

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
    setSelectedBookIdState(initialBookId ?? 'all')
  }, [initialBookId])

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

  const bookSummaries = useMemo<BookSummary[]>(() => {
    const grouped = new Map<string, Excerpt[]>()
    for (const item of items) {
      const list = grouped.get(item.bookId)
      if (list) list.push(item)
      else grouped.set(item.bookId, [item])
    }
    return [...grouped.entries()]
      .map(([bookId, excerpts]) => {
        const book = booksById.get(bookId)
        let noteCount = 0
        let latestAt = 0
        for (const excerpt of excerpts) {
          if (excerpt.note?.trim()) noteCount += 1
          const ts = excerptTimestamp(excerpt.createdAt)
          if (ts > latestAt) latestAt = ts
        }
        return {
          bookId,
          title: book?.title ?? excerpts[0]?.bookTitle ?? '未命名书籍',
          author: book?.author,
          book,
          totalCount: excerpts.length,
          noteCount,
          latestAt,
        }
      })
      .sort((a, b) => b.latestAt - a.latestAt || a.title.localeCompare(b.title, 'zh'))
  }, [items, booksById])

  const summaryById = useMemo(
    () => new Map(bookSummaries.map((summary) => [summary.bookId, summary])),
    [bookSummaries],
  )

  const selectedBook = selectedBookId !== 'all' ? booksById.get(selectedBookId) : undefined
  const effectiveBookId =
    selectedBookId !== 'all' && (summaryById.has(selectedBookId) || Boolean(selectedBook))
      ? selectedBookId
      : 'all'
  const activeSummary: BookSummary | null =
    effectiveBookId === 'all'
      ? null
      : (summaryById.get(effectiveBookId) ??
        (selectedBook
          ? {
              bookId: selectedBook.id,
              title: selectedBook.title,
              author: selectedBook.author,
              book: selectedBook,
              totalCount: 0,
              noteCount: 0,
              latestAt: 0,
            }
          : null))

  const filtersActive =
    selectedColor !== 'all' || noteFilter !== 'all' || sortOrder !== 'book'

  const hasSearchOrFilters = Boolean(query.trim()) || selectedColor !== 'all' || noteFilter !== 'all'

  const visible = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return items.filter((item) => {
      if (effectiveBookId !== 'all' && item.bookId !== effectiveBookId) return false
      if (selectedColor !== 'all' && (item.color || DEFAULT_COLOR) !== selectedColor) return false
      if (noteFilter === 'with-note' && !item.note?.trim()) return false
      if (!normalizedQuery) return true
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
  }, [items, effectiveBookId, selectedColor, noteFilter, query, booksById])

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
          title: summary?.title ?? excerpts[0]?.bookTitle ?? '未命名书籍',
          author: summary?.author,
          excerpts: [...excerpts].sort(compareExcerpt),
        }
      })
      .sort((a, b) => {
        const aTime = summaryById.get(a.bookId)?.latestAt ?? 0
        const bTime = summaryById.get(b.bookId)?.latestAt ?? 0
        return bTime - aTime || a.title.localeCompare(b.title, 'zh')
      })
  }, [visible, sortOrder, summaryById])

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
          title: summary?.title ?? excerpts[0]?.bookTitle ?? '未命名书籍',
          author: summary?.author,
          excerpts,
        }
      })
      .sort((a, b) => a.title.localeCompare(b.title, 'zh'))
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
      if (saved) toast.success('书摘已导出')
    } catch (cause) {
      toast.error(`导出失败：${String(cause)}`)
    } finally {
      setExporting(false)
    }
  }

  const copyExcerpt = async (item: Excerpt) => {
    const text = item.note?.trim() ? `${item.quote}\n\n笔记：${item.note.trim()}` : item.quote
    try {
      await navigator.clipboard.writeText(text)
      toast.success('已复制到剪贴板')
    } catch {
      toast.error('复制失败')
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
      toast.error('书摘原文不能为空')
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
      toast.success('已更新')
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
      toast.success('书摘已删除')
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
    : hasSearchOrFilters
      ? documents
      : allDocumentsForBook()

  const exportMenuLabel = activeSummary
    ? '本书'
    : hasSearchOrFilters
      ? '当前筛选'
      : '全部'

  if (!loaded && items.length === 0 && !activeSummary) {
    return (
      <main
        aria-busy="true"
        aria-label="正在加载笔记"
        className="mx-auto max-w-5xl space-y-5 px-5 pt-4 pb-10 md:px-8 md:pt-5"
      >
        <header className="mb-4">
          <h1 className="font-heading text-2xl font-semibold tracking-tight md:text-[1.75rem]">
            笔记
          </h1>
        </header>
        <div className="grid gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
          <div className="hidden space-y-2.5 md:block" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-14 w-full rounded-xl bg-muted/65" />
            ))}
          </div>
          <div className="space-y-3" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-28 w-full rounded-2xl bg-muted/65" />
            ))}
          </div>
        </div>
      </main>
    )
  }

  if (items.length === 0 && !activeSummary) {
    return (
      <main className="mx-auto flex min-h-full max-w-3xl flex-col px-4 pt-4 pb-8">
        <header className="mb-4">
          <h1 className="font-heading text-2xl">笔记</h1>
        </header>
        <div className="flex flex-1 flex-col items-center justify-center px-4 py-16 text-center">
          <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-muted/60 text-muted-foreground shadow-inner">
            <StickyNote className="size-8 stroke-[1.5]" />
          </div>
          <h2 className="mb-1 text-base font-semibold">还没有书摘与笔记</h2>
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
            阅读时选中文字，点击高亮或写批注，就会自动沉淀到这里。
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
          导出
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onSelect={() => void exportDocuments(exportTargetDocs, 'markdown')}>
          导出{exportMenuLabel} Markdown
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void exportDocuments(exportTargetDocs, 'txt')}>
          导出{exportMenuLabel} TXT
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <main className="flex min-h-full flex-col md:h-full md:flex-row md:overflow-hidden">
      {/* Desktop Book Sidebar */}
      <aside
        aria-label="按书籍浏览笔记"
        className="hidden md:flex md:w-64 lg:w-72 shrink-0 flex-col border-r border-border/55 bg-sidebar/45"
      >
        <div className="px-4 pt-5 pb-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">笔记</h1>
          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
            {bookSummaries.length} 本书 · {items.length} 条书摘
          </p>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 pb-4">
          <button
            type="button"
            onClick={() => setSelectedBookId('all')}
            aria-current={effectiveBookId === 'all' ? 'true' : undefined}
            className={cn(
              'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer',
              effectiveBookId === 'all'
                ? 'bg-accent text-accent-foreground font-medium'
                : 'text-foreground/85 hover:bg-muted/60',
            )}
          >
            <div className="grid h-10 w-7 shrink-0 place-items-center rounded-[3px] bg-muted/80 text-muted-foreground ring-1 ring-inset ring-border/60">
              <Layers className="size-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">全部笔记</div>
              <div className="text-[11px] text-muted-foreground tabular-nums">
                {bookSummaries.length} 本书
              </div>
            </div>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {items.length}
            </span>
          </button>

          <div className="mt-4 mb-1.5 px-2.5 text-[11px] font-medium text-muted-foreground">
            书籍 ({bookSummaries.length})
          </div>

          <ul className="space-y-1">
            {bookSummaries.map((summary) => {
              const active = effectiveBookId === summary.bookId
              return (
                <li key={summary.bookId}>
                  <button
                    type="button"
                    onClick={() => setSelectedBookId(summary.bookId)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer',
                      active
                        ? 'bg-accent text-accent-foreground font-medium'
                        : 'text-foreground/85 hover:bg-muted/60',
                    )}
                  >
                    <BookMiniCover book={summary.book} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm leading-snug">{summary.title}</div>
                      <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {summary.author || (summary.noteCount > 0 ? `${summary.noteCount} 条想法` : '书摘')}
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
        </nav>
      </aside>

      {/* Main Notebook Content */}
      <div className="min-w-0 flex-1 md:overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 pt-4 pb-12 md:px-8 md:pt-6">
          {/* Header */}
          {activeSummary ? (
            <header className="mb-5">
              <div className="mb-2 md:hidden">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="-ml-2 text-muted-foreground"
                  onClick={() => setSelectedBookId('all')}
                >
                  <ChevronLeft className="size-3.5" />
                  全部笔记
                </Button>
              </div>
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3.5">
                  <BookMiniCover book={activeSummary.book} size="md" />
                  <div className="min-w-0">
                    <h2 className="font-heading text-xl font-semibold leading-snug break-words">
                      {activeSummary.title}
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                      {activeSummary.author ? `${activeSummary.author} · ` : ''}
                      {activeSummary.totalCount} 条书摘
                      {activeSummary.noteCount > 0 ? ` · ${activeSummary.noteCount} 条笔记` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {activeSummary.book ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenBook(activeSummary.bookId)}
                    >
                      <BookOpen className="size-3.5" />
                      <span className="hidden sm:inline">打开书籍</span>
                    </Button>
                  ) : null}
                  {exportMenu}
                </div>
              </div>
            </header>
          ) : (
            <header className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h1 className="font-heading text-2xl md:hidden">笔记</h1>
                <h2 className="hidden font-heading text-xl font-semibold md:block">全部笔记</h2>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums md:hidden">
                  {bookSummaries.length} 本书 · {items.length} 条书摘
                </p>
              </div>
              {exportMenu}
            </header>
          )}

          {/* Search & Filter Bar */}
          <div className="mb-6 space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground/80" />
                <Input
                  className="h-9 rounded-full border-border/60 bg-card/85 pr-8 pl-8.5 text-sm shadow-2xs"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={activeSummary ? '在当前书中搜索…' : '搜索书摘、笔记或书名…'}
                  aria-label="搜索书摘和笔记"
                />
                {query ? (
                  <button
                    type="button"
                    aria-label="清空搜索"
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
                className="relative size-9 shrink-0 rounded-full border-border/60 bg-card/85 shadow-2xs"
                aria-expanded={filtersOpen}
                aria-controls="notes-filters"
                title="筛选与排序"
                onClick={() => setFiltersOpen((open) => !open)}
              >
                <SlidersHorizontal className="size-3.5" />
                <span className="sr-only">{filtersOpen ? '收起筛选' : '筛选与排序'}</span>
                {filtersActive ? (
                  <span
                    className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-highlight-gold"
                    aria-hidden
                  />
                ) : null}
              </Button>
            </div>

            {/* Mobile horizontal book switcher */}
            {bookSummaries.length > 1 ? (
              <div
                aria-label="按书籍筛选"
                className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:hidden"
              >
                <Button
                  type="button"
                  size="xs"
                  variant={effectiveBookId === 'all' ? 'secondary' : 'outline'}
                  className="shrink-0 rounded-full"
                  onClick={() => setSelectedBookId('all')}
                >
                  全部 ({items.length})
                </Button>
                {bookSummaries.map((summary) => (
                  <Button
                    key={summary.bookId}
                    type="button"
                    size="xs"
                    variant={effectiveBookId === summary.bookId ? 'secondary' : 'outline'}
                    className="max-w-44 shrink-0 rounded-full"
                    onClick={() => setSelectedBookId(summary.bookId)}
                  >
                    <span className="truncate">{summary.title}</span>
                    <span className="text-muted-foreground tabular-nums">{summary.totalCount}</span>
                  </Button>
                ))}
              </div>
            ) : null}

            {/* Collapsible Filter Strip */}
            {filtersOpen ? (
              <div
                id="notes-filters"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card/70 px-3 py-2.5"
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
                    aria-label="筛选记录类型"
                  >
                    <ToggleGroupItem value="all" className="h-7 px-2.5 text-xs">
                      全部
                    </ToggleGroupItem>
                    <ToggleGroupItem value="with-note" className="h-7 px-2.5 text-xs">
                      仅有笔记
                    </ToggleGroupItem>
                  </ToggleGroup>

                  <div className="flex items-center gap-1.5" role="group" aria-label="按高亮颜色筛选">
                    <button
                      type="button"
                      onClick={() => setSelectedColor('all')}
                      aria-pressed={selectedColor === 'all'}
                      title="全部颜色"
                      className={cn(
                        'h-6 rounded-full border px-2 text-[11px] transition-colors cursor-pointer',
                        selectedColor === 'all'
                          ? 'border-foreground/30 bg-secondary font-medium text-foreground'
                          : 'border-border/70 text-muted-foreground hover:text-foreground',
                      )}
                    >
                      全部色
                    </button>
                    {HIGHLIGHT_COLORS.map(({ id, label }) => {
                      const active = selectedColor === id
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setSelectedColor(active ? 'all' : id)}
                          aria-label={`${label}高亮`}
                          aria-pressed={active}
                          title={`${label}高亮`}
                          className="grid size-6 place-items-center rounded-full transition-colors hover:bg-muted cursor-pointer"
                        >
                          <span
                            className={cn(
                              'block size-3.5 rounded-full transition-transform',
                              active && 'scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-card',
                            )}
                            style={{ backgroundColor: id }}
                          />
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Select value={sortOrder} onValueChange={(value) => setSortOrder(value as SortOrder)}>
                    <SelectTrigger className="h-7 w-32 text-xs" aria-label="排序方式">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="book">按章节顺序</SelectItem>
                      <SelectItem value="newest">最新优先</SelectItem>
                      <SelectItem value="oldest">最早优先</SelectItem>
                    </SelectContent>
                  </Select>
                  {filtersActive ? (
                    <Button type="button" size="xs" variant="ghost" onClick={resetFilters}>
                      重置
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : hasSearchOrFilters ? (
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="tabular-nums">匹配 {visible.length} 条记录</span>
                <Button type="button" size="xs" variant="ghost" onClick={resetFilters}>
                  清除筛选
                </Button>
              </div>
            ) : null}
          </div>

          {/* Excerpt List */}
          {documents.length === 0 ? (
            activeSummary && activeSummary.totalCount === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 px-4 py-16 text-center">
                <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-muted/60 text-muted-foreground">
                  <StickyNote className="size-6 stroke-[1.5]" />
                </div>
                <h3 className="mb-1 text-sm font-semibold">这本书还没有书摘与笔记</h3>
                <p className="mb-4 max-w-xs text-xs leading-relaxed text-muted-foreground">
                  打开书籍后选中文字，点击高亮或写批注，就会自动沉淀到这里。
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {activeSummary.book ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => onOpenBook(activeSummary.bookId)}
                    >
                      <BookOpen className="size-3.5" />
                      打开书籍
                    </Button>
                  ) : null}
                  {items.length > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedBookId('all')}
                    >
                      查看全部笔记
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 px-4 py-16 text-center">
                <h3 className="mb-1 text-sm font-semibold">未找到匹配的书摘</h3>
                <p className="mb-4 max-w-xs text-xs leading-relaxed text-muted-foreground">
                  换个关键词，或清除当前的筛选条件。
                </p>
                <Button type="button" size="sm" variant="outline" onClick={resetFilters}>
                  清除筛选
                </Button>
              </div>
            )
          ) : (
            <div className="space-y-7">
              {documents.map((document) => {
                const summary = summaryById.get(document.bookId)
                const hasBook = Boolean(summary?.book)
                return (
                  <section key={document.bookId}>
                    {effectiveBookId === 'all' ? (
                      <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
                        <button
                          type="button"
                          onClick={() => setSelectedBookId(document.bookId)}
                          className="group/book flex min-w-0 items-center gap-2.5 text-left cursor-pointer"
                        >
                          <BookMiniCover book={summary?.book} size="xs" />
                          <div className="flex min-w-0 items-baseline gap-1.5">
                            <h3 className="truncate font-heading text-sm font-semibold group-hover/book:text-primary transition-colors">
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
                              aria-label={`《${document.title}》更多操作`}
                            >
                              <MoreHorizontal className="size-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            <DropdownMenuItem onSelect={() => setSelectedBookId(document.bookId)}>
                              仅看本书笔记
                            </DropdownMenuItem>
                            {hasBook ? (
                              <DropdownMenuItem onSelect={() => onOpenBook(document.bookId)}>
                                <BookOpen />
                                打开书籍
                              </DropdownMenuItem>
                            ) : null}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              disabled={exporting}
                              onSelect={() => void exportDocuments([document], 'markdown')}
                            >
                              <Download />
                              导出 Markdown
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              disabled={exporting}
                              onSelect={() => void exportDocuments([document], 'txt')}
                            >
                              <Download />
                              导出 TXT
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    ) : null}

                    {(() => {
                      const groupByChapter =
                        sortOrder === 'book' &&
                        document.excerpts.some((item) => Boolean(excerptChapterTitle(item)))
                      return (
                        <div className="divide-y divide-border/45 overflow-hidden rounded-2xl border border-border/55 bg-card/85 shadow-2xs">
                          {document.excerpts.map((item, index) => {
                            const chapterTitle = excerptChapterTitle(item)
                            const groupKey = excerptChapterGroupKey(item)
                            const previousKey =
                              index > 0 ? excerptChapterGroupKey(document.excerpts[index - 1]) : null
                            const showChapterHeading =
                              groupByChapter && (index === 0 || groupKey !== previousKey)
                            return (
                              <Fragment key={item.id}>
                                {showChapterHeading ? (
                                  <div className="bg-muted/35 px-5 py-2 text-xs font-medium text-muted-foreground sm:px-6">
                                    {chapterTitle || '未分章'}
                                  </div>
                                ) : null}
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
                                          onClick={() => onOpenBook(
                                            item.bookId,
                                            item.locator,
                                            createExcerptNav(document.excerpts, index, 'close'),
                                          )}
                                        >
                                          <BookOpen className="size-3" />
                                          定位
                                        </Button>
                                      ) : null}
                                      <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                          <Button
                                            type="button"
                                            size="icon-xs"
                                            variant="ghost"
                                            className="text-muted-foreground hover:text-foreground"
                                            aria-label="书摘操作"
                                          >
                                            <MoreHorizontal className="size-3.5" />
                                          </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end" className="w-36">
                                          <DropdownMenuItem onSelect={() => openEditor(item)}>
                                            <Pencil />
                                            编辑
                                          </DropdownMenuItem>
                                          <DropdownMenuItem onSelect={() => void copyExcerpt(item)}>
                                            <Copy />
                                            复制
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
                                            金句分享卡
                                          </DropdownMenuItem>
                                          {hasBook ? (
                                            <DropdownMenuItem
                                              onSelect={() => onOpenBook(
                                                item.bookId,
                                                item.locator,
                                                createExcerptNav(document.excerpts, index, 'close'),
                                              )}
                                            >
                                              <BookOpen />
                                              定位阅读
                                            </DropdownMenuItem>
                                          ) : null}
                                          <DropdownMenuSeparator />
                                          <DropdownMenuItem
                                            variant="destructive"
                                            onSelect={() => setDeleteTarget(item)}
                                          >
                                            <Trash2 />
                                            删除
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
                      )
                    })()}
                  </section>
                )
              })}
            </div>
          )}
        </div>
      </div>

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
              <DialogTitle>编辑书摘与笔记</DialogTitle>
              <DialogDescription>调整高亮颜色、原文摘录或个人批注。</DialogDescription>
            </DialogHeader>
            {editing ? (
              <div className="grid gap-4 py-4">
                <div className="grid gap-1.5">
                  <Label>高亮颜色</Label>
                  <div className="flex items-center gap-2" role="group" aria-label="选择高亮颜色">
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
                  <Label htmlFor="edit-excerpt-quote">书摘原文</Label>
                  <Textarea
                    id="edit-excerpt-quote"
                    value={editing.quote}
                    onChange={(event) => setEditing({ ...editing, quote: event.target.value })}
                    rows={4}
                    className="font-serif text-sm leading-relaxed"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-excerpt-note">我的想法</Label>
                  <Textarea
                    id="edit-excerpt-note"
                    value={editing.note}
                    onChange={(event) => setEditing({ ...editing, note: event.target.value })}
                    rows={3}
                    placeholder="写下你的想法或批注…"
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
                取消
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? '保存中…' : '保存'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Excerpt Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除这条书摘？</DialogTitle>
            <DialogDescription>
              开启书库同步或 EdgeEver 同步后，删除也会同步更新到对应端。
            </DialogDescription>
          </DialogHeader>
          {deleteTarget ? (
            <blockquote className="line-clamp-3 border-l-2 border-border pl-3 font-serif text-sm text-muted-foreground">
              {deleteTarget.quote}
            </blockquote>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" onClick={() => void handleDeleteConfirmed()}>
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <QuoteShareDialog data={sharingQuote} onClose={() => setSharingQuote(null)} />
    </main>
  )
}
