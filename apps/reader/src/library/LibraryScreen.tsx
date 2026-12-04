import { invoke } from '@tauri-apps/api/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  Check,
  FolderPlus,
  LayoutGrid,
  List as ListIcon,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
  SquareCheck,
  Tag as TagIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, isAndroid, isMobile, type Book, type Shelf, type Tag } from '../api'
import { prepareBookFile } from '../lib/bookFile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CoverImage } from './CoverImage'
import { BookContextMenu, BookDropdownMenu, type BookMenuActions } from './BookActionMenu'
import { LibraryDrawerMenu, type LibraryNavTarget } from './LibraryDrawerMenu'
import {
  fetchLibrarySnapshot,
  readLibrarySnapshot,
  resolveLibraryViewState,
} from './libraryCache'
import { useLibraryRefresh } from '../lib/useLibraryRefresh'
import { importBatch, type ImportFailure } from './importBatch'
import {
  excerptExportContent,
  safeExportFilename,
  type ExcerptExportFormat,
} from '../notes/exportExcerpts'
import { saveTextExport } from '../notes/saveExport'
import type { SettingsSection } from '../settings/SettingsScreen'

type Props = {
  onOpen: (book: Book) => void
  onOpenNotes?: (bookId: string) => void
  onNavigate?: (tab: LibraryNavTarget, settingsSection?: SettingsSection) => void
}

const ACCEPT = '.epub,.txt,.mobi,.azw3,.fb2,.pdf,application/epub+zip,text/plain,application/pdf'

type SortKey = 'updated' | 'title' | 'author' | 'progress' | 'created'
type ViewMode = 'grid' | 'list'

const decodeBase64 = (data: string) => {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

const findScrollContainer = (element: HTMLElement | null): HTMLElement | Window => {
  let current = element?.parentElement ?? null
  while (current) {
    const { overflowY } = getComputedStyle(current)
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      return current
    }
    current = current.parentElement
  }
  return window
}

