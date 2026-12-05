import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  FilePlus,
  Folder,
  FolderInput,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  FolderUp,
  LayoutGrid,
  List as ListIcon,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  SquareCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  api,
  isAndroid,
  isMacOS,
  isMobile,
  type Book,
  type DroppedImportGroup,
  type PickedFolderFile,
  type Shelf,
} from '../api'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
import { fetchLibrarySnapshot, readLibrarySnapshot } from './libraryCache'
import {
  ensureShelfByName,
  primaryShelfId,
  resolveFolderBooks,
  resolveRootContent,
  type ReadingStatusFilter,
  type SortKey,
} from './libraryFolders'
import {
  findBestDropTarget,
  MOUSE_DRAG_THRESHOLD_PX,
  nextDefaultShelfName,
  TOUCH_CANCEL_MOVE_PX,
  TOUCH_HOLD_MS,
  type DropCandidate,
  type Rect,
} from './bookDragMerge'
import { ShelfFolderGridCard, ShelfFolderListRow } from './ShelfFolderCard'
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
const ROOT_SHELF_VALUE = '__root__'

type ViewMode = 'grid' | 'list'

type ImportSourceItem = {
  name: string
  targetShelfId: string | null
  targetFolderName: string | null
  readBytes: () => Promise<Uint8Array>
}

type ActiveBookDrag = {
  book: Book
  pointerId: number
  width: number
  height: number
  offsetX: number
  offsetY: number
  left: number
  top: number
  target: { kind: 'book' | 'shelf'; id: string; label: string } | null
}

