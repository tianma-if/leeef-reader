import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import {
  AlertCircle,
  ArrowLeft,
  BookMarked,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Folder,
  Globe,
  HardDrive,
  Home,
  LayoutGrid,
  List as ListIcon,
  Loader2,
  MonitorSmartphone,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  api,
  isMacOS,
  isMobile,
  type Book,
  type CatalogAcquisition,
  type CatalogEntry,
  type CatalogPage,
  type CatalogSearchInfo,
  type NetworkBookDownloadProgress,
  type NetworkLibraryConfig,
  type Shelf,
} from '../api'
import { useI18n } from '../i18n'
import { useAndroidBackHandler } from '../lib/androidBack'
import {
  fetchSettings,
  readCachedSettings,
  saveSettingsCached,
  subscribeSettingsCache,
} from '../lib/settingsCache'
import { buildShelfTreeOptions } from '../library/libraryFolders'
import { fetchLibrarySnapshot, readLibrarySnapshot } from '../library/libraryCache'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { NetworkLibraryCover } from './NetworkLibraryCover'
import { NetworkLibrarySourceDialog } from './NetworkLibrarySourceDialog'
import {
  filterCatalogEntries,
  formatBytes,
  isLocalOnlyUrl,
  resolvePreferredAcquisition,
  sanitizeSourceHost,
} from './networkLibraryModel'

const VIEW_MODE_STORAGE_KEY = 'leeef_network_library_view'
const LAST_SOURCE_STORAGE_KEY = 'leeef_network_library_last_source'
const ROOT_SHELF_VALUE = '__root__'

type NavHistoryItem = {
  title: string
  url: string | null
  query: string | null
}

type Props = {
  initialTargetShelfId?: string | null
  onBack: () => void
  onOpenBook: (book: Book) => void
  onOpenSyncSettings: () => void
}

