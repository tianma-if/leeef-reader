import { listen } from '@tauri-apps/api/event'
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  CloudDownload,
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
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  SquareCheck,
  StickyNote,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  api,
  isMacOS,
  isMobile,
  isTauriRuntime,
  type Book,
  type DroppedImportGroup,
  type PickedFolderFile,
  type SettingsSyncStatus,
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
  buildShelfTreeOptions,
  ensureShelfPath,
  getDescendantShelfIds,
  getShelfAncestors,
  getShelfPathLabel,
  normalizedShelfParentId,
  primaryShelfId,
  resolveFolderBooks,
  resolveRootContent,
  type ReadingStatusFilter,
  type SortKey,
} from './libraryFolders'
import { FolderImportDialog } from './FolderImportDialog'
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
import { attachScrollHoverGuard } from './scrollHoverGuard'
import { canLibraryGoBack, resolveLibraryBackAction } from './libraryBack'
import { isBookDownloading, resolveLibrarySyncBanner } from './syncBanner'
import {
  hasOpenDismissableOverlay,
  OPEN_OVERLAY_SELECTOR,
  useAndroidBackHandler,
} from '../lib/androidBack'
import { useLibraryRefresh } from '../lib/useLibraryRefresh'
import {
  fetchSyncStatus,
  readCachedSyncStatus,
  writeCachedSyncStatus,
} from '../lib/runtimeCache'
import { importBatch, type ImportFailure } from './importBatch'
import {
  excerptExportContent,
  safeExportFilename,
  type ExcerptExportFormat,
} from '../notes/exportExcerpts'
import { saveTextExport } from '../notes/saveExport'
import type { SettingsSection } from '../settings/SettingsScreen'

type Props = {
  initialShelfId?: string | null
  onActiveShelfChange?: (shelfId: string | null) => void
  showAiShortcut?: boolean
  onOpen: (book: Book) => void
  onOpenNotes?: (bookId: string) => void
  onNavigate?: (tab: LibraryNavTarget, settingsSection?: SettingsSection) => void
}

const ACCEPT = '.epub,.txt,.mobi,.azw3,.fb2,.pdf,application/epub+zip,text/plain,application/pdf'
const ROOT_SHELF_VALUE = '__root__'
const DESKTOP_SHELF_GRID_CLASS =
  'grid grid-cols-1 gap-x-6 gap-y-7 min-[240px]:grid-cols-[repeat(auto-fill,164px)]'
const MOBILE_SHELF_GRID_CLASS =
  'grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-x-4 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(116px,1fr))] sm:gap-x-5 sm:gap-y-6'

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
  initialLeft: number
  initialTop: number
  left: number
  top: number
  moved: boolean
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

