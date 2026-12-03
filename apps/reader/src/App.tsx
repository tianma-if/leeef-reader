import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from 'react'
import { onBackButtonPress } from '@tauri-apps/api/app'
import { listen } from '@tauri-apps/api/event'
import { toast } from 'sonner'
import {
  BarChart3,
  BookOpen,
  Bot,
  Settings,
  StickyNote,
} from 'lucide-react'
import { api, isAndroid, isMacOS, type Book, type ReadingDestination } from './api'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { preloadReadingFont } from './reader/fontLoader'
import { DEFAULT_FONT_ID } from './reader/fonts'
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
  { id: 'notes', label: '笔记', icon: StickyNote },
  { id: 'stats', label: '统计', icon: BarChart3 },
  { id: 'ai', label: 'AI', icon: Bot },
  { id: 'settings', label: '设置', icon: Settings },
]

function App() {
  const [tab, setTab] = useState<Tab>('library')
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('reading')
  const [notesBookId, setNotesBookId] = useState<string | undefined>()
  const [open, setOpen] = useState<Book | null>(null)
  const [openLocator, setOpenLocator] = useState<string | undefined>()
  const [preview, setPreview] = useState<ReadingDestination | null>(null)
  const [readerVersion, setReaderVersion] = useState(0)
  const [books, setBooks] = useState<Book[]>(() => readLibrarySnapshot()?.books ?? [])
  const autoOpenedLastBook = useRef(false)
  const readerOpen = open !== null || preview !== null
  const macDesktop = isMacOS()

  useEffect(() => {
    void fetchSettings()
      .then((settings) => preloadReadingFont(settings.fontFamily, settings.fontWeight))
      .catch(() => preloadReadingFont(DEFAULT_FONT_ID))
  }, [])

  const openBook = (book: Book, locator?: string) => {
    setOpenLocator(locator)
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
        setPreview((current) => current === preview ? null : current)
      })
      return
    }
    if (!open) return
    setOpen(null)
    setOpenLocator(undefined)
    setTab('library')
  }

  const handleAndroidBack = useEffectEvent(closeReader)
  useEffect(() => {
    if (!readerOpen || !isAndroid()) return
    let disposed = false
    const subscription = onBackButtonPress(() => {
      if (!disposed) handleAndroidBack()
    })
    void subscription.catch((error) => console.error('Failed to register Android back handler', error))
    return () => {
      disposed = true
      void subscription.then((listener) => listener.unregister()).catch(() => undefined)
    }
  }, [readerOpen])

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
        if (target) {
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
          onClose={closeReader}
        />
      ) : (
        <div className="flex h-full min-h-0 flex-col bg-background md:flex-row">
          <nav
            aria-label="主导航"
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className={cn(
              'order-2 flex border-t border-sidebar-border/60 bg-sidebar/90 px-1.5 py-1 text-sidebar-foreground backdrop-blur-xl md:order-0 md:w-[76px] md:flex-col md:gap-1.5 md:border-t-0 md:border-r md:bg-sidebar/80 md:px-2 md:pb-3',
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
                    'relative h-auto flex-1 flex-col gap-1 rounded-xl py-2 transition-all duration-150 md:flex-none md:py-2.5',
                    active
                      ? 'bg-card text-primary font-medium shadow-2xs ring-1 ring-border/50 hover:bg-card hover:text-primary'
                      : 'text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground',
                  )}
                  onClick={() => {
                    if (item.id === 'settings') setSettingsSection('reading')
                    if (item.id === 'notes') setNotesBookId(undefined)
                    setTab(item.id)
                  }}
                >
                  <Icon className={cn('size-[18px]', active && 'stroke-[2.1]')} />
                  <span className="text-[11px] leading-none">{item.label}</span>
                </Button>
              )
            })}
          </nav>
          <div className="flex min-h-0 flex-1 flex-col">
            {macDesktop ? (
              <div
                data-tauri-drag-region=""
                className="hidden h-7 w-full shrink-0 select-none md:block"
                aria-hidden="true"
              />
            ) : null}
            <div className="min-h-0 flex-1 overflow-y-auto">
              {tab === 'library' ? (
                <LibraryScreen
                  onOpen={(book) => openBook(book)}
                  onOpenNotes={(bookId) => {
                    setNotesBookId(bookId)
                    setTab('notes')
                  }}
                  onNavigate={(nextTab, nextSettingsSection) => {
                    if (nextTab === 'settings') {
                      setSettingsSection(nextSettingsSection ?? 'reading')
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
                  onOpenBook={(id, locator) => {
                    const book = books.find((item) => item.id === id)
                    if (book) openBook(book, locator)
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
