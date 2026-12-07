import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import { toast } from 'sonner'
import {
  BarChart3,
  BookOpen,
  Bot,
  Settings,
  StickyNote,
} from 'lucide-react'
import { api, isMacOS, type Book, type ReadingDestination } from './api'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { preloadReadingFont } from './reader/fontLoader'
import { DEFAULT_FONT_ID } from './reader/fonts'
import type { ExcerptNavState } from './reader/excerptNav'
import { LibraryScreen } from './library/LibraryScreen'
import { fetchBooks, readLibrarySnapshot } from './library/libraryCache'
import {
  LAST_OPENED_BOOK_STORAGE_KEY,
  OPEN_LAST_BOOK_STORAGE_KEY,
} from './library/LibraryDrawerMenu'
import { NotesScreen } from './notes/NotesScreen'
import { ReaderView } from './reader/ReaderView'
import { SettingsScreen, type SettingsSection } from './settings/SettingsScreen'
import { StatsScreen } from './stats/StatsScreen'
import { UpdateCoordinator } from './update/UpdateCoordinator'
import { AppThemeCoordinator } from './lib/appTheme'
import { fetchSettings } from './lib/settingsCache'
import { fetchSyncStatus } from './lib/runtimeCache'
import './App.css'
import { useLibraryRefresh } from './lib/useLibraryRefresh'

const AiScreen = lazy(() =>
  import('./ai/AiScreen').then((module) => ({ default: module.AiScreen })),
)

type Tab = 'library' | 'notes' | 'stats' | 'ai' | 'settings'

const tabs: { id: Tab; label: string; icon: typeof BookOpen }[] = [
  { id: 'library', label: '书架', icon: BookOpen },
  { id: 'notes', label: '书摘', icon: StickyNote },
  { id: 'stats', label: '统计', icon: BarChart3 },
  { id: 'ai', label: 'AI', icon: Bot },
  { id: 'settings', label: '设置', icon: Settings },
]

