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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CoverImage } from './CoverImage'
import { BookContextMenu, BookDropdownMenu, type BookMenuActions } from './BookActionMenu'
import { LibraryDrawerMenu, type LibraryNavTarget } from './LibraryDrawerMenu'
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
type FilterKey = 'all' | 'unread' | 'reading' | 'done'
type ViewMode = 'grid' | 'list'

const decodeBase64 = (data: string) => {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function LibraryScreen({ onOpen, onOpenNotes, onNavigate }: Props) {
  const [books, setBooks] = useState<Book[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [shelves, setShelves] = useState<Shelf[]>([])
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('updated')
  const [filter, setFilter] = useState<FilterKey>('all')
  const [tag, setTag] = useState('all')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersActive = filter !== 'all' || sort !== 'updated' || tag !== 'all'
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

  const desktop = !isMobile()

  const setViewModeAndSave = (mode: ViewMode) => {
    setViewMode(mode)
    localStorage.setItem('leeef_library_view', mode)
  }

  const reload = async () => {
    const [nextBooks, nextTags, nextShelves] = await Promise.all([
      api.listBooks(),
      api.listTags(),
      api.listShelves(),
    ])
    setBooks(nextBooks)
    setTags(nextTags)
    setShelves(nextShelves)
    setEditing((current) => {
      if (!current) return current
      return nextBooks.find((book) => book.id === current.id) ?? current
    })
  }

  useEffect(() => {
    void reload().catch((cause) => toast.error(String(cause)))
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
      if (filter === 'unread') return book.progress < 0.01
      if (filter === 'reading') return book.progress >= 0.01 && book.progress < 0.999
      if (filter === 'done') return book.progress >= 0.999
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
  }, [books, query, sort, filter, tag])

  const groups = useMemo(() => {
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

  return (
    <main
      className="relative min-h-full px-4 pt-4 pb-6"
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
      <header className="mb-4 flex items-center justify-between gap-3">
        <h1 className="font-heading text-2xl">书架</h1>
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

      <div className="mb-5 space-y-2">
        <div className="flex items-center gap-2">
          <Input
            className="min-w-0 flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索书名或作者…"
            aria-label="搜索书名或作者"
          />
          <Button
            type="button"
            size="icon"
            variant={filtersOpen || filtersActive ? 'secondary' : 'outline'}
            className="relative shrink-0"
            aria-expanded={filtersOpen}
            aria-controls="library-filters"
            title="筛选和排序"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal />
            <span className="sr-only">{filtersOpen ? '收起筛选' : '筛选和排序'}</span>
            {filtersActive ? (
              <span className="absolute top-1 right-1 size-1.5 rounded-full bg-highlight-gold" aria-hidden />
            ) : null}
          </Button>
        </div>
        {filtersOpen ? (
          <div id="library-filters" className="flex flex-wrap gap-2">
            <Select value={filter} onValueChange={(value) => setFilter(value as FilterKey)}>
              <SelectTrigger className="w-28" aria-label="阅读状态">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部状态</SelectItem>
                <SelectItem value="unread">未开始</SelectItem>
                <SelectItem value="reading">阅读中</SelectItem>
                <SelectItem value="done">已读完</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={(value) => setSort(value as SortKey)}>
              <SelectTrigger className="w-28" aria-label="排序">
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
            <Select value={tag} onValueChange={setTag}>
              <SelectTrigger className="w-28" aria-label="标签">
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
        ) : null}
      </div>

      {/* Empty State */}
      {visible.length === 0 ? (
        books.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <div className="size-16 rounded-2xl bg-muted/60 flex items-center justify-center text-muted-foreground mb-4 shadow-inner">
              <BookOpen className="size-8 stroke-[1.5]" />
            </div>
            <h3 className="text-base font-semibold mb-1">书架还是空的</h3>
            <p className="text-muted-foreground text-xs max-w-sm mb-6 leading-relaxed">
              支持导入 EPUB、TXT、MOBI、AZW3、FB2、PDF 电子书
              {desktop ? '，也可以直接将文件拖拽到此窗口。' : '。'}
            </p>
            {importButton}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <h3 className="text-base font-semibold mb-1">没有匹配的书</h3>
            <p className="text-muted-foreground text-xs max-w-sm leading-relaxed">
              换个书名或作者，或调整筛选条件。
            </p>
          </div>
        )
      ) : (
        groups.map((group) => (
          <section key={group.id} className="mb-8">
            {group.name ? (
              <div className="mb-3 flex items-center justify-between border-b pb-1">
                <h2 className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  {group.name} ({group.books.length})
                </h2>
              </div>
            ) : null}

            {viewMode === 'grid' ? (
              /* Grid Layout */
              <ul className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-7">
                {group.books.map((book) => {
                  const isSelected = selected.has(book.id)
                  const menuActions = bookMenuProps(book)
                  return (
                    <BookContextMenu key={book.id} {...menuActions}>
                      <li
                        className="group relative"
                        title={`${book.title}${book.author ? ` — ${book.author}` : ''}`}
                      >
                        <div className="relative mb-1.5 overflow-hidden rounded-md shadow-xs ring-1 ring-inset ring-black/8 dark:ring-white/10 transition-transform duration-200 group-hover:-translate-y-1 group-hover:shadow-md">
                          <button
                            type="button"
                            className="block w-full text-left"
                            aria-label={`打开《${book.title}》${book.author ? `，作者 ${book.author}` : ''}`}
                            onClick={() => {
                              if (selecting) toggleSelected(book.id)
                              else onOpen(book)
                            }}
                          >
                            <div className="aspect-[2/3]">
                              <CoverImage book={book} />
                            </div>
                            {book.progress > 0.001 ? (
                              <span className="absolute inset-x-0 bottom-0 z-20 h-1 bg-black/25">
                                <span
                                  className="block h-full bg-highlight-gold"
                                  style={{ width: `${Math.round(book.progress * 100)}%` }}
                                />
                              </span>
                            ) : null}
                            {selecting ? (
                              <span
                                className={`absolute top-1.5 right-1.5 z-20 grid size-5 place-items-center rounded-full shadow-sm ${
                                  isSelected ? 'bg-primary text-primary-foreground' : 'bg-black/40 text-white'
                                }`}
                              >
                                {isSelected ? <Check className="size-3" /> : null}
                              </span>
                            ) : null}
                          </button>

                          {/* Card more actions menu (moves together with cover on hover) */}
                          {!selecting ? (
                            <BookDropdownMenu variant="cover" {...menuActions} />
                          ) : null}
                        </div>

                        {/* Minimal reading progress below cover */}
                        <div className="px-0.5 text-[11px] leading-tight">
                          <span
                            className={
                              book.progress > 0.001
                                ? 'font-medium text-foreground/75'
                                : 'text-muted-foreground/80'
                            }
                          >
                            {book.progress > 0.001 ? `已读 ${Math.round(book.progress * 100)}%` : '未读'}
                          </span>
                        </div>
                      </li>
                    </BookContextMenu>
                  )
                })}
              </ul>
            ) : (
              /* List Layout */
              <div className="divide-y divide-border/60 rounded-lg border border-border/80 bg-card overflow-hidden">
                {group.books.map((book) => {
                  const isSelected = selected.has(book.id)
                  const menuActions = bookMenuProps(book)
                  return (
                    <BookContextMenu key={book.id} {...menuActions}>
                      <div
                        className="flex items-center justify-between gap-3 p-3 transition-colors hover:bg-muted/40 cursor-pointer"
                        onClick={() => {
                          if (selecting) toggleSelected(book.id)
                          else onOpen(book)
                        }}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {selecting ? (
                            <span
                              className={`grid size-5 shrink-0 place-items-center rounded-full ${
                                isSelected ? 'bg-primary text-primary-foreground' : 'border border-border'
                              }`}
                            >
                              {isSelected ? <Check className="size-3" /> : null}
                            </span>
                          ) : null}
                          <div className="w-10 h-14 shrink-0 rounded overflow-hidden shadow-xs ring-1 ring-inset ring-black/8 dark:ring-white/10">
                            <CoverImage book={book} compact />
                          </div>
                          <div className="min-w-0 flex-1">
                            <strong className="block text-sm truncate font-medium">{book.title}</strong>
                            <p className="text-xs text-muted-foreground truncate mt-0.5">
                              {book.author || '未知作者'}
                            </p>
                          </div>
                        </div>

                        {/* Progress bar and percentage */}
                        <div className="flex items-center gap-4 shrink-0">
                          <div className="w-24 flex flex-col items-end gap-1">
                            <span className="text-xs text-muted-foreground font-mono">
                              {book.progress > 0.001 ? `${Math.round(book.progress * 100)}%` : '未读'}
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
        <div className="bg-card/95 backdrop-blur-md sticky bottom-3 flex flex-wrap items-center gap-3 rounded-xl border border-border px-4 py-2.5 shadow-lg">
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