type PendingBookDrag = {
  book: Book
  pointerId: number
  pointerType: string
  startX: number
  startY: number
  offsetX: number
  offsetY: number
  width: number
  height: number
  holdTimer: number | null
}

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
  const [shelves, setShelves] = useState<Shelf[]>(() => initialSnapshot?.shelves ?? [])
  const [loaded, setLoaded] = useState(false)
  const [activeShelfId, setActiveShelfId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('updated')
  const [statusFilter, setStatusFilter] = useState<ReadingStatusFilter>('all')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersActive = sort !== 'updated' || statusFilter !== 'all'
  const [busy, setBusy] = useState(false)
  const importing = useRef(false)
  const [importProgress, setImportProgress] = useState<{
    completed: number
    total: number
    label?: string
  }>({ completed: 0, total: 0 })
  const [importFailures, setImportFailures] = useState<ImportFailure<ImportSourceItem>[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    return (localStorage.getItem('leeef_library_view') as ViewMode) || 'grid'
  })
  const [editing, setEditing] = useState<Book | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  // Shelf management dialogs
  const [newShelfOpen, setNewShelfOpen] = useState(false)
  const [newShelfName, setNewShelfName] = useState('')
  const [pendingShelfBookIds, setPendingShelfBookIds] = useState<string[]>([])
  const [renamingShelf, setRenamingShelf] = useState<Shelf | null>(null)
  const [renameShelfName, setRenameShelfName] = useState('')
  const [deletingShelf, setDeletingShelf] = useState<{ shelf: Shelf; bookCount: number } | null>(
    null,
  )
  const [batchMoveOpen, setBatchMoveOpen] = useState(false)
  const [batchNewShelfName, setBatchNewShelfName] = useState('')
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<Book | 'batch' | null>(null)

  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const [bookDrag, setBookDrag] = useState<ActiveBookDrag | null>(null)
  const activeBookDragRef = useRef<ActiveBookDrag | null>(null)
  const pendingBookDragRef = useRef<PendingBookDrag | null>(null)
  const suppressNextClickRef = useRef(false)
  const mainRef = useRef<HTMLElement>(null)

  const desktop = !isMobile()
  const macDesktop = isMacOS()

  const validShelfIds = useMemo(() => new Set(shelves.map((shelf) => shelf.id)), [shelves])
  const shelfNameById = useMemo(
    () => new Map(shelves.map((shelf) => [shelf.id, shelf.name])),
    [shelves],
  )
  const activeShelf = useMemo(
    () => (activeShelfId ? shelves.find((shelf) => shelf.id === activeShelfId) ?? null : null),
    [shelves, activeShelfId],
  )

  // If the currently opened folder was deleted (e.g. via sync), fall back to root.
  useEffect(() => {
    if (activeShelfId && loaded && !shelves.some((shelf) => shelf.id === activeShelfId)) {
      setActiveShelfId(null)
    }
  }, [activeShelfId, loaded, shelves])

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
    if (!selecting && !activeShelfId) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      if (
        editing ||
        newShelfOpen ||
        renamingShelf ||
        deletingShelf ||
        batchMoveOpen ||
        deleteConfirmTarget
      ) {
        return
      }
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]',
        )
      ) {
        return
      }
      event.preventDefault()
      if (selecting) {
        setSelecting(false)
        setSelected(new Set())
      } else if (activeShelfId) {
        setActiveShelfId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    selecting,
    activeShelfId,
    editing,
    newShelfOpen,
    renamingShelf,
    deletingShelf,
    batchMoveOpen,
    deleteConfirmTarget,
  ])

  const setViewModeAndSave = (mode: ViewMode) => {
    setViewMode(mode)
    localStorage.setItem('leeef_library_view', mode)
  }

  const openFolder = (shelf: Shelf) => {
    setSelecting(false)
    setSelected(new Set())
    setActiveShelfId(shelf.id)
  }

  const returnToRoot = () => {
    setSelecting(false)
    setSelected(new Set())
    setActiveShelfId(null)
  }

  const applySnapshot = (nextBooks: Book[], nextShelves: Shelf[]) => {
    setBooks(nextBooks)
    setShelves(nextShelves)
    setEditing((current) => {
      if (!current) return current
      return nextBooks.find((book) => book.id === current.id) ?? current
    })
  }

  const reload = async () => {
    const { books: nextBooks, shelves: nextShelves } = await fetchLibrarySnapshot({ force: true })
    applySnapshot(nextBooks, nextShelves)
    setLoaded(true)
  }

  useEffect(() => {
    let active = true
    void fetchLibrarySnapshot()
      .then(({ books: nextBooks, shelves: nextShelves }) => {
        if (!active) return
        applySnapshot(nextBooks, nextShelves)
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

  const readFolderFileBytes = (file: PickedFolderFile): (() => Promise<Uint8Array>) => {
    if (file.token) {
      const token = file.token
      return () => api.readStagedImportFile(token)
    }
    if (file.data !== undefined) {
      const encoded = file.data
      return async () => decodeBase64(encoded)
    }
    return async () => {
      throw new Error(`无法读取 ${file.name}`)
    }
  }

  const importItems = async (items: ImportSourceItem[], label?: string) => {
    if (!items.length || importing.current) return
    importing.current = true
    setBusy(true)
    setImportFailures([])
    setImportProgress({ completed: 0, total: items.length, label })
    try {
      const result = await importBatch(
        items,
        async (item) => {
          const source = await item.readBytes()
          const prepared = prepareBookFile({ name: item.name }, source)
          const imported = await api.importBook({
            name: prepared.name,
            data: prepared.bytes,
            title: prepared.title,
            mediaType: prepared.mediaType,
          })
          if (item.targetShelfId) {
            await api.moveBookToShelf(imported.id, item.targetShelfId)
          }
        },
        (completed) => setImportProgress({ completed, total: items.length, label }),
      )
      setImportFailures(result.failures)
      const folderNames = [
        ...new Set(
          items
            .map((item) => item.targetFolderName)
            .filter((name): name is string => Boolean(name)),
        ),
      ]
      if (result.failures.length) {
        const prefix = folderNames.length === 1 ? `目录「${folderNames[0]}」导入完成` : '导入完成'
        toast.error(`${prefix}：成功 ${result.succeeded} 本，失败 ${result.failures.length} 本`)
      } else if (folderNames.length === 1) {
        toast.success(`已导入 ${result.succeeded} 本书到目录「${folderNames[0]}」`)
      } else if (folderNames.length > 1) {
        toast.success(`已导入 ${result.succeeded} 本书到 ${folderNames.length} 个目录`)
      } else {
        toast.success(`已导入 ${result.succeeded} 本书`)
      }
      await reload().catch((cause) =>
        toast.error(`导入结果已保存，刷新书架失败：${String(cause)}`),
      )
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      importing.current = false
      setBusy(false)
    }
  }

  const importPicked = async (files: File[]) => {
    if (!files.length) return
    const targetShelf = activeShelf
    const items: ImportSourceItem[] = files.map((file) => ({
      name: file.name,
      targetShelfId: targetShelf?.id ?? null,
      targetFolderName: targetShelf?.name ?? null,
      readBytes: async () => new Uint8Array(await file.arrayBuffer()),
    }))
    await importItems(items, targetShelf?.name)
  }

  const importFolderGroups = async (groups: DroppedImportGroup[]) => {
    if (!groups.length || importing.current) return
    const emptyFolders: string[] = []
    const nonEmptyGroups = groups.filter((group) => {
      if (group.files.length === 0) {
        if (group.folderName) emptyFolders.push(group.folderName)
        return false
      }
      return true
    })

    if (!nonEmptyGroups.length) {
      if (emptyFolders.length === 1) {
        toast.info(`目录「${emptyFolders[0]}」中没有找到可导入的电子书`)
      } else if (emptyFolders.length > 1) {
        toast.info('所选目录中没有找到可导入的电子书')
      }
      return
    }

    try {
      const workingShelves = [...(await api.listShelves())]
      const items: ImportSourceItem[] = []
      const folderLabels: string[] = []

      for (const group of nonEmptyGroups) {
        let targetShelfId: string | null = activeShelf?.id ?? null
        let targetFolderName: string | null = activeShelf?.name ?? null
        if (group.folderName) {
          const ensured = await ensureShelfByName(
            group.folderName,
            workingShelves,
            (name) => api.createShelf(name),
          )
          if (ensured) {
            targetShelfId = ensured.id
            targetFolderName = ensured.name
            folderLabels.push(ensured.name)
          }
        }
        for (const file of group.files) {
          items.push({
            name: file.name,
            targetShelfId,
            targetFolderName,
            readBytes: readFolderFileBytes(file),
          })
        }
      }

      if (emptyFolders.length > 0) {
        toast.info(`跳过空目录：${emptyFolders.join('、')}`)
      }

      const label = folderLabels.length === 1 ? folderLabels[0] : undefined
      await importItems(items, label)
    } catch (cause) {
      toast.error(String(cause))
    }
  }

  const importFolderGroupsRef = useRef(importFolderGroups)
  importFolderGroupsRef.current = importFolderGroups

  useEffect(() => {
    if (!desktop) return
    let disposed = false
    const dragSub = listen<boolean>('library-drag-state', (event) => {
      if (!disposed) setDragging(Boolean(event.payload))
    })
    const dropSub = listen<DroppedImportGroup[]>('library-paths-dropped', (event) => {
      if (disposed || !Array.isArray(event.payload) || event.payload.length === 0) return
      void importFolderGroupsRef.current(event.payload)
    })
    return () => {
      disposed = true
      void dragSub.then((unlisten) => unlisten()).catch(() => undefined)
      void dropSub.then((unlisten) => unlisten()).catch(() => undefined)
    }
  }, [desktop])

  const onAndroidImport = async () => {
    if (importing.current) return
    setBusy(true)
    try {
      const picked = await invoke<{ name: string; data: string }[]>(
        'plugin:native-bridge|pick_books',
      )
      const targetShelf = activeShelf
      const items: ImportSourceItem[] = (picked ?? []).map((item) => ({
        name: item.name,
        targetShelfId: targetShelf?.id ?? null,
        targetFolderName: targetShelf?.name ?? null,
        readBytes: async () => decodeBase64(item.data),
      }))
      if (!items.length) {
        setBusy(false)
        return
      }
      await importItems(items, targetShelf?.name)
    } catch (cause) {
      setBusy(false)
      toast.error(String(cause))
    }
  }

  const onImportFolder = async () => {
    if (importing.current) return
    setBusy(true)
    try {
      const picked = await api.pickBookFolder()
      if (!picked?.folderName) {
        setBusy(false)
        return
      }
      setBusy(false)
      await importFolderGroups([{ folderName: picked.folderName, files: picked.files ?? [] }])
    } catch (cause) {
      setBusy(false)
      toast.error(String(cause))
    }
  }

  const triggerBookFilePicker = () => {
    if (busy || importing.current) return
    if (isAndroid()) {
      void onAndroidImport()
    } else {
      fileInputRef.current?.click()
    }
  }

  const rootContent = useMemo(
    () =>
      resolveRootContent({
        books,
        shelves,
        query,
        status: statusFilter,
        sort,
      }),
    [books, shelves, query, statusFilter, sort],
  )

  const folderContent = useMemo(
    () =>
      activeShelf
        ? resolveFolderBooks({
            books,
            shelves,
            shelfId: activeShelf.id,
            query,
            status: statusFilter,
            sort,
          })
        : null,
    [activeShelf, books, shelves, query, statusFilter, sort],
  )

  const displayedFolders = activeShelf ? [] : rootContent.folders
  const displayedBooks = activeShelf ? (folderContent?.books ?? []) : rootContent.books
  const isFilteredView = activeShelf ? Boolean(folderContent?.isFiltered) : rootContent.isFiltered
  const canDragMerge = !activeShelf && !selecting && !isFilteredView && !busy

  const selectedInAnyShelf = useMemo(() => {
    if (activeShelf) return selected.size > 0
    for (const id of selected) {
      const book = books.find((item) => item.id === id)
      if (book && primaryShelfId(book, validShelfIds) !== null) return true
    }
    return false
  }, [activeShelf, selected, books, validShelfIds])

  const toggleSelected = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const openCreateShelfDialog = (bookIds: string[] = []) => {
    setPendingShelfBookIds(bookIds)
    setNewShelfName('')
    setNewShelfOpen(true)
  }

  const handleCreateShelf = async () => {
    const trimmed = newShelfName.trim()
    if (!trimmed) return
    try {
      const targetBookIds = pendingShelfBookIds
      const createdId = await api.createShelf(trimmed)
      if (targetBookIds.length > 0 && createdId) {
        await Promise.all(
          targetBookIds.map((bookId) => api.moveBookToShelf(bookId, createdId)),
        )
      }
      setNewShelfName('')
      setPendingShelfBookIds([])
      setNewShelfOpen(false)
      await reload()
      if (targetBookIds.length > 1) {
        toast.success(`已创建目录「${trimmed}」并移入 ${targetBookIds.length} 本书`)
      } else if (targetBookIds.length === 1) {
        toast.success(`已创建目录「${trimmed}」并移入书籍`)
      } else {
        toast.success(`已创建目录「${trimmed}」`)
      }
    } catch (e) {
      toast.error(String(e))
    }
  }

  const openRenameShelfDialog = (shelf: Shelf) => {
    setRenamingShelf(shelf)
    setRenameShelfName(shelf.name)
  }

  const handleRenameShelf = async () => {
    if (!renamingShelf) return
    const trimmed = renameShelfName.trim()
    if (!trimmed) return
    if (trimmed === renamingShelf.name) {
      setRenamingShelf(null)
      return
    }
    try {
      await api.renameShelf(renamingShelf.id, trimmed)
      setRenamingShelf(null)
      setRenameShelfName('')
      await reload()
      toast.success(`目录已重命名为「${trimmed}」`)
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleDeleteShelfConfirmed = async () => {
    if (!deletingShelf) return
    const target = deletingShelf.shelf
    try {
      await api.deleteShelf(target.id)
      if (activeShelfId === target.id) {
        setActiveShelfId(null)
      }
      setDeletingShelf(null)
      await reload()
      toast.success(`已解散目录「${target.name}」`)
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleMoveBookToShelf = async (book: Book, shelfId: string | null) => {
    try {
      await api.moveBookToShelf(book.id, shelfId)
      await reload()
      if (shelfId) {
        const name = shelfNameById.get(shelfId)
        toast.success(name ? `已移入「${name}」` : '已移入目录')
      } else {
        toast.success('已移出目录')
      }
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleMergeBooksIntoNewShelf = async (sourceBook: Book, targetBookId: string) => {
    try {
      const freshShelves = await api.listShelves()
      const name = nextDefaultShelfName(freshShelves)
      const shelfId = await api.createShelf(name)
      await Promise.all([
        api.moveBookToShelf(targetBookId, shelfId),
        api.moveBookToShelf(sourceBook.id, shelfId),
      ])
      await reload()
      toast.success(`已合并为目录「${name}」`, {
        action: {
          label: '重命名',
          onClick: () => openRenameShelfDialog({ id: shelfId, name, sortOrder: 0 }),
        },
      })
    } catch (e) {
      toast.error(String(e))
    }
  }

  const dragDropCallbacksRef = useRef({
    moveToShelf: handleMoveBookToShelf,
    mergeBooks: handleMergeBooksIntoNewShelf,
  })
  dragDropCallbacksRef.current = {
    moveToShelf: handleMoveBookToShelf,
    mergeBooks: handleMergeBooksIntoNewShelf,
  }

  const collectDropCandidates = (excludeBookId: string): DropCandidate[] => {
    const container = mainRef.current
    if (!container) return []
    const candidates: DropCandidate[] = []
    container
      .querySelectorAll<HTMLElement>('[data-drop-shelf-id], [data-drop-book-id]')
      .forEach((element) => {
        const shelfId = element.dataset.dropShelfId
        const bookId = element.dataset.dropBookId
        const label = element.dataset.dropLabel ?? ''
        const domRect = element.getBoundingClientRect()
        const rect: Rect = {
          left: domRect.left,
          top: domRect.top,
          right: domRect.right,
          bottom: domRect.bottom,
        }
        if (shelfId) {
          candidates.push({ kind: 'shelf', id: shelfId, label, rect })
        } else if (bookId && bookId !== excludeBookId) {
          candidates.push({ kind: 'book', id: bookId, label, rect })
        }
      })
    return candidates
  }

  const clearPendingDrag = () => {
    const pending = pendingBookDragRef.current
    if (pending?.holdTimer !== null && pending?.holdTimer !== undefined) {
      window.clearTimeout(pending.holdTimer)
    }
    pendingBookDragRef.current = null
  }

  const cancelBookDrag = () => {
    clearPendingDrag()
    if (activeBookDragRef.current) {
      activeBookDragRef.current = null
      setBookDrag(null)
    }
  }

  const activatePendingDrag = (clientX: number, clientY: number) => {
    const pending = pendingBookDragRef.current
    if (!pending) return
    clearPendingDrag()
    const left = clientX - pending.offsetX
    const top = clientY - pending.offsetY
    const dragRect: Rect = {
      left,
      top,
      right: left + pending.width,
      bottom: top + pending.height,
    }
    const match = findBestDropTarget(dragRect, collectDropCandidates(pending.book.id), null)
    const next: ActiveBookDrag = {
      book: pending.book,
      pointerId: pending.pointerId,
      width: pending.width,
      height: pending.height,
      offsetX: pending.offsetX,
      offsetY: pending.offsetY,
      left,
      top,
      target: match ? { kind: match.kind, id: match.id, label: match.label } : null,
    }
    activeBookDragRef.current = next
    setBookDrag(next)
  }

  const handleBookPointerDown = (book: Book, event: ReactPointerEvent<HTMLElement>) => {
    if (!canDragMerge) return
    if (event.button !== 0) return
    const targetElement = event.target as HTMLElement | null
    if (targetElement?.closest('[data-no-drag="true"], [role="menu"]')) return

    clearPendingDrag()
    const rect = event.currentTarget.getBoundingClientRect()
    const startX = event.clientX
    const startY = event.clientY
    const pending: PendingBookDrag = {
      book,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX,
      startY,
      offsetX: startX - rect.left,
      offsetY: startY - rect.top,
      width: rect.width,
      height: rect.height,
      holdTimer: null,
    }
    if (event.pointerType === 'touch') {
      pending.holdTimer = window.setTimeout(() => {
        if (pendingBookDragRef.current !== pending) return
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(12)
          } catch {
            // Ignore unsupported vibration.
          }
        }
        activatePendingDrag(pending.startX, pending.startY)
      }, TOUCH_HOLD_MS)
    }
    pendingBookDragRef.current = pending
  }

  useEffect(() => {
    if (!canDragMerge) {
      cancelBookDrag()
      return
    }

    const onPointerMove = (event: PointerEvent) => {
      const pending = pendingBookDragRef.current
      if (pending && event.pointerId === pending.pointerId) {
        const dist = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY)
        if (pending.pointerType === 'touch') {
          if (dist > TOUCH_CANCEL_MOVE_PX) {
            clearPendingDrag()
          }
        } else if (dist >= MOUSE_DRAG_THRESHOLD_PX) {
          activatePendingDrag(event.clientX, event.clientY)
        }
        return
      }

      const active = activeBookDragRef.current
      if (!active || event.pointerId !== active.pointerId) return
      const left = event.clientX - active.offsetX
      const top = event.clientY - active.offsetY
      const dragRect: Rect = {
        left,
        top,
        right: left + active.width,
        bottom: top + active.height,
      }
      const match = findBestDropTarget(
        dragRect,
        collectDropCandidates(active.book.id),
        active.target,
      )
      const next: ActiveBookDrag = {
        ...active,
        left,
        top,
        target: match ? { kind: match.kind, id: match.id, label: match.label } : null,
      }
      activeBookDragRef.current = next
      setBookDrag(next)
    }

    const onPointerUp = (event: PointerEvent) => {
      const pending = pendingBookDragRef.current
      if (pending && event.pointerId === pending.pointerId) {
        clearPendingDrag()
      }
      const active = activeBookDragRef.current
      if (!active || event.pointerId !== active.pointerId) return

      const draggedBook = active.book
      const dropTarget = active.target
      activeBookDragRef.current = null
      setBookDrag(null)
      suppressNextClickRef.current = true
      window.setTimeout(() => {
        suppressNextClickRef.current = false
      }, 0)

      if (dropTarget?.kind === 'shelf') {
        void dragDropCallbacksRef.current.moveToShelf(draggedBook, dropTarget.id)
      } else if (dropTarget?.kind === 'book') {
        void dragDropCallbacksRef.current.mergeBooks(draggedBook, dropTarget.id)
      }
    }

    const onTouchMove = (event: TouchEvent) => {
      if (activeBookDragRef.current) {
        event.preventDefault()
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activeBookDragRef.current) {
        event.preventDefault()
        cancelBookDrag()
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', cancelBookDrag)
    window.addEventListener('blur', cancelBookDrag)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('touchmove', onTouchMove, { passive: false })

    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', cancelBookDrag)
      window.removeEventListener('blur', cancelBookDrag)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('touchmove', onTouchMove)
      cancelBookDrag()
    }
  }, [canDragMerge])

  const handleBatchMoveToShelf = async (shelfId: string | null) => {
    const ids = [...selected]
    if (!ids.length) return
    try {
      await Promise.all(ids.map((id) => api.moveBookToShelf(id, shelfId)))
      setBatchMoveOpen(false)
      setBatchNewShelfName('')
      setSelected(new Set())
      setSelecting(false)
      await reload()
      if (shelfId) {
        const name = shelfNameById.get(shelfId)
        toast.success(name ? `已将 ${ids.length} 本书移入「${name}」` : '已移入目录')
      } else {
        toast.success(`已将 ${ids.length} 本书移出目录`)
      }
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleBatchCreateAndMove = async () => {
    const trimmed = batchNewShelfName.trim()
    const ids = [...selected]
    if (!trimmed || !ids.length) return
    try {
      const createdId = await api.createShelf(trimmed)
      await Promise.all(ids.map((id) => api.moveBookToShelf(id, createdId)))
      setBatchMoveOpen(false)
      setBatchNewShelfName('')
      setSelected(new Set())
      setSelecting(false)
      await reload()
      toast.success(`已创建目录「${trimmed}」并移入 ${ids.length} 本书`)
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
    currentShelfId: primaryShelfId(book, validShelfIds),
    desktop,
    selecting,
    selected: selected.has(book.id),
    onOpen,
    onSelect: handleSelectBook,
    onMoveToShelf: (target, shelfId) => void handleMoveBookToShelf(target, shelfId),
    onCreateShelfForBook: (target) => openCreateShelfDialog([target.id]),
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

  const importButtonLabel = activeShelf ? '导入到此目录' : '导入书籍'
  const importButton = (
    <Button type="button" disabled={busy} onClick={triggerBookFilePicker}>
      <Plus className="size-4" />
      {busy ? '导入中…' : importButtonLabel}
    </Button>
  )

  const importTooltip = busy
    ? '导入中…'
    : activeShelf
      ? `导入到「${activeShelf.name}」或导入目录`
      : '导入书籍或目录'

  const importIconButton = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={busy}
          aria-label={importTooltip}
          title={importTooltip}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-52 p-1.5">
        <DropdownMenuItem className="gap-2 px-2 py-1.5" onSelect={triggerBookFilePicker}>
          <FilePlus className="size-4 text-muted-foreground" />
          <span>{activeShelf ? '导入书籍到此目录…' : '导入书籍…'}</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="gap-2 px-2 py-1.5"
          onSelect={() => {
            void onImportFolder()
          }}
        >
          <FolderUp className="size-4 text-muted-foreground" />
          <span>导入整个目录…</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const isLoading =
    !loaded && initialSnapshot === null && books.length === 0 && shelves.length === 0
  const isRootEmpty = !activeShelf && books.length === 0 && shelves.length === 0
  const isFolderEmpty = Boolean(activeShelf && folderContent && folderContent.totalInFolder === 0)
  const isNoMatches =
    !isLoading &&
    !isRootEmpty &&
    !isFolderEmpty &&
    displayedFolders.length === 0 &&
    displayedBooks.length === 0

  const editingShelfId = editing ? primaryShelfId(editing, validShelfIds) : null

  return (
    <main
      ref={mainRef}
      data-scrolling="false"
      className={`group/library relative min-h-full ${
        bookDrag ? 'select-none' : ''
      }`}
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
      {!isAndroid() ? (
        <input
          ref={fileInputRef}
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
      ) : null}

      {dragging ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-4 z-40 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-background/85 backdrop-blur-xs"
        >
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
              <Upload className="size-6" />
            </div>
            <p className="text-base font-medium">
              {activeShelf
                ? `松开即可导入到「${activeShelf.name}」`
                : '松开即可导入电子书或目录'}
            </p>
            <p className="text-xs text-muted-foreground">
              支持 EPUB、TXT、MOBI、AZW3、FB2、PDF，拖入文件夹会自动创建同名书架目录
            </p>
          </div>
        </div>
      ) : null}

      <div
        data-tauri-drag-region={macDesktop ? '' : undefined}
        className="sticky top-0 z-30 border-b border-border/45 bg-background/80 backdrop-blur-md"
      >
        <div
          data-tauri-drag-region={macDesktop ? '' : undefined}
          className="mx-auto flex min-h-[58px] max-w-6xl flex-col justify-center px-5 py-2.5 md:px-8 md:py-3"
        >
          <header
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 md:flex-nowrap"
          >
            {activeShelf ? (
              <div
                data-tauri-drag-region={macDesktop ? '' : undefined}
                className="flex min-w-0 items-center gap-1.5 md:flex-1"
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
                  onClick={returnToRoot}
                >
                  <ArrowLeft className="size-4" />
                  <span>书架</span>
                </Button>
                <span className="text-muted-foreground/50">/</span>
                <div
                  data-tauri-drag-region={macDesktop ? '' : undefined}
                  className="flex min-w-0 items-baseline gap-2"
                >
                  <h1
                    data-tauri-drag-region={macDesktop ? '' : undefined}
                    className="font-heading truncate text-lg font-semibold tracking-tight md:text-xl"
                  >
                    {activeShelf.name}
                  </h1>
                  <span
                    data-tauri-drag-region={macDesktop ? '' : undefined}
                    className="shrink-0 text-xs text-muted-foreground tabular-nums"
                  >
                    {folderContent?.totalInFolder ?? 0} 本书
                  </span>
                </div>
              </div>
            ) : (
              <div
                data-tauri-drag-region={macDesktop ? '' : undefined}
                className="flex min-w-0 items-baseline gap-2 md:flex-1"
              >
                <h1
                  data-tauri-drag-region={macDesktop ? '' : undefined}
                  className="font-heading shrink-0 text-xl font-semibold tracking-tight md:text-[1.375rem]"
                >
                  书架
                </h1>
                {books.length > 0 || shelves.length > 0 ? (
                  <span
                    data-tauri-drag-region={macDesktop ? '' : undefined}
                    className="truncate text-xs text-muted-foreground tabular-nums"
                  >
                    {books.length} 本藏书
                    {shelves.length > 0 ? ` · ${shelves.length} 个目录` : ''}
                  </span>
                ) : null}
              </div>
            )}

            <div className="order-last flex w-full min-w-0 items-center gap-1.5 md:order-0 md:w-52 lg:w-72">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground/80" />
                <Input
                  className="h-8.5 rounded-full border-border/60 bg-card/85 pr-8 pl-8.5 text-sm shadow-2xs"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={
                    activeShelf ? '在当前目录搜索书名或作者…' : '搜索书名、作者或目录…'
                  }
                  aria-label={activeShelf ? '在当前目录搜索书名或作者' : '搜索书名、作者或目录'}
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
                className="relative size-8.5 shrink-0 rounded-full border-border/60 bg-card/85 shadow-2xs"
                aria-expanded={filtersOpen}
                aria-controls="library-filters"
                title="排序与阅读状态"
                onClick={() => setFiltersOpen((open) => !open)}
              >
                <SlidersHorizontal className="size-3.5" />
                <span className="sr-only">{filtersOpen ? '收起筛选' : '排序与阅读状态'}</span>
                {filtersActive ? (
                  <span
                    className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-highlight-gold"
                    aria-hidden
                  />
                ) : null}
              </Button>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                spacing={0}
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

              {!activeShelf ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="新建目录"
                  title="新建目录"
                  onClick={() => openCreateShelfDialog()}
                >
                  <FolderPlus className="size-4" />
                </Button>
              ) : null}

              {importIconButton}

              <Button
                type="button"
                variant={selecting ? 'secondary' : 'ghost'}
                size={selecting ? 'sm' : 'icon-sm'}
                aria-label={selecting ? '完成选择' : '批量选择'}
                title={selecting ? '完成选择' : '批量选择'}
                aria-pressed={selecting}
                disabled={displayedBooks.length === 0 && !selecting}
                onClick={() => {
                  setSelecting((current) => !current)
                  setSelected(new Set())
                }}
              >
                {selecting ? '完成' : <SquareCheck className="size-4" />}
              </Button>

              {activeShelf ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="当前目录操作"
                      title="目录操作"
                    >
                      <MoreVertical className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={6} className="w-44 p-1.5">
                    <DropdownMenuItem
                      className="gap-2 px-2 py-1.5"
                      onSelect={() => openRenameShelfDialog(activeShelf)}
                    >
                      <Pencil className="size-4 text-muted-foreground" />
                      <span>重命名目录…</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      className="gap-2 px-2 py-1.5"
                      onSelect={() =>
                        setDeletingShelf({
                          shelf: activeShelf,
                          bookCount: folderContent?.totalInFolder ?? 0,
                        })
                      }
                    >
                      <Trash2 className="size-4" />
                      <span>解散目录…</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}

              <LibraryDrawerMenu onNavigate={onNavigate} />
            </div>
          </header>

          {filtersOpen ? (
            <div
              id="library-filters"
              className="mt-2.5 flex flex-wrap items-center gap-2.5 rounded-xl border border-border/60 bg-card/80 px-3.5 py-2 shadow-2xs"
            >
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">排序</span>
                <Select value={sort} onValueChange={(value) => setSort(value as SortKey)}>
                  <SelectTrigger
                    className="h-8 w-28 rounded-lg border-border/60 bg-background/80 text-xs"
                    aria-label="排序"
                  >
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
                <span className="text-xs text-muted-foreground">状态</span>
                <Select
                  value={statusFilter}
                  onValueChange={(value) => setStatusFilter(value as ReadingStatusFilter)}
                >
                  <SelectTrigger
                    className="h-8 w-28 rounded-lg border-border/60 bg-background/80 text-xs"
                    aria-label="阅读状态"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    <SelectItem value="unread">未读</SelectItem>
                    <SelectItem value="reading">在读</SelectItem>
                    <SelectItem value="finished">已读完</SelectItem>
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
                    setStatusFilter('all')
                  }}
                >
                  重置
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-5 pt-4 pb-10 md:px-8">
        {busy && importProgress.total > 0 ? (
          <p role="status" className="mb-3 text-sm text-muted-foreground">
            {importProgress.label
              ? `正在导入「${importProgress.label}」：${importProgress.completed} / ${importProgress.total} 本…`
              : `正在导入 ${importProgress.completed} / ${importProgress.total} 本…`}
          </p>
        ) : null}

        {importFailures.length > 0 ? (
          <section aria-label="导入失败的文件" className="mb-4 rounded-lg border p-3 text-sm">
            <p>以下 {importFailures.length} 本未能导入，其余文件已处理：</p>
            <ul className="my-2 max-h-40 space-y-1 overflow-y-auto">
              {importFailures.map(({ item, error }, index) => (
                <li key={index} className="break-words">
                  {item.name}：{error}
                </li>
              ))}
            </ul>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void importItems(importFailures.map(({ item }) => item))}
            >
              重试失败文件
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setImportFailures([])}>
              关闭
            </Button>
          </section>
        ) : null}

      {/* Loading / Empty / No Matches / Bookshelf States */}
      {isLoading ? (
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
      ) : isRootEmpty ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/40 px-4 py-20 text-center">
          <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-muted/70 text-muted-foreground shadow-inner">
            <BookOpen className="size-8 stroke-[1.4]" />
          </div>
          <h3 className="font-heading mb-1.5 text-lg font-semibold">书架还是空的</h3>
          <p className="mb-6 max-w-sm text-xs leading-relaxed text-muted-foreground">
            支持导入 EPUB、TXT、MOBI、AZW3、FB2、PDF 电子书
            {desktop ? '，也可以直接将文件或文件夹拖拽到此窗口。' : '，或直接导入整个目录。'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {importButton}
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void onImportFolder()}
            >
              <FolderUp className="size-4" />
              导入目录
            </Button>
            <Button type="button" variant="outline" onClick={() => openCreateShelfDialog()}>
              <FolderPlus className="size-4" />
              新建目录
            </Button>
          </div>
        </div>
      ) : isFolderEmpty && activeShelf ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/40 px-4 py-20 text-center">
          <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-muted/70 text-muted-foreground shadow-inner">
            <FolderOpen className="size-8 stroke-[1.4]" />
          </div>
          <h3 className="font-heading mb-1.5 text-lg font-semibold">
            「{activeShelf.name}」还是空的
          </h3>
          <p className="mb-6 max-w-sm text-xs leading-relaxed text-muted-foreground">
            可以直接导入书籍到此目录，或在书架中选择已有书籍移入。
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {importButton}
            <Button type="button" variant="outline" onClick={returnToRoot}>
              返回书架
            </Button>
          </div>
        </div>
      ) : isNoMatches ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/40 px-4 py-16 text-center">
          <h3 className="font-heading mb-1 text-base font-semibold">
            {activeShelf ? '当前目录下没有匹配的书' : '没有匹配的书'}
          </h3>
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
              setStatusFilter('all')
              setSort('updated')
            }}
          >
            重置筛选
          </Button>
        </div>
      ) : viewMode === 'grid' ? (
        /* Unified Cover & Folder Grid Layout */
        <ul className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
          {displayedFolders.map((folder) => (
            <ShelfFolderGridCard
              key={folder.shelf.id}
              folder={folder}
              desktop={desktop}
              disabled={selecting}
              isDropTarget={
                bookDrag?.target?.kind === 'shelf' && bookDrag.target.id === folder.shelf.id
              }
              onOpen={openFolder}
              onRename={openRenameShelfDialog}
              onDelete={(shelf, bookCount) => setDeletingShelf({ shelf, bookCount })}
            />
          ))}
          {displayedBooks.map((book) => {
            const isSelected = selected.has(book.id)
            const isDraggedSource = bookDrag?.book.id === book.id
            const isMergeTarget =
              bookDrag?.target?.kind === 'book' && bookDrag.target.id === book.id
            const menuActions = bookMenuProps(book)
            const pct = Math.round(book.progress * 100)
            const started = book.progress > 0.001
            const finished = book.progress >= 0.999
            const folderName =
              !activeShelf && isFilteredView && menuActions.currentShelfId
                ? shelfNameById.get(menuActions.currentShelfId)
                : undefined
            return (
              <BookContextMenu key={book.id} {...menuActions}>
                <li
                  className={`group relative transition-transform duration-150 ${
                    isDraggedSource ? 'scale-[0.97] opacity-30' : ''
                  } ${isMergeTarget ? 'z-20 scale-[1.04]' : ''}`}
                  title={`${book.title}${book.author ? ` — ${book.author}` : ''}${folderName ? `（${folderName}）` : ''}`}
                >
                  <div
                    data-drop-book-id={canDragMerge ? book.id : undefined}
                    data-drop-label={canDragMerge ? book.title : undefined}
                    onPointerDown={
                      canDragMerge ? (event) => handleBookPointerDown(book, event) : undefined
                    }
                    onDragStart={canDragMerge ? (event) => event.preventDefault() : undefined}
                    className={`relative overflow-hidden rounded-[6px] shadow-[0_10px_24px_-12px_rgba(30,24,16,0.34),0_2px_6px_-2px_rgba(30,24,16,0.14)] transition-all duration-150 ease-out group-data-[scrolling=true]/library:transition-none dark:shadow-[0_12px_28px_-10px_rgba(0,0,0,0.65)] ${
                      isMergeTarget || (selecting && isSelected)
                        ? 'ring-[2.5px] ring-primary ring-offset-2 ring-offset-background'
                        : 'ring-1 ring-black/8 group-data-[scrolling=false]/library:group-hover:shadow-[0_12px_26px_-12px_rgba(30,24,16,0.40),0_4px_10px_-3px_rgba(30,24,16,0.16)] group-data-[scrolling=false]/library:group-hover:ring-2 group-data-[scrolling=false]/library:group-hover:ring-primary/45 dark:ring-white/10 dark:group-data-[scrolling=false]/library:group-hover:ring-primary/55'
                    }`}
                  >
                    <button
                      type="button"
                      draggable={false}
                      className="block w-full cursor-pointer text-left"
                      aria-label={
                        selecting
                          ? `${isSelected ? '取消选择' : '选择'}《${book.title}》`
                          : `打开《${book.title}》${book.author ? `，作者 ${book.author}` : ''}`
                      }
                      aria-pressed={selecting ? isSelected : undefined}
                      onClick={() => {
                        if (suppressNextClickRef.current) {
                          suppressNextClickRef.current = false
                          return
                        }
                        if (selecting) toggleSelected(book.id)
                        else onOpen(book)
                      }}
                    >
                      <div className="aspect-[2/3]">
                        <CoverImage book={book} />
                      </div>
                      {isMergeTarget ? (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-primary/15 backdrop-blur-[1px]"
                        >
                          <span className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground shadow-md">
                            <FolderPlus className="size-5" />
                          </span>
                          <span className="rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-medium text-foreground shadow-xs">
                            合并为目录
                          </span>
                        </div>
                      ) : null}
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
                    {!selecting && !bookDrag ? (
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
        /* Unified List Layout */
        <div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/60 bg-card/85 shadow-2xs">
          {displayedFolders.map((folder) => (
            <ShelfFolderListRow
              key={folder.shelf.id}
              folder={folder}
              desktop={desktop}
              disabled={selecting}
              isDropTarget={
                bookDrag?.target?.kind === 'shelf' && bookDrag.target.id === folder.shelf.id
              }
              onOpen={openFolder}
              onRename={openRenameShelfDialog}
              onDelete={(shelf, bookCount) => setDeletingShelf({ shelf, bookCount })}
            />
          ))}
          {displayedBooks.map((book) => {
            const isSelected = selected.has(book.id)
            const isDraggedSource = bookDrag?.book.id === book.id
            const isMergeTarget =
              bookDrag?.target?.kind === 'book' && bookDrag.target.id === book.id
            const menuActions = bookMenuProps(book)
            const folderName =
              !activeShelf && isFilteredView && menuActions.currentShelfId
                ? shelfNameById.get(menuActions.currentShelfId)
                : undefined
            return (
              <BookContextMenu key={book.id} {...menuActions}>
                <div
                  data-drop-book-id={canDragMerge ? book.id : undefined}
                  data-drop-label={canDragMerge ? book.title : undefined}
                  onPointerDown={
                    canDragMerge ? (event) => handleBookPointerDown(book, event) : undefined
                  }
                  onDragStart={canDragMerge ? (event) => event.preventDefault() : undefined}
                  className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5 transition-colors group-data-[scrolling=true]/library:transition-none ${
                    isDraggedSource
                      ? 'opacity-35'
                      : isMergeTarget
                        ? 'bg-primary/12 ring-2 ring-inset ring-primary/70'
                        : selecting && isSelected
                          ? 'bg-primary/10 group-data-[scrolling=false]/library:hover:bg-primary/15'
                          : 'group-data-[scrolling=false]/library:hover:bg-muted/40'
                  }`}
                  onClick={() => {
                    if (suppressNextClickRef.current) {
                      suppressNextClickRef.current = false
                      return
                    }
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
                      <div className="flex items-center gap-2">
                        <strong className="font-heading block truncate text-[15px] font-semibold leading-snug">
                          {book.title}
                        </strong>
                        {folderName ? (
                          <Badge
                            variant="secondary"
                            className="shrink-0 gap-1 px-1.5 py-0 text-[10px] font-normal"
                          >
                            <Folder className="size-2.5" />
                            <span className="max-w-20 truncate">{folderName}</span>
                          </Badge>
                        ) : null}
                      </div>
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

      {/* Floating Drag-to-Merge Ghost */}
      {bookDrag ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-0 left-0 z-50"
          style={{
            width: bookDrag.width,
            height: bookDrag.height,
            transform: `translate3d(${bookDrag.left}px, ${bookDrag.top}px, 0)`,
          }}
        >
          {bookDrag.target ? (
            <div className="absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground shadow-lg">
              {bookDrag.target.kind === 'book'
                ? '松开合并为目录'
                : `松开移入「${bookDrag.target.label}」`}
            </div>
          ) : null}
          {viewMode === 'grid' ? (
            <div className="h-full w-full scale-[1.04] rotate-[1.5deg] overflow-hidden rounded-[6px] opacity-95 shadow-2xl ring-2 ring-primary/70">
              <CoverImage book={bookDrag.book} />
            </div>
          ) : (
            <div className="flex h-full w-full items-center gap-3 rounded-xl border border-primary/60 bg-card/95 px-4 shadow-2xl backdrop-blur-sm">
              <div className="h-12 w-8 shrink-0 overflow-hidden rounded-[3px] shadow-xs">
                <CoverImage book={bookDrag.book} compact />
              </div>
              <span className="font-heading truncate text-sm font-semibold">
                {bookDrag.book.title}
              </span>
            </div>
          )}
        </div>
      ) : null}

      {/* Floating Batch Actions Bar */}
      {selecting ? (
        <div className="sticky bottom-3 z-30 mt-6 flex flex-wrap items-center gap-2.5 rounded-xl border border-border bg-card/95 px-4 py-2.5 shadow-lg backdrop-blur-md">
          <span className="text-sm font-medium">已选 {selected.size} 本书</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (selected.size === displayedBooks.length) setSelected(new Set())
              else setSelected(new Set(displayedBooks.map((book) => book.id)))
            }}
          >
            {selected.size === displayedBooks.length && displayedBooks.length > 0
              ? '取消全选'
              : '全选'}
          </Button>
          {selected.size > 0 ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setBatchNewShelfName('')
                  setBatchMoveOpen(true)
                }}
              >
                <FolderInput className="size-3.5" />
                移入目录
              </Button>
              {selectedInAnyShelf ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleBatchMoveToShelf(null)}
                >
                  <FolderOutput className="size-3.5" />
                  移出目录
                </Button>
              ) : null}
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="ml-auto"
                onClick={() => setDeleteConfirmTarget('batch')}
              >
                <Trash2 className="size-3.5" />
                删除
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      </div>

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
              <DialogDescription>修改书籍元数据或调整所属分类目录。</DialogDescription>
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
                  <Label>所属目录</Label>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    className="h-auto p-0"
                    onClick={() => {
                      if (editing) openCreateShelfDialog([editing.id])
                    }}
                  >
                    <FolderPlus className="mr-1 size-3" />
                    新建目录
                  </Button>
                </div>
                <Select
                  value={editingShelfId ?? ROOT_SHELF_VALUE}
                  onValueChange={(value) => {
                    if (!editing) return
                    const nextShelfId = value === ROOT_SHELF_VALUE ? null : value
                    void handleMoveBookToShelf(editing, nextShelfId)
                  }}
                >
                  <SelectTrigger className="w-full" aria-label="所属目录">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ROOT_SHELF_VALUE}>未分类（书架根目录）</SelectItem>
                    {shelves.map((shelf) => (
                      <SelectItem key={shelf.id} value={shelf.id}>
                        {shelf.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
          if (!open) setPendingShelfBookIds([])
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建目录</DialogTitle>
            <DialogDescription>
              {pendingShelfBookIds.length > 0
                ? '输入目录名称，创建后将自动移入所选书籍。'
                : '在书架创建一个新的分类目录。'}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={newShelfName}
              onChange={(e) => setNewShelfName(e.target.value)}
              placeholder="例如：小说、技术、历史…"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleCreateShelf()
              }}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setNewShelfOpen(false)
                setPendingShelfBookIds([])
              }}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={!newShelfName.trim()}
              onClick={() => void handleCreateShelf()}
            >
              {pendingShelfBookIds.length > 0 ? '创建并移入' : '创建'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename Shelf Dialog */}
      <Dialog
        open={Boolean(renamingShelf)}
        onOpenChange={(open) => {
          if (!open) {
            setRenamingShelf(null)
            setRenameShelfName('')
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>重命名目录</DialogTitle>
            <DialogDescription>修改当前分类目录的名称。</DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={renameShelfName}
              onChange={(e) => setRenameShelfName(e.target.value)}
              placeholder="请输入目录名称"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleRenameShelf()
              }}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setRenamingShelf(null)
                setRenameShelfName('')
              }}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={!renameShelfName.trim()}
              onClick={() => void handleRenameShelf()}
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dissolve Shelf Confirmation Dialog */}
      <Dialog
        open={Boolean(deletingShelf)}
        onOpenChange={(open) => {
          if (!open) setDeletingShelf(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>解散目录？</DialogTitle>
            <DialogDescription>
              {deletingShelf
                ? deletingShelf.bookCount > 0
                  ? `解散后，「${deletingShelf.shelf.name}」将被移除，里面的 ${deletingShelf.bookCount} 本书会回到书架根目录，不会被删除。`
                  : `确认要移除空目录「${deletingShelf.shelf.name}」吗？`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeletingShelf(null)}>
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDeleteShelfConfirmed()}
            >
              确认解散
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Batch Move Books to Shelf Dialog */}
      <Dialog
        open={batchMoveOpen}
        onOpenChange={(open) => {
          setBatchMoveOpen(open)
          if (!open) setBatchNewShelfName('')
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>移入目录</DialogTitle>
            <DialogDescription>
              为选中的 {selected.size} 本书选择目标目录，或直接新建一个目录。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            {shelves.length > 0 ? (
              <div className="grid max-h-56 gap-1.5 overflow-y-auto pr-0.5">
                {shelves.map((shelf) => {
                  const isCurrent = activeShelf?.id === shelf.id
                  return (
                    <Button
                      key={shelf.id}
                      type="button"
                      variant="outline"
                      disabled={isCurrent}
                      className="justify-start gap-2.5 font-normal"
                      onClick={() => void handleBatchMoveToShelf(shelf.id)}
                    >
                      <Folder className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{shelf.name}</span>
                      {isCurrent ? (
                        <span className="ml-auto text-xs text-muted-foreground">当前目录</span>
                      ) : null}
                    </Button>
                  )
                })}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border/70 px-3 py-4 text-center text-xs text-muted-foreground">
                还没有目录，可以在下方输入名称直接创建并移入。
              </p>
            )}

            <div className="grid gap-1.5 border-t border-border/60 pt-3">
              <Label htmlFor="batch-new-shelf" className="text-xs text-muted-foreground">
                或新建目录并移入
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="batch-new-shelf"
                  value={batchNewShelfName}
                  onChange={(e) => setBatchNewShelfName(e.target.value)}
                  placeholder="输入新目录名称…"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      void handleBatchCreateAndMove()
                    }
                  }}
                />
                <Button
                  type="button"
                  disabled={!batchNewShelfName.trim()}
                  onClick={() => void handleBatchCreateAndMove()}
                >
                  创建并移入
                </Button>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBatchMoveOpen(false)}>
              取消
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Book Confirmation Dialog */}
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
            <Button type="button" variant="outline" onClick={() => setDeleteConfirmTarget(null)}>
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDeleteConfirmed()}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