function App() {
  const [tab, setTab] = useState<Tab>('library')
  const [settingsSection, setSettingsSection] = useState<SettingsSection | undefined>(undefined)
  const [notesBookId, setNotesBookId] = useState<string | undefined>()
  const [open, setOpen] = useState<Book | null>(null)
  const [openLocator, setOpenLocator] = useState<string | undefined>()
  const [openExcerptNav, setOpenExcerptNav] = useState<ExcerptNavState | null>(null)
  const [preview, setPreview] = useState<ReadingDestination | null>(null)
  const [readerVersion, setReaderVersion] = useState(0)
  const [books, setBooks] = useState<Book[]>(() => readLibrarySnapshot()?.books ?? [])
  const autoOpenedLastBook = useRef(false)
  const macDesktop = isMacOS()

  useEffect(() => {
    void fetchSettings()
      .then((settings) => preloadReadingFont(settings.fontFamily, settings.fontWeight))
      .catch(() => preloadReadingFont(DEFAULT_FONT_ID))
  }, [])

  const openingBookRef = useRef<string | null>(null)

  const openBook = (book: Book, locator?: string, excerptNav: ExcerptNavState | null = null) => {
    if (!book.isAvailableLocally) {
      if (openingBookRef.current === book.id) return
      openingBookRef.current = book.id
      const toastId = toast.loading(`正在下载《${book.title}》…`)
      void api
        .syncDownloadBook(book.id)
        .then((downloaded) => {
          toast.dismiss(toastId)
          setBooks((current) =>
            current.map((item) => (item.id === downloaded.id ? downloaded : item)),
          )
          openBook(downloaded, locator, excerptNav)
        })
        .catch((cause) => {
          toast.dismiss(toastId)
          const message = String(cause)
          if (message.includes('仍在从其他设备上传')) toast.info(message)
          else toast.error(message)
        })
        .finally(() => {
          if (openingBookRef.current === book.id) openingBookRef.current = null
        })
      return
    }
    setOpenLocator(locator)
    setOpenExcerptNav(excerptNav)
    setOpen(book)
    try {
      localStorage.setItem(LAST_OPENED_BOOK_STORAGE_KEY, book.id)
    } catch {
      // Ignore storage errors in restricted environments.
    }
  }

  const closeReader = () => {
    if (preview) {
      if (!open) {
        setPreview(null)
        return
      }
      void fetchBooks({ force: true }).catch(() => [] as Book[]).then((updated) => {
        setOpen((current) => current === open
          ? updated.find((book) => book.id === open.id) ?? null
          : current)
        setOpenLocator(undefined)
        setOpenExcerptNav(null)
        setPreview((current) => current === preview ? null : current)
      })
      return
    }
    if (!open) return
    setOpen(null)
    setOpenLocator(undefined)
    setOpenExcerptNav(null)
  }

  useLibraryRefresh(() => fetchBooks({ force: true }).then(setBooks))

  useEffect(() => {
    const force = autoOpenedLastBook.current
    void fetchBooks({ force }).then((list) => {
      setBooks(list)
      if (autoOpenedLastBook.current) return
      autoOpenedLastBook.current = true
      try {
        if (localStorage.getItem(OPEN_LAST_BOOK_STORAGE_KEY) !== 'true') return
        const lastId = localStorage.getItem(LAST_OPENED_BOOK_STORAGE_KEY)
        if (!lastId) return
        const target = list.find((book) => book.id === lastId)
        if (target && target.isAvailableLocally) {
          setOpen((current) => current ?? target)
        }
      } catch {
        // Ignore storage errors.
      }
    }).catch(() => undefined)
  }, [open, tab])

  useEffect(() => {
    let disposed = false
    const openLink = async () => {
      if (disposed) return
      try {
        const destination = await api.takeReadingLink()
        if (disposed || !destination) return
        if (destination.previewLocator) {
          setPreview(destination)
        } else {
          setPreview(null)
          setOpenLocator(undefined)
          setOpenExcerptNav(null)
          setOpen(destination.book)
          setReaderVersion((version) => version + 1)
        }
      } catch (cause) {
        if (!disposed) toast.error(String(cause))
      }
    }
    let pending = Promise.resolve()
    const scheduleOpen = () => { pending = pending.then(openLink) }
    const subscription = listen('reading-link-opened', scheduleOpen)
    void subscription.then(scheduleOpen).catch(() => undefined)
    return () => {
      disposed = true
      void subscription.then((unlisten) => unlisten()).catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    const hrefs = [
      '/vendor/foliate-js/view.js',
      '/vendor/foliate-js/paginator.js',
      '/vendor/foliate-js/epub.js',
    ]
    for (const href of hrefs) {
      if (document.querySelector(`link[href="${href}"]`)) continue
      const link = document.createElement('link')
      link.rel = 'modulepreload'
      link.href = href
      document.head.append(link)
    }
  }, [])

  useEffect(() => {
    const synchronizeOnResume = () => {
      if (document.visibilityState !== 'visible') return
      void fetchSyncStatus({ force: true })
        .then((status) => status.paired && status.autoSync ? api.settingsSyncNow() : undefined)
        .catch(() => undefined)
    }
    document.addEventListener('visibilitychange', synchronizeOnResume)
    window.addEventListener('online', synchronizeOnResume)
    return () => {
      document.removeEventListener('visibilitychange', synchronizeOnResume)
      window.removeEventListener('online', synchronizeOnResume)
    }
  }, [])

  return (
    <>
      <AppThemeCoordinator />
      <UpdateCoordinator />
      {preview ? (
        <ReaderView
          key={`preview:${preview.book.id}:${preview.previewLocator}`}
          book={preview.book}
          initialLocator={preview.previewLocator ?? undefined}
          preview
          onClose={closeReader}
        />
      ) : open ? (
        <ReaderView
          key={`reading:${open.id}:${readerVersion}`}
          book={open}
          initialLocator={openLocator}
          initialExcerptNav={openExcerptNav}
          backLabel={tab === 'notes' ? '书摘' : tab === 'stats' ? '统计' : '书架'}
          onClose={closeReader}
        />
      ) : (
        <div className="relative flex h-full min-h-0 flex-col bg-background md:flex-row">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-[25] h-20 bg-gradient-to-t from-background/60 via-background/18 to-transparent md:hidden"
          />
          <nav
            aria-label="主导航"
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className={cn(
              'absolute inset-x-3 bottom-3 z-[35] mx-auto flex max-w-md items-center gap-1 rounded-[26px] border border-white/75 bg-card/74 p-1.5 text-sidebar-foreground shadow-[0_14px_34px_-10px_rgba(20,24,36,0.22),0_2px_10px_-2px_rgba(20,24,36,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/12 dark:bg-card/70 dark:shadow-[0_16px_40px_-10px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.12)] md:static md:inset-auto md:z-auto md:mx-0 md:w-[76px] md:max-w-none md:flex-col md:items-stretch md:gap-1.5 md:rounded-none md:border-0 md:border-r md:border-sidebar-border/65 md:bg-sidebar/80 md:p-0 md:px-2 md:pb-3 md:shadow-[inset_-1px_0_0_rgba(255,255,255,0.65)] md:backdrop-blur-xl dark:md:border-white/[0.07] dark:md:bg-sidebar/75 dark:md:shadow-[inset_-1px_0_0_rgba(255,255,255,0.04)]',
              macDesktop ? 'md:pt-11' : 'md:pt-4',
            )}
          >
            {tabs.map((item) => {
              const Icon = item.icon
              const active = tab === item.id
              return (
                <Button
                  key={item.id}
                  type="button"
                  variant="ghost"
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative h-auto flex-1 flex-col gap-0.5 rounded-[20px] py-1.5 transition-all duration-200 active:scale-[0.96] md:flex-none md:gap-1 md:rounded-2xl md:py-2.5',
                    active
                      ? 'bg-primary/11 text-primary font-medium shadow-[0_2px_8px_-2px_rgba(20,24,36,0.12),inset_0_1px_0_rgba(255,255,255,0.85)] ring-1 ring-primary/14 hover:bg-primary/14 hover:text-primary md:bg-card/90 md:shadow-[0_4px_14px_-4px_rgba(20,24,36,0.14),inset_0_1px_0_rgba(255,255,255,0.9)] md:ring-white/80 dark:bg-white/11 dark:text-foreground dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] dark:ring-white/12 dark:hover:bg-white/14 dark:md:bg-card/88 dark:md:text-primary dark:md:ring-white/12'
                      : 'text-muted-foreground/90 hover:bg-foreground/[0.05] hover:text-foreground md:hover:bg-sidebar-accent/70 md:hover:text-sidebar-foreground',
                  )}
                  onClick={() => {
                    if (item.id === 'settings') setSettingsSection(undefined)
                    if (item.id === 'notes') setNotesBookId(undefined)
                    setTab(item.id)
                  }}
                >
                  <Icon
                    className={cn(
                      'size-[18px] transition-transform duration-200',
                      active && 'scale-[1.06] stroke-[2.15]',
                    )}
                  />
                  <span className="text-[10.5px] leading-none tracking-tight md:text-[11px]">
                    {item.label}
                  </span>
                </Button>
              )
            })}
          </nav>
          <div className="flex min-h-0 flex-1 flex-col">
            {macDesktop ? (
              <div
                data-tauri-drag-region=""
                className={cn(
                  'h-7 w-full shrink-0 select-none',
                  tab === 'library' || tab === 'notes' ? 'block md:hidden' : 'block',
                )}
                aria-hidden="true"
              />
            ) : null}
            <div
              className={cn(
                'min-h-0 flex-1',
                tab === 'library' || tab === 'settings' ? 'overflow-hidden' : 'overflow-y-auto',
              )}
            >
              {tab === 'library' ? (
                <LibraryScreen
                  onOpen={(book) => openBook(book)}
                  onOpenNotes={(bookId) => {
                    setNotesBookId(bookId)
                    setTab('notes')
                  }}
                  onNavigate={(nextTab, nextSettingsSection) => {
                    if (nextTab === 'settings') {
                      setSettingsSection(nextSettingsSection)
                    }
                    if (nextTab === 'notes') {
                      setNotesBookId(undefined)
                    }
                    setTab(nextTab)
                  }}
                />
              ) : null}
              {tab === 'notes' ? (
                <NotesScreen
                  initialBookId={notesBookId}
                  onSelectedBookChange={setNotesBookId}
                  onOpenBook={(id, locator, excerptNav) => {
                    const book = books.find((item) => item.id === id)
                    if (book) openBook(book, locator, excerptNav)
                  }}
                />
              ) : null}
              {tab === 'stats' ? (
                <StatsScreen
                  onOpenBook={(id) => {
                    const book = books.find((item) => item.id === id)
                    if (book) openBook(book)
                  }}
                />
              ) : null}
              {tab === 'ai' ? (
                <Suspense
                  fallback={
                    <div className="mx-auto max-w-3xl space-y-4 px-5 pt-6">
                      <div className="h-7 w-32 animate-pulse rounded-lg bg-muted/70" />
                      <div className="h-28 w-full animate-pulse rounded-2xl bg-muted/50" />
                      <div className="h-20 w-4/5 animate-pulse rounded-2xl bg-muted/40" />
                    </div>
                  }
                >
                  <AiScreen
                    onNavigateToSettings={() => {
                      setSettingsSection('integrations')
                      setTab('settings')
                    }}
                  />
                </Suspense>
              ) : null}
              {tab === 'settings' ? <SettingsScreen initialSection={settingsSection} /> : null}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export default App
