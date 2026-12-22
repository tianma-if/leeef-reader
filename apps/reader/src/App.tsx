import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import { toast } from 'sonner'
import { api, type Book, type ReadingDestination } from './api'
import { prepareBookFile, prepareBookMetadata } from './lib/bookFile'
import { subscribeExternalFilesOpened } from './lib/externalOpen'
import { isTxtFilename } from './lib/txtToEpub'
import { cn } from '@/lib/utils'
import { preloadReadingFont } from './reader/fontLoader'
import { ensureCustomFontsLoaded } from './reader/customFonts'
import { DEFAULT_FONT_ID } from './reader/fonts'
import type { ExcerptNavState } from './reader/excerptNav'
import { LibraryScreen } from './library/LibraryScreen'
import { fetchBooks, readLibrarySnapshot } from './library/libraryCache'
import {
  LAST_OPENED_BOOK_STORAGE_KEY,
  OPEN_LAST_BOOK_STORAGE_KEY,
} from './library/LibraryDrawerMenu'
import { NotesScreen } from './notes/NotesScreen'
import { NetworkLibraryScreen } from './network/NetworkLibraryScreen'
import { ReaderView } from './reader/ReaderView'
import { SettingsScreen, type SettingsSection } from './settings/SettingsScreen'
import { StatsScreen } from './stats/StatsScreen'
import { hasAiCredentials } from './ai/provider'
import { UpdateCoordinator } from './update/UpdateCoordinator'
import { AppThemeCoordinator } from './lib/appTheme'
import { I18nCoordinator, useI18n } from './i18n'
import { isPeerUploadPendingMessage } from './i18n/backendMessages'
import { useAndroidBackHandler, useAndroidOverlayBackSupport } from './lib/androidBack'
import {
  fetchSettings,
  readCachedSettings,
  subscribeSettingsCache,
} from './lib/settingsCache'
import { fetchSyncStatus } from './lib/runtimeCache'
import {
  createResumeWorkScheduler,
  shouldTriggerResumeAutoSync,
} from './lib/resumeSchedule'
import './App.css'
import { useLibraryRefresh } from './lib/useLibraryRefresh'

const AiAssistantSheet = lazy(() =>
  import('./ai/AiScreen').then((module) => ({ default: module.AiAssistantSheet })),
)

type View = 'library' | 'network' | 'notes' | 'stats' | 'settings'

function AndroidBackBoundary({
  enabled,
  onBack,
}: {
  enabled: boolean
  onBack: () => void
}) {
  useAndroidBackHandler(enabled, onBack)
  return null
}