export function LibraryScreen({
  initialShelfId = null,
  onActiveShelfChange,
  showAiShortcut = false,
  onOpen,
  onOpenNotes,
  onNavigate,
}: Props) {
  const [initialSnapshot] = useState(() => readLibrarySnapshot())
  const [books, setBooks] = useState<Book[]>(() => initialSnapshot?.books ?? [])
  const [shelves, setShelves] = useState<Shelf[]>(() => initialSnapshot?.shelves ?? [])
  const [loaded, setLoaded] = useState(false)
  const [activeShelfId, setActiveShelfIdState] = useState<string | null>(initialShelfId)
  const setActiveShelfId = (nextShelfId: string | null) => {
    setActiveShelfIdState(nextShelfId)
    onActiveShelfChange?.(nextShelfId)
  }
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
  const [syncStatus, setSyncStatus] = useState<SettingsSyncStatus | null>(() =>
    readCachedSyncStatus(),
  )
  const [downloadingBookIds, setDownloadingBookIds] = useState<Set<string>>(() => new Set())
  const [triggeringSync, setTriggeringSync] = useState(false)

  // Shelf management dialogs
  const [newShelfOpen, setNewShelfOpen] = useState(false)
  const [newShelfName, setNewShelfName] = useState('')
  const [pendingShelfBookIds, setPendingShelfBookIds] = useState<string[]>([])
  const [renamingShelf, setRenamingShelf] = useState<Shelf | null>(null)
  const [renameShelfName, setRenameShelfName] = useState('')
  const [movingShelf, setMovingShelf] = useState<Shelf | null>(null)
  const [deletingShelf, setDeletingShelf] = useState<{
    shelf: Shelf
    bookCount: number
    childFolderCount: number
  } | null>(null)
  const [pendingFolderImport, setPendingFolderImport] = useState<{
    folderName: string
    files: PickedFolderFile[]
  } | null>(null)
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
  const scrollerRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const desktop = !isMobile()
  const macDesktop = isMacOS()
  const shelfGridClass = desktop ? DESKTOP_SHELF_GRID_CLASS : MOBILE_SHELF_GRID_CLASS

  const validShelfIds = useMemo(() => new Set(shelves.map((shelf) => shelf.id)), [shelves])
  const shelfNameById = useMemo(
    () => new Map(shelves.map((shelf) => [shelf.id, shelf.name])),
    [shelves],
  )
  const activeShelf = useMemo(
    () => (activeShelfId ? shelves.find((shelf) => shelf.id === activeShelfId) ?? null : null),
    [shelves, activeShelfId],
  )
  const activeShelfAncestors = useMemo(
    () => (activeShelf ? getShelfAncestors(shelves, activeShelf.id) : []),
    [shelves, activeShelf],
  )
  const activeParentShelfId = useMemo(
    () => (activeShelf ? normalizedShelfParentId(shelves, activeShelf.id) : null),
    [shelves, activeShelf],
  )
  const shelfTreeOptions = useMemo(() => buildShelfTreeOptions(shelves), [shelves])
  const moveShelfOptions = useMemo(() => {
    if (!movingShelf) return []
    return buildShelfTreeOptions(shelves, getDescendantShelfIds(shelves, movingShelf.id))
  }, [shelves, movingShelf])

  useEffect(() => {
    setActiveShelfIdState(initialShelfId)
  }, [initialShelfId])

  // If the currently opened folder was deleted (e.g. via sync), fall back to root.
  useEffect(() => {
    if (activeShelfId && loaded && !shelves.some((shelf) => shelf.id === activeShelfId)) {
      setActiveShelfId(null)
    }
  }, [activeShelfId, loaded, shelves])

  useLayoutEffect(() => {
    const main = mainRef.current
    const scroller = scrollerRef.current
    if (!main) return
    if (!desktop || !scroller) {
      main.dataset.scrolling = 'false'
      return
    }
    return attachScrollHoverGuard(scroller, main)
  }, [desktop])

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

  const setViewModeAndSave = (mode: ViewMode) => {
    setViewMode(mode)
    localStorage.setItem('leeef_library_view', mode)
  }

  const openShelfById = (shelfId: string | null) => {
    setSelecting(false)
    setSelected(new Set())
    setActiveShelfId(shelfId)
  }

  const openFolder = (shelf: Shelf) => {
    openShelfById(shelf.id)
  }

  const returnToRoot = () => {
    openShelfById(null)
  }

  const goUpOneLevel = () => {
    openShelfById(activeParentShelfId)
  }

  const handleLibraryBack = () => {
    const action = resolveLibraryBackAction({
      isDraggingBook: activeBookDragRef.current !== null || bookDrag !== null,
      isSelecting: selecting,
      hasSearchQuery: query.length > 0,
      hasStatusFilter: statusFilter !== 'all',
      filtersOpen,
      activeShelfId,
      parentShelfId: activeParentShelfId,
    })
    switch (action.type) {
      case 'cancel-drag':
        cancelBookDrag()
        return true
      case 'exit-selection':
        setSelecting(false)
        setSelected(new Set())
        return true
      case 'reset-filters':
        setQuery('')
        setStatusFilter('all')
        setFiltersOpen(false)
        searchInputRef.current?.blur()
        return true
      case 'close-filters':
        setFiltersOpen(false)
        return true
      case 'navigate-shelf':
        openShelfById(action.shelfId)
        return true
      case 'none':
        return false
    }
  }

  const canGoBack = canLibraryGoBack({
    isDraggingBook: bookDrag !== null,
    isSelecting: selecting,
    hasSearchQuery: query.length > 0,
    hasStatusFilter: statusFilter !== 'all',
    filtersOpen,
    activeShelfId,
  })

  useAndroidBackHandler(canGoBack, () => {
    handleLibraryBack()
  })

  useEffect(() => {
    if (!canGoBack) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      if (
        editing ||
        newShelfOpen ||
        renamingShelf ||
        movingShelf ||
        deletingShelf ||
        pendingFolderImport ||
        batchMoveOpen ||
        deleteConfirmTarget ||
        importFailures.length > 0
      ) {
        return
      }
      if (hasOpenDismissableOverlay(document, OPEN_OVERLAY_SELECTOR)) {
        return
      }
      if (handleLibraryBack()) {
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    canGoBack,
    bookDrag,
    selecting,
    query,
    statusFilter,
    filtersOpen,
    activeShelfId,
    activeParentShelfId,
    editing,
    newShelfOpen,
    renamingShelf,
    movingShelf,
    deletingShelf,
    pendingFolderImport,
    batchMoveOpen,
    deleteConfirmTarget,
    importFailures.length,
  ])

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

  useEffect(() => {
    if (!isTauriRuntime()) return
    let disposed = false
    let observed = 0
    let unlisten: (() => void) | undefined
    void listen<SettingsSyncStatus>('settings-sync-status', (event) => {
      observed += 1
      writeCachedSyncStatus(event.payload)
      if (!disposed) setSyncStatus(event.payload)
    })
      .then((stop) => {
        if (disposed) {
          stop()
          return
        }
        unlisten = stop
        const seen = observed
        void fetchSyncStatus()
          .then((status) => {
            if (!disposed && seen === observed) setSyncStatus(status)
          })
          .catch(() => undefined)
      })
      .catch(() => undefined)
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  const handleTriggerSync = async () => {
    if (triggeringSync || syncStatus?.running) return
    setTriggeringSync(true)
    try {
      const next = await api.settingsSyncNow()
      writeCachedSyncStatus(next)
      setSyncStatus(next)
    } catch (cause) {
      toast.error(String(cause))
      void fetchSyncStatus({ force: true })
        .then((next) => setSyncStatus(next))
        .catch(() => undefined)
    } finally {
      setTriggeringSync(false)
    }
  }

  const handleOpenBook = (book: Book) => {
    if (book.isAvailableLocally) {
      onOpen(book)
      return
    }
    if (downloadingBookIds.has(book.id)) {
      toast.info(`正在同步《${book.title}》，请稍候…`)
      return
    }
    setDownloadingBookIds((current) => {
      const next = new Set(current)
      next.add(book.id)
      return next
    })
    void api
      .syncDownloadBook(book.id)
      .then(async (downloaded) => {
        await reload().catch(() => undefined)
        onOpen(downloaded)
      })
      .catch((cause) => {
        const message = String(cause)
        if (message.includes('仍在从其他设备上传')) toast.info(message)
        else toast.error(message)
      })
      .finally(() => {
        setDownloadingBookIds((current) => {
          const next = new Set(current)
          next.delete(book.id)
          return next
        })
      })
  }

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

  const importFolderGroups = async (
    groups: DroppedImportGroup[],
    options?: { preserveHierarchy?: boolean },
  ) => {
    if (!groups.length || importing.current) return
    const preserveHierarchy = options?.preserveHierarchy ?? true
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
      const baseParentId = activeShelf?.id ?? null
      const items: ImportSourceItem[] = []
      const folderLabels: string[] = []

      for (const group of nonEmptyGroups) {
        const rootSegment = group.folderName?.trim() || null
        if (rootSegment) folderLabels.push(rootSegment)
        for (const file of group.files) {
          const nestedSegments = preserveHierarchy
            ? (file.relativePath ?? []).map((segment) => segment.trim()).filter(Boolean)
            : []
          const pathSegments = rootSegment ? [rootSegment, ...nestedSegments] : nestedSegments
          let targetShelfId: string | null = baseParentId
          let targetFolderName: string | null = activeShelf?.name ?? null
          if (pathSegments.length > 0) {
            const ensured = await ensureShelfPath(
              pathSegments,
              baseParentId,
              workingShelves,
              (name, parentId) => api.createShelf(name, parentId),
            )
            if (ensured) {
              targetShelfId = ensured.id
              targetFolderName = rootSegment ?? ensured.name
            }
          }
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
      void importFolderGroupsRef.current(event.payload, { preserveHierarchy: true })
    })
    return () => {
      disposed = true
      void dragSub.then((unlisten) => unlisten()).catch(() => undefined)
      void dropSub.then((unlisten) => unlisten()).catch(() => undefined)
    }
  }, [desktop])

  const onNativePickBooks = async () => {
    if (importing.current) return
    setBusy(true)
    try {
      const picked = await api.pickBooks()
      const targetShelf = activeShelf
      const items: ImportSourceItem[] = (picked ?? []).map((item) => ({
        name: item.name,
        targetShelfId: targetShelf?.id ?? null,
        targetFolderName: targetShelf?.name ?? null,
        readBytes: readFolderFileBytes(item),
      }))
      if (!items.length) {
        setBusy(false)
        return
      }
      setBusy(false)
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
      setBusy(false)
      if (!picked?.folderName) {
        return
      }
      const files = picked.files ?? []
      if (files.length === 0) {
        toast.info(`目录「${picked.folderName}」中没有找到可导入的电子书`)
        return
      }
      setPendingFolderImport({ folderName: picked.folderName, files })
    } catch (cause) {
      setBusy(false)
      toast.error(String(cause))
    }
  }

  const triggerBookFilePicker = () => {
    if (busy || importing.current) return
    if (isTauriRuntime()) {
      void onNativePickBooks()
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

  const displayedFolders = activeShelf ? (folderContent?.folders ?? []) : rootContent.folders
  const displayedBooks = activeShelf ? (folderContent?.books ?? []) : rootContent.books
  const isFilteredView = activeShelf ? Boolean(folderContent?.isFiltered) : rootContent.isFiltered
  const canDragMerge = !selecting && !isFilteredView && !busy
  const shelfSummary = useMemo(() => {
    if (isFilteredView) {
      const parts: string[] = []
      if (displayedFolders.length > 0) parts.push(`${displayedFolders.length} 个目录`)
      parts.push(`${displayedBooks.length} 本书`)
      return `匹配 ${parts.join(' · ')}`
    }
    if (activeShelf) {
      const childFolderCount = folderContent?.childFolderCount ?? 0
      const totalInFolder = folderContent?.totalInFolder ?? 0
      return `${childFolderCount > 0 ? `${childFolderCount} 个子目录 · ` : ''}${totalInFolder} 本书`
    }
    const parts: string[] = []
    if (books.length > 0) parts.push(`${books.length} 本藏书`)
    if (shelves.length > 0) parts.push(`${shelves.length} 个目录`)
    return parts.join(' · ')
  }, [
    isFilteredView,
    displayedFolders.length,
    displayedBooks.length,
    activeShelf,
    folderContent?.childFolderCount,
    folderContent?.totalInFolder,
    books.length,
    shelves.length,
  ])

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
      const parentId = activeShelf?.id
      const createdId = await api.createShelf(trimmed, parentId)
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
        toast.success(parentId ? `已创建子目录「${trimmed}」` : `已创建目录「${trimmed}」`)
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

  const handleMoveShelf = async (targetParentId: string | null) => {
    if (!movingShelf) return
    try {
      await api.moveShelf(movingShelf.id, targetParentId)
      const movedName = movingShelf.name
      setMovingShelf(null)
      await reload()
      if (targetParentId) {
        const targetName = shelfNameById.get(targetParentId)
        toast.success(
          targetName
            ? `已将目录「${movedName}」移入「${targetName}」`
            : `已移动目录「${movedName}」`,
        )
      } else {
        toast.success(`已将目录「${movedName}」移至书架根目录`)
      }
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleDeleteShelfConfirmed = async () => {
    if (!deletingShelf) return
    const target = deletingShelf.shelf
    const nextShelfId =
      activeShelfId === target.id ? normalizedShelfParentId(shelves, target.id) : activeShelfId
    try {
      await api.deleteShelf(target.id)
      if (activeShelfId === target.id) {
        setActiveShelfId(nextShelfId)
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
      const parentId = activeShelf?.id
      const shelfId = await api.createShelf(name, parentId)
      await Promise.all([
        api.moveBookToShelf(targetBookId, shelfId),
        api.moveBookToShelf(sourceBook.id, shelfId),
      ])
      await reload()
      toast.success(`已合并为目录「${name}」`, {
        action: {
          label: '重命名',
          onClick: () => openRenameShelfDialog({ id: shelfId, parentId: parentId ?? null, name, sortOrder: 0 }),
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

  const activatePendingDrag = (clientX: number, clientY: number, moved = false) => {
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
      initialLeft: left,
      initialTop: top,
      left,
      top,
      moved,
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
          activatePendingDrag(event.clientX, event.clientY, true)
        }
        return
      }

      const active = activeBookDragRef.current
      if (!active || event.pointerId !== active.pointerId) return
      const left = event.clientX - active.offsetX
      const top = event.clientY - active.offsetY
      const moved =
        active.moved ||
        Math.hypot(left - active.initialLeft, top - active.initialTop) > TOUCH_CANCEL_MOVE_PX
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
        moved,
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

    const onContextMenuCapture = (event: MouseEvent) => {
      const active = activeBookDragRef.current
      if (active?.moved) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (active || pendingBookDragRef.current) {
        cancelBookDrag()
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', cancelBookDrag)
    window.addEventListener('blur', cancelBookDrag)
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('contextmenu', onContextMenuCapture, true)

    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', cancelBookDrag)
      window.removeEventListener('blur', cancelBookDrag)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('contextmenu', onContextMenuCapture, true)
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
      const createdId = await api.createShelf(trimmed, activeShelf?.id)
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
    onOpen: handleOpenBook,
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
  const isFolderEmpty = Boolean(
    activeShelf &&
      folderContent &&
      folderContent.totalInFolder === 0 &&
      folderContent.childFolderCount === 0,
  )
  const isNoMatches =
    !isLoading &&
    !isRootEmpty &&
    !isFolderEmpty &&
    displayedFolders.length === 0 &&
    displayedBooks.length === 0

  const editingShelfId = editing ? primaryShelfId(editing, validShelfIds) : null
  const pendingFileCount = useMemo(
    () => books.reduce((count, book) => count + (book.isAvailableLocally ? 0 : 1), 0),
    [books],
  )
  const syncBanner = useMemo(
    () => resolveLibrarySyncBanner(syncStatus, pendingFileCount),
    [syncStatus, pendingFileCount],
  )
  const canManualSync = Boolean(syncStatus?.paired && syncStatus?.configured)

  return (
    <main
      ref={mainRef}
      className={`group/library relative flex h-full min-h-0 flex-col ${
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
      {!isTauriRuntime() ? (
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
              支持 EPUB、TXT、MOBI、AZW3、FB2、PDF，拖入文件夹会自动保留多层级书架目录
            </p>
          </div>
        </div>
      ) : null}

      <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto">
        <div
          data-tauri-drag-region={macDesktop ? '' : undefined}
          className="sticky top-0 z-30 border-b border-black/[0.06] bg-background/72 shadow-[0_1px_12px_-4px_rgba(20,24,36,0.06),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/[0.08] dark:bg-background/68 dark:shadow-[0_1px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]"
        >
        <div
          data-tauri-drag-region={macDesktop ? '' : undefined}
          className={`mx-auto flex min-h-[58px] max-w-7xl flex-col justify-center px-5 py-2.5 md:px-8 md:py-3 ${
            macDesktop ? 'pl-[5rem] min-[1440px]:pl-8' : ''
          }`}
        >
          <header
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className="flex flex-wrap items-center gap-x-3 gap-y-2.5 md:flex-nowrap md:gap-x-3.5"
          >
            {activeShelf ? (
              <div
                data-tauri-drag-region={macDesktop ? '' : undefined}
                className="flex min-w-0 flex-1 items-center gap-1 md:flex-initial"
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
                  onClick={goUpOneLevel}
                  aria-label="返回上一级"
                >
                  <ArrowLeft className="size-4" />
                  <span>{activeParentShelfId ? '上一级' : '书架'}</span>
                </Button>
                <nav
                  aria-label="目录路径"
                  data-tauri-drag-region={macDesktop ? '' : undefined}
                  className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
                >
                  {activeParentShelfId ? (
                    <>
                      <button
                        type="button"
                        onClick={returnToRoot}
                        className="shrink-0 cursor-pointer rounded px-1 py-0.5 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      >
                        书架
                      </button>
                      <span className="shrink-0 text-muted-foreground/50">/</span>
                    </>
                  ) : (
                    <span className="shrink-0 text-muted-foreground/50">/</span>
                  )}
                  {activeShelfAncestors.slice(0, -1).map((ancestor) => (
                    <Fragment key={ancestor.id}>
                      <button
                        type="button"
                        onClick={() => openShelfById(ancestor.id)}
                        className="max-w-24 shrink-0 cursor-pointer truncate rounded px-1 py-0.5 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                        title={ancestor.name}
                      >
                        {ancestor.name}
                      </button>
                      <span className="shrink-0 text-muted-foreground/50">/</span>
                    </Fragment>
                  ))}
                  <h1
                    data-tauri-drag-region={macDesktop ? '' : undefined}
                    className="font-heading truncate text-lg font-semibold tracking-tight md:text-xl"
                    title={activeShelf.name}
                  >
                    {activeShelf.name}
                  </h1>
                </nav>
              </div>
            ) : (
              <h1
                data-tauri-drag-region={macDesktop ? '' : undefined}
                className="font-heading shrink-0 text-xl font-semibold tracking-tight md:text-[1.375rem]"
              >
                书架
              </h1>
            )}

            <div
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className="order-last flex w-full min-w-0 items-center gap-1.5 md:order-0 md:w-60 md:min-w-44 lg:w-72 xl:w-80"
            >
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground/80" />
                <Input
                  ref={searchInputRef}
                  className="h-8.5 rounded-full border-black/[0.07] bg-card/75 pr-8 pl-8.5 text-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_1px_2px_rgba(20,24,36,0.03)] backdrop-blur-sm dark:border-white/[0.1] dark:bg-card/65 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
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
                className="relative size-8.5 shrink-0 rounded-full border-black/[0.07] bg-card/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_1px_2px_rgba(20,24,36,0.03)] backdrop-blur-sm dark:border-white/[0.1] dark:bg-card/65 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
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

            <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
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

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={activeShelf ? '新建子目录' : '新建目录'}
                title={activeShelf ? '新建子目录' : '新建目录'}
                onClick={() => openCreateShelfDialog()}
              >
                <FolderPlus className="size-4" />
              </Button>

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
                    <DropdownMenuItem
                      className="gap-2 px-2 py-1.5"
                      onSelect={() => setMovingShelf(activeShelf)}
                    >
                      <FolderInput className="size-4 text-muted-foreground" />
                      <span>移动到目录…</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      className="gap-2 px-2 py-1.5"
                      onSelect={() =>
                        setDeletingShelf({
                          shelf: activeShelf,
                          bookCount: folderContent?.directBookCount ?? 0,
                          childFolderCount: folderContent?.childFolderCount ?? 0,
                        })
                      }
                    >
                      <Trash2 className="size-4" />
                      <span>解散目录…</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}

              {!activeShelf && onNavigate ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="书摘"
                    title="书摘"
                    onClick={() => onNavigate('notes')}
                  >
                    <StickyNote className="size-4" />
                  </Button>
                  {showAiShortcut ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="AI 助手"
                      title="AI 助手"
                      onClick={() => onNavigate('ai')}
                    >
                      <Sparkles className="size-4" />
                    </Button>
                  ) : null}
                </>
              ) : null}

              <LibraryDrawerMenu onNavigate={onNavigate} />
            </div>
          </header>

          {filtersOpen ? (
            <div
              id="library-filters"
              className="mt-2.5 flex flex-wrap items-center gap-2.5 rounded-2xl border border-black/[0.06] bg-card/75 px-3.5 py-2 shadow-[0_6px_20px_-8px_rgba(20,24,36,0.12),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-md dark:border-white/[0.08] dark:bg-card/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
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

      <div className="mx-auto max-w-7xl px-5 pt-4 pb-10 md:px-8 md:pt-5">
        {!isLoading &&
        !isRootEmpty &&
        ((!isFolderEmpty && !isNoMatches && Boolean(shelfSummary)) || Boolean(syncBanner)) ? (
          <div className="-mt-2 mb-1.5 flex h-4 items-center justify-between gap-3 px-0.5 text-[11px] leading-none text-muted-foreground md:-mt-3">
            {!isFolderEmpty && !isNoMatches && shelfSummary ? (
              <p className="shrink-0 text-muted-foreground/75 tabular-nums select-none">
                {shelfSummary}
              </p>
            ) : (
              <span />
            )}

            {syncBanner ? (
              <div
                role="status"
                aria-live="polite"
                title={
                  syncBanner.detail ? `${syncBanner.title} · ${syncBanner.detail}` : syncBanner.title
                }
                className="ml-auto flex min-w-0 items-center gap-1.5"
              >
                {syncBanner.mode === 'syncing' ? (
                  <RefreshCw className="size-3 shrink-0 animate-spin text-primary" />
                ) : (
                  <CloudDownload className="size-3 shrink-0 text-muted-foreground/80" />
                )}
                <span className="truncate">
                  {syncBanner.title}
                  {syncBanner.detail && syncBanner.mode === 'syncing' ? (
                    <span className="hidden text-muted-foreground/70 sm:inline">
                      {' · '}
                      {syncBanner.detail}
                    </span>
                  ) : null}
                </span>
                {syncBanner.percent !== null ? (
                  <>
                    <Progress
                      value={syncBanner.percent}
                      aria-label={syncBanner.title}
                      className="h-1 w-14 shrink-0 sm:w-20"
                    />
                    <span className="shrink-0 font-mono tabular-nums">
                      {syncBanner.percent}%
                    </span>
                  </>
                ) : null}
                {syncBanner.mode === 'pending' && canManualSync ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="h-4 shrink-0 gap-1 rounded-full px-1.5 text-[11px] leading-none text-primary hover:bg-primary/10 hover:text-primary"
                    disabled={triggeringSync || Boolean(syncStatus?.running)}
                    onClick={() => void handleTriggerSync()}
                  >
                    <RefreshCw className={`size-2.5 ${triggeringSync ? 'animate-spin' : ''}`} />
                    立即同步
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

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
            className={shelfGridClass}
          >
            {Array.from({ length: 14 }, (_, index) => (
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
            {syncStatus?.running && syncStatus.libraryEnabled ? (
              <RefreshCw className="size-7 animate-spin text-primary stroke-[1.6]" />
            ) : (
              <BookOpen className="size-8 stroke-[1.4]" />
            )}
          </div>
          <h3 className="font-heading mb-1.5 text-lg font-semibold">
            {syncStatus?.running && syncStatus.libraryEnabled ? '正在同步云端书架…' : '书架还是空的'}
          </h3>
          <p className="mb-6 max-w-sm text-xs leading-relaxed text-muted-foreground">
            {syncStatus?.running && syncStatus.libraryEnabled
              ? '书名与目录会优先同步显示，书籍文件随后在后台自动下载。'
              : `支持导入 EPUB、TXT、MOBI、AZW3、FB2、PDF 电子书${
                  desktop ? '，也可以直接将文件或文件夹拖拽到此窗口。' : '，或直接导入整个目录。'
                }`}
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
            可以直接导入书籍或子目录到这里，或在书架中选择已有书籍移入。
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
              新建子目录
            </Button>
            <Button type="button" variant="outline" onClick={goUpOneLevel}>
              {activeParentShelfId ? '返回上一级' : '返回书架'}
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
        <ul className={shelfGridClass}>
          {displayedFolders.map((folder) => (
            <ShelfFolderGridCard
              key={folder.shelf.id}
              folder={folder}
              desktop={desktop}
              disabled={selecting}
              isDragging={Boolean(bookDrag)}
              isDropTarget={
                bookDrag?.target?.kind === 'shelf' && bookDrag.target.id === folder.shelf.id
              }
              onOpen={openFolder}
              onRename={openRenameShelfDialog}
              onMove={(shelf) => setMovingShelf(shelf)}
              onDelete={(shelf, bookCount, childFolderCount) =>
                setDeletingShelf({ shelf, bookCount, childFolderCount })
              }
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
            const isPlaceholder = !book.isAvailableLocally
            const isDownloading = isBookDownloading(book, syncStatus, downloadingBookIds)
            const folderName =
              isFilteredView && menuActions.currentShelfId && menuActions.currentShelfId !== activeShelf?.id
                ? getShelfPathLabel(shelves, menuActions.currentShelfId)
                : undefined
            return (
              <BookContextMenu key={book.id} {...menuActions}>
                <li
                  className={`group relative [contain:layout_style] ${bookDrag ? 'transition-transform duration-150' : ''} ${
                    isDraggedSource ? 'scale-[0.97] opacity-30' : ''
                  } ${isMergeTarget ? 'z-20 scale-[1.04]' : ''}`}
                  title={`${book.title}${book.author ? ` — ${book.author}` : ''}${folderName ? `（${folderName}）` : ''}${
                    isPlaceholder ? (isDownloading ? ' · 正在同步文件' : ' · 等待同步文件') : ''
                  }`}
                >
                  <div
                    data-drop-book-id={canDragMerge ? book.id : undefined}
                    data-drop-label={canDragMerge ? book.title : undefined}
                    onPointerDown={
                      canDragMerge ? (event) => handleBookPointerDown(book, event) : undefined
                    }
                    onDragStart={canDragMerge ? (event) => event.preventDefault() : undefined}
                    className={`relative overflow-hidden rounded-[6px] shadow-[0_4px_12px_-4px_rgba(30,24,16,0.18),0_1px_3px_rgba(30,24,16,0.08)] transition-[transform,box-shadow] duration-200 ease-out group-data-[scrolling=true]/library:transition-none dark:shadow-[0_6px_16px_-6px_rgba(0,0,0,0.45)] ${
                      isMergeTarget || (selecting && isSelected)
                        ? 'ring-[2.5px] ring-primary ring-offset-2 ring-offset-background'
                        : 'ring-1 ring-black/8 group-data-[scrolling=false]/library:group-hover:-translate-y-0.5 group-data-[scrolling=false]/library:group-hover:shadow-[0_10px_22px_-8px_rgba(30,24,16,0.26),0_2px_6px_-2px_rgba(30,24,16,0.12)] group-data-[scrolling=false]/library:group-hover:ring-2 group-data-[scrolling=false]/library:group-hover:ring-primary/35 dark:ring-white/10 dark:group-data-[scrolling=false]/library:group-hover:ring-primary/45'
                    }`}
                  >
                    <button
                      type="button"
                      draggable={false}
                      className="block w-full cursor-pointer text-left group-data-[scrolling=true]/library:cursor-default"
                      aria-label={
                        selecting
                          ? `${isSelected ? '取消选择' : '选择'}《${book.title}》`
                          : isPlaceholder
                            ? `${isDownloading ? '正在同步' : '下载并打开'}《${book.title}》${
                                book.author ? `，作者 ${book.author}` : ''
                              }`
                            : `打开《${book.title}》${book.author ? `，作者 ${book.author}` : ''}`
                      }
                      aria-pressed={selecting ? isSelected : undefined}
                      onClick={() => {
                        if (suppressNextClickRef.current) {
                          suppressNextClickRef.current = false
                          return
                        }
                        if (selecting) toggleSelected(book.id)
                        else handleOpenBook(book)
                      }}
                    >
                      <div className={`aspect-[2/3] ${isPlaceholder ? 'opacity-80' : ''}`}>
                        <CoverImage book={book} />
                      </div>
                      {isPlaceholder && !isMergeTarget ? (
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute right-1.5 bottom-1.5 z-10 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium shadow-xs ring-1 backdrop-blur-xs ${
                            isDownloading
                              ? 'bg-background/92 text-primary ring-primary/30'
                              : 'bg-background/88 text-muted-foreground ring-border/70'
                          }`}
                        >
                          {isDownloading ? (
                            <Loader2 className="size-2.5 animate-spin" />
                          ) : (
                            <CloudDownload className="size-2.5" />
                          )}
                          <span>{isDownloading ? '同步中' : '待同步'}</span>
                        </span>
                      ) : null}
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
                    ) : isPlaceholder ? (
                      <span className={isDownloading ? 'text-primary' : 'text-muted-foreground/75'}>
                        {isDownloading ? '同步文件中…' : '等待同步文件'}
                      </span>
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
              onMove={(shelf) => setMovingShelf(shelf)}
              onDelete={(shelf, bookCount, childFolderCount) =>
                setDeletingShelf({ shelf, bookCount, childFolderCount })
              }
            />
          ))}
          {displayedBooks.map((book) => {
            const isSelected = selected.has(book.id)
            const isDraggedSource = bookDrag?.book.id === book.id
            const isMergeTarget =
              bookDrag?.target?.kind === 'book' && bookDrag.target.id === book.id
            const menuActions = bookMenuProps(book)
            const isPlaceholder = !book.isAvailableLocally
            const isDownloading = isBookDownloading(book, syncStatus, downloadingBookIds)
            const folderName =
              isFilteredView && menuActions.currentShelfId && menuActions.currentShelfId !== activeShelf?.id
                ? getShelfPathLabel(shelves, menuActions.currentShelfId)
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
                  className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5 transition-colors group-data-[scrolling=true]/library:cursor-default group-data-[scrolling=true]/library:transition-none ${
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
                    else handleOpenBook(book)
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
                    <div
                      className={`h-14 w-10 shrink-0 overflow-hidden rounded-[4px] shadow-sm ring-1 ring-inset ring-black/8 dark:ring-white/10 ${
                        isPlaceholder ? 'opacity-75' : ''
                      }`}
                    >
                      <CoverImage book={book} compact />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <strong className="font-heading block truncate text-[15px] font-semibold leading-snug">
                          {book.title}
                        </strong>
                        {isPlaceholder ? (
                          <Badge
                            variant={isDownloading ? 'secondary' : 'outline'}
                            className={`shrink-0 gap-1 px-1.5 py-0 text-[10px] font-normal ${
                              isDownloading ? 'text-primary' : 'text-muted-foreground'
                            }`}
                          >
                            {isDownloading ? (
                              <Loader2 className="size-2.5 animate-spin" />
                            ) : (
                              <CloudDownload className="size-2.5" />
                            )}
                            <span>{isDownloading ? '同步中' : '等待文件'}</span>
                          </Badge>
                        ) : null}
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
        <div className="sticky bottom-4 z-[32] mt-6 flex flex-wrap items-center gap-2.5 rounded-2xl border border-white/75 bg-card/80 px-4 py-2.5 shadow-[0_14px_34px_-10px_rgba(20,24,36,0.22),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/12 dark:bg-card/75 dark:shadow-[0_16px_40px_-10px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.1)]">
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
                    {shelfTreeOptions.map(({ shelf, pathLabel }) => (
                      <SelectItem key={shelf.id} value={shelf.id}>
                        {pathLabel}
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
            <DialogTitle>{activeShelf ? '新建子目录' : '新建目录'}</DialogTitle>
            <DialogDescription>
              {pendingShelfBookIds.length > 0
                ? '输入目录名称，创建后将自动移入所选书籍。'
                : activeShelf
                  ? `在「${activeShelf.name}」下创建一个新的子目录。`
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
                ? deletingShelf.bookCount > 0 || deletingShelf.childFolderCount > 0
                  ? `解散后，「${deletingShelf.shelf.name}」将被移除，里面的${
                      deletingShelf.childFolderCount > 0
                        ? ` ${deletingShelf.childFolderCount} 个子目录`
                        : ''
                    }${
                      deletingShelf.childFolderCount > 0 && deletingShelf.bookCount > 0 ? '和' : ''
                    }${
                      deletingShelf.bookCount > 0 ? ` ${deletingShelf.bookCount} 本书` : ''
                    }会移到${
                      normalizedShelfParentId(shelves, deletingShelf.shelf.id)
                        ? '上一级目录'
                        : '书架根目录'
                    }，不会被删除。`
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
            {shelfTreeOptions.length > 0 ? (
              <div className="grid max-h-56 gap-1.5 overflow-y-auto pr-0.5">
                {shelfTreeOptions.map(({ shelf, depth, pathLabel }) => {
                  const isCurrent = activeShelf?.id === shelf.id
                  return (
                    <Button
                      key={shelf.id}
                      type="button"
                      variant="outline"
                      disabled={isCurrent}
                      className="justify-start gap-2.5 font-normal"
                      style={depth > 0 ? { paddingLeft: `${depth * 14 + 12}px` } : undefined}
                      onClick={() => void handleBatchMoveToShelf(shelf.id)}
                      title={pathLabel}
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

      {/* Move Shelf Dialog */}
      <Dialog open={Boolean(movingShelf)} onOpenChange={(open) => !open && setMovingShelf(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>移动目录</DialogTitle>
            <DialogDescription>
              {movingShelf ? `选择「${movingShelf.name}」的新上级目录。` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="grid max-h-64 gap-1.5 overflow-y-auto py-2 pr-0.5">
            {movingShelf ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={normalizedShelfParentId(shelves, movingShelf.id) === null}
                  className="justify-start gap-2.5 font-normal"
                  onClick={() => void handleMoveShelf(null)}
                >
                  <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
                  <span>书架根目录</span>
                  {normalizedShelfParentId(shelves, movingShelf.id) === null ? (
                    <span className="ml-auto text-xs text-muted-foreground">当前位置</span>
                  ) : null}
                </Button>
                {moveShelfOptions.map(({ shelf, depth, pathLabel }) => {
                  const isCurrentParent =
                    normalizedShelfParentId(shelves, movingShelf.id) === shelf.id
                  return (
                    <Button
                      key={shelf.id}
                      type="button"
                      variant="outline"
                      disabled={isCurrentParent}
                      className="justify-start gap-2.5 font-normal"
                      style={depth > 0 ? { paddingLeft: `${depth * 14 + 12}px` } : undefined}
                      onClick={() => void handleMoveShelf(shelf.id)}
                      title={pathLabel}
                    >
                      <Folder className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{shelf.name}</span>
                      {isCurrentParent ? (
                        <span className="ml-auto text-xs text-muted-foreground">当前位置</span>
                      ) : null}
                    </Button>
                  )
                })}
              </>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setMovingShelf(null)}>
              取消
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Folder Import Checklist Dialog */}
      <FolderImportDialog
        open={Boolean(pendingFolderImport)}
        folderName={pendingFolderImport?.folderName ?? ''}
        files={pendingFolderImport?.files ?? []}
        parentShelfName={activeShelf?.name ?? null}
        busy={busy}
        onCancel={() => setPendingFolderImport(null)}
        onConfirm={(selectedFiles, preserveHierarchy) => {
          const pending = pendingFolderImport
          setPendingFolderImport(null)
          if (!pending || selectedFiles.length === 0) return
          void importFolderGroups(
            [{ folderName: pending.folderName, files: selectedFiles }],
            { preserveHierarchy },
          )
        }}
      />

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