export function LibraryScreen({ onOpen, onOpenNotes, onNavigate }: Props) {
  const [initialSnapshot] = useState(() => readLibrarySnapshot())
  const [books, setBooks] = useState<Book[]>(() => initialSnapshot?.books ?? [])
  const [tags, setTags] = useState<Tag[]>(() => initialSnapshot?.tags ?? [])
  const [shelves, setShelves] = useState<Shelf[]>(() => initialSnapshot?.shelves ?? [])
  const [loaded, setLoaded] = useState(false)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('updated')
  const [tag, setTag] = useState('all')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersActive = sort !== 'updated' || tag !== 'all'
  const [busy, setBusy] = useState(false)
  const importing = useRef(false)
  const [importProgress, setImportProgress] = useState({ completed: 0, total: 0 })
  const [importFailures, setImportFailures] = useState<ImportFailure<File>[]>([])
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    return (localStorage.getItem('leeef_library_view') as ViewMode) || 'grid'
  })
  const [editing, setEditing] = useState<Book | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  // Dialog states replacing window.prompt & window.confirm
  const [newShelfOpen, setNewShelfOpen] = useState(false)
  const [newShelfName, setNewShelfName] = useState('')
  const [pendingShelfBookId, setPendingShelfBookId] = useState<string | null>(null)
  const [newTagOpen, setNewTagOpen] = useState(false)
  const [newTagName, setNewTagName] = useState('')
  const [pendingTagBookId, setPendingTagBookId] = useState<string | null>(null)
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<Book | 'batch' | null>(null)
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const mainRef = useRef<HTMLElement>(null)

  const desktop = !isMobile()

  useEffect(() => {
    if (!desktop) return
    const main = mainRef.current
    if (!main) return
    const scroller = findScrollContainer(main)
    let timer: number | undefined
    const onScroll = () => {
      if (main.dataset.scrolling !== 'true') {
        main.dataset.scrolling = 'true'
      }
      if (timer !== undefined) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        main.dataset.scrolling = 'false'
        timer = undefined
      }, 140)
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      if (timer !== undefined) window.clearTimeout(timer)
      main.dataset.scrolling = 'false'
    }
  }, [desktop])

  useEffect(() => {
    if (!selecting) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      if (editing || newShelfOpen || newTagOpen || deleteConfirmTarget) return
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]',
        )
      ) {
        return
      }
      event.preventDefault()
      setSelecting(false)
      setSelected(new Set())
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selecting, editing, newShelfOpen, newTagOpen, deleteConfirmTarget])

  const setViewModeAndSave = (mode: ViewMode) => {
    setViewMode(mode)
    localStorage.setItem('leeef_library_view', mode)
  }

  const applySnapshot = (nextBooks: Book[], nextTags: Tag[], nextShelves: Shelf[]) => {
    setBooks(nextBooks)
    setTags(nextTags)
    setShelves(nextShelves)
    setEditing((current) => {
      if (!current) return current
      return nextBooks.find((book) => book.id === current.id) ?? current
    })
  }

  const reload = async () => {
    const { books: nextBooks, tags: nextTags, shelves: nextShelves } =
      await fetchLibrarySnapshot({ force: true })
    applySnapshot(nextBooks, nextTags, nextShelves)
    setLoaded(true)
  }

  useEffect(() => {
    let active = true
    void fetchLibrarySnapshot()
      .then(({ books: nextBooks, tags: nextTags, shelves: nextShelves }) => {
        if (!active) return
        applySnapshot(nextBooks, nextTags, nextShelves)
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

  useLibraryRefresh(reload)

  const importPicked = async (files: File[]) => {
    if (!files.length || importing.current) return
    importing.current = true
    setBusy(true)
    setImportFailures([])
    setImportProgress({ completed: 0, total: files.length })
    try {
      const result = await importBatch(files, async (file) => {
        const source = new Uint8Array(await file.arrayBuffer())
        const prepared = prepareBookFile(file, source)
        await api.importBook({
          name: prepared.name,
          data: prepared.bytes,
          title: prepared.title,
          mediaType: prepared.mediaType,
        })
      }, (completed) => setImportProgress({ completed, total: files.length }))
      setImportFailures(result.failures)
      if (result.failures.length) {
        toast.error(`导入完成：成功 ${result.succeeded} 本，失败 ${result.failures.length} 本`)
      } else {
        toast.success(`已导入 ${result.succeeded} 本书`)
      }
      await reload().catch((cause) => toast.error(`导入结果已保存，刷新书架失败：${String(cause)}`))
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      importing.current = false
      setBusy(false)
    }
  }

  const onAndroidImport = async () => {
    setBusy(true)
    try {
      const picked = await invoke<{ name: string; data: string }[]>(
        'plugin:native-bridge|pick_books',
      )
      const files = (picked ?? []).map(
        (item) => new File([new Blob([decodeBase64(item.data)])], item.name),
      )
      if (!files.length) setBusy(false)
      await importPicked(files)
    } catch (cause) {
      setBusy(false)
      toast.error(String(cause))
    }
  }

  const visible = useMemo(() => {
    let next = books.filter((book) => {
      const hay = `${book.title} ${book.author ?? ''}`.toLowerCase()
      if (query && !hay.includes(query.toLowerCase())) return false
      if (tag !== 'all' && !book.tags.includes(tag)) return false
      return true
    })
    next = [...next].sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title, 'zh')
      if (sort === 'author') return (a.author ?? '').localeCompare(b.author ?? '', 'zh')
      if (sort === 'progress') return b.progress - a.progress
      if (sort === 'created') return b.createdAt.localeCompare(a.createdAt)
      return 0
    })
    return next
  }, [books, query, sort, tag])

  const groups = useMemo(() => {
    if (shelves.length === 0) {
      return visible.length ? [{ id: 'all', name: '', books: visible }] : []
    }
    const used = new Set<string>()
    const sections = shelves
      .map((shelf) => ({
        id: shelf.id,
        name: shelf.name,
        books: visible.filter((book) => book.shelfIds.includes(shelf.id)),
      }))
      .filter((section) => {
        section.books.forEach((book) => used.add(book.id))
        return section.books.length > 0
      })
    const rest = visible.filter((book) => !used.has(book.id))
    if (rest.length) sections.push({ id: 'ungrouped', name: '未分类', books: rest })
    if (!sections.length && visible.length) {
      return [{ id: 'all', name: '', books: visible }]
    }
    return sections
  }, [shelves, visible])

  const toggleSelected = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleCreateShelf = async () => {
    const trimmed = newShelfName.trim()
    if (!trimmed) return
    try {
      const targetBookId = pendingShelfBookId
      await api.createShelf(trimmed)
      if (targetBookId) {
        const nextShelves = await api.listShelves()
        const created = nextShelves.find((item) => item.name === trimmed)
        if (created) {
          await api.addBookToShelf(created.id, targetBookId)
        }
      }
      setNewShelfName('')
      setPendingShelfBookId(null)
      setNewShelfOpen(false)
      await reload()
      toast.success(targetBookId ? `已创建目录「${trimmed}」并加入书籍` : '目录创建成功')
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleCreateTag = async () => {
    const trimmed = newTagName.trim()
    if (!trimmed) return
    try {
      const targetBookId = pendingTagBookId
      await api.createTag(trimmed, 0x3d4a3c)
      if (targetBookId) {
        const nextTags = await api.listTags()
        const created = nextTags.find((item) => item.name === trimmed)
        if (created) {
          await api.setBookTag(targetBookId, created.id, true)
        }
      }
      setNewTagName('')
      setPendingTagBookId(null)
      setNewTagOpen(false)
      await reload()
      toast.success(targetBookId ? `已创建标签「${trimmed}」并标记书籍` : '标签创建成功')
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleSelectBook = (book: Book) => {
    if (!selecting) {
      setSelecting(true)
      setSelected(new Set([book.id]))
      return
    }
    toggleSelected(book.id)
  }

  const handleToggleShelf = async (book: Book, shelfId: string, add: boolean) => {
    try {
      if (add) await api.addBookToShelf(shelfId, book.id)
      else await api.removeBookFromShelf(shelfId, book.id)
      await reload()
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleToggleTag = async (book: Book, tagId: string, on: boolean) => {
    try {
      await api.setBookTag(book.id, tagId, on)
      await reload()
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleMarkStatus = async (book: Book, status: 'done' | 'unread') => {
    try {
      if (status === 'done') {
        await api.saveProgress(book.id, book.locator ?? '', 1, book.chapterTitle ?? undefined)
      } else {
        await api.saveProgress(book.id, '', 0, undefined)
      }
      await reload()
      toast.success(status === 'done' ? '已标记为已读' : '已标记为未读')
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleExportBookNotes = async (book: Book, format: ExcerptExportFormat) => {
    try {
      const excerpts = await api.listExcerpts(book.id)
      if (excerpts.length === 0) {
        toast.info('这本书还没有书摘可导出')
        return
      }
      const saved = await saveTextExport(
        safeExportFilename(book.title, format),
        excerptExportContent(
          [{ bookId: book.id, title: book.title, author: book.author, excerpts }],
          format,
        ),
      )
      if (saved) toast.success('书摘已导出')
    } catch (e) {
      toast.error(`导出失败：${String(e)}`)
    }
  }

  const handleRevealFile = async (book: Book) => {
    try {
      await api.revealBook(book.id)
    } catch (e) {
      toast.error(String(e))
    }
  }

  const bookMenuProps = (book: Book): BookMenuActions => ({
    book,
    shelves,
    tags,
    desktop,
    selecting,
    selected: selected.has(book.id),
    onOpen,
    onSelect: handleSelectBook,
    onToggleShelf: (target, shelfId, add) => void handleToggleShelf(target, shelfId, add),
    onCreateShelfForBook: (target) => {
      setPendingShelfBookId(target.id)
      setNewShelfOpen(true)
    },
    onToggleTag: (target, tagId, on) => void handleToggleTag(target, tagId, on),
    onCreateTagForBook: (target) => {
      setPendingTagBookId(target.id)
      setNewTagOpen(true)
    },
    onMarkStatus: (target, status) => void handleMarkStatus(target, status),
    onOpenNotes: (target) => {
      if (onOpenNotes) onOpenNotes(target.id)
      else onNavigate?.('notes')
    },
    onExportNotes: (target, format) => void handleExportBookNotes(target, format),
    onRevealFile: (target) => void handleRevealFile(target),
    onEditDetails: (target) => setEditing(target),
    onDelete: (target) => setDeleteConfirmTarget(target),
  })

  const handleDeleteConfirmed = async () => {
    if (deleteConfirmTarget === 'batch') {
      try {
        await Promise.all([...selected].map((id) => api.deleteBook(id)))
        setSelected(new Set())
        setDeleteConfirmTarget(null)
        await reload()
        toast.success('已删除选中书籍')
      } catch (e) {
        toast.error(String(e))
      }
    } else if (deleteConfirmTarget) {
      try {
        await api.deleteBook(deleteConfirmTarget.id)
        if (editing?.id === deleteConfirmTarget.id) setEditing(null)
        setDeleteConfirmTarget(null)
        await reload()
        toast.success('已删除')
      } catch (e) {
        toast.error(String(e))
      }
    }
  }

  const importButton = isAndroid() ? (
    <Button disabled={busy} onClick={() => void onAndroidImport()}>
      <Plus className="size-4" />
      {busy ? '导入中…' : '导入'}
    </Button>
  ) : (
    <Button asChild disabled={busy}>
      <label>
        <Plus className="size-4" />
        {busy ? '导入中…' : '导入'}
        <input
          hidden
          type="file"
          accept={ACCEPT}
          multiple
          disabled={busy}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            void importPicked(files)
          }}
        />
      </label>
    </Button>
  )

  const importIconButton = isAndroid() ? (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      disabled={busy}
      aria-label={busy ? '导入中' : '导入书籍'}
      title={busy ? '导入中…' : '导入书籍'}
      onClick={() => void onAndroidImport()}
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
    </Button>
  ) : (
    <Button
      asChild
      variant="ghost"
      size="icon-sm"
      disabled={busy}
    >
      <label
        aria-label={busy ? '导入中' : '导入书籍'}
        title={busy ? '导入中…' : '导入书籍'}
        className="cursor-pointer"
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        <input
          hidden
          type="file"
          accept={ACCEPT}
          multiple
          disabled={busy}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            void importPicked(files)
          }}
        />
      </label>
    </Button>
  )

  const viewState = resolveLibraryViewState({
    loaded,
    hasSnapshot: initialSnapshot !== null,
    bookCount: books.length,
    visibleCount: visible.length,
  })

  return (
    <main
      ref={mainRef}
      data-scrolling="false"
      className="group/library relative mx-auto min-h-full max-w-6xl px-5 pt-4 pb-10 md:px-8 md:pt-5"
      onDragEnter={
        desktop
          ? (event) => {
              event.preventDefault()
              dragDepth.current += 1
              setDragging(true)
            }
          : undefined
      }
      onDragLeave={
        desktop
          ? (event) => {
              event.preventDefault()
              dragDepth.current = Math.max(0, dragDepth.current - 1)
              if (dragDepth.current === 0) setDragging(false)
            }
          : undefined
      }
      onDragOver={
        desktop
          ? (event) => {
              event.preventDefault()
            }
          : undefined
      }
      onDrop={
        desktop
          ? (event) => {
              event.preventDefault()
              dragDepth.current = 0
              setDragging(false)
              if (busy || importing.current) return
              const files = [...event.dataTransfer.files].filter((file) =>
                /\.(epub|txt|mobi|azw3|fb2|pdf)$/i.test(file.name),
              )
              if (files.length) void importPicked(files)
            }
          : undefined
      }
    >
      {dragging ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-4 z-40 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-background/85 backdrop-blur-xs"
        >
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
              <Upload className="size-6" />
            </div>
            <p className="text-base font-medium">松开即可导入电子书</p>
            <p className="text-xs text-muted-foreground">支持 EPUB、TXT、MOBI、AZW3、FB2、PDF</p>
          </div>
        </div>
      ) : null}
      {busy && importProgress.total > 0 ? (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          正在导入 {importProgress.completed} / {importProgress.total} 本…
        </p>
      ) : null}
      {importFailures.length > 0 ? (
        <section aria-label="导入失败的文件" className="mb-4 rounded-lg border p-3 text-sm">
          <p>以下 {importFailures.length} 本未能导入，其余文件已处理：</p>
          <ul className="my-2 max-h-40 overflow-y-auto space-y-1">
            {importFailures.map(({ item, error }, index) => (
              <li key={index} className="break-words">{item.name}：{error}</li>
            ))}
          </ul>
          <Button size="sm" variant="outline" disabled={busy}
            onClick={() => void importPicked(importFailures.map(({ item }) => item))}>
            重试失败文件
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setImportFailures([])}>
            关闭
          </Button>
        </section>
      ) : null}
      <header className="mb-6 flex items-end justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="font-heading text-2xl font-semibold tracking-tight md:text-[1.75rem]">
            书架
          </h1>
          {books.length > 0 ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {books.length} 本藏书
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={viewMode}
            onValueChange={(value) => {
              if (value === 'grid' || value === 'list') setViewModeAndSave(value)
            }}
            aria-label="书架视图切换"
            className="mr-1"
          >
            <ToggleGroupItem value="grid" aria-label="网格视图" title="网格视图">
              <LayoutGrid className="size-3.5" />
            </ToggleGroupItem>
            <ToggleGroupItem value="list" aria-label="列表视图" title="列表视图">
              <ListIcon className="size-3.5" />
            </ToggleGroupItem>
          </ToggleGroup>

          {importIconButton}

          <Button
            type="button"
            variant={selecting ? 'secondary' : 'ghost'}
            size={selecting ? 'sm' : 'icon-sm'}
            aria-label={selecting ? '完成选择' : '批量选择'}
            title={selecting ? '完成选择' : '批量选择'}
            aria-pressed={selecting}
            onClick={() => {
              setSelecting((current) => !current)
              setSelected(new Set())
            }}
          >
            {selecting ? '完成' : <SquareCheck className="size-4" />}
          </Button>

          <LibraryDrawerMenu onNavigate={onNavigate} />
        </div>
      </header>

      {/* Search & Filters */}
      <div className="mb-6 space-y-2.5">
        <div className="flex min-w-0 items-center gap-2 sm:max-w-sm">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground/80" />
            <Input
              className="h-9 rounded-full border-border/60 bg-card/85 pr-8 pl-8.5 text-sm shadow-2xs"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索书名或作者…"
              aria-label="搜索书名或作者"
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
            aria-controls="library-filters"
            title="排序与标签"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal className="size-3.5" />
            <span className="sr-only">{filtersOpen ? '收起筛选' : '排序与标签'}</span>
            {filtersActive ? (
              <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-highlight-gold" aria-hidden />
            ) : null}
          </Button>
        </div>

        {filtersOpen ? (
          <div
            id="library-filters"
            className="flex flex-wrap items-center gap-2.5 rounded-xl border border-border/60 bg-card/75 px-3.5 py-2.5 shadow-2xs"
          >
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">排序</span>
              <Select value={sort} onValueChange={(value) => setSort(value as SortKey)}>
                <SelectTrigger className="h-8 w-28 rounded-lg border-border/60 bg-background/80 text-xs" aria-label="排序">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="updated">最近阅读</SelectItem>
                  <SelectItem value="title">按标题</SelectItem>
                  <SelectItem value="author">按作者</SelectItem>
                  <SelectItem value="progress">按进度</SelectItem>
                  <SelectItem value="created">导入时间</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">标签</span>
              <Select value={tag} onValueChange={setTag}>
                <SelectTrigger className="h-8 w-28 rounded-lg border-border/60 bg-background/80 text-xs" aria-label="标签">
                  <SelectValue placeholder="标签" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部标签</SelectItem>
                  {tags.map((item) => (
                    <SelectItem key={item.id} value={item.name}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {filtersActive ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="ml-auto text-muted-foreground"
                onClick={() => {
                  setSort('updated')
                  setTag('all')
                }}
              >
                重置
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Loading / Empty / Bookshelf States */}
      {viewState === 'loading' ? (
        viewMode === 'grid' ? (
          <ul
            aria-busy="true"
            aria-label="正在加载书架"
            className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7"
          >
            {Array.from({ length: 12 }, (_, index) => (
              <li key={index} aria-hidden="true">
                <Skeleton className="aspect-[2/3] w-full rounded-[6px] bg-muted/70" />
                <Skeleton className="mt-2 h-2.5 w-10 rounded-full bg-muted/60" />
              </li>
            ))}
          </ul>
        ) : (
          <div
            aria-busy="true"
            aria-label="正在加载书架"
            className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/60 bg-card/85 shadow-2xs"
          >
            {Array.from({ length: 6 }, (_, index) => (
              <div
                key={index}
                aria-hidden="true"
                className="flex items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <Skeleton className="h-14 w-10 shrink-0 rounded-[4px] bg-muted/70" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-2/5 max-w-48 bg-muted/70" />
                    <Skeleton className="h-3 w-1/4 max-w-32 bg-muted/55" />
                  </div>
                </div>
                <div className="flex w-24 shrink-0 flex-col items-end gap-1.5">
                  <Skeleton className="h-3 w-8 bg-muted/55" />
                  <Skeleton className="h-1.5 w-full rounded-full bg-muted/65" />
                </div>
              </div>
            ))}
          </div>
        )
      ) : viewState === 'empty' ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/40 px-4 py-20 text-center">
          <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-muted/70 text-muted-foreground shadow-inner">
            <BookOpen className="size-8 stroke-[1.4]" />
          </div>
          <h3 className="font-heading mb-1.5 text-lg font-semibold">书架还是空的</h3>
          <p className="mb-6 max-w-sm text-xs leading-relaxed text-muted-foreground">
            支持导入 EPUB、TXT、MOBI、AZW3、FB2、PDF 电子书
            {desktop ? '，也可以直接将文件拖拽到此窗口。' : '。'}
          </p>
          {importButton}
        </div>
      ) : viewState === 'no-matches' ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/40 px-4 py-16 text-center">
          <h3 className="font-heading mb-1 text-base font-semibold">没有匹配的书</h3>
          <p className="mb-4 max-w-sm text-xs leading-relaxed text-muted-foreground">
            换个书名或作者，或调整筛选条件。
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() => {
              setQuery('')
              setTag('all')
              setSort('updated')
            }}
          >
            重置筛选
          </Button>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.id} className="mb-9">
            {group.name ? (
              <div className="mb-4 flex items-baseline justify-between border-b border-border/50 pb-2">
                <h2 className="font-heading text-sm font-semibold tracking-tight text-foreground/85">
                  {group.name}
                  <span className="ml-1.5 font-sans text-xs font-normal text-muted-foreground tabular-nums">
                    ({group.books.length})
                  </span>
                </h2>
              </div>
            ) : null}

            {viewMode === 'grid' ? (
              /* Minimal Pure-Cover Grid Layout */
              <ul className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
                {group.books.map((book) => {
                  const isSelected = selected.has(book.id)
                  const menuActions = bookMenuProps(book)
                  const pct = Math.round(book.progress * 100)
                  const started = book.progress > 0.001
                  const finished = book.progress >= 0.999
                  return (
                    <BookContextMenu key={book.id} {...menuActions}>
                      <li
                        className="group relative"
                        title={`${book.title}${book.author ? ` — ${book.author}` : ''}`}
                      >
                        <div
                          className={`relative overflow-hidden rounded-[6px] shadow-[0_10px_24px_-12px_rgba(30,24,16,0.34),0_2px_6px_-2px_rgba(30,24,16,0.14)] transition-all duration-150 ease-out group-data-[scrolling=true]/library:transition-none dark:shadow-[0_12px_28px_-10px_rgba(0,0,0,0.65)] ${
                            selecting && isSelected
                              ? 'ring-[2.5px] ring-primary ring-offset-2 ring-offset-background'
                              : 'ring-1 ring-black/8 group-data-[scrolling=false]/library:group-hover:ring-2 group-data-[scrolling=false]/library:group-hover:ring-primary/45 group-data-[scrolling=false]/library:group-hover:shadow-[0_12px_26px_-12px_rgba(30,24,16,0.40),0_4px_10px_-3px_rgba(30,24,16,0.16)] dark:ring-white/10 dark:group-data-[scrolling=false]/library:group-hover:ring-primary/55'
                          }`}
                        >
                          <button
                            type="button"
                            className="block w-full cursor-pointer text-left"
                            aria-label={
                              selecting
                                ? `${isSelected ? '取消选择' : '选择'}《${book.title}》`
                                : `打开《${book.title}》${book.author ? `，作者 ${book.author}` : ''}`
                            }
                            aria-pressed={selecting ? isSelected : undefined}
                            onClick={() => {
                              if (selecting) toggleSelected(book.id)
                              else onOpen(book)
                            }}
                          >
                            <div className="aspect-[2/3]">
                              <CoverImage book={book} />
                            </div>
                            {selecting && isSelected ? (
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 z-10 bg-primary/15 transition-colors"
                              />
                            ) : null}
                            {selecting ? (
                              <span
                                aria-hidden="true"
                                className={`absolute top-2 right-2 z-20 grid size-6 place-items-center rounded-full border-2 transition-all duration-150 ${
                                  isSelected
                                    ? 'scale-105 border-white bg-primary text-primary-foreground shadow-[0_2px_8px_rgba(0,0,0,0.35)] dark:border-background'
                                    : 'border-foreground/45 bg-white/90 shadow-[0_1px_4px_rgba(0,0,0,0.28)] dark:border-white/75 dark:bg-neutral-900/75'
                                }`}
                              >
                                {isSelected ? <Check className="size-3.5 stroke-[3]" /> : null}
                              </span>
                            ) : null}
                          </button>

                          {/* Card more actions menu */}
                          {!selecting ? (
                            <BookDropdownMenu variant="cover" {...menuActions} />
                          ) : null}
                        </div>

                        {/* Minimal hairline progress below cover */}
                        <div className="mt-2 flex items-center gap-2 px-0.5 text-[11px] leading-none">
                          {started ? (
                            <>
                              <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-border/65">
                                <span
                                  className="block h-full rounded-full bg-highlight-gold"
                                  style={{ width: `${pct}%` }}
                                />
                              </span>
                              <span className="shrink-0 font-medium text-muted-foreground tabular-nums">
                                {finished ? '已读完' : `${pct}%`}
                              </span>
                            </>
                          ) : (
                            <span className="text-muted-foreground/65">未读</span>
                          )}
                        </div>
                      </li>
                    </BookContextMenu>
                  )
                })}
              </ul>
            ) : (
              /* List Layout */
              <div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/60 bg-card/85 shadow-2xs">
                {group.books.map((book) => {
                  const isSelected = selected.has(book.id)
                  const menuActions = bookMenuProps(book)
                  return (
                    <BookContextMenu key={book.id} {...menuActions}>
                      <div
                        className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5 transition-colors group-data-[scrolling=true]/library:transition-none ${
                          selecting && isSelected
                            ? 'bg-primary/10 group-data-[scrolling=false]/library:hover:bg-primary/15'
                            : 'group-data-[scrolling=false]/library:hover:bg-muted/40'
                        }`}
                        onClick={() => {
                          if (selecting) toggleSelected(book.id)
                          else onOpen(book)
                        }}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3.5">
                          {selecting ? (
                            <span
                              aria-hidden="true"
                              className={`grid size-5.5 shrink-0 place-items-center rounded-full border-2 transition-all duration-150 ${
                                isSelected
                                  ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                                  : 'border-muted-foreground/45 bg-background'
                              }`}
                            >
                              {isSelected ? <Check className="size-3.5 stroke-[3]" /> : null}
                            </span>
                          ) : null}
                          <div className="h-14 w-10 shrink-0 overflow-hidden rounded-[4px] shadow-sm ring-1 ring-inset ring-black/8 dark:ring-white/10">
                            <CoverImage book={book} compact />
                          </div>
                          <div className="min-w-0 flex-1">
                            <strong className="font-heading block truncate text-[15px] font-semibold leading-snug">
                              {book.title}
                            </strong>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                              {book.author || '未知作者'}
                              {book.chapterTitle ? ` · ${book.chapterTitle}` : ''}
                            </p>
                          </div>
                        </div>

                        {/* Progress bar and percentage */}
                        <div className="flex shrink-0 items-center gap-4">
                          <div className="flex w-24 flex-col items-end gap-1">
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {book.progress >= 0.999
                                ? '已读完'
                                : book.progress > 0.001
                                  ? `${Math.round(book.progress * 100)}%`
                                  : '未读'}
                            </span>
                            <Progress
                              value={Math.round(book.progress * 100)}
                              className="h-1.5 [&_[data-slot=progress-indicator]]:bg-highlight-gold"
                            />
                          </div>

                          <BookDropdownMenu variant="list" {...menuActions} />
                        </div>
                      </div>
                    </BookContextMenu>
                  )
                })}
              </div>
            )}
          </section>
        ))
      )}

      {/* Floating Batch Actions Bar */}
      {selecting ? (
        <div className="bg-card/95 backdrop-blur-md sticky bottom-3 z-30 flex flex-wrap items-center gap-3 rounded-xl border border-border px-4 py-2.5 shadow-lg">
          <span className="text-sm font-medium">已选 {selected.size} 本书</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (selected.size === visible.length) setSelected(new Set())
              else setSelected(new Set(visible.map((book) => book.id)))
            }}
          >
            {selected.size === visible.length && visible.length > 0 ? '取消全选' : '全选'}
          </Button>
          {selected.size > 0 ? (
            <>
              <Select
                onValueChange={(shelfId) => {
                  void Promise.all(
                    [...selected].map((id) => api.addBookToShelf(shelfId, id)),
                  )
                    .then(reload)
                    .then(() => toast.success('已加入目录'))
                }}
              >
                <SelectTrigger className="w-36">
                  <SelectValue placeholder="加入目录" />
                </SelectTrigger>
                <SelectContent>
                  {shelves.map((shelf) => (
                    <SelectItem key={shelf.id} value={shelf.id}>
                      {shelf.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setDeleteConfirmTarget('batch')}
              >
                <Trash2 className="size-3.5" />
                删除
              </Button>
            </>
          ) : null}
        </div>
      ) : null}

      {/* Edit Book Modal */}
      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!editing) return
              const data = new FormData(event.currentTarget)
              void api
                .updateBook(
                  editing.id,
                  String(data.get('title') ?? editing.title),
                  String(data.get('author') ?? ''),
                )
                .then(reload)
                .then(() => {
                  setEditing(null)
                  toast.success('书籍信息已更新')
                })
            }}
          >
            <DialogHeader>
              <DialogTitle>书籍详情</DialogTitle>
              <DialogDescription>修改书籍元数据、管理分类目录或标签。</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-3">
              <div className="grid gap-1.5">
                <Label htmlFor="title">标题</Label>
                <Input id="title" name="title" defaultValue={editing?.title} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="author">作者</Label>
                <Input id="author" name="author" defaultValue={editing?.author ?? ''} />
              </div>
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between">
                  <Label>目录</Label>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    className="p-0 h-auto"
                    onClick={() => {
                      setPendingShelfBookId(editing?.id ?? null)
                      setNewShelfOpen(true)
                    }}
                  >
                    <FolderPlus className="size-3 mr-1" />
                    新建目录
                  </Button>
                </div>
                {editing && editing.shelfIds.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {shelves
                      .filter((shelf) => editing.shelfIds.includes(shelf.id))
                      .map((shelf) => (
                        <Badge key={shelf.id} variant="secondary" className="gap-1 pr-1 text-xs">
                          <span>{shelf.name}</span>
                          <button
                            type="button"
                            className="rounded-full p-0.5 hover:bg-foreground/10 cursor-pointer"
                            aria-label={`从目录「${shelf.name}」移出`}
                            onClick={() => void handleToggleShelf(editing, shelf.id, false)}
                          >
                            <X className="size-3" />
                          </button>
                        </Badge>
                      ))}
                  </div>
                ) : null}
                <Select
                  onValueChange={(shelfId) => {
                    if (editing) void api.addBookToShelf(shelfId, editing.id).then(reload)
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="选择加入目录…" />
                  </SelectTrigger>
                  <SelectContent>
                    {shelves.map((shelf) => (
                      <SelectItem key={shelf.id} value={shelf.id}>
                        {shelf.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between">
                  <Label>标签</Label>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    className="p-0 h-auto"
                    onClick={() => {
                      setPendingTagBookId(editing?.id ?? null)
                      setNewTagOpen(true)
                    }}
                  >
                    <TagIcon className="size-3 mr-1" />
                    新建标签
                  </Button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((item) => {
                    const on = Boolean(editing?.tags.includes(item.name))
                    return (
                      <Button
                        key={item.id}
                        type="button"
                        size="xs"
                        variant={on ? 'default' : 'outline'}
                        onClick={() => {
                          if (!editing) return
                          void api.setBookTag(editing.id, item.id, !on).then(reload)
                        }}
                      >
                        {item.name}
                      </Button>
                    )
                  })}
                  {tags.length === 0 ? (
                    <span className="text-xs text-muted-foreground">暂无标签，可点击上方新建。</span>
                  ) : null}
                </div>
              </div>
            </div>
            <DialogFooter className="flex items-center justify-between sm:justify-between">
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  if (editing) setDeleteConfirmTarget(editing)
                }}
              >
                删除书籍
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                  取消
                </Button>
                <Button type="submit">保存</Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* New Shelf Dialog */}
      <Dialog
        open={newShelfOpen}
        onOpenChange={(open) => {
          setNewShelfOpen(open)
          if (!open) setPendingShelfBookId(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建目录</DialogTitle>
            <DialogDescription>为书架创建新的分类目录。</DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={newShelfName}
              onChange={(e) => setNewShelfName(e.target.value)}
              placeholder="请输入目录名称"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateShelf()
              }}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setNewShelfOpen(false)
                setPendingShelfBookId(null)
              }}
            >
              取消
            </Button>
            <Button onClick={() => void handleCreateShelf()}>创建</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New Tag Dialog */}
      <Dialog
        open={newTagOpen}
        onOpenChange={(open) => {
          setNewTagOpen(open)
          if (!open) setPendingTagBookId(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建标签</DialogTitle>
            <DialogDescription>为书籍添加自定义管理标签。</DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="请输入标签名称"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateTag()
              }}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setNewTagOpen(false)
                setPendingTagBookId(null)
              }}
            >
              取消
            </Button>
            <Button onClick={() => void handleCreateTag()}>创建</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteConfirmTarget)}
        onOpenChange={(open) => !open && setDeleteConfirmTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除？</DialogTitle>
            <DialogDescription>
              {deleteConfirmTarget === 'batch'
                ? `确认要从书架删除选中的 ${selected.size} 本书吗？此操作无法撤销。`
                : `确认要删除《${(deleteConfirmTarget as Book)?.title}》吗？书籍文件与本地进度将被移除。`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirmTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" onClick={() => void handleDeleteConfirmed()}>
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