function App() {
  useAndroidOverlayBackSupport()
  const { t } = useI18n()
  const [view, setView] = useState<View>('library')
  const [libraryShelfId, setLibraryShelfId] = useState<string | null>(null)
  const [aiMounted, setAiMounted] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [aiConfigured, setAiConfigured] = useState(() => {
    const cached = readCachedSettings()
    return cached ? hasAiCredentials(cached) : false
  })
  const [settingsSection, setSettingsSection] = useState<SettingsSection | undefined>(undefined)
  const [notesBookId, setNotesBookId] = useState<string | undefined>()
  const [open, setOpen] = useState<Book | null>(null)
  const [openLocator, setOpenLocator] = useState<string | undefined>()
  const [openExcerptNav, setOpenExcerptNav] = useState<ExcerptNavState | null>(null)
  const [preview, setPreview] = useState<ReadingDestination | null>(null)
  const [readerVersion, setReaderVersion] = useState(0)
  const [books, setBooks] = useState<Book[]>(() => readLibrarySnapshot()?.books ?? [])
  const autoOpenedLastBook = useRef(false)

  useEffect(() => {
    const unsubscribe = subscribeSettingsCache((settings) => {
      setAiConfigured(hasAiCredentials(settings))
    })
    void Promise.all([fetchSettings(), ensureCustomFontsLoaded()])
      .then(([settings]) => {
        setAiConfigured(hasAiCredentials(settings))
        preloadReadingFont(settings.fontFamily, settings.fontWeight)
      })
      .catch(() => preloadReadingFont(DEFAULT_FONT_ID))
    let disposed = false
    let unlisten: (() => void) | undefined
    void listen('settings-synced', () => {
      void fetchSettings({ force: true }).catch(() => undefined)
    }).then((stop) => {
      if (disposed) stop()
      else unlisten = stop
    }).catch(() => undefined)
    return () => {
      disposed = true
      unsubscribe()
      unlisten?.()
    }
  }, [])

  const openAiSheet = () => {
    setAiMounted(true)
    setAiOpen(true)
  }

  const openingBookRef = useRef<string | null>(null)

  const openBook = (book: Book, locator?: string, excerptNav: ExcerptNavState | null = null) => {
    if (!book.isAvailableLocally) {
      if (openingBookRef.current === book.id) return
      openingBookRef.current = book.id
      const toastId = toast.loading(t('app.downloadingBook', { title: book.title }))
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
          if (isPeerUploadPendingMessage(message)) toast.info(message)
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
  }, [open, view])

  const openBookRef = useRef(openBook)
  openBookRef.current = openBook

  useEffect(() => {
    let disposed = false
    const consumeOpenedFiles = async () => {
      if (disposed) return
      let files
      try {
        files = await api.takeOpenedFiles()
      } catch {
        return
      }
      if (disposed || !files.length) return
      autoOpenedLastBook.current = true
      const resolvedBooks: Book[] = []
      for (const file of files) {
        if (!file.token) continue
        try {
          let outcome
          if (isTxtFilename(file.name)) {
            const source = await api.readStagedImportFile(file.token)
            const prepared = prepareBookFile({ name: file.name }, source)
            outcome = await api.openOrImportBook({
              name: prepared.name,
              data: prepared.bytes,
              sourceData: source,
              title: prepared.title,
              mediaType: prepared.mediaType,
            })
          } else {
            const prepared = prepareBookMetadata(file.name)
            outcome = await api.openOrImportStagedBook({
              token: file.token,
              name: prepared.name,
              title: prepared.title,
              mediaType: prepared.mediaType,
            })
          }
          resolvedBooks.push(outcome.book)
        } catch (cause) {
          if (!disposed) toast.error(String(cause))
        }
      }
      if (disposed || !resolvedBooks.length) return
      await fetchBooks({ force: true })
        .then((updated) => {
          if (!disposed) setBooks(updated)
        })
        .catch(() => undefined)
      if (disposed) return
      setAiOpen(false)
      setPreview(null)
      openBookRef.current(resolvedBooks[0])
      setReaderVersion((version) => version + 1)
    }
    let queue = Promise.resolve()
    const schedule = () => {
      queue = queue.then(consumeOpenedFiles)
    }
    const unsubscribe = subscribeExternalFilesOpened(schedule)
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [])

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
    let lastTriggeredAt = 0
    const resumeSync = createResumeWorkScheduler(() => {
      void fetchSyncStatus({ force: true })
        .then((status) => {
          const now = Date.now()
          if (!shouldTriggerResumeAutoSync(status, now, lastTriggeredAt)) return
          lastTriggeredAt = now
          return api.settingsSyncNow()
        })
        .catch(() => undefined)
    })
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') resumeSync.schedule()
      else resumeSync.cancel()
    }
    const onOnline = () => resumeSync.schedule()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('online', onOnline)
    return () => {
      resumeSync.cancel()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('online', onOnline)
    }
  }, [])

  return (
    <>
      <I18nCoordinator />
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
          backLabel={
            view === 'notes'
              ? t('app.backToNotes')
              : view === 'stats'
                ? t('app.backToStats')
                : view === 'network'
                  ? t('app.backToNetworkLibrary')
                  : t('app.backToLibrary')
          }
          onClose={closeReader}
        />
      ) : (
        <div className="relative flex h-full min-h-0 flex-col bg-background">
          <div
            className={cn(
              'min-h-0 flex-1',
              view === 'notes' ? 'overflow-y-auto md:overflow-hidden' : 'overflow-hidden',
            )}
          >
            {view === 'library' ? (
              <LibraryScreen
                initialShelfId={libraryShelfId}
                onActiveShelfChange={setLibraryShelfId}
                showAiShortcut={aiConfigured}
                onOpen={(book) => openBook(book)}
                onOpenNotes={(bookId) => {
                  setNotesBookId(bookId)
                  setView('notes')
                }}
                onNavigate={(nextTarget, nextSettingsSection) => {
                  if (nextTarget === 'ai') {
                    openAiSheet()
                    return
                  }
                  if (nextTarget === 'settings') {
                    setSettingsSection(nextSettingsSection)
                  }
                  if (nextTarget === 'notes') {
                    setNotesBookId(undefined)
                  }
                  setView(nextTarget)
                }}
              />
            ) : null}
            {view === 'network' ? (
              <NetworkLibraryScreen
                initialTargetShelfId={libraryShelfId}
                onBack={() => setView('library')}
                onOpenBook={(book) => openBook(book)}
                onOpenSyncSettings={() => {
                  setSettingsSection('sync')
                  setView('settings')
                }}
              />
            ) : null}
            {view === 'notes' ? (
              <NotesScreen
                initialBookId={notesBookId}
                onSelectedBookChange={setNotesBookId}
                onBack={() => setView('library')}
                onOpenAi={aiConfigured ? openAiSheet : undefined}
                onOpenBook={(id, locator, excerptNav) => {
                  const book = books.find((item) => item.id === id)
                  if (book) openBook(book, locator, excerptNav)
                }}
              />
            ) : null}
            {view === 'stats' ? (
              <StatsScreen
                onBack={() => setView('library')}
                onOpenNotes={() => {
                  setNotesBookId(undefined)
                  setView('notes')
                }}
                onOpenBook={(id) => {
                  const book = books.find((item) => item.id === id)
                  if (book) openBook(book)
                }}
              />
            ) : null}
            {view === 'settings' ? (
              <SettingsScreen
                initialSection={settingsSection}
                onBack={() => setView('library')}
                onOpenNetworkLibrary={() => setView('network')}
              />
            ) : null}
          </div>
          {aiMounted ? (
            <Suspense fallback={null}>
              <AiAssistantSheet
                open={aiOpen}
                onOpenChange={setAiOpen}
                onNavigateToSettings={() => {
                  setSettingsSection('integrations')
                  setView('settings')
                }}
              />
            </Suspense>
          ) : null}
          <AndroidBackBoundary enabled={aiOpen} onBack={() => setAiOpen(false)} />
        </div>
      )}
    </>
  )
}

export default App