export function NetworkLibraryScreen({
  initialTargetShelfId = null,
  onBack,
  onOpenBook,
  onOpenSyncSettings,
}: Props) {
  const { t } = useI18n()
  const desktop = !isMobile()
  const macDesktop = isMacOS()

  const [sources, setSources] = useState<NetworkLibraryConfig[]>(
    () => readCachedSettings()?.networkLibraries ?? [],
  )
  const [settingsLoaded, setSettingsLoaded] = useState(() => readCachedSettings() !== null)
  const [activeSourceId, setActiveSourceId] = useState<string | null>(() => {
    const initial = readCachedSettings()?.networkLibraries ?? []
    if (initial.length === 0) return null
    try {
      const saved = localStorage.getItem(LAST_SOURCE_STORAGE_KEY)
      if (saved && initial.some((item) => item.id === saved)) return saved
    } catch {
      // Ignore storage errors.
    }
    return initial[0].id
  })

  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    try {
      return localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'list' ? 'list' : 'grid'
    } catch {
      return 'grid'
    }
  })

  const [history, setHistory] = useState<NavHistoryItem[]>([])
  const [page, setPage] = useState<CatalogPage | null>(null)
  const [rootSearch, setRootSearch] = useState<CatalogSearchInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [shelves, setShelves] = useState<Shelf[]>(() => readLibrarySnapshot()?.shelves ?? [])
  const [targetShelfId, setTargetShelfId] = useState<string>(
    initialTargetShelfId ?? ROOT_SHELF_VALUE,
  )

  const [detailEntry, setDetailEntry] = useState<CatalogEntry | null>(null)
  const [downloadingKeys, setDownloadingKeys] = useState<
    Record<string, { receivedBytes: number; totalBytes?: number | null }>
  >({})
  const [downloadedBooksByKey, setDownloadedBooksByKey] = useState<Record<string, Book>>({})

  // Desktop-only source management dialogs
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false)
  const [editingSource, setEditingSource] = useState<NetworkLibraryConfig | null>(null)
  const [manageDialogOpen, setManageDialogOpen] = useState(false)

  const browseRequestSeq = useRef(0)

  const activeSource = useMemo(
    () => sources.find((item) => item.id === activeSourceId) ?? sources[0] ?? null,
    [sources, activeSourceId],
  )
  const shelfTreeOptions = useMemo(() => buildShelfTreeOptions(shelves), [shelves])

  useEffect(() => {
    const apply = (nextSources: NetworkLibraryConfig[]) => {
      setSources(nextSources)
      setSettingsLoaded(true)
      setActiveSourceId((current) => {
        if (current && nextSources.some((item) => item.id === current)) return current
        try {
          const saved = localStorage.getItem(LAST_SOURCE_STORAGE_KEY)
          if (saved && nextSources.some((item) => item.id === saved)) return saved
        } catch {
          // Ignore storage errors.
        }
        return nextSources[0]?.id ?? null
      })
    }

    const unsubscribe = subscribeSettingsCache((settings) => {
      apply(settings.networkLibraries ?? [])
    })
    void fetchSettings()
      .then((settings) => apply(settings.networkLibraries ?? []))
      .catch(() => setSettingsLoaded(true))
    void fetchLibrarySnapshot()
      .then((snapshot) => setShelves(snapshot.shelves))
      .catch(() => undefined)
    return unsubscribe
  }, [])

  useEffect(() => {
    let disposed = false
    let unlisten: (() => void) | undefined
    void listen<NetworkBookDownloadProgress>('network-library-download-progress', (event) => {
      if (disposed) return
      const payload = event.payload
      setDownloadingKeys((prev) => {
        const key = `${payload.sourceId}\n${payload.remoteKey}`
        if (!(key in prev)) return prev
        return {
          ...prev,
          [key]: {
            receivedBytes: payload.receivedBytes,
            totalBytes: payload.totalBytes,
          },
        }
      })
    })
      .then((stop) => {
        if (disposed) stop()
        else unlisten = stop
      })
      .catch(() => undefined)
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  const loadPage = useCallback(
    async (
      source: NetworkLibraryConfig,
      url: string | null,
      query: string | null,
      mode: 'reset' | 'push' | 'replace',
      fallbackTitle?: string,
    ) => {
      const seq = ++browseRequestSeq.current
      setLoading(true)
      setError(null)
      try {
        const result = await api.networkLibraryBrowse(source.id, url, query)
        if (seq !== browseRequestSeq.current) return
        setPage(result)
        if (mode === 'reset') {
          setRootSearch(result.search ?? null)
          setHistory([{ title: result.title || source.name, url: null, query: null }])
        } else if (mode === 'push') {
          const itemTitle = query
            ? t('networkLibrary.search.breadcrumb', { query })
            : fallbackTitle || result.title || source.name
          setHistory((prev) => [...prev, { title: itemTitle, url, query }])
        } else if (mode === 'replace') {
          setHistory((prev) => {
            if (prev.length === 0) {
              return [{ title: result.title || source.name, url, query }]
            }
            const next = [...prev]
            next[next.length - 1] = {
              title: query
                ? t('networkLibrary.search.breadcrumb', { query })
                : fallbackTitle || result.title || prev[prev.length - 1].title,
              url,
              query,
            }
            return next
          })
        }
      } catch (cause) {
        if (seq !== browseRequestSeq.current) return
        setError(String(cause))
      } finally {
        if (seq === browseRequestSeq.current) {
          setLoading(false)
        }
      }
    },
    [t],
  )

  useEffect(() => {
    if (!activeSource) {
      setPage(null)
      setHistory([])
      setRootSearch(null)
      setError(null)
      return
    }
    try {
      localStorage.setItem(LAST_SOURCE_STORAGE_KEY, activeSource.id)
    } catch {
      // Ignore storage errors.
    }
    setSearchInput('')
    void loadPage(activeSource, null, null, 'reset')
  }, [activeSource, loadPage])

  const handleViewModeChange = (next: string) => {
    if (next !== 'grid' && next !== 'list') return
    setViewMode(next)
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, next)
    } catch {
      // Ignore storage errors.
    }
  }

  const handleGoUp = () => {
    if (!activeSource || history.length <= 1) return
    const nextHistory = history.slice(0, -1)
    const target = nextHistory[nextHistory.length - 1]
    setHistory(nextHistory)
    if (!target.query) setSearchInput('')
    void loadPage(activeSource, target.url, target.query, 'replace', target.title)
  }

  const handleGoHome = () => {
    if (!activeSource) return
    setSearchInput('')
    void loadPage(activeSource, null, null, 'reset')
  }

  const handleJumpBreadcrumb = (index: number) => {
    if (!activeSource || index >= history.length - 1) return
    const nextHistory = history.slice(0, index + 1)
    const target = nextHistory[index]
    setHistory(nextHistory)
    if (!target.query) setSearchInput('')
    void loadPage(activeSource, target.url, target.query, 'replace', target.title)
  }

  const handleRefresh = () => {
    if (!activeSource) return
    const current = history[history.length - 1]
    void loadPage(
      activeSource,
      current?.url ?? null,
      current?.query ?? null,
      history.length <= 1 ? 'reset' : 'replace',
      current?.title,
    )
  }

  const activeSearch = page?.search ?? rootSearch

  const handleSearchSubmit = () => {
    if (!activeSource || activeSource.kind !== 'opds' || !activeSearch) return
    const trimmed = searchInput.trim()
    if (!trimmed) {
      handleGoHome()
      return
    }
    void loadPage(activeSource, activeSearch.templateUrl, trimmed, 'push')
  }

  const handleSaveSource = async (saved: NetworkLibraryConfig) => {
    const currentSettings = await fetchSettings()
    const currentList = currentSettings.networkLibraries ?? []
    const exists = currentList.some((item) => item.id === saved.id)
    const nextList = exists
      ? currentList.map((item) => (item.id === saved.id ? saved : item))
      : [...currentList, saved]
    await saveSettingsCached({ ...currentSettings, networkLibraries: nextList })
    setActiveSourceId(saved.id)
    toast.success(
      exists ? t('networkLibrary.toast.sourceUpdated') : t('networkLibrary.toast.sourceAdded'),
    )
  }

  const handleDeleteSource = async (sourceId: string) => {
    try {
      const currentSettings = await fetchSettings()
      const nextList = (currentSettings.networkLibraries ?? []).filter(
        (item) => item.id !== sourceId,
      )
      await saveSettingsCached({ ...currentSettings, networkLibraries: nextList })
      toast.success(t('networkLibrary.toast.sourceDeleted'))
    } catch (cause) {
      toast.error(String(cause))
    }
  }

  const handleOpenLocalBook = async (bookId: string, cached?: Book) => {
    if (cached) {
      onOpenBook(cached)
      return
    }
    try {
      const allBooks = await api.listBooks()
      const found = allBooks.find((item) => item.id === bookId)
      if (!found) {
        toast.error(t('networkLibrary.toast.localBookMissing'))
        handleRefresh()
        return
      }
      onOpenBook(found)
    } catch (cause) {
      toast.error(String(cause))
    }
  }

  const handleDownloadAcquisition = async (
    entry: CatalogEntry,
    acquisition: CatalogAcquisition,
  ) => {
    if (!activeSource) return
    const progressKey = `${activeSource.id}\n${entry.id}`
    if (progressKey in downloadingKeys) return

    setDownloadingKeys((prev) => ({
      ...prev,
      [progressKey]: { receivedBytes: 0, totalBytes: acquisition.sizeBytes ?? null },
    }))
    try {
      const outcome = await api.networkLibraryDownloadBook({
        sourceId: activeSource.id,
        remoteKey: entry.id,
        url: acquisition.href,
        title: entry.title,
        author: entry.authors.length > 0 ? entry.authors.join(', ') : null,
        description: entry.summary ?? null,
        mediaType: acquisition.mediaType,
        coverUrl: entry.coverUrl ?? entry.thumbnailUrl ?? null,
        targetShelfId: targetShelfId === ROOT_SHELF_VALUE ? null : targetShelfId,
      })

      setDownloadedBooksByKey((prev) => ({ ...prev, [progressKey]: outcome.book }))
      setPage((current) =>
        current
          ? {
              ...current,
              entries: current.entries.map((item) =>
                item.id === entry.id ? { ...item, localBookId: outcome.book.id } : item,
              ),
            }
          : current,
      )
      setDetailEntry((current) =>
        current && current.id === entry.id
          ? { ...current, localBookId: outcome.book.id }
          : current,
      )

      toast.success(
        outcome.imported
          ? t('networkLibrary.toast.imported', { title: outcome.book.title })
          : t('networkLibrary.toast.alreadyInLibrary', { title: outcome.book.title }),
        {
          action: {
            label: t('networkLibrary.action.openBook'),
            onClick: () => onOpenBook(outcome.book),
          },
        },
      )
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setDownloadingKeys((prev) => {
        const next = { ...prev }
        delete next[progressKey]
        return next
      })
    }
  }

  const handleBackAction = () => {
    if (history.length > 1) {
      handleGoUp()
      return
    }
    onBack()
  }

  useAndroidBackHandler(true, handleBackAction)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]',
        )
      ) {
        return
      }
      event.preventDefault()
      handleBackAction()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const displayedEntries = useMemo(() => {
    const list = page?.entries ?? []
    if (activeSource?.kind === 'webdav' && searchInput.trim()) {
      return filterCatalogEntries(list, searchInput)
    }
    return list
  }, [page, activeSource, searchInput])

  const navigationEntries = useMemo(
    () => displayedEntries.filter((entry) => entry.kind === 'navigation'),
    [displayedEntries],
  )
  const bookEntries = useMemo(
    () => displayedEntries.filter((entry) => entry.kind === 'book'),
    [displayedEntries],
  )

  const canGoUp = history.length > 1
  const currentIsSearch = Boolean(history[history.length - 1]?.query)
  const activeSourceLocalOnly = Boolean(activeSource && isLocalOnlyUrl(activeSource.url))

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background">
      {/* Top header */}
      <header
        data-tauri-drag-region={macDesktop ? '' : undefined}
        className="shrink-0 border-b border-black/[0.06] bg-background/72 shadow-[0_1px_12px_-4px_rgba(20,24,36,0.06),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/[0.08] dark:bg-background/68 dark:shadow-[0_1px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]"
      >
        <div
          data-tauri-drag-region={macDesktop ? '' : undefined}
          className={cn(
            'mx-auto flex min-h-[58px] w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6',
            macDesktop && 'pl-[5rem] lg:pl-6',
          )}
        >
          <div className="flex min-w-0 items-center gap-1">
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
            <h1 className="font-heading truncate text-lg font-semibold tracking-tight md:text-xl">
              {t('networkLibrary.title')}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sources.length > 0 && activeSource ? (
              <Select
                value={activeSource.id}
                onValueChange={(nextId) => setActiveSourceId(nextId)}
              >
                <SelectTrigger className="h-8 w-[180px] bg-card text-xs sm:w-[220px] dark:bg-input/30">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sources.map((src) => (
                    <SelectItem key={src.id} value={src.id}>
                      <span className="flex items-center gap-1.5">
                        {src.kind === 'webdav' ? (
                          <HardDrive className="size-3.5 text-muted-foreground" />
                        ) : (
                          <Globe className="size-3.5 text-muted-foreground" />
                        )}
                        <span className="truncate">{src.name}</span>
                        <span className="text-[10px] uppercase text-muted-foreground">
                          {src.kind}
                        </span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            {sources.length > 0 ? (
              <>
                <ToggleGroup
                  type="single"
                  value={viewMode}
                  onValueChange={handleViewModeChange}
                  variant="outline"
                  size="sm"
                  aria-label={t('library.header.viewSwitchAria')}
                >
                  <ToggleGroupItem
                    value="grid"
                    aria-label={t('library.header.gridView')}
                    title={t('library.header.gridView')}
                  >
                    <LayoutGrid className="size-3.5" />
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="list"
                    aria-label={t('library.header.listView')}
                    title={t('library.header.listView')}
                  >
                    <ListIcon className="size-3.5" />
                  </ToggleGroupItem>
                </ToggleGroup>

                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  disabled={loading}
                  onClick={handleRefresh}
                  title={t('networkLibrary.action.refresh')}
                  aria-label={t('networkLibrary.action.refresh')}
                >
                  <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
                </Button>
              </>
            ) : null}

            {desktop ? (
              <>
                {sources.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => setManageDialogOpen(true)}
                  >
                    <Settings2 className="size-3.5" />
                    <span className="hidden sm:inline">
                      {t('networkLibrary.action.manageSources')}
                    </span>
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => {
                    setEditingSource(null)
                    setSourceDialogOpen(true)
                  }}
                >
                  <Plus className="size-3.5" />
                  <span>{t('networkLibrary.action.addSource')}</span>
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      {/* Main scrollable body */}
      <main className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 pb-16 sm:px-6">
          {!settingsLoaded ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 md:grid-cols-5">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="space-y-2">
                  <Skeleton className="aspect-[2/3] w-full rounded-lg" />
                  <Skeleton className="h-3.5 w-4/5" />
                  <Skeleton className="h-3 w-3/5" />
                </div>
              ))}
            </div>
          ) : sources.length === 0 ? (
            <Card className="mx-auto mt-8 flex max-w-lg flex-col items-center gap-4 px-6 py-10 text-center">
              <div className="grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground">
                {desktop ? <Globe className="size-7" /> : <MonitorSmartphone className="size-7" />}
              </div>
              <div className="space-y-1.5">
                <h2 className="font-heading text-base font-semibold text-foreground">
                  {desktop
                    ? t('networkLibrary.empty.desktopTitle')
                    : t('networkLibrary.empty.mobileTitle')}
                </h2>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {desktop
                    ? t('networkLibrary.empty.desktopDescription')
                    : t('networkLibrary.empty.mobileDescription')}
                </p>
              </div>
              <p className="rounded-lg bg-muted/55 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                {t('networkLibrary.empty.disclaimer')}
              </p>
              {desktop ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    setEditingSource(null)
                    setSourceDialogOpen(true)
                  }}
                >
                  <Plus className="size-4" />
                  {t('networkLibrary.action.addSource')}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOpenSyncSettings}
                >
                  {t('networkLibrary.empty.goToSync')}
                </Button>
              )}
            </Card>
          ) : activeSource ? (
            <>
              {/* Navigation + Search + Facets bar */}
              <div className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card/65 p-3 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Back + Home + Breadcrumb */}
                  <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      disabled={!canGoUp || loading}
                      onClick={handleGoUp}
                      title={t('networkLibrary.nav.back')}
                      aria-label={t('networkLibrary.nav.back')}
                    >
                      <ChevronLeft className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      disabled={history.length <= 1 || loading}
                      onClick={handleGoHome}
                      title={t('networkLibrary.nav.home')}
                      aria-label={t('networkLibrary.nav.home')}
                    >
                      <Home className="size-3.5" />
                    </Button>

                    <nav
                      aria-label="Breadcrumb"
                      className="flex min-w-0 items-center gap-1 pl-1 text-xs"
                    >
                      {history.map((crumb, index) => {
                        const isLast = index === history.length - 1
                        return (
                          <div
                            key={`${crumb.url ?? 'root'}-${crumb.query ?? ''}-${index}`}
                            className="flex min-w-0 items-center gap-1"
                          >
                            {index > 0 ? (
                              <ChevronRight className="size-3 shrink-0 text-muted-foreground/60" />
                            ) : null}
                            {isLast ? (
                              <span className="max-w-[200px] truncate font-medium text-foreground sm:max-w-[280px]">
                                {crumb.title}
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="max-w-[140px] cursor-pointer truncate text-muted-foreground transition-colors hover:text-foreground"
                                onClick={() => handleJumpBreadcrumb(index)}
                              >
                                {crumb.title}
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </nav>
                  </div>

                  {/* Protocol badge + localhost notice */}
                  <div className="flex shrink-0 items-center gap-1.5">
                    {page?.protocolVersion ? (
                      <Badge variant="secondary" className="text-[10px] font-normal uppercase">
                        {page.protocolVersion}
                      </Badge>
                    ) : null}
                    {!desktop && activeSourceLocalOnly ? (
                      <Badge
                        variant="outline"
                        className="border-amber-500/40 text-[10px] font-normal text-amber-600 dark:text-amber-400"
                      >
                        {t('networkLibrary.badge.localOnly')}
                      </Badge>
                    ) : null}
                  </div>
                </div>

                {/* Search + Facets row */}
                {(activeSource.kind === 'webdav' ||
                  Boolean(activeSearch) ||
                  (page?.facets.length ?? 0) > 0) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {activeSource.kind === 'opds' && activeSearch ? (
                      <form
                        className="relative flex min-w-[220px] flex-1 items-center gap-1.5"
                        onSubmit={(event) => {
                          event.preventDefault()
                          handleSearchSubmit()
                        }}
                      >
                        <div className="relative flex-1">
                          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            value={searchInput}
                            onChange={(event) => setSearchInput(event.target.value)}
                            placeholder={t('networkLibrary.search.opdsPlaceholder')}
                            className="h-8 bg-background pl-8 pr-7 text-xs"
                          />
                          {searchInput || currentIsSearch ? (
                            <button
                              type="button"
                              aria-label={t('networkLibrary.search.clear')}
                              onClick={() => {
                                setSearchInput('')
                                if (currentIsSearch) handleGoHome()
                              }}
                              className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                            >
                              <X className="size-3.5" />
                            </button>
                          ) : null}
                        </div>
                        <Button type="submit" variant="secondary" size="sm" className="h-8 text-xs">
                          {t('networkLibrary.search.submit')}
                        </Button>
                      </form>
                    ) : null}

                    {activeSource.kind === 'webdav' ? (
                      <div className="relative min-w-[220px] flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={searchInput}
                          onChange={(event) => setSearchInput(event.target.value)}
                          placeholder={t('networkLibrary.search.webdavPlaceholder')}
                          className="h-8 bg-background pl-8 pr-7 text-xs"
                        />
                        {searchInput ? (
                          <button
                            type="button"
                            aria-label={t('networkLibrary.search.clear')}
                            onClick={() => setSearchInput('')}
                            className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                          >
                            <X className="size-3.5" />
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    {page?.facets.map((group) => {
                      const activeFacet = group.links.find((link) => link.active)
                      return (
                        <DropdownMenu key={group.title}>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 gap-1.5 text-xs"
                            >
                              <Filter className="size-3 text-muted-foreground" />
                              <span>
                                {activeFacet
                                  ? `${group.title}: ${activeFacet.title}`
                                  : group.title}
                              </span>
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start" className="max-h-72 overflow-y-auto">
                            {group.links.map((link) => (
                              <DropdownMenuItem
                                key={link.href}
                                className="justify-between gap-4 text-xs"
                                onSelect={() =>
                                  void loadPage(
                                    activeSource,
                                    link.href,
                                    null,
                                    'push',
                                    link.title,
                                  )
                                }
                              >
                                <span className={link.active ? 'font-medium text-primary' : ''}>
                                  {link.title}
                                </span>
                                {link.count !== null && link.count !== undefined ? (
                                  <span className="text-[11px] text-muted-foreground">
                                    {link.count}
                                  </span>
                                ) : null}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Error banner */}
              {error ? (
                <Card className="flex flex-col items-start gap-3 border-destructive/30 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5 text-xs text-destructive">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    <div className="space-y-1">
                      <p className="font-medium">{t('networkLibrary.error.loadFailed')}</p>
                      <p className="text-destructive/90">{error}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {desktop ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingSource(activeSource)
                          setSourceDialogOpen(true)
                        }}
                      >
                        <Pencil className="size-3.5" />
                        {t('networkLibrary.action.editSource')}
                      </Button>
                    ) : null}
                    <Button type="button" size="sm" onClick={handleRefresh}>
                      <RefreshCw className="size-3.5" />
                      {t('networkLibrary.action.retry')}
                    </Button>
                  </div>
                </Card>
              ) : loading && !page ? (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 md:grid-cols-5">
                  {Array.from({ length: 10 }).map((_, idx) => (
                    <div key={idx} className="space-y-2">
                      <Skeleton className="aspect-[2/3] w-full rounded-lg" />
                      <Skeleton className="h-3.5 w-4/5" />
                      <Skeleton className="h-3 w-3/5" />
                    </div>
                  ))}
                </div>
              ) : !loading && displayedEntries.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-16 text-center text-muted-foreground">
                  <Globe className="size-8 opacity-45" />
                  <p className="text-sm font-medium text-foreground">
                    {t('networkLibrary.empty.noEntriesTitle')}
                  </p>
                  <p className="max-w-sm text-xs">
                    {activeSource.kind === 'webdav'
                      ? t('networkLibrary.empty.noWebdavEntries')
                      : t('networkLibrary.empty.noOpdsEntries')}
                  </p>
                </div>
              ) : (
                <div className={cn('space-y-6', loading && 'opacity-65 transition-opacity')}>
                  {/* Navigation entries (categories / folders) */}
                  {navigationEntries.length > 0 ? (
                    <section className="space-y-2.5">
                      <h2 className="text-xs font-medium text-muted-foreground">
                        {activeSource.kind === 'webdav'
                          ? t('networkLibrary.section.folders')
                          : t('networkLibrary.section.catalogs')}
                      </h2>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {navigationEntries.map((entry) => (
                          <button
                            key={entry.id}
                            type="button"
                            disabled={!entry.navigationUrl || loading}
                            onClick={() => {
                              if (!entry.navigationUrl) return
                              setSearchInput('')
                              void loadPage(
                                activeSource,
                                entry.navigationUrl,
                                null,
                                'push',
                                entry.title,
                              )
                            }}
                            className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-border/65 bg-card/75 px-3.5 py-2.5 text-left transition-colors hover:border-border hover:bg-accent/55 disabled:opacity-50"
                          >
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                              {activeSource.kind === 'webdav' ? (
                                <Folder className="size-4" />
                              ) : (
                                <BookMarked className="size-4" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium text-foreground">
                                {entry.title}
                              </span>
                              {entry.subtitle || entry.summary ? (
                                <span className="block truncate text-[11px] text-muted-foreground">
                                  {entry.subtitle || entry.summary}
                                </span>
                              ) : null}
                            </span>
                            <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" />
                          </button>
                        ))}
                      </div>
                    </section>
                  ) : null}

                  {/* Book entries */}
                  {bookEntries.length > 0 ? (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-xs font-medium text-muted-foreground">
                          {t('networkLibrary.section.books', { count: bookEntries.length })}
                        </h2>
                      </div>

                      {viewMode === 'grid' ? (
                        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                          {bookEntries.map((entry) => {
                            const progressKey = `${activeSource.id}\n${entry.id}`
                            const dlProgress = downloadingKeys[progressKey]
                            const cachedBook = downloadedBooksByKey[progressKey]
                            const localBookId = cachedBook?.id ?? entry.localBookId ?? null
                            const preferred = resolvePreferredAcquisition(entry)
                            const supportedAcqs = entry.acquisitions.filter((a) => a.supported)
                            const pct =
                              dlProgress?.totalBytes && dlProgress.totalBytes > 0
                                ? Math.min(
                                    100,
                                    Math.round(
                                      (dlProgress.receivedBytes / dlProgress.totalBytes) * 100,
                                    ),
                                  )
                                : null

                            return (
                              <div
                                key={entry.id}
                                className="group flex flex-col gap-2"
                              >
                                <button
                                  type="button"
                                  onClick={() => setDetailEntry(entry)}
                                  className="cursor-pointer text-left focus-visible:outline-none"
                                >
                                  <NetworkLibraryCover
                                    sourceId={activeSource.id}
                                    url={entry.thumbnailUrl ?? entry.coverUrl}
                                    title={entry.title}
                                    author={entry.authors.join(', ')}
                                    formatLabel={preferred?.formatLabel ?? entry.acquisitions[0]?.formatLabel}
                                    className="transition-transform duration-200 group-hover:-translate-y-0.5"
                                  />
                                </button>
                                <div className="min-w-0 space-y-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setDetailEntry(entry)}
                                    className="line-clamp-2 cursor-pointer text-left text-[13px] font-medium leading-snug text-foreground hover:text-primary"
                                    title={entry.title}
                                  >
                                    {entry.title}
                                  </button>
                                  {entry.authors.length > 0 ? (
                                    <p className="truncate text-[11px] text-muted-foreground">
                                      {entry.authors.join(', ')}
                                    </p>
                                  ) : null}
                                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                    {supportedAcqs.slice(0, 2).map((acq) => (
                                      <Badge
                                        key={acq.href}
                                        variant="secondary"
                                        className="px-1.5 py-0 text-[10px] font-normal"
                                      >
                                        {acq.formatLabel}
                                      </Badge>
                                    ))}
                                    {formatBytes(entry.sizeBytes) ? (
                                      <span className="text-[10px] text-muted-foreground">
                                        {formatBytes(entry.sizeBytes)}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>

                                <div className="mt-auto pt-1">
                                  {dlProgress ? (
                                    <div className="space-y-1">
                                      <Progress value={pct ?? 35} className="h-1.5" />
                                      <p className="text-center text-[10px] text-muted-foreground">
                                        {pct !== null
                                          ? `${pct}%`
                                          : formatBytes(dlProgress.receivedBytes) ??
                                            t('networkLibrary.action.downloading')}
                                      </p>
                                    </div>
                                  ) : localBookId ? (
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      size="sm"
                                      className="h-7 w-full gap-1.5 text-xs"
                                      onClick={() =>
                                        void handleOpenLocalBook(localBookId, cachedBook)
                                      }
                                    >
                                      <BookOpen className="size-3.5" />
                                      {t('networkLibrary.action.openBook')}
                                    </Button>
                                  ) : preferred ? (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 w-full gap-1.5 text-xs"
                                      onClick={() => {
                                        if (supportedAcqs.length > 1) {
                                          setDetailEntry(entry)
                                        } else {
                                          void handleDownloadAcquisition(entry, preferred)
                                        }
                                      }}
                                    >
                                      <Download className="size-3.5" />
                                      {supportedAcqs.length > 1
                                        ? t('networkLibrary.action.chooseFormat')
                                        : t('networkLibrary.action.download')}
                                    </Button>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className="w-full justify-center py-1 text-[10px] font-normal text-muted-foreground"
                                    >
                                      {t('networkLibrary.badge.unsupportedFormat')}
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      ) : (
                        /* List view (Readest-inspired full-title wrapping rows) */
                        <div className="divide-y divide-border/55 overflow-hidden rounded-2xl border border-border/65 bg-card/70">
                          {bookEntries.map((entry) => {
                            const progressKey = `${activeSource.id}\n${entry.id}`
                            const dlProgress = downloadingKeys[progressKey]
                            const cachedBook = downloadedBooksByKey[progressKey]
                            const localBookId = cachedBook?.id ?? entry.localBookId ?? null
                            const preferred = resolvePreferredAcquisition(entry)
                            const supportedAcqs = entry.acquisitions.filter((a) => a.supported)
                            const pct =
                              dlProgress?.totalBytes && dlProgress.totalBytes > 0
                                ? Math.min(
                                    100,
                                    Math.round(
                                      (dlProgress.receivedBytes / dlProgress.totalBytes) * 100,
                                    ),
                                  )
                                : null

                            return (
                              <div
                                key={entry.id}
                                className="flex items-start gap-3.5 px-4 py-3 transition-colors hover:bg-accent/35"
                              >
                                <button
                                  type="button"
                                  onClick={() => setDetailEntry(entry)}
                                  className="shrink-0 cursor-pointer"
                                >
                                  <NetworkLibraryCover
                                    sourceId={activeSource.id}
                                    url={entry.thumbnailUrl ?? entry.coverUrl}
                                    title={entry.title}
                                    formatLabel={preferred?.formatLabel ?? entry.acquisitions[0]?.formatLabel}
                                    compact
                                  />
                                </button>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <button
                                    type="button"
                                    onClick={() => setDetailEntry(entry)}
                                    className="cursor-pointer text-left text-sm font-medium leading-snug text-foreground hover:text-primary break-words"
                                  >
                                    {entry.title}
                                  </button>
                                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                                    {entry.authors.length > 0 ? (
                                      <span>{entry.authors.join(', ')}</span>
                                    ) : null}
                                    {entry.publisher ? <span>{entry.publisher}</span> : null}
                                    {formatBytes(entry.sizeBytes) ? (
                                      <span>{formatBytes(entry.sizeBytes)}</span>
                                    ) : null}
                                    {supportedAcqs.map((acq) => (
                                      <Badge
                                        key={acq.href}
                                        variant="secondary"
                                        className="px-1.5 py-0 text-[10px] font-normal"
                                      >
                                        {acq.formatLabel}
                                      </Badge>
                                    ))}
                                  </div>
                                  {entry.summary ? (
                                    <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground/85">
                                      {entry.summary}
                                    </p>
                                  ) : null}
                                </div>
                                <div className="shrink-0 pt-0.5">
                                  {dlProgress ? (
                                    <div className="flex w-24 flex-col items-end gap-1">
                                      <Progress value={pct ?? 35} className="h-1.5 w-full" />
                                      <span className="text-[10px] text-muted-foreground">
                                        {pct !== null
                                          ? `${pct}%`
                                          : formatBytes(dlProgress.receivedBytes) ??
                                            t('networkLibrary.action.downloading')}
                                      </span>
                                    </div>
                                  ) : localBookId ? (
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      size="sm"
                                      className="h-8 gap-1.5 text-xs"
                                      onClick={() =>
                                        void handleOpenLocalBook(localBookId, cachedBook)
                                      }
                                    >
                                      <BookOpen className="size-3.5" />
                                      {t('networkLibrary.action.openBook')}
                                    </Button>
                                  ) : preferred ? (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-8 gap-1.5 text-xs"
                                      onClick={() => {
                                        if (supportedAcqs.length > 1) {
                                          setDetailEntry(entry)
                                        } else {
                                          void handleDownloadAcquisition(entry, preferred)
                                        }
                                      }}
                                    >
                                      <Download className="size-3.5" />
                                      {supportedAcqs.length > 1
                                        ? t('networkLibrary.action.chooseFormat')
                                        : t('networkLibrary.action.download')}
                                    </Button>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] font-normal text-muted-foreground"
                                    >
                                      {t('networkLibrary.badge.unsupportedFormat')}
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </section>
                  ) : null}

                  {/* Pagination */}
                  {(page?.prevUrl || page?.nextUrl) && (
                    <div className="flex items-center justify-center gap-3 pt-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!page.prevUrl || loading}
                        onClick={() => {
                          if (!page.prevUrl) return
                          void loadPage(activeSource, page.prevUrl, null, 'replace')
                        }}
                      >
                        <ChevronLeft className="size-4" />
                        {t('networkLibrary.pagination.prev')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!page.nextUrl || loading}
                        onClick={() => {
                          if (!page.nextUrl) return
                          void loadPage(activeSource, page.nextUrl, null, 'replace')
                        }}
                      >
                        {t('networkLibrary.pagination.next')}
                        <ChevronRight className="size-4" />
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>
      </main>

      {/* Book detail & format selection dialog */}
      <Dialog
        open={detailEntry !== null}
        onOpenChange={(open) => {
          if (!open) setDetailEntry(null)
        }}
      >
        {detailEntry && activeSource ? (
          <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="pr-6 leading-snug">{detailEntry.title}</DialogTitle>
              {detailEntry.authors.length > 0 ? (
                <DialogDescription>{detailEntry.authors.join(', ')}</DialogDescription>
              ) : null}
            </DialogHeader>

            <div className="flex flex-col gap-4 sm:flex-row">
              <div className="mx-auto w-28 shrink-0 sm:mx-0">
                <NetworkLibraryCover
                  sourceId={activeSource.id}
                  url={detailEntry.coverUrl ?? detailEntry.thumbnailUrl}
                  title={detailEntry.title}
                  author={detailEntry.authors.join(', ')}
                  formatLabel={resolvePreferredAcquisition(detailEntry)?.formatLabel}
                />
              </div>
              <div className="min-w-0 flex-1 space-y-2 text-xs">
                {detailEntry.publisher ? (
                  <p className="text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {t('networkLibrary.detail.publisher')}
                    </span>
                    {detailEntry.publisher}
                  </p>
                ) : null}
                {detailEntry.language ? (
                  <p className="text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {t('networkLibrary.detail.language')}
                    </span>
                    {detailEntry.language}
                  </p>
                ) : null}
                {detailEntry.updated ? (
                  <p className="text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {t('networkLibrary.detail.updated')}
                    </span>
                    {detailEntry.updated}
                  </p>
                ) : null}
                {detailEntry.subjects.length > 0 ? (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {detailEntry.subjects.slice(0, 8).map((subject) => (
                      <Badge
                        key={subject}
                        variant="secondary"
                        className="text-[10px] font-normal"
                      >
                        {subject}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            {detailEntry.summary ? (
              <p className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                {detailEntry.summary}
              </p>
            ) : null}

            <Separator />

            {/* Optional target bookshelf selector */}
            {shelves.length > 0 ? (
              <div className="grid gap-1.5">
                <Label
                  htmlFor="netlib-target-shelf"
                  className="text-xs font-normal text-muted-foreground"
                >
                  {t('networkLibrary.detail.targetShelfLabel')}
                </Label>
                <Select value={targetShelfId} onValueChange={setTargetShelfId}>
                  <SelectTrigger id="netlib-target-shelf" className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ROOT_SHELF_VALUE}>
                      {t('networkLibrary.detail.rootShelf')}
                    </SelectItem>
                    {shelfTreeOptions.map((option) => (
                      <SelectItem key={option.shelf.id} value={option.shelf.id}>
                        {option.pathLabel}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {/* Formats list */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-foreground">
                {t('networkLibrary.detail.formatsLabel')}
              </p>
              <div className="grid gap-2">
                {detailEntry.acquisitions.map((acq) => {
                  const progressKey = `${activeSource.id}\n${detailEntry.id}`
                  const isDownloading = progressKey in downloadingKeys
                  return (
                    <div
                      key={acq.href}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/60 px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge
                          variant={acq.supported ? 'secondary' : 'outline'}
                          className="text-[11px] font-medium"
                        >
                          {acq.formatLabel}
                        </Badge>
                        {formatBytes(acq.sizeBytes) ? (
                          <span className="text-xs text-muted-foreground">
                            {formatBytes(acq.sizeBytes)}
                          </span>
                        ) : null}
                        {!acq.supported ? (
                          <span className="text-[11px] text-muted-foreground">
                            {t('networkLibrary.badge.unsupportedFormat')}
                          </span>
                        ) : null}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={acq.supported ? 'default' : 'outline'}
                        disabled={!acq.supported || isDownloading}
                        className="h-7 gap-1.5 text-xs"
                        onClick={() => void handleDownloadAcquisition(detailEntry, acq)}
                      >
                        {isDownloading ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Download className="size-3.5" />
                        )}
                        {isDownloading
                          ? t('networkLibrary.action.downloading')
                          : t('networkLibrary.action.download')}
                      </Button>
                    </div>
                  )
                })}
              </div>
            </div>

            {detailEntry.localBookId ? (
              <DialogFooter>
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    const key = `${activeSource.id}\n${detailEntry.id}`
                    void handleOpenLocalBook(detailEntry.localBookId!, downloadedBooksByKey[key])
                  }}
                >
                  <BookOpen className="size-4" />
                  {t('networkLibrary.action.openBook')}
                </Button>
              </DialogFooter>
            ) : null}
          </DialogContent>
        ) : null}
      </Dialog>

      {/* Desktop-only source management dialog */}
      {desktop ? (
        <>
          <Dialog open={manageDialogOpen} onOpenChange={setManageDialogOpen}>
            <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{t('networkLibrary.manage.title')}</DialogTitle>
                <DialogDescription>{t('networkLibrary.manage.description')}</DialogDescription>
              </DialogHeader>
              <div className="divide-y divide-border/55 rounded-xl border border-border/60">
                {sources.map((src) => (
                  <div
                    key={src.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-foreground">
                          {src.name}
                        </span>
                        <Badge variant="secondary" className="text-[10px] font-normal uppercase">
                          {src.kind}
                        </Badge>
                      </div>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {sanitizeSourceHost(src.url)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('networkLibrary.action.editSource')}
                        onClick={() => {
                          setManageDialogOpen(false)
                          setEditingSource(src)
                          setSourceDialogOpen(true)
                        }}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="text-destructive hover:text-destructive"
                        aria-label={t('common.delete')}
                        onClick={() => void handleDeleteSource(src.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    setManageDialogOpen(false)
                    setEditingSource(null)
                    setSourceDialogOpen(true)
                  }}
                >
                  <Plus className="size-3.5" />
                  {t('networkLibrary.action.addSource')}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <NetworkLibrarySourceDialog
            open={sourceDialogOpen}
            onOpenChange={setSourceDialogOpen}
            initialSource={editingSource}
            existingSources={sources}
            onSave={handleSaveSource}
          />
        </>
      ) : null}
    </div>
  )
}
