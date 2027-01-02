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
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowUpNarrowWide,
  BookOpen,
  Check,
  CloudDownload,
  Download,
  FilePlus,
  Folder,
  FolderInput,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  FolderUp,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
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
import { prepareBookFile, prepareBookMetadata } from '../lib/bookFile'
import { isTxtFilename } from '../lib/txtToEpub'
import { cn } from '@/lib/utils'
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
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { CoverImage } from './CoverImage'
import { BookContextMenu, BookDropdownMenu, type BookMenuActions } from './BookActionMenu'
import {
  LibraryDrawerMenu,
  type LibraryNavTarget,
  type LibraryViewMode,
} from './LibraryDrawerMenu'
import { fetchLibrarySnapshot, readLibrarySnapshot } from './libraryCache'
import {
  getLibraryHeaderClassName,
  getLibrarySearchContainerClassName,
} from './libraryHeaderLayout'
import {
  buildShelfTreeOptions,
  ensureShelfPath,
  getDescendantShelfIds,
  getShelfAncestors,
  getShelfPathLabel,
  normalizedShelfParentId,
  primaryShelfId,
  resolveLibraryContent,
  type ReadingStatusFilter,
  type SortDirection,
  type SortKey,
} from './libraryFolders'
import {
  defaultSortDirection,
  isDefaultSortPreference,
  readLibrarySortPreference,
  writeLibrarySortPreference,
} from './librarySortPreferences'
import { FolderImportDialog } from './FolderImportDialog'
import {
  findBestDropTarget,
  MOUSE_DRAG_THRESHOLD_PX,
  nextDefaultShelfName,
  TOUCH_CANCEL_MOVE_PX,
  TOUCH_HOLD_MS,
  TOUCH_SELECT_HOLD_MS,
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
import { useI18n } from '../i18n'
import { isPeerUploadPendingMessage } from '../i18n/backendMessages'

type Props = {
  initialShelfId?: string | null
  onActiveShelfChange?: (shelfId: string | null) => void
  showAiShortcut?: boolean
  onOpen: (book: Book) => void
  onOpenNotes?: (bookId: string) => void
  onNavigate?: (tab: LibraryNavTarget, settingsSection?: SettingsSection) => void
}

const ACCEPT =
  '.epub,.txt,.mobi,.azw3,.azw,.fb2,.pdf,application/epub+zip,text/plain,application/pdf'
const ROOT_SHELF_VALUE = '__root__'
const DESKTOP_SHELF_GRID_CLASS =
  'grid grid-cols-1 gap-x-6 gap-y-7 min-[240px]:grid-cols-[repeat(auto-fill,164px)]'
const MOBILE_SHELF_GRID_CLASS =
  'grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-x-4 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(116px,1fr))] sm:gap-x-5 sm:gap-y-6'

type ImportSourceItem = {
  name: string
  targetShelfId: string | null
  targetFolderName: string | null
  token?: string
  readBytes: () => Promise<Uint8Array>
}

type ActiveBookDrag = {
  book: Book
  pointerId: number
  pointerType: string
  width: number
  height: number
  offsetX: number
  offsetY: number
  initialLeft: number
  initialTop: number
  left: number
  top: number
  moved: boolean
  selectTimer: number | null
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

type PendingShelfLongPress = {
  shelf: Shelf
  pointerId: number
  startX: number
  startY: number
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
  const { locale, t } = useI18n()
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
  const [initialSortPreference] = useState(() => readLibrarySortPreference())
  const [sort, setSort] = useState<SortKey>(initialSortPreference.sort)
  const [sortDirection, setSortDirection] = useState<SortDirection>(initialSortPreference.direction)
  const [statusFilter, setStatusFilter] = useState<ReadingStatusFilter>('all')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersActive = statusFilter !== 'all'
  const canResetFilters = statusFilter !== 'all' || !isDefaultSortPreference(sort, sortDirection)
  const [busy, setBusy] = useState(false)
  const importing = useRef(false)
  const [importProgress, setImportProgress] = useState<{
    completed: number
    total: number
    label?: string
  }>({ completed: 0, total: 0 })
  const [importFailures, setImportFailures] = useState<ImportFailure<ImportSourceItem>[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [viewMode, setViewMode] = useState<LibraryViewMode>(() => {
    return localStorage.getItem('leeef_library_view') === 'list' ? 'list' : 'grid'
  })
  const [showGridTitles, setShowGridTitles] = useState<boolean>(() => {
    try {
      return localStorage.getItem('leeef_library_grid_titles') !== 'false'
    } catch {
      return true
    }
  })
  const [editing, setEditing] = useState<Book | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [selectedShelves, setSelectedShelves] = useState<Set<string>>(new Set())
  const [syncStatus, setSyncStatus] = useState<SettingsSyncStatus | null>(() =>
    readCachedSyncStatus(),
  )
  const [downloadingBookIds, setDownloadingBookIds] = useState<Set<string>>(() => new Set())
  const [triggeringSync, setTriggeringSync] = useState(false)
  const [exportingBooks, setExportingBooks] = useState(false)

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
  const pendingShelfLongPressRef = useRef<PendingShelfLongPress | null>(null)
  const suppressClickBookIdRef = useRef<string | null>(null)
  const suppressClickShelfIdRef = useRef<string | null>(null)
  const suppressClickTimerRef = useRef<number | null>(null)
  const longPressPointerIdRef = useRef<number | null>(null)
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
  const batchMoveShelfOptions = useMemo(() => {
    if (selectedShelves.size === 0) return shelfTreeOptions
    const excluded = new Set<string>()
    for (const shelfId of selectedShelves) {
      for (const id of getDescendantShelfIds(shelves, shelfId)) {
        excluded.add(id)
      }
    }
    return buildShelfTreeOptions(shelves, excluded)
  }, [shelves, shelfTreeOptions, selectedShelves])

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

  const clearClickSuppressionTimer = () => {
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current)
      suppressClickTimerRef.current = null
    }
  }

  const scheduleClickSuppressionClear = (delayMs = 350) => {
    clearClickSuppressionTimer()
    suppressClickTimerRef.current = window.setTimeout(() => {
      suppressClickBookIdRef.current = null
      suppressClickShelfIdRef.current = null
      suppressClickTimerRef.current = null
    }, delayMs)
  }

  const clearPendingDrag = () => {
    const pending = pendingBookDragRef.current
    if (pending?.holdTimer !== null && pending?.holdTimer !== undefined) {
      window.clearTimeout(pending.holdTimer)
    }
    pendingBookDragRef.current = null
  }

  const clearPendingShelfLongPress = () => {
    const pending = pendingShelfLongPressRef.current
    if (pending?.holdTimer !== null && pending?.holdTimer !== undefined) {
      window.clearTimeout(pending.holdTimer)
    }
    pendingShelfLongPressRef.current = null
  }

  const clearActiveSelectTimer = (active: ActiveBookDrag | null) => {
    if (active?.selectTimer !== null && active?.selectTimer !== undefined) {
      window.clearTimeout(active.selectTimer)
      active.selectTimer = null
    }
  }

  const cancelBookDrag = () => {
    clearPendingDrag()
    clearPendingShelfLongPress()
    if (activeBookDragRef.current) {
      clearActiveSelectTimer(activeBookDragRef.current)
      activeBookDragRef.current = null
      setBookDrag(null)
    }
  }

  useEffect(() => {
    const releaseLongPressPointer = (event: PointerEvent) => {
      if (longPressPointerIdRef.current !== event.pointerId) return
      longPressPointerIdRef.current = null
      scheduleClickSuppressionClear(350)
    }
    window.addEventListener('pointerup', releaseLongPressPointer)
    window.addEventListener('pointercancel', releaseLongPressPointer)
    return () => {
      window.removeEventListener('pointerup', releaseLongPressPointer)
      window.removeEventListener('pointercancel', releaseLongPressPointer)
      clearClickSuppressionTimer()
    }
  }, [])

  const setViewModeAndSave = (mode: LibraryViewMode) => {
    setViewMode(mode)
    localStorage.setItem('leeef_library_view', mode)
  }

  const setShowGridTitlesAndSave = (show: boolean) => {
    setShowGridTitles(show)
    try {
      localStorage.setItem('leeef_library_grid_titles', show ? 'true' : 'false')
    } catch {
      // Ignore storage errors in restricted environments.
    }
  }

  const updateSortPreference = (nextSort: SortKey, nextDirection: SortDirection) => {
    setSort(nextSort)
    setSortDirection(nextDirection)
    writeLibrarySortPreference(nextSort, nextDirection)
  }

  const handleSortChange = (nextSort: SortKey) => {
    updateSortPreference(nextSort, defaultSortDirection(nextSort))
  }

  const toggleSortDirection = () => {
    updateSortPreference(sort, sortDirection === 'asc' ? 'desc' : 'asc')
  }

  const openShelfById = (shelfId: string | null) => {
    setSelecting(false)
    setSelected(new Set())
    setSelectedShelves(new Set())
    setQuery('')
    setActiveShelfId(shelfId)
  }

  const openFolder = (shelf: Shelf) => {
    if (suppressClickShelfIdRef.current === shelf.id) {
      suppressClickShelfIdRef.current = null
      clearClickSuppressionTimer()
      return
    }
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
        setSelectedShelves(new Set())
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
      toast.info(t('library.toast.syncingBookWait', { title: book.title }))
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
        if (isPeerUploadPendingMessage(message)) toast.info(message)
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
      throw new Error(t('library.error.cannotReadFile', { name: file.name }))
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
          let imported: Book
          if (item.token && !isTxtFilename(item.name)) {
            const prepared = prepareBookMetadata(item.name)
            imported = await api.importStagedBook({
              token: item.token,
              name: prepared.name,
              title: prepared.title,
              mediaType: prepared.mediaType,
            })
          } else {
            const source = await item.readBytes()
            const prepared = prepareBookFile({ name: item.name }, source)
            imported = await api.importBook({
              name: prepared.name,
              data: prepared.bytes,
              title: prepared.title,
              mediaType: prepared.mediaType,
            })
          }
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
        toast.error(
          folderNames.length === 1
            ? t('library.toast.importPartialInFolder', {
                folder: folderNames[0],
                succeeded: result.succeeded,
                failed: result.failures.length,
              })
            : t('library.toast.importPartial', {
                succeeded: result.succeeded,
                failed: result.failures.length,
              }),
        )
      } else if (folderNames.length === 1) {
        toast.success(
          t('library.toast.importedToFolder', {
            count: result.succeeded,
            folder: folderNames[0],
          }),
        )
      } else if (folderNames.length > 1) {
        toast.success(
          t('library.toast.importedToFolders', {
            count: result.succeeded,
            folders: folderNames.length,
          }),
        )
      } else {
        toast.success(t('library.toast.importedBooks', { count: result.succeeded }))
      }
      await reload().catch((cause) =>
        toast.error(t('library.toast.refreshFailedAfterImport', { error: String(cause) })),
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
        toast.info(t('library.toast.noEbooksInNamedFolder', { folder: emptyFolders[0] }))
      } else if (emptyFolders.length > 1) {
        toast.info(t('library.toast.noEbooksInSelectedFolders'))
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
            token: file.token,
            readBytes: readFolderFileBytes(file),
          })
        }
      }

      if (emptyFolders.length > 0) {
        toast.info(t('library.toast.skippedEmptyFolders', { folders: emptyFolders.join(', ') }))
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
        token: item.token,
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
        toast.info(t('library.toast.noEbooksInNamedFolder', { folder: picked.folderName }))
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

  const libraryContent = useMemo(
    () =>
      resolveLibraryContent({
        books,
        shelves,
        activeShelfId: activeShelf?.id ?? null,
        query,
        status: statusFilter,
        sort,
        direction: sortDirection,
      }),
    [activeShelf, books, shelves, query, statusFilter, sort, sortDirection, locale],
  )

  const displayedFolders = libraryContent.folders
  const displayedBooks = libraryContent.books
  const isFilteredView = libraryContent.isFiltered
  const isGlobalSearch = libraryContent.isGlobalSearch
  const folderStats = libraryContent.folderStats
  const canDragMerge = !selecting && !isFilteredView && !busy
  const canTouchLongPressSelect = !desktop && !selecting && !busy
  const canHandleBookPointer = canDragMerge || canTouchLongPressSelect
  const shelfSummary = useMemo(() => {
    if (isFilteredView) {
      const parts: string[] = []
      if (displayedFolders.length > 0) {
        parts.push(t('library.summary.foldersCount', { count: displayedFolders.length }))
      }
      parts.push(t('library.summary.booksCount', { count: displayedBooks.length }))
      return t('library.summary.matched', { summary: parts.join(' · ') })
    }
    if (activeShelf) {
      const childFolderCount = folderStats?.childFolderCount ?? 0
      const totalInFolder = folderStats?.totalInFolder ?? 0
      return childFolderCount > 0
        ? t('library.folderCard.subfoldersAndBooksLong', {
            subCount: childFolderCount,
            count: totalInFolder,
          })
        : t('library.summary.booksCount', { count: totalInFolder })
    }
    const parts: string[] = []
    if (books.length > 0) parts.push(t('library.summary.libraryBooksCount', { count: books.length }))
    if (shelves.length > 0) parts.push(t('library.summary.foldersCount', { count: shelves.length }))
    return parts.join(' · ')
  }, [
    isFilteredView,
    displayedFolders.length,
    displayedBooks.length,
    activeShelf,
    folderStats?.childFolderCount,
    folderStats?.totalInFolder,
    books.length,
    shelves.length,
    t,
  ])

  const selectedCount = selected.size + selectedShelves.size
  const displayedTotalCount = displayedBooks.length + displayedFolders.length

  const selectedInAnyShelf = useMemo(() => {
    if (activeShelf && !isGlobalSearch) return selectedCount > 0
    for (const id of selected) {
      const book = books.find((item) => item.id === id)
      if (book && primaryShelfId(book, validShelfIds) !== null) return true
    }
    for (const id of selectedShelves) {
      if (normalizedShelfParentId(shelves, id) !== null) return true
    }
    return false
  }, [activeShelf, isGlobalSearch, selectedCount, selected, selectedShelves, books, shelves, validShelfIds])

  const toggleSelected = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectedShelf = (id: string) => {
    setSelectedShelves((current) => {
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
        toast.success(
          t('library.toast.createdFolderAndMovedMany', {
            name: trimmed,
            count: targetBookIds.length,
          }),
        )
      } else if (targetBookIds.length === 1) {
        toast.success(t('library.toast.createdFolderAndMovedOne', { name: trimmed }))
      } else {
        toast.success(
          parentId
            ? t('library.toast.createdSubfolder', { name: trimmed })
            : t('library.toast.createdFolder', { name: trimmed }),
        )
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
      toast.success(t('library.toast.renamedFolder', { name: trimmed }))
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
            ? t('library.toast.movedFolderInto', { name: movedName, target: targetName })
            : t('library.toast.movedFolder', { name: movedName }),
        )
      } else {
        toast.success(t('library.toast.movedFolderToRoot', { name: movedName }))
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
      toast.success(t('library.toast.dissolvedFolder', { name: target.name }))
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
        toast.success(
          name
            ? t('library.toast.movedToNamedFolder', { name })
            : t('library.toast.movedToFolder'),
        )
      } else {
        toast.success(t('library.toast.removedFromFolder'))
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
      toast.success(t('library.toast.mergedIntoFolder', { name }), {
        action: {
          label: t('library.toast.renameAction'),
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

  const triggerLongPressSelect = (book: Book, pointerId: number | null) => {
    cancelBookDrag()
    suppressClickBookIdRef.current = book.id
    suppressClickShelfIdRef.current = null
    clearClickSuppressionTimer()
    if (pointerId !== null) {
      longPressPointerIdRef.current = pointerId
    } else {
      scheduleClickSuppressionClear(350)
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(15)
      } catch {
        // Ignore unsupported vibration.
      }
    }
    setSelecting(true)
    setSelected(new Set([book.id]))
    setSelectedShelves(new Set())
  }

  const triggerLongPressSelectShelf = (shelf: Shelf, pointerId: number | null) => {
    cancelBookDrag()
    suppressClickShelfIdRef.current = shelf.id
    suppressClickBookIdRef.current = null
    clearClickSuppressionTimer()
    if (pointerId !== null) {
      longPressPointerIdRef.current = pointerId
    } else {
      scheduleClickSuppressionClear(350)
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(15)
      } catch {
        // Ignore unsupported vibration.
      }
    }
    setSelecting(true)
    setSelected(new Set())
    setSelectedShelves(new Set([shelf.id]))
  }

  const handleShelfPointerDown = (shelf: Shelf, event: ReactPointerEvent<HTMLElement>) => {
    if (!canTouchLongPressSelect) return
    if (event.pointerType !== 'touch' || event.button !== 0) return
    const targetElement = event.target as HTMLElement | null
    if (targetElement?.closest('[data-no-drag="true"], [role="menu"]')) return

    clearPendingShelfLongPress()
    const pending: PendingShelfLongPress = {
      shelf,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      holdTimer: null,
    }
    pending.holdTimer = window.setTimeout(() => {
      if (pendingShelfLongPressRef.current !== pending) return
      triggerLongPressSelectShelf(pending.shelf, pending.pointerId)
    }, TOUCH_SELECT_HOLD_MS)
    pendingShelfLongPressRef.current = pending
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
      pointerType: pending.pointerType,
      width: pending.width,
      height: pending.height,
      offsetX: pending.offsetX,
      offsetY: pending.offsetY,
      initialLeft: left,
      initialTop: top,
      left,
      top,
      moved,
      selectTimer: null,
      target: match ? { kind: match.kind, id: match.id, label: match.label } : null,
    }
    if (!desktop && pending.pointerType === 'touch' && !moved) {
      next.selectTimer = window.setTimeout(() => {
        const current = activeBookDragRef.current
        if (!current || current.pointerId !== next.pointerId || current.moved) return
        triggerLongPressSelect(current.book, current.pointerId)
      }, Math.max(0, TOUCH_SELECT_HOLD_MS - TOUCH_HOLD_MS))
    }
    activeBookDragRef.current = next
    setBookDrag(next)
  }

  const handleBookPointerDown = (book: Book, event: ReactPointerEvent<HTMLElement>) => {
    if (!canHandleBookPointer) return
    if (event.button !== 0) return
    if (event.pointerType !== 'touch' && !canDragMerge) return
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
      if (canDragMerge) {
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
      } else if (canTouchLongPressSelect) {
        pending.holdTimer = window.setTimeout(() => {
          if (pendingBookDragRef.current !== pending) return
          triggerLongPressSelect(pending.book, pending.pointerId)
        }, TOUCH_SELECT_HOLD_MS)
      }
    }
    pendingBookDragRef.current = pending
  }

  useEffect(() => {
    if (!canHandleBookPointer) {
      cancelBookDrag()
      return
    }

    const onPointerMove = (event: PointerEvent) => {
      const pendingShelf = pendingShelfLongPressRef.current
      if (pendingShelf && event.pointerId === pendingShelf.pointerId) {
        const dist = Math.hypot(
          event.clientX - pendingShelf.startX,
          event.clientY - pendingShelf.startY,
        )
        if (dist > TOUCH_CANCEL_MOVE_PX) {
          clearPendingShelfLongPress()
        }
        return
      }

      const pending = pendingBookDragRef.current
      if (pending && event.pointerId === pending.pointerId) {
        const dist = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY)
        if (pending.pointerType === 'touch') {
          if (dist > TOUCH_CANCEL_MOVE_PX) {
            clearPendingDrag()
          }
        } else if (canDragMerge && dist >= MOUSE_DRAG_THRESHOLD_PX) {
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
      if (moved) {
        clearActiveSelectTimer(active)
      }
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
        selectTimer: moved ? null : active.selectTimer,
        target: match ? { kind: match.kind, id: match.id, label: match.label } : null,
      }
      activeBookDragRef.current = next
      setBookDrag(next)
    }

    const onPointerUp = (event: PointerEvent) => {
      const pendingShelf = pendingShelfLongPressRef.current
      if (pendingShelf && event.pointerId === pendingShelf.pointerId) {
        clearPendingShelfLongPress()
      }
      const pending = pendingBookDragRef.current
      if (pending && event.pointerId === pending.pointerId) {
        clearPendingDrag()
      }
      const active = activeBookDragRef.current
      if (!active || event.pointerId !== active.pointerId) return

      const draggedBook = active.book
      const dropTarget = active.target
      const wasTouchHoldWithoutMove = !desktop && active.pointerType === 'touch' && !active.moved
      clearActiveSelectTimer(active)
      activeBookDragRef.current = null
      setBookDrag(null)

      if (wasTouchHoldWithoutMove) {
        triggerLongPressSelect(draggedBook, null)
        return
      }

      suppressClickBookIdRef.current = draggedBook.id
      scheduleClickSuppressionClear(350)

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
      if (
        !desktop &&
        (active ||
          pendingBookDragRef.current ||
          pendingShelfLongPressRef.current ||
          longPressPointerIdRef.current !== null)
      ) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (active?.moved) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (active || pendingBookDragRef.current || pendingShelfLongPressRef.current) {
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
  }, [canHandleBookPointer, canDragMerge, canTouchLongPressSelect, desktop])

  const handleBatchMoveToShelf = async (shelfId: string | null) => {
    const bookIds = [...selected]
    const shelfIds = [...selectedShelves].filter((id) => {
      if (!shelfId) return true
      return !getDescendantShelfIds(shelves, id).has(shelfId)
    })
    const movedCount = bookIds.length + shelfIds.length
    if (!movedCount) return
    try {
      await Promise.all(bookIds.map((id) => api.moveBookToShelf(id, shelfId)))
      for (const id of shelfIds) {
        await api.moveShelf(id, shelfId)
      }
      setBatchMoveOpen(false)
      setBatchNewShelfName('')
      setSelected(new Set())
      setSelectedShelves(new Set())
      setSelecting(false)
      await reload()
      if (shelfId) {
        const name = shelfNameById.get(shelfId)
        if (name) {
          toast.success(
            shelfIds.length > 0
              ? t('library.toast.batchMovedItemsToNamedFolder', { count: movedCount, name })
              : t('library.toast.batchMovedToNamedFolder', { count: bookIds.length, name }),
          )
        } else {
          toast.success(t('library.toast.movedToFolder'))
        }
      } else {
        toast.success(
          shelfIds.length > 0
            ? t('library.toast.batchRemovedItemsFromFolder', { count: movedCount })
            : t('library.toast.batchRemovedFromFolder', { count: bookIds.length }),
        )
      }
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleBatchCreateAndMove = async () => {
    const trimmed = batchNewShelfName.trim()
    const bookIds = [...selected]
    const shelfIds = [...selectedShelves]
    const total = bookIds.length + shelfIds.length
    if (!trimmed || !total) return
    try {
      const createdId = await api.createShelf(trimmed, activeShelf?.id)
      await Promise.all(bookIds.map((id) => api.moveBookToShelf(id, createdId)))
      for (const id of shelfIds) {
        await api.moveShelf(id, createdId)
      }
      setBatchMoveOpen(false)
      setBatchNewShelfName('')
      setSelected(new Set())
      setSelectedShelves(new Set())
      setSelecting(false)
      await reload()
      toast.success(
        shelfIds.length > 0
          ? t('library.toast.createdFolderAndMovedItems', { name: trimmed, count: total })
          : t('library.toast.createdFolderAndMovedMany', { name: trimmed, count: bookIds.length }),
      )
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleSelectBook = (book: Book) => {
    if (!selecting) {
      setSelecting(true)
      setSelected(new Set([book.id]))
      setSelectedShelves(new Set())
      return
    }
    toggleSelected(book.id)
  }

  const handleSelectShelf = (shelf: Shelf) => {
    if (suppressClickShelfIdRef.current === shelf.id) {
      suppressClickShelfIdRef.current = null
      clearClickSuppressionTimer()
      return
    }
    if (!selecting) {
      setSelecting(true)
      setSelected(new Set())
      setSelectedShelves(new Set([shelf.id]))
      return
    }
    toggleSelectedShelf(shelf.id)
  }

  const handleMarkStatus = async (book: Book, status: 'done' | 'unread') => {
    try {
      if (status === 'done') {
        await api.saveProgress(book.id, book.locator ?? '', 1, book.chapterTitle ?? undefined)
      } else {
        await api.saveProgress(book.id, '', 0, undefined)
      }
      await reload()
      toast.success(
        status === 'done' ? t('library.toast.markedFinished') : t('library.toast.markedUnread'),
      )
    } catch (e) {
      toast.error(String(e))
    }
  }

  const handleExportBookNotes = async (book: Book, format: ExcerptExportFormat) => {
    try {
      const excerpts = await api.listExcerpts(book.id)
      if (excerpts.length === 0) {
        toast.info(t('library.toast.noExcerptsToExport'))
        return
      }
      const saved = await saveTextExport(
        safeExportFilename(book.title, format),
        excerptExportContent(
          [{ bookId: book.id, title: book.title, author: book.author, excerpts }],
          format,
        ),
      )
      if (saved) toast.success(t('library.toast.excerptsExported'))
    } catch (e) {
      toast.error(t('library.toast.exportFailed', { error: String(e) }))
    }
  }

  const handleExportBookFile = async (book: Book) => {
    try {
      const result = await api.exportBookFile(book.id)
      if (result.saved) toast.success(t('library.toast.bookFileExported'))
    } catch (e) {
      toast.error(t('library.toast.exportFailed', { error: String(e) }))
    }
  }

  const handleBatchExportBooks = async () => {
    if (exportingBooks) return
    const bookIds = [...selected]
    const shelfIds = [...selectedShelves]
    if (bookIds.length === 0 && shelfIds.length === 0) return
    setExportingBooks(true)
    try {
      const result = await api.exportPortableLibrary({
        bookIds,
        shelfIds,
        preserveShelves: true,
        includeMetadata: true,
        revealAfter: true,
      })
      if (result.cancelled) return
      if (result.exportedBooks === 0 && result.skippedUnavailable > 0) {
        toast.info(
          t('library.toast.portableExportAllCloudOnly', { skipped: result.skippedUnavailable }),
        )
      } else if (result.skippedUnavailable > 0) {
        toast.success(
          t('library.toast.portableExportPartial', {
            books: result.exportedBooks,
            skipped: result.skippedUnavailable,
          }),
        )
      } else if (result.exportedNotes > 0) {
        toast.success(
          t('library.toast.portableExportDoneWithNotes', {
            books: result.exportedBooks,
            notes: result.exportedNotes,
          }),
        )
      } else {
        toast.success(t('library.toast.portableExportDone', { books: result.exportedBooks }))
      }
      setSelected(new Set())
      setSelectedShelves(new Set())
      setSelecting(false)
    } catch (e) {
      toast.error(t('library.toast.exportFailed', { error: String(e) }))
    } finally {
      setExportingBooks(false)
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
    onExportBookFile: desktop ? (target) => void handleExportBookFile(target) : undefined,
    onRevealFile: (target) => void handleRevealFile(target),
    onEditDetails: (target) => setEditing(target),
    onDelete: (target) => setDeleteConfirmTarget(target),
  })

  const handleDeleteConfirmed = async () => {
    if (deleteConfirmTarget === 'batch') {
      const bookIds = [...selected]
      const shelfIds = [...selectedShelves]
      try {
        await Promise.all(bookIds.map((id) => api.deleteBook(id)))
        for (const id of shelfIds) {
          await api.deleteShelf(id)
        }
        setSelected(new Set())
        setSelectedShelves(new Set())
        setSelecting(false)
        setDeleteConfirmTarget(null)
        await reload()
        if (bookIds.length > 0 && shelfIds.length > 0) {
          toast.success(
            t('library.toast.deletedAndDissolvedBatch', {
              books: bookIds.length,
              folders: shelfIds.length,
            }),
          )
        } else if (shelfIds.length > 0) {
          toast.success(
            t('library.toast.dissolvedSelectedFolders', { count: shelfIds.length }),
          )
        } else {
          toast.success(t('library.toast.deletedSelectedBooks'))
        }
      } catch (e) {
        toast.error(String(e))
      }
    } else if (deleteConfirmTarget) {
      try {
        await api.deleteBook(deleteConfirmTarget.id)
        if (editing?.id === deleteConfirmTarget.id) setEditing(null)
        setDeleteConfirmTarget(null)
        await reload()
        toast.success(t('library.toast.deleted'))
      } catch (e) {
        toast.error(String(e))
      }
    }
  }

  const importButtonLabel = activeShelf
    ? t('library.import.toCurrentFolder')
    : t('library.import.books')
  const importButton = (
    <Button type="button" disabled={busy} onClick={triggerBookFilePicker}>
      <Plus className="size-4" />
      {busy ? t('library.import.importing') : importButtonLabel}
    </Button>
  )

  const importTooltip = busy
    ? t('library.import.importing')
    : activeShelf
      ? t('library.import.tooltipFolder', { name: activeShelf.name })
      : t('library.import.tooltipRoot')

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
          <span>
            {activeShelf
              ? t('library.import.booksToCurrentMenu')
              : t('library.import.booksMenu')}
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="gap-2 px-2 py-1.5"
          onSelect={() => {
            void onImportFolder()
          }}
        >
          <FolderUp className="size-4 text-muted-foreground" />
          <span>{t('library.import.entireFolderMenu')}</span>
        </DropdownMenuItem>
        {onNavigate ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2 px-2 py-1.5"
              onSelect={() => onNavigate('network')}
            >
              <Globe className="size-4 text-muted-foreground" />
              <span>{t('library.import.networkLibraryMenu')}</span>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const isLoading =
    !loaded && initialSnapshot === null && books.length === 0 && shelves.length === 0
  const isRootEmpty = !activeShelf && books.length === 0 && shelves.length === 0
  const isFolderEmpty = Boolean(
    activeShelf &&
      !isGlobalSearch &&
      folderStats &&
      folderStats.totalInFolder === 0 &&
      folderStats.childFolderCount === 0,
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
    [syncStatus, pendingFileCount, locale],
  )
  const canManualSync = Boolean(syncStatus?.paired && syncStatus?.configured)

  return (
    <main
      ref={mainRef}
      aria-label={activeShelf ? undefined : t('library.header.title')}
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
                ? t('library.import.dropToNamedFolder', { name: activeShelf.name })
                : t('library.import.dropToRoot')}
            </p>
            <p className="text-xs text-muted-foreground">
              {t('library.import.dropFormatsHint')}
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
          className={cn(
            'mx-auto flex min-h-[52px] max-w-7xl flex-col justify-center py-2 pr-4 sm:pr-5 md:pr-8',
            macDesktop ? 'pl-[5.25rem] min-[1440px]:pl-8' : 'pl-4 sm:pl-5 md:pl-8',
          )}
        >
          <header
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className={getLibraryHeaderClassName({ inFolder: Boolean(activeShelf) })}
          >
            {activeShelf ? (
              <div
                data-tauri-drag-region={macDesktop ? '' : undefined}
                className="flex min-w-0 flex-1 items-center gap-1 sm:flex-initial"
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-1.5 h-8 w-8 shrink-0 gap-1 px-0 text-muted-foreground hover:text-foreground sm:-ml-2 sm:w-auto sm:px-2"
                  onClick={goUpOneLevel}
                  aria-label={t('library.header.backUpAria')}
                >
                  <ArrowLeft className="size-4" />
                  <span className="hidden sm:inline">
                    {activeParentShelfId ? t('library.header.upOneLevel') : t('library.header.title')}
                  </span>
                </Button>
                <div
                  data-tauri-drag-region={macDesktop ? '' : undefined}
                  className="flex min-w-0 flex-1 flex-col sm:flex-initial sm:flex-row sm:items-center sm:gap-1"
                >
                  {activeParentShelfId ? (
                    <nav
                      aria-label={t('library.header.breadcrumbAria')}
                      data-tauri-drag-region={macDesktop ? '' : undefined}
                      className="order-2 flex min-w-0 items-center gap-0.5 overflow-x-auto text-[11px] leading-tight text-muted-foreground [scrollbar-width:none] sm:order-1 sm:gap-1 sm:text-xs"
                    >
                      <button
                        type="button"
                        onClick={returnToRoot}
                        className="shrink-0 cursor-pointer rounded py-0.5 hover:text-foreground sm:px-1 sm:hover:bg-muted/60"
                      >
                        {t('library.header.title')}
                      </button>
                      {activeShelfAncestors.slice(0, -1).map((ancestor) => (
                        <Fragment key={ancestor.id}>
                          <span className="shrink-0 text-muted-foreground/50">/</span>
                          <button
                            type="button"
                            onClick={() => openShelfById(ancestor.id)}
                            className="max-w-24 shrink-0 cursor-pointer truncate rounded py-0.5 hover:text-foreground sm:px-1 sm:hover:bg-muted/60"
                            title={ancestor.name}
                          >
                            {ancestor.name}
                          </button>
                        </Fragment>
                      ))}
                      <span className="hidden shrink-0 text-muted-foreground/50 sm:inline">/</span>
                    </nav>
                  ) : (
                    <span className="hidden shrink-0 text-muted-foreground/50 sm:inline">/</span>
                  )}
                  <h1
                    data-tauri-drag-region={macDesktop ? '' : undefined}
                    className="font-heading order-1 min-w-0 truncate text-[15px] font-semibold leading-tight tracking-tight sm:order-2 sm:max-w-56 sm:shrink-0 sm:text-base md:max-w-72"
                    title={activeShelf.name}
                  >
                    {activeShelf.name}
                  </h1>
                </div>
              </div>
            ) : null}

            <div
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className={getLibrarySearchContainerClassName({ inFolder: Boolean(activeShelf) })}
            >
              <Search className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                className={cn(
                  'h-7.5 rounded-full border-black/[0.06] bg-foreground/[0.045] pl-8 text-[13px] shadow-none transition-colors placeholder:text-muted-foreground/75 hover:bg-foreground/[0.065] focus-visible:border-ring/50 focus-visible:bg-card/95 dark:border-white/[0.09] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] dark:focus-visible:bg-card/90',
                  query ? 'pr-13.5' : 'pr-8',
                )}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('library.header.searchRootPlaceholder')}
                aria-label={t('library.header.searchRootAria')}
              />
              <div className="absolute top-1/2 right-1 z-10 flex -translate-y-1/2 items-center gap-0.5">
                {query ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('library.header.clearSearchAria')}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setQuery('')}
                    className="size-6 rounded-full text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="icon-xs"
                  variant={filtersOpen || filtersActive ? 'secondary' : 'ghost'}
                  className={cn(
                    'relative size-6 rounded-full',
                    filtersOpen || filtersActive
                      ? 'text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  aria-expanded={filtersOpen}
                  aria-controls="library-filters"
                  title={t('library.header.sortAndStatus')}
                  onClick={() => setFiltersOpen((open) => !open)}
                >
                  <SlidersHorizontal className="size-3.5" />
                  <span className="sr-only">
                    {filtersOpen
                      ? t('library.header.collapseFilters')
                      : t('library.header.sortAndStatus')}
                  </span>
                  {filtersActive ? (
                    <span
                      className="absolute top-1 right-1 size-1.5 rounded-full bg-highlight-gold"
                      aria-hidden
                    />
                  ) : null}
                </Button>
              </div>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
              <div className="flex items-center gap-0.5 sm:gap-1">
                {selecting ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-label={t('library.header.finishSelection')}
                    title={t('library.header.finishSelection')}
                    aria-pressed
                    onClick={() => {
                      setSelecting(false)
                      setSelected(new Set())
                      setSelectedShelves(new Set())
                    }}
                  >
                    {t('library.header.done')}
                  </Button>
                ) : (
                  <>
                    {importIconButton}

                    {!activeShelf && onNavigate ? (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t('drawer.notes')}
                          title={t('drawer.notes')}
                          onClick={() => onNavigate('notes')}
                        >
                          <StickyNote className="size-4" />
                        </Button>
                        {showAiShortcut ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('drawer.aiAssistant')}
                            title={t('drawer.aiAssistant')}
                            onClick={() => onNavigate('ai')}
                          >
                            <Sparkles className="size-4" />
                          </Button>
                        ) : null}
                      </>
                    ) : null}
                  </>
                )}

                <Separator
                  orientation="vertical"
                  className="mx-1 h-4 bg-border/80 data-vertical:self-center"
                />
              </div>

              <LibraryDrawerMenu
                viewMode={viewMode}
                onViewModeChange={setViewModeAndSave}
                showGridTitles={showGridTitles}
                onShowGridTitlesChange={setShowGridTitlesAndSave}
                inFolder={Boolean(activeShelf)}
                onCreateFolder={() => openCreateShelfDialog()}
                folderActions={
                  activeShelf
                    ? {
                        onRename: () => openRenameShelfDialog(activeShelf),
                        onMove: () => setMovingShelf(activeShelf),
                        onDissolve: () =>
                          setDeletingShelf({
                            shelf: activeShelf,
                            bookCount: folderStats?.directBookCount ?? 0,
                            childFolderCount: folderStats?.childFolderCount ?? 0,
                          }),
                      }
                    : null
                }
                onNavigate={onNavigate}
              />
            </div>
          </header>

          {filtersOpen ? (
            <div
              id="library-filters"
              className="mt-2.5 flex flex-wrap items-center gap-2.5 rounded-2xl border border-black/[0.06] bg-card/75 px-3.5 py-2 shadow-[0_6px_20px_-8px_rgba(20,24,36,0.12),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-md dark:border-white/[0.08] dark:bg-card/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
            >
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">{t('library.filter.sortLabel')}</span>
                <Select value={sort} onValueChange={(value) => handleSortChange(value as SortKey)}>
                  <SelectTrigger
                    className="h-8 min-w-28 rounded-lg border-border/60 bg-background/80 text-xs"
                    aria-label={t('library.filter.sortLabel')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="updated">{t('library.filter.sortUpdated')}</SelectItem>
                    <SelectItem value="title">{t('library.filter.sortTitle')}</SelectItem>
                    <SelectItem value="author">{t('library.filter.sortAuthor')}</SelectItem>
                    <SelectItem value="progress">{t('library.filter.sortProgress')}</SelectItem>
                    <SelectItem value="created">{t('library.filter.sortCreated')}</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="rounded-lg border-border/60 bg-background/80 text-muted-foreground hover:text-foreground"
                  onClick={toggleSortDirection}
                  aria-label={
                    sortDirection === 'asc'
                      ? t('library.filter.sortDirAsc')
                      : t('library.filter.sortDirDesc')
                  }
                  title={
                    sortDirection === 'asc'
                      ? t('library.filter.sortDirAsc')
                      : t('library.filter.sortDirDesc')
                  }
                  aria-pressed={sortDirection !== defaultSortDirection(sort)}
                >
                  {sortDirection === 'asc' ? (
                    <ArrowUpNarrowWide className="size-3.5" />
                  ) : (
                    <ArrowDownWideNarrow className="size-3.5" />
                  )}
                </Button>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">{t('library.filter.statusLabel')}</span>
                <Select
                  value={statusFilter}
                  onValueChange={(value) => setStatusFilter(value as ReadingStatusFilter)}
                >
                  <SelectTrigger
                    className="h-8 min-w-28 rounded-lg border-border/60 bg-background/80 text-xs"
                    aria-label={t('library.filter.statusAria')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('library.filter.statusAll')}</SelectItem>
                    <SelectItem value="unread">{t('library.filter.statusUnread')}</SelectItem>
                    <SelectItem value="reading">{t('library.filter.statusReading')}</SelectItem>
                    <SelectItem value="finished">{t('library.filter.statusFinished')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {canResetFilters ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="ml-auto text-muted-foreground"
                  onClick={() => {
                    updateSortPreference('updated', 'desc')
                    setStatusFilter('all')
                  }}
                >
                  {t('library.filter.reset')}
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
          <div className="-mt-1.5 mb-2 flex h-4 items-center justify-between gap-3 px-0.5 text-[11px] leading-none text-muted-foreground md:-mt-2">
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
                    {t('drawer.syncNow')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {busy && importProgress.total > 0 ? (
          <p role="status" className="mb-3 text-sm text-muted-foreground">
            {importProgress.label
              ? t('library.import.progressNamed', {
                  label: importProgress.label,
                  completed: importProgress.completed,
                  total: importProgress.total,
                })
              : t('library.import.progress', {
                  completed: importProgress.completed,
                  total: importProgress.total,
                })}
          </p>
        ) : null}

        {importFailures.length > 0 ? (
          <section
            aria-label={t('library.import.failedSectionAria')}
            className="mb-4 rounded-lg border p-3 text-sm"
          >
            <p>{t('library.import.failedSummary', { count: importFailures.length })}</p>
            <ul className="my-2 max-h-40 space-y-1 overflow-y-auto">
              {importFailures.map(({ item, error }, index) => (
                <li key={index} className="break-words">
                  {item.name}: {error}
                </li>
              ))}
            </ul>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void importItems(importFailures.map(({ item }) => item))}
            >
              {t('library.import.retryFailed')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setImportFailures([])}>
              {t('common.close')}
            </Button>
          </section>
        ) : null}

      {/* Loading / Empty / No Matches / Bookshelf States */}
      {isLoading ? (
        viewMode === 'grid' ? (
          <ul
            aria-busy="true"
            aria-label={t('library.loading.aria')}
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
            aria-label={t('library.loading.aria')}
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
            {syncStatus?.running && syncStatus.libraryEnabled
              ? t('library.empty.syncingCloudTitle')
              : t('library.empty.title')}
          </h3>
          <p className="mb-6 max-w-sm text-xs leading-relaxed text-muted-foreground">
            {syncStatus?.running && syncStatus.libraryEnabled
              ? t('library.empty.syncingCloudDesc')
              : desktop
                ? t('library.empty.descDesktop')
                : t('library.empty.descMobile')}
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
              {t('library.empty.importFolder')}
            </Button>
            <Button type="button" variant="outline" onClick={() => openCreateShelfDialog()}>
              <FolderPlus className="size-4" />
              {t('library.header.newFolder')}
            </Button>
          </div>
        </div>
      ) : isFolderEmpty && activeShelf ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/40 px-4 py-20 text-center">
          <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-muted/70 text-muted-foreground shadow-inner">
            <FolderOpen className="size-8 stroke-[1.4]" />
          </div>
          <h3 className="font-heading mb-1.5 text-lg font-semibold">
            {t('library.emptyFolder.title', { name: activeShelf.name })}
          </h3>
          <p className="mb-6 max-w-sm text-xs leading-relaxed text-muted-foreground">
            {t('library.emptyFolder.desc')}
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
              {t('library.empty.importFolder')}
            </Button>
            <Button type="button" variant="outline" onClick={() => openCreateShelfDialog()}>
              <FolderPlus className="size-4" />
              {t('library.header.newSubfolder')}
            </Button>
            <Button type="button" variant="outline" onClick={goUpOneLevel}>
              {activeParentShelfId
                ? t('library.header.backUpAria')
                : t('library.emptyFolder.backToLibrary')}
            </Button>
          </div>
        </div>
      ) : isNoMatches ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/40 px-4 py-16 text-center">
          <h3 className="font-heading mb-1 text-base font-semibold">
            {activeShelf && !isGlobalSearch
              ? t('library.noMatches.inFolderTitle')
              : t('library.noMatches.rootTitle')}
          </h3>
          <p className="mb-4 max-w-sm text-xs leading-relaxed text-muted-foreground">
            {t('library.noMatches.desc')}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() => {
              setQuery('')
              setStatusFilter('all')
            }}
          >
            {t('library.noMatches.resetFilters')}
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
              selecting={selecting}
              selected={selectedShelves.has(folder.shelf.id)}
              isDragging={Boolean(bookDrag)}
              isDropTarget={
                bookDrag?.target?.kind === 'shelf' && bookDrag.target.id === folder.shelf.id
              }
              onOpen={openFolder}
              onSelect={handleSelectShelf}
              onPointerDown={canTouchLongPressSelect ? handleShelfPointerDown : undefined}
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
              isFilteredView &&
              menuActions.currentShelfId &&
              (isGlobalSearch || menuActions.currentShelfId !== activeShelf?.id)
                ? getShelfPathLabel(shelves, menuActions.currentShelfId)
                : undefined
            return (
              <BookContextMenu key={book.id} {...menuActions}>
                <li
                  className={`group relative [contain:layout_style] ${bookDrag ? 'transition-transform duration-150' : ''} ${
                    isDraggedSource ? 'scale-[0.97] opacity-30' : ''
                  } ${isMergeTarget ? 'z-20 scale-[1.04]' : ''}`}
                  title={`${book.title}${book.author ? ` — ${book.author}` : ''}${folderName ? ` (${folderName})` : ''}${
                    isPlaceholder
                      ? isDownloading
                        ? t('library.book.syncingFileSuffix')
                        : t('library.book.pendingFileSuffix')
                      : ''
                  }`}
                >
                  <div
                    data-drop-book-id={canDragMerge ? book.id : undefined}
                    data-drop-label={canDragMerge ? book.title : undefined}
                    onPointerDown={
                      canHandleBookPointer ? (event) => handleBookPointerDown(book, event) : undefined
                    }
                    onContextMenu={!desktop ? (event) => event.preventDefault() : undefined}
                    onDragStart={canDragMerge ? (event) => event.preventDefault() : undefined}
                    className={`relative select-none overflow-hidden rounded-[6px] shadow-[0_4px_12px_-4px_rgba(30,24,16,0.18),0_1px_3px_rgba(30,24,16,0.08)] transition-[transform,box-shadow] duration-200 ease-out group-data-[scrolling=true]/library:transition-none dark:shadow-[0_6px_16px_-6px_rgba(0,0,0,0.45)] ${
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
                          ? isSelected
                            ? t('library.book.ariaDeselect', { title: book.title })
                            : t('library.book.ariaSelect', { title: book.title })
                          : isPlaceholder
                            ? isDownloading
                              ? book.author
                                ? t('library.book.ariaSyncingByAuthor', {
                                    title: book.title,
                                    author: book.author,
                                  })
                                : t('library.book.ariaSyncing', { title: book.title })
                              : book.author
                                ? t('library.book.ariaDownloadAndOpenByAuthor', {
                                    title: book.title,
                                    author: book.author,
                                  })
                                : t('library.book.ariaDownloadAndOpen', { title: book.title })
                            : book.author
                              ? t('library.book.ariaOpenByAuthor', {
                                  title: book.title,
                                  author: book.author,
                                })
                              : t('library.book.ariaOpen', { title: book.title })
                      }
                      aria-pressed={selecting ? isSelected : undefined}
                      onClick={() => {
                        if (suppressClickBookIdRef.current === book.id) {
                          suppressClickBookIdRef.current = null
                          clearClickSuppressionTimer()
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
                          <span>
                            {isDownloading
                              ? t('library.book.badgeSyncing')
                              : t('library.book.badgePending')}
                          </span>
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
                            {t('library.book.mergeIntoFolder')}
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

                  {showGridTitles ? (
                    <p
                      className={cn(
                        'mt-2 line-clamp-2 px-0.5 font-sans font-medium leading-snug text-foreground/90',
                        desktop ? 'text-[13px]' : 'text-xs',
                      )}
                    >
                      {book.title}
                    </p>
                  ) : null}

                  {/* Minimal hairline progress below cover */}
                  <div
                    className={cn(
                      'flex items-center gap-2 px-0.5 text-[11px] leading-none',
                      showGridTitles ? 'mt-1.5' : 'mt-2',
                    )}
                  >
                    {started ? (
                      <>
                        <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-border/65">
                          <span
                            className="block h-full rounded-full bg-highlight-gold"
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                        <span className="shrink-0 font-medium text-muted-foreground tabular-nums">
                          {finished ? t('library.filter.statusFinished') : `${pct}%`}
                        </span>
                      </>
                    ) : isPlaceholder ? (
                      <span className={isDownloading ? 'text-primary' : 'text-muted-foreground/75'}>
                        {isDownloading
                          ? t('library.book.syncingFile')
                          : t('library.book.waitingSyncFile')}
                      </span>
                    ) : (
                      <span className="text-muted-foreground/65">
                        {t('library.filter.statusUnread')}
                      </span>
                    )}
                  </div>
                </li>
              </BookContextMenu>
            )
          })}
        </ul>
      ) : (
        /* Unified List Layout */
        <div className="grid grid-cols-1 divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/60 bg-card/85 shadow-2xs lg:grid-cols-2 lg:gap-3 lg:divide-y-0 lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent lg:shadow-none">
          {displayedFolders.map((folder) => (
            <ShelfFolderListRow
              key={folder.shelf.id}
              folder={folder}
              desktop={desktop}
              selecting={selecting}
              selected={selectedShelves.has(folder.shelf.id)}
              isDropTarget={
                bookDrag?.target?.kind === 'shelf' && bookDrag.target.id === folder.shelf.id
              }
              onOpen={openFolder}
              onSelect={handleSelectShelf}
              onPointerDown={canTouchLongPressSelect ? handleShelfPointerDown : undefined}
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
              isFilteredView &&
              menuActions.currentShelfId &&
              (isGlobalSearch || menuActions.currentShelfId !== activeShelf?.id)
                ? getShelfPathLabel(shelves, menuActions.currentShelfId)
                : undefined
            return (
              <BookContextMenu key={book.id} {...menuActions}>
                <div
                  data-drop-book-id={canDragMerge ? book.id : undefined}
                  data-drop-label={canDragMerge ? book.title : undefined}
                  onPointerDown={
                    canHandleBookPointer ? (event) => handleBookPointerDown(book, event) : undefined
                  }
                  onContextMenu={!desktop ? (event) => event.preventDefault() : undefined}
                  onDragStart={canDragMerge ? (event) => event.preventDefault() : undefined}
                  className={`flex select-none cursor-pointer items-center justify-between gap-3 px-4 py-3.5 transition-colors group-data-[scrolling=true]/library:cursor-default group-data-[scrolling=true]/library:transition-none lg:rounded-2xl lg:border lg:border-border/60 lg:shadow-2xs ${
                    isDraggedSource
                      ? 'opacity-35 lg:bg-card/85'
                      : isMergeTarget
                        ? 'bg-primary/12 ring-2 ring-inset ring-primary/70'
                        : selecting && isSelected
                          ? 'bg-primary/10 group-data-[scrolling=false]/library:hover:bg-primary/15'
                          : 'lg:bg-card/85 group-data-[scrolling=false]/library:hover:bg-muted/40'
                  }`}
                  onClick={() => {
                    if (suppressClickBookIdRef.current === book.id) {
                      suppressClickBookIdRef.current = null
                      clearClickSuppressionTimer()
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
                        <strong className="font-sans block truncate text-[15px] font-semibold leading-snug">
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
                            <span>
                              {isDownloading
                                ? t('library.book.badgeSyncing')
                                : t('library.book.badgeWaitingFile')}
                            </span>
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
                        {book.author || t('common.unknownAuthor')}
                        {book.chapterTitle ? ` · ${book.chapterTitle}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Progress bar and percentage */}
                  <div className="flex shrink-0 items-center gap-3 xl:gap-4">
                    <div className="flex w-20 flex-col items-end gap-1 xl:w-24">
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {book.progress >= 0.999
                          ? t('library.filter.statusFinished')
                          : book.progress > 0.001
                            ? `${Math.round(book.progress * 100)}%`
                            : t('library.filter.statusUnread')}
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
                ? t('library.drag.releaseToMerge')
                : t('library.drag.releaseToMove', { name: bookDrag.target.label })}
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
              <span className="font-sans truncate text-sm font-semibold">
                {bookDrag.book.title}
              </span>
            </div>
          )}
        </div>
      ) : null}

      {/* Floating Batch Actions Bar */}
      {selecting ? (
        <div className="sticky bottom-4 z-[32] mt-6 flex flex-wrap items-center gap-2.5 rounded-2xl border border-white/75 bg-card/80 px-4 py-2.5 shadow-[0_14px_34px_-10px_rgba(20,24,36,0.22),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/12 dark:bg-card/75 dark:shadow-[0_16px_40px_-10px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.1)]">
          <span className="text-sm font-medium">
            {selected.size > 0 && selectedShelves.size > 0
              ? t('library.batch.selectedMixed', {
                  folders: selectedShelves.size,
                  books: selected.size,
                })
              : selectedShelves.size > 0 ||
                  (selected.size === 0 && displayedBooks.length === 0 && displayedFolders.length > 0)
                ? t('library.batch.selectedFolders', { count: selectedShelves.size })
                : t('library.batch.selectedBooks', { count: selected.size })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (selectedCount === displayedTotalCount && displayedTotalCount > 0) {
                setSelected(new Set())
                setSelectedShelves(new Set())
              } else {
                setSelected(new Set(displayedBooks.map((book) => book.id)))
                setSelectedShelves(new Set(displayedFolders.map((folder) => folder.shelf.id)))
              }
            }}
          >
            {selectedCount === displayedTotalCount && displayedTotalCount > 0
              ? t('library.folderImport.deselectAll')
              : t('library.folderImport.selectAll')}
          </Button>
          {selectedCount > 0 ? (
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
                {t('library.menu.moveToFolder')}
              </Button>
              {selectedInAnyShelf ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleBatchMoveToShelf(null)}
                >
                  <FolderOutput className="size-3.5" />
                  {t('library.menu.removeFromFolder')}
                </Button>
              ) : null}
              {desktop ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={exportingBooks}
                  onClick={() => void handleBatchExportBooks()}
                >
                  {exportingBooks ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Download className="size-3.5" />
                  )}
                  {exportingBooks
                    ? t('library.batch.exportingBooks')
                    : t('library.batch.exportBooks')}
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
                {selected.size === 0 && selectedShelves.size > 0
                  ? t('library.folderMenu.dissolve')
                  : t('common.delete')}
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
                  toast.success(t('library.toast.bookUpdated'))
                })
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('library.editDialog.title')}</DialogTitle>
              <DialogDescription>{t('library.editDialog.desc')}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-3">
              <div className="grid gap-1.5">
                <Label htmlFor="title">{t('library.editDialog.bookTitleLabel')}</Label>
                <Input id="title" name="title" defaultValue={editing?.title} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="author">{t('library.editDialog.authorLabel')}</Label>
                <Input id="author" name="author" defaultValue={editing?.author ?? ''} />
              </div>
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between">
                  <Label>{t('library.editDialog.folderLabel')}</Label>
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
                    {t('library.header.newFolder')}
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
                  <SelectTrigger className="w-full" aria-label={t('library.editDialog.folderLabel')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ROOT_SHELF_VALUE}>
                      {t('library.editDialog.uncategorizedRoot')}
                    </SelectItem>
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
              {desktop ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={exportingBooks}
                  onClick={() => void handleBatchExportBooks()}
                >
                  {exportingBooks ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Download className="size-3.5" />
                  )}
                  {exportingBooks
                    ? t('library.batch.exportingBooks')
                    : t('library.batch.exportBooks')}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  if (editing) setDeleteConfirmTarget(editing)
                }}
              >
                {t('library.editDialog.deleteBook')}
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit">{t('common.save')}</Button>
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
            <DialogTitle>
              {activeShelf ? t('library.header.newSubfolder') : t('library.header.newFolder')}
            </DialogTitle>
            <DialogDescription>
              {pendingShelfBookIds.length > 0
                ? t('library.newShelfDialog.descWithBooks')
                : activeShelf
                  ? t('library.newShelfDialog.descSubfolder', { parent: activeShelf.name })
                  : t('library.newShelfDialog.descRoot')}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={newShelfName}
              onChange={(e) => setNewShelfName(e.target.value)}
              placeholder={t('library.newShelfDialog.placeholder')}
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
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              disabled={!newShelfName.trim()}
              onClick={() => void handleCreateShelf()}
            >
              {pendingShelfBookIds.length > 0
                ? t('library.newShelfDialog.createAndMove')
                : t('library.newShelfDialog.create')}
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
            <DialogTitle>{t('library.renameDialog.title')}</DialogTitle>
            <DialogDescription>{t('library.renameDialog.desc')}</DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={renameShelfName}
              onChange={(e) => setRenameShelfName(e.target.value)}
              placeholder={t('library.renameDialog.placeholder')}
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
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              disabled={!renameShelfName.trim()}
              onClick={() => void handleRenameShelf()}
            >
              {t('common.save')}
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
            <DialogTitle>{t('library.dissolveDialog.title')}</DialogTitle>
            <DialogDescription>
              {deletingShelf
                ? (() => {
                    const hasParent = Boolean(
                      normalizedShelfParentId(shelves, deletingShelf.shelf.id),
                    )
                    const { childFolderCount: folders, bookCount: booksCount } = deletingShelf
                    const name = deletingShelf.shelf.name
                    if (folders > 0 && booksCount > 0) {
                      return t(
                        hasParent
                          ? 'library.dissolveDialog.descBothToParent'
                          : 'library.dissolveDialog.descBothToRoot',
                        { name, folders, books: booksCount },
                      )
                    }
                    if (folders > 0) {
                      return t(
                        hasParent
                          ? 'library.dissolveDialog.descFoldersToParent'
                          : 'library.dissolveDialog.descFoldersToRoot',
                        { name, folders },
                      )
                    }
                    if (booksCount > 0) {
                      return t(
                        hasParent
                          ? 'library.dissolveDialog.descBooksToParent'
                          : 'library.dissolveDialog.descBooksToRoot',
                        { name, books: booksCount },
                      )
                    }
                    return t('library.dissolveDialog.descEmpty', { name })
                  })()
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeletingShelf(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDeleteShelfConfirmed()}
            >
              {t('library.dissolveDialog.confirm')}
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
            <DialogTitle>{t('library.batchMoveDialog.title')}</DialogTitle>
            <DialogDescription>
              {selectedShelves.size > 0
                ? t('library.batchMoveDialog.descItems', { count: selectedCount })
                : t('library.batchMoveDialog.desc', { count: selected.size })}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            {batchMoveShelfOptions.length > 0 ? (
              <div className="grid max-h-56 gap-1.5 overflow-y-auto pr-0.5">
                {batchMoveShelfOptions.map(({ shelf, depth, pathLabel }) => {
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
                        <span className="ml-auto text-xs text-muted-foreground">
                          {t('library.batchMoveDialog.currentFolder')}
                        </span>
                      ) : null}
                    </Button>
                  )
                })}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border/70 px-3 py-4 text-center text-xs text-muted-foreground">
                {t('library.batchMoveDialog.emptyFoldersHint')}
              </p>
            )}

            <div className="grid gap-1.5 border-t border-border/60 pt-3">
              <Label htmlFor="batch-new-shelf" className="text-xs text-muted-foreground">
                {t('library.batchMoveDialog.orCreateAndMove')}
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="batch-new-shelf"
                  value={batchNewShelfName}
                  onChange={(e) => setBatchNewShelfName(e.target.value)}
                  placeholder={t('library.batchMoveDialog.newFolderPlaceholder')}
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
                  {t('library.newShelfDialog.createAndMove')}
                </Button>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBatchMoveOpen(false)}>
              {t('common.cancel')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Move Shelf Dialog */}
      <Dialog open={Boolean(movingShelf)} onOpenChange={(open) => !open && setMovingShelf(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('library.moveShelfDialog.title')}</DialogTitle>
            <DialogDescription>
              {movingShelf ? t('library.moveShelfDialog.desc', { name: movingShelf.name }) : ''}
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
                  <span>{t('library.moveShelfDialog.rootShelf')}</span>
                  {normalizedShelfParentId(shelves, movingShelf.id) === null ? (
                    <span className="ml-auto text-xs text-muted-foreground">
                      {t('library.moveShelfDialog.currentLocation')}
                    </span>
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
                        <span className="ml-auto text-xs text-muted-foreground">
                          {t('library.moveShelfDialog.currentLocation')}
                        </span>
                      ) : null}
                    </Button>
                  )
                })}
              </>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setMovingShelf(null)}>
              {t('common.cancel')}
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
            <DialogTitle>
              {deleteConfirmTarget === 'batch' && selected.size === 0 && selectedShelves.size > 0
                ? t('library.dissolveDialog.title')
                : t('library.deleteDialog.title')}
            </DialogTitle>
            <DialogDescription>
              {deleteConfirmTarget === 'batch'
                ? selected.size > 0 && selectedShelves.size > 0
                  ? t('library.deleteDialog.descBatchMixed', {
                      books: selected.size,
                      folders: selectedShelves.size,
                    })
                  : selectedShelves.size > 0
                    ? t('library.deleteDialog.descBatchFolders', { count: selectedShelves.size })
                    : t('library.deleteDialog.descBatch', { count: selected.size })
                : t('library.deleteDialog.descSingle', {
                    title: (deleteConfirmTarget as Book)?.title ?? '',
                  })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteConfirmTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDeleteConfirmed()}
            >
              {deleteConfirmTarget === 'batch' && selected.size === 0 && selectedShelves.size > 0
                ? t('library.dissolveDialog.confirm')
                : t('library.deleteDialog.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
