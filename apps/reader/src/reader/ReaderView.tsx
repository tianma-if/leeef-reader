import { lazy, startTransition, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { NotebookPen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { listen } from '@tauri-apps/api/event'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import {
  api,
  isMobile,
  isTauriRuntime,
  type Book,
  type Bookmark,
  type Excerpt,
  type Settings,
} from '../api'
import { t, useI18n } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'
import {
  READER_POPUP_OVERLAY_SELECTOR,
  useAndroidBackHandler,
} from '../lib/androidBack'
import {
  applyReadingFont,
  applyViewLayout,
  COMPACT_DESKTOP_HEIGHT_PX,
  DEFAULT_PDF_ZOOM,
  highlightDraw,
  labelOf,
  MICRO_DESKTOP_HEIGHT_PX,
  NARROW_DESKTOP_CHROME_WIDTH_PX,
  PDF_ZOOM_STEP,
  resolveColumnCount,
  resolvePageMarginPx,
  resolvePdfReflow,
  stepPdfZoom,
  themeOf,
  usesCapturedSlide,
  type ViewportSize,
} from './bookStyles'
import {
  isPdfRangeSource,
  loadFoliate,
  openBookSource,
  openPdfFile,
  type PdfInputSource,
} from './bookSource'
import { cacheExcerptChapters, excerptChapter } from './excerptChapters'
import { createExcerptNav, reconcileExcerptNav, stepExcerptNav, type ExcerptNavState } from './excerptNav'
import { sortExcerptsByBookOrder } from '../lib/excerptOrder'
import { installViewportZoomLock } from '../lib/viewportZoomLock'
import { resolveReaderBackAction } from './readerBack'
import { normalizeSelectionRange } from './selectionRange'
import { normalizeSelectedText } from './selectionText'
import { preloadReadingFont } from './fontLoader'
import { ensureCustomFontsLoaded } from './customFonts'
import { subscribeCustomFonts } from './fonts'
import { CapturedPageTurn } from './capturedTurn'
import { ProgressSaver } from './progressSaver'
import { TurnQueue } from './turnQueue'
import { clampFraction } from './progressScrub'
import { ReaderBookmarkPullTray, ReaderChrome, ReaderPageBands } from './ReaderChrome'
import { ReaderFloatingNav } from './ReaderFloatingNav'
import { ReaderFooter } from './ReaderFooter'
import { ReaderTtsBar } from './ReaderTtsBar'
import { ReadingOverlays } from './ReadingOverlays'
import { useReaderTts } from './useReaderTts'
import { useVolumeKeyPaging } from './volumeKeyPaging'
import { ReaderSidebar, type SearchHit } from './ReaderSidebar'
import { classifyReadingTarget, resolveFootnoteText } from './readingTarget'
import { DEFAULT_HIGHLIGHT_COLOR, selectionAtRange, SelectionPopup, type SelectionState } from './SelectionPopup'
import {
  buildExternalDictionaryUrl,
  detectDictionaryPlatform,
  normalizeLookupWord,
  resolveDictionaryMode,
} from './externalDictionary'
import { TAP_SLOP_PX, zoneOf } from './turnCommit'
import { bindReaderTouch, type BookmarkPull } from './readerTouch'
import {
  canPullFixedLayoutBookmark,
  canSwipeFixedLayout,
  canSwipeUpFixedLayoutChrome,
  FixedLayoutSwipeFeedback,
  hasFixedLayoutTarget,
} from './fixedLayoutSwipe'
import { useReaderChrome } from './useReaderChrome'
import {
  brightnessLevelToNative,
  clampBrightness,
  desktopDimOpacity,
  minBrightnessFor,
  nativeToBrightnessLevel,
  readReadingBrightnessPreference,
  writeReadingBrightnessPreference,
  type ReadingBrightnessPreference,
} from './readingBrightness'
import { createReadingTimer } from './readingTimer'
import { createWheelTurnState, wheelTurnDirection } from './wheelTurn'
import { pickRemoteProgressPrompt, type RemoteProgressUpdate } from './remoteProgress'
import {
  fetchSettings,
  readCachedReadingSettings,
  saveSettingsCached,
} from '../lib/settingsCache'
import {
  appThemeForReadingTheme,
  applyEinkMode,
  applyViewportTheme,
  getPreferredDarkReadingTheme,
  getPreferredLightReadingTheme,
  isDarkReadingTheme,
  readingThemeForAppMode,
  rememberReadingTheme,
} from '../lib/appTheme'
import type { ReadingSource } from '../ai/selectionAgent'

const ReaderAiPanel = lazy(() => import('./ReaderAiPanel').then((module) => ({ default: module.ReaderAiPanel })))

type Props = {
  book: Book
  onClose: () => void
  initialLocator?: string
  initialExcerptNav?: ExcerptNavState | null
  backLabel?: string
  preview?: boolean
}

const waitForSize = (element: HTMLElement) =>
  new Promise<void>((resolve) => {
    if (element.clientWidth > 0 && element.clientHeight > 0) {
      resolve()
      return
    }
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0 && element.clientHeight > 0) {
        observer.disconnect()
        resolve()
      }
    })
    observer.observe(element)
  })

function spineIndexOfCfi(locator: string): number | null {
  const match = /^epubcfi\(\/6\/(\d+)(?:\[[^\]]*\])?!/.exec(locator)
  if (!match) return null
  const step = Number(match[1])
  return step >= 2 && step % 2 === 0 ? step / 2 - 1 : null
}

function detectCurrentPdfPage(view: FoliateViewElement | null, fallbackProgress: number): number {
  const numPages = view?.book?.pdfNumPages ?? 0
  if (!view) return numPages > 0 ? Math.round(clampFraction(fallbackProgress) * (numPages - 1)) : 0
  if (view.isFixedLayout) {
    const idx = view.renderer?.index
    if (typeof idx === 'number' && Number.isInteger(idx) && idx >= 0) return idx
  }
  const range = view.lastLocation?.range
  const startNode = range?.startContainer ?? null
  const doc = startNode?.ownerDocument
    ?? (startNode?.nodeType === Node.DOCUMENT_NODE ? (startNode as Document) : null)
    ?? view.renderer?.getContents?.()[0]?.doc
  if (doc) {
    const startEl = startNode?.nodeType === Node.ELEMENT_NODE
      ? (startNode as Element)
      : startNode?.parentElement ?? null
    const direct = startEl?.closest?.('[data-pdf-page]') as HTMLElement | null
    if (direct?.dataset?.pdfPage !== undefined) {
      const parsed = Number(direct.dataset.pdfPage)
      if (Number.isInteger(parsed) && parsed >= 0) return parsed
    }
    const anchors = Array.from(doc.querySelectorAll<HTMLElement>('[data-pdf-page]'))
    if (anchors.length > 0 && startNode) {
      let best = Number(anchors[0].dataset.pdfPage)
      for (const anchor of anchors) {
        const pos = anchor.compareDocumentPosition(startNode)
        if (pos === 0 || (pos & Node.DOCUMENT_POSITION_FOLLOWING) || (pos & Node.DOCUMENT_POSITION_CONTAINED_BY)) {
          const parsed = Number(anchor.dataset.pdfPage)
          if (Number.isInteger(parsed) && parsed >= 0) best = parsed
        } else {
          break
        }
      }
      if (Number.isInteger(best) && best >= 0) return best
    }
  }
  return numPages > 0 ? Math.round(clampFraction(fallbackProgress) * (numPages - 1)) : 0
}

export function ReaderView({
  book,
  onClose,
  initialLocator,
  initialExcerptNav = null,
  backLabel,
  preview = false,
}: Props) {
  const { t: translate } = useI18n()
  const resolvedBackLabel = backLabel ?? translate('app.backToLibrary')
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<FoliateViewElement | null>(null)
  const excerptsRef = useRef<Excerpt[]>([])
  const marksRevision = useRef(0)
  const [settings, setSettings] = useState<Settings>(() => readCachedReadingSettings())
  const settingsRef = useRef<Settings>(settings)
  const saveTimer = useRef<number>(0)
  const prepareTimer = useRef<number>(0)
  const turner = useRef<CapturedPageTurn | null>(null)
  const turnQueue = useRef<TurnQueue | null>(null)
  turnQueue.current ??= new TurnQueue((error) => {
    console.error('Page turn failed', error)
    toast.error(t('reader.view.turnFailed'))
  })

  const [title, setTitle] = useState(book.title)
  const [progress, setProgress] = useState(book.progress)
  const progressRef = useRef(book.progress)
  const [chapter, setChapter] = useState(book.chapterTitle ?? '')
  const [locator, setLocator] = useState(book.locator ?? '')
  const locatorRef = useRef(initialLocator || book.locator || '')
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState(() => t('reader.view.opening'))
  const [toc, setToc] = useState<TocItem[]>([])
  const [currentToc, setCurrentToc] = useState<TocItem>()
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const [excerpts, setExcerpts] = useState<Excerpt[]>([])
  const [selection, setSelection] = useState<SelectionState | null>(null)
  const selectionRef = useRef<SelectionState | null>(null)
  const savingExcerpt = useRef(false)
  const preferredHighlight = useRef(DEFAULT_HIGHLIGHT_COLOR)
  const savingBookmark = useRef(false)
  const addPageBookmarkRef = useRef<() => void>(() => undefined)
  const progressSaverRef = useRef<ProgressSaver | null>(null)
  const closingRef = useRef(false)
  const [bookmarkPull, setBookmarkPull] = useState<BookmarkPull | null>(null)
  const pullSheetRef = useRef<HTMLDivElement>(null)
  const pullTrayRef = useRef<HTMLDivElement>(null)
  const pullSettleTimer = useRef(0)

  const applyBookmarkPullOffset = useCallback((offset: number) => {
    const sheet = pullSheetRef.current
    const tray = pullTrayRef.current
    window.clearTimeout(pullSettleTimer.current)
    if (!sheet) return
    if (offset > 0) {
      sheet.dataset.pulling = 'true'
      sheet.style.willChange = 'transform'
      sheet.style.transition = 'none'
      sheet.style.transform = `translate3d(0, ${offset}px, 0)`
      if (tray) {
        tray.style.transition = 'none'
        tray.style.height = `${Math.max(44, offset)}px`
        tray.style.opacity = String(Math.min(1, offset / 22))
      }
      return
    }
    if (!sheet.dataset.pulling && !sheet.style.transform) return
    sheet.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)'
    sheet.style.transform = 'translate3d(0, 0px, 0)'
    if (tray) {
      tray.style.transition = 'opacity 180ms ease-out'
      tray.style.opacity = '0'
    }
    pullSettleTimer.current = window.setTimeout(() => {
      delete sheet.dataset.pulling
      sheet.style.transition = ''
      sheet.style.transform = ''
      sheet.style.willChange = ''
      if (tray) {
        tray.style.transition = ''
        tray.style.height = ''
      }
    }, 250)
  }, [])
  const [aiSource, setAiSource] = useState<ReadingSource | null>(null)
  const [historyNav, setHistoryNav] = useState({ back: false, forward: false })
  const [location, setLocation] = useState<{ current: number; total: number } | null>(null)
  const isPdf = book.mediaType === 'application/pdf'
  const mobile = isMobile()
  const [fixedLayout, setFixedLayout] = useState(
    () => isPdf && !resolvePdfReflow(settings.pdfReflow, mobile),
  )
  const [pdfCanReflow, setPdfCanReflow] = useState(false)
  const [pdfMode, setPdfMode] = useState<'reflow' | 'original'>(
    () => (isPdf && resolvePdfReflow(settings.pdfReflow, mobile) ? 'reflow' : 'original'),
  )
  const [pdfReloadKey, setPdfReloadKey] = useState(0)
  const pdfReflowOverrideRef = useRef<boolean | null>(null)
  const pdfFileRef = useRef<PdfInputSource | null>(null)
  const pendingPdfPageRef = useRef<number | null>(null)
  const [pdfScale, setPdfScale] = useState(1)
  const pdfScaleRef = useRef(1)
  const [footnote, setFootnote] = useState<string | null>(null)
  const [picture, setPicture] = useState<{ src: string; alt: string } | null>(null)
  const [table, setTable] = useState<HTMLTableElement | null>(null)
  const [externalHref, setExternalHref] = useState<string | null>(null)
  const [searchSeed, setSearchSeed] = useState<{ id: number; query: string } | null>(null)
  const [searchNav, setSearchNav] = useState<{ hits: SearchHit[]; index: number } | null>(null)
  const searchNavRef = useRef(searchNav)
  searchNavRef.current = searchNav
  const [excerptNav, setExcerptNav] = useState<ExcerptNavState | null>(() => initialExcerptNav ?? null)
  const excerptNavRef = useRef(excerptNav)
  excerptNavRef.current = excerptNav
  const [lastExcerptId, setLastExcerptId] = useState<string | null>(
    () => initialExcerptNav?.items[initialExcerptNav.index]?.id ?? null,
  )
  const [viewport, setViewport] = useState<ViewportSize>(() => ({
    width: typeof window === 'undefined' ? 1080 : window.innerWidth,
    height: typeof window === 'undefined' ? 720 : window.innerHeight,
  }))
  const viewportRef = useRef<ViewportSize>(viewport)
  viewportRef.current = viewport
  const { theme: appTheme, resolvedTheme, setTheme: setAppTheme } = useTheme()
  const prevResolvedThemeRef = useRef<string | undefined>(undefined)
  const chrome = useReaderChrome()
  const chromeRef = useRef(chrome)
  chromeRef.current = chrome
  const [supportsNativeBrightness, setSupportsNativeBrightness] = useState(mobile)
  const [brightnessPref, setBrightnessPref] = useState<ReadingBrightnessPreference>(() =>
    readReadingBrightnessPreference(mobile),
  )
  const [systemBrightnessLevel, setSystemBrightnessLevel] = useState<number | null>(null)
  const brightnessPrefRef = useRef(brightnessPref)
  brightnessPrefRef.current = brightnessPref
  const nativeBrightnessAppliedRef = useRef(false)
  const theme = themeOf(settings)
  const bookmarked = bookmarks.some((item) => item.locator === locator)
  const canBookmark = !status && !!locator

  useEffect(() => {
    if (!mobile) {
      setSupportsNativeBrightness(false)
      return
    }
    let cancelled = false
    const initial = brightnessPrefRef.current
    if (!initial.followSystem) {
      nativeBrightnessAppliedRef.current = true
      void api.setScreenBrightness(brightnessLevelToNative(initial.level)).catch(() => undefined)
    }
    void api
      .getScreenBrightness()
      .then((state) => {
        if (cancelled) return
        if (!state.supported) {
          setSupportsNativeBrightness(false)
          setBrightnessPref(readReadingBrightnessPreference(false))
          return
        }
        setSupportsNativeBrightness(true)
        if (brightnessPrefRef.current.followSystem) {
          setSystemBrightnessLevel(nativeToBrightnessLevel(state.brightness))
        }
      })
      .catch(() => {
        if (cancelled) return
        setSupportsNativeBrightness(false)
        setBrightnessPref(readReadingBrightnessPreference(false))
      })
    return () => {
      cancelled = true
      if (nativeBrightnessAppliedRef.current) {
        nativeBrightnessAppliedRef.current = false
        void api.setScreenBrightness(null).catch(() => undefined)
      }
    }
  }, [mobile])

  useEffect(() => {
    if (!supportsNativeBrightness || !brightnessPref.followSystem) return
    if (chrome.footerTab !== 'theme' && chrome.footerTab !== 'brightness') return
    let cancelled = false
    void api
      .getScreenBrightness()
      .then((state) => {
        if (!cancelled && state.supported) {
          setSystemBrightnessLevel(nativeToBrightnessLevel(state.brightness))
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [supportsNativeBrightness, brightnessPref.followSystem, chrome.footerTab])

  const brightnessMin = minBrightnessFor(supportsNativeBrightness)
  const displayedBrightness =
    supportsNativeBrightness && brightnessPref.followSystem
      ? (systemBrightnessLevel ?? brightnessPref.level)
      : clampBrightness(brightnessPref.level, supportsNativeBrightness)
  const dimmerOpacity = supportsNativeBrightness ? 0 : desktopDimOpacity(displayedBrightness)

  const handleBrightnessChange = (rawLevel: number) => {
    const level = clampBrightness(rawLevel, supportsNativeBrightness)
    const next: ReadingBrightnessPreference = { followSystem: false, level }
    brightnessPrefRef.current = next
    setBrightnessPref(next)
    writeReadingBrightnessPreference(next, supportsNativeBrightness)
    if (supportsNativeBrightness) {
      nativeBrightnessAppliedRef.current = true
      void api.setScreenBrightness(brightnessLevelToNative(level)).catch(() => undefined)
    }
  }

  const handleToggleDarkReadingTheme = () => {
    const currentTheme = settingsRef.current.theme
    rememberReadingTheme(currentTheme)
    const nextTheme = isDarkReadingTheme(currentTheme)
      ? getPreferredLightReadingTheme()
      : getPreferredDarkReadingTheme()
    patchSettings({ theme: nextTheme })
  }

  const handleFollowSystemBrightnessChange = (followSystem: boolean) => {
    if (!supportsNativeBrightness) return
    const level = clampBrightness(
      followSystem ? brightnessPrefRef.current.level : displayedBrightness,
      true,
    )
    const next: ReadingBrightnessPreference = { followSystem, level }
    brightnessPrefRef.current = next
    setBrightnessPref(next)
    writeReadingBrightnessPreference(next, true)
    if (followSystem) {
      nativeBrightnessAppliedRef.current = false
      void api
        .setScreenBrightness(null)
        .then(() => api.getScreenBrightness())
        .then((state) => {
          if (state.supported) {
            setSystemBrightnessLevel(nativeToBrightnessLevel(state.brightness))
          }
        })
        .catch(() => undefined)
    } else {
      nativeBrightnessAppliedRef.current = true
      void api.setScreenBrightness(brightnessLevelToNative(level)).catch(() => undefined)
    }
  }

  useEffect(() => {
    applyViewportTheme(theme.bg, theme.dark)
  }, [theme.bg, theme.dark])

  useEffect(() => {
    return () => applyViewportTheme(null)
  }, [])

  const updateSelection = useCallback((next: SelectionState | null) => {
    selectionRef.current = next
    setSelection(next)
  }, [])

  const clearSelection = useCallback(() => {
    updateSelection(null)
    viewRef.current?.deselect()
  }, [updateSelection])

  const getTurner = () => {
    turner.current ??= new CapturedPageTurn({
      getHostElement: () => hostRef.current,
      getContentRect: () => hostRef.current?.getBoundingClientRect() ?? null,
      navigate: async (forward) => {
        const view = viewRef.current
        if (!view) return false
        const before = view.lastLocation?.cfi
        const renderer = view.renderer
        const hadAnimated = renderer?.hasAttribute('animated')
        renderer?.removeAttribute('animated')
        try {
          await (forward ? view.next() : view.prev())
          return view.lastLocation?.cfi !== before
        } finally {
          if (hadAnimated) renderer?.setAttribute('animated', '')
        }
      },
    })
    return turner.current
  }

  const paintHighlights = useCallback((view: FoliateViewElement, targetIndex?: number) => {
    const painted = new Set<string>()
    for (const item of excerptsRef.current) {
      if (painted.has(item.locator)) continue
      if (targetIndex !== undefined) {
        const index = view.resolveCFI?.(item.locator)?.index ?? spineIndexOfCfi(item.locator)
        if (index !== null && index !== targetIndex) continue
      }
      painted.add(item.locator)
      void view.addAnnotation({ value: item.locator, color: item.color || DEFAULT_HIGHLIGHT_COLOR })
        .catch(console.warn)
    }
  }, [])

  const reloadMarks = useCallback(async () => {
    const revision = ++marksRevision.current
    const previousExcerpts = excerptsRef.current
    const [nextBookmarks, nextExcerpts] = await Promise.all([
      api.listBookmarks(book.id),
      api.listExcerpts(book.id),
    ])
    if (revision !== marksRevision.current) return
    setBookmarks(nextBookmarks)
    if (excerptsRef.current !== previousExcerpts) return
    const orderedExcerpts = sortExcerptsByBookOrder(nextExcerpts)
    setExcerpts(orderedExcerpts)
    excerptsRef.current = orderedExcerpts
    setExcerptNav((current) => reconcileExcerptNav(current, orderedExcerpts))
    if (viewRef.current) paintHighlights(viewRef.current)
  }, [book.id, paintHighlights])

  const patchSettings = (partial: Partial<Settings>) => {
    if ('einkMode' in partial) {
      applyEinkMode(Boolean(partial.einkMode))
    }
    if (partial.theme) {
      rememberReadingTheme(partial.theme)
      setAppTheme(appThemeForReadingTheme(partial.theme))
    }
    setSettings((current) => {
      const next = { ...current, ...partial }
      settingsRef.current = next
      window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => {
        void saveSettingsCached(next)
      }, 280)
      const view = viewRef.current
      const visualChanged = Object.keys(partial).some(
        (key) =>
          key !== 'ttsRate' &&
          key !== 'volumeKeyPageTurn' &&
          key !== 'volumeKeyPageTurnReversed' &&
          key !== 'externalDictionaryEnabled' &&
          key !== 'externalDictionaryMode' &&
          key !== 'externalDictionaryUrlTemplate',
      )
      if (view && visualChanged) {
        applyViewLayout(view, next, mobile, viewportRef.current)
        void applyReadingFont(view, next, { mobile })
        if ('einkMode' in partial) {
          paintHighlights(view)
          ttsRef.current.redrawHighlight()
        }
        turner.current?.invalidate()
      }
      return next
    })
  }
  const patchSettingsRef = useRef(patchSettings)
  patchSettingsRef.current = patchSettings

  const handleTtsRateChange = useCallback((ttsRate: number) => {
    patchSettingsRef.current({ ttsRate })
  }, [])

  const tts = useReaderTts({
    bookId: book.id,
    title,
    author: book.author,
    chapter,
    theme: settings.theme,
    einkMode: Boolean(settings.einkMode),
    rate: settings.ttsRate ?? 1,
    viewRef,
    hostRef,
    onRateChange: handleTtsRateChange,
  })
  const ttsRef = useRef(tts)
  ttsRef.current = tts

  useEffect(() => {
    const previous = prevResolvedThemeRef.current
    prevResolvedThemeRef.current = resolvedTheme
    if (!previous || previous === resolvedTheme || appTheme !== 'system') return
    if (resolvedTheme !== 'dark' && resolvedTheme !== 'light') return
    const target = readingThemeForAppMode(resolvedTheme, settingsRef.current.theme)
    if (settingsRef.current.theme === target) return
    setSettings((current) => {
      const next = { ...current, theme: target }
      settingsRef.current = next
      const view = viewRef.current
      if (view) {
        applyViewLayout(view, next, mobile, viewportRef.current)
        void applyReadingFont(view, next, { mobile })
        turner.current?.invalidate()
      }
      return next
    })
  }, [appTheme, resolvedTheme, mobile])

  const turn = (forward: boolean) => {
    const view = viewRef.current
    if (!view) return
    chromeRef.current.hide()
    if (selectionRef.current) clearSelection()
    turnQueue.current!.run(async () => {
      if (viewRef.current !== view) return
      const useCapture = usesCapturedSlide(settingsRef.current, isMobile(), !!view.isFixedLayout)
      const started = useCapture && await getTurner().turn(forward)
      if (!started && viewRef.current === view) await (forward ? view.next() : view.prev())
      if (viewRef.current === view && useCapture) void getTurner().prepare()
    })
  }
  const turnRef = useRef(turn)
  turnRef.current = turn
  const scrollFixedPage = (forward: boolean) => {
    const view = viewRef.current
    const renderer = view?.renderer
    if (!view?.isFixedLayout || !renderer) return false
    if (renderer.scrollHeight <= renderer.clientHeight + 2) return false
    const step = Math.max(80, Math.round(renderer.clientHeight * 0.85))
    if (forward) {
      if (renderer.scrollTop + renderer.clientHeight >= renderer.scrollHeight - 2) return false
      renderer.scrollBy({ top: step, behavior: 'smooth' })
      return true
    }
    if (renderer.scrollTop <= 2) return false
    renderer.scrollBy({ top: -step, behavior: 'smooth' })
    return true
  }
  const stepPage = (forward: boolean) => {
    if (!scrollFixedPage(forward)) turn(forward)
  }
  const keyRef = useRef<(event: KeyboardEvent) => void>(() => undefined)

  const goTo = (target: string) => {
    clearSelection()
    void viewRef.current?.goTo(target)
    chrome.closeSidebar()
  }
  const goToRef = useRef(goTo)
  goToRef.current = goTo

  const closeNavigation = () => {
    chrome.closeSidebar()
    if (mobile) chrome.hide()
  }

  const clearBookSearch = useCallback(() => {
    if (searchNavRef.current) return
    viewRef.current?.clearSearch()
  }, [])

  const searchBook = async (query: string, signal: AbortSignal) => {
    const view = viewRef.current
    const hits: SearchHit[] = []
    if (!view) return hits
    for await (const result of view.search({ query })) {
      if (signal.aborted || viewRef.current !== view) break
      if (result === 'done') break
      if ('subitems' in result) {
        for (const hit of result.subitems) {
          hits.push({ ...hit, chapter: result.label })
          if (hits.length >= 40) return hits
        }
      } else if ('cfi' in result) {
        hits.push(result)
        if (hits.length >= 40) break
      }
    }
    return hits
  }

  const reloadMarksRef = useRef(reloadMarks)
  reloadMarksRef.current = reloadMarks
  const lastSuggestedLocator = useRef('')

  const handlePdfReflowChange = (nextReflow: boolean) => {
    if (!isPdf) return
    pendingPdfPageRef.current = detectCurrentPdfPage(viewRef.current, progressRef.current)
    pdfReflowOverrideRef.current = nextReflow
    patchSettings({ pdfReflow: nextReflow })
    setStatus(nextReflow ? t('reader.view.switchingReflow') : t('reader.view.switchingOriginal'))
    setPdfReloadKey((key) => key + 1)
  }

  useEffect(() => {
    locatorRef.current = initialLocator || book.locator || ''
    progressRef.current = book.progress
    lastSuggestedLocator.current = ''
    pdfFileRef.current = null
    pdfReflowOverrideRef.current = null
    pendingPdfPageRef.current = null
  }, [book.id, initialLocator])

  useEffect(() => {
    if (!isPdf) return
    return () => {
      void api.closePdf(book.id).catch(() => undefined)
    }
  }, [book.id, isPdf])

  useEffect(() => {
    let disposed = false
    const marksSub = listen('library-marks-synced', () => {
      if (!disposed) void reloadMarksRef.current().catch(() => undefined)
    }).catch(() => () => undefined)
    const progressSub = listen<RemoteProgressUpdate[]>('reading-progress-synced', (event) => {
      if (disposed) return
      const remote = pickRemoteProgressPrompt({
        updates: Array.isArray(event.payload) ? event.payload : [],
        bookId: book.id,
        preview,
        currentLocator: locatorRef.current,
        lastSuggestedLocator: lastSuggestedLocator.current,
      })
      if (!remote) return
      lastSuggestedLocator.current = remote.locator
      toast(t('reader.view.remoteProgressUpdated'), {
        description:
          remote.chapterTitle ||
          t('reader.view.remoteProgressPercent', { percent: Math.round(remote.progress * 100) }),
        action: {
          label: t('reader.view.continueReading'),
          onClick: () => goToRef.current(remote.locator),
        },
      })
    }).catch(() => () => undefined)
    return () => {
      disposed = true
      void marksSub.then((stop) => stop()).catch(() => undefined)
      void progressSub.then((stop) => stop()).catch(() => undefined)
    }
  }, [book.id, preview])

  useEffect(() => {
    void reloadMarks()
    const host = hostRef.current
    if (!host) return
    let cancelled = false
    let view: FoliateViewElement | null = null
    let ready = false
    let unlistenHistory: (() => void) | undefined
    const events = new AbortController()
    const { signal } = events
    const fixedSwipe = new FixedLayoutSwipeFeedback()
    const isPaginated = () =>
      !!viewRef.current?.isFixedLayout || (settingsRef.current.flow ?? 'paginated') === 'paginated'
    const wheelState = createWheelTurnState()
    let lastWheelZoomAt = 0
    const onWheel = (event: WheelEvent) => {
      if (!viewRef.current) return
      if (viewRef.current.isFixedLayout && (event.ctrlKey || event.metaKey)) {
        if (event.deltaY === 0) return
        event.preventDefault()
        const now = performance.now()
        if (now - lastWheelZoomAt < 120) return
        lastWheelZoomAt = now
        const delta = event.deltaY < 0 ? PDF_ZOOM_STEP : -PDF_ZOOM_STEP
        patchSettingsRef.current({ pdfZoom: stepPdfZoom(pdfScaleRef.current, delta) })
        return
      }
      if (!isPaginated() || event.ctrlKey || event.metaKey) return
      if (viewRef.current.isFixedLayout) {
        const renderer = viewRef.current.renderer
        if (
          renderer
          && (renderer.scrollHeight > renderer.clientHeight + 2
            || renderer.scrollWidth > renderer.clientWidth + 2)
        ) {
          return
        }
      }
      if (event.deltaX === 0 && event.deltaY === 0) return
      event.preventDefault()
      const direction = wheelTurnDirection(wheelState, event, host.clientHeight, performance.now())
      if (direction !== null) turnRef.current(direction)
    }
    if (!mobile) host.addEventListener('wheel', onWheel, { signal, passive: false })

    const bindTouch = (target: Document | HTMLElement, selecting: () => boolean, frame?: HTMLElement) => {
      if (!mobile) return
      bindReaderTouch(target, {
        signal,
        host,
        frame,
        paginated: () => isPaginated() && !chromeRef.current.visible && !chromeRef.current.sidebar,
        selecting,
        captureTurns: () =>
          !settingsRef.current.einkMode
          && (usesCapturedSlide(settingsRef.current, mobile, !!view?.isFixedLayout) || !!view?.isFixedLayout),
        canTurn: (forward) =>
          !view?.isFixedLayout || canSwipeFixedLayout(view.renderer, forward, window.visualViewport?.scale ?? 1),
        prepareTurn: () => {
          if (usesCapturedSlide(settingsRef.current, mobile, !!view?.isFixedLayout)) {
            void getTurner().prepare()
          }
        },
        startTurn: (forward) => {
          if (selectionRef.current) return false
          if (view?.isFixedLayout) {
            if (turnQueue.current?.busy) return false
            const renderer = view.renderer
            if (!renderer) return false
            const hasTarget = hasFixedLayoutTarget(renderer.index, view.book?.sections?.length, forward)
            return fixedSwipe.start(renderer, host.getBoundingClientRect().width, forward, hasTarget)
          }
          const activeTurner = getTurner()
          if (turnQueue.current?.busy) {
            if (!activeTurner.canInterruptSettle()) return false
            activeTurner.interruptSettle()
          }
          const { page, pages } = view?.renderer ?? {}
          // A chapter turn replaces the iframe and ends its touch sequence.
          if (frame && (page == null || pages == null || (forward ? page >= pages - 2 : page <= 1))) return false
          return activeTurner.startDrag(forward)
        },
        moveTurn: (progress) => {
          if (view?.isFixedLayout) fixedSwipe.move(progress)
          else getTurner().setProgress(progress)
        },
        finishTurn: (forward, captured, commit, velocity = 0) => {
          if (!captured) {
            if (commit && !selectionRef.current) turnRef.current(forward)
            return
          }
          if (view?.isFixedLayout) {
            if (!commit || selectionRef.current) {
              fixedSwipe.settleBack(velocity)
              return
            }
            turnQueue.current!.run(async () => {
              await fixedSwipe.commit(async () => {
                if (viewRef.current !== view || !view) return
                await (forward ? view.next() : view.prev())
              }, velocity)
            })
            return
          }
          const activeTurner = getTurner()
          turnQueue.current!.run(async () => {
            const started = await activeTurner.endDrag(commit, velocity)
            if (viewRef.current !== view || !view) return
            if (!started && commit) await (forward ? view.next() : view.prev())
            void activeTurner.prepare()
          })
        },
        canPullBookmark: () => !!view?.lastLocation?.cfi && !savingBookmark.current
          && !turnQueue.current?.busy && !selectionRef.current && (window.visualViewport?.scale ?? 1) <= 1.01
          && (!view?.isFixedLayout || canPullFixedLayoutBookmark(view.renderer)),
        previewBookmark: (pull) => {
          if (pull && chromeRef.current.visible) chromeRef.current.hide()
          if (pull === 'ready') {
            try {
              navigator.vibrate?.(8)
            } catch {
              // Ignore platforms or WebViews without vibration support.
            }
          }
          setBookmarkPull(pull)
        },
        moveBookmarkPull: applyBookmarkPullOffset,
        addBookmark: () => addPageBookmarkRef.current(),
        canShowChrome: () =>
          !view?.isFixedLayout || canSwipeUpFixedLayoutChrome(view.renderer, window.visualViewport?.scale ?? 1),
        showChrome: () => chromeRef.current.show(),
      })
    }

    const handleTap = (event: MouseEvent, frame?: HTMLElement) => {
      if (event.button !== 0 || event.defaultPrevented) return
      if (selectionRef.current) {
        clearSelection()
        return
      }
      const ui = chromeRef.current
      if (ui.visible || ui.sidebar) {
        ui.hide()
        ui.closeSidebar()
        return
      }
      if ((event.target as Element | null)?.closest?.('a[href]')) return
      const bounds = host.getBoundingClientRect()
      const frameRect = frame?.getBoundingClientRect()
      const scale = frameRect && frame?.clientWidth ? frameRect.width / frame.clientWidth : 1
      const ratio = ((frameRect?.left ?? 0) + event.clientX * scale - bounds.left) / bounds.width
      const zone = zoneOf(ratio)
      if (zone === 'center' || !isPaginated()) ui.toggle()
      else turnRef.current(zone === 'right')
    }
    bindTouch(host, () => !!selectionRef.current)
    host.addEventListener('click', (event) => handleTap(event), { signal })

    const progressSaver = new ProgressSaver((snapshot) =>
      api.saveProgress(book.id, snapshot.locator, snapshot.progress, snapshot.chapterTitle),
    )
    progressSaverRef.current = progressSaver
    const readingTimer = createReadingTimer((seconds) => api.recordSession(book.id, seconds))
    const flushReadingTime = () => {
      void readingTimer.flush().catch(() => toast.error(t('reader.view.readingTimeSaveFailed')))
    }
    const onVisibility = () => {
      const visible = document.visibilityState === 'visible'
      readingTimer.setActive(!preview && ready && visible)
      if (!visible) {
        progressSaver.flush()
        flushReadingTime()
      }
    }
    const onPageHide = () => {
      readingTimer.setActive(false)
      progressSaver.flush()
      flushReadingTime()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onVisibility)
    const readingInterval = window.setInterval(flushReadingTime, 30_000)

    const start = async () => {
      const pendingPage = pendingPdfPageRef.current
      pendingPdfPageRef.current = null
      const targetLocator = pendingPage !== null
        ? `epubcfi(/6/${(pendingPage + 1) * 2}!)`
        : (initialLocator || book.locator)
      const [loaded, rawSource] = await Promise.all([
        pdfReloadKey > 0 ? Promise.resolve(settingsRef.current) : fetchSettings(),
        isPdf && pdfFileRef.current
          ? Promise.resolve(pdfFileRef.current)
          : openBookSource(book, targetLocator),
        loadFoliate(),
      ])
      if (cancelled) return
      let source: File | FoliateBook
      if (isPdf && (rawSource instanceof File || isPdfRangeSource(rawSource))) {
        pdfFileRef.current = rawSource
        const wantReflow = pdfReflowOverrideRef.current ?? resolvePdfReflow(loaded.pdfReflow, mobile)
        source = await openPdfFile(rawSource, { reflow: wantReflow })
        if (cancelled) {
          void source.destroy?.()
          return
        }
      } else if (isPdfRangeSource(rawSource)) {
        source = await openPdfFile(rawSource)
      } else {
        source = rawSource
      }
      settingsRef.current = loaded
      setSettings(loaded)
      await ensureCustomFontsLoaded().catch(() => [])
      preloadReadingFont(loaded.fontFamily, loaded.fontWeight)
      await waitForSize(host)
      if (cancelled) return
      view = document.createElement('foliate-view')
      const reader = view
      host.append(reader)
      viewRef.current = reader
      const syncHistory = () => {
        setHistoryNav({ back: reader.history.canGoBack, forward: reader.history.canGoForward })
      }
      reader.history.addEventListener('index-change', syncHistory)
      unlistenHistory = () => reader.history.removeEventListener('index-change', syncHistory)
      view.addEventListener('external-link', ((event: Event) => {
        event.preventDefault()
        const href = (event as CustomEvent<{ href_?: string }>).detail?.href_?.trim()
        if (href) setExternalHref(href)
      }) as EventListener)
      view.addEventListener('relocate', ((event: Event) => {
        const detail = (event as CustomEvent).detail as {
          cfi?: string
          fraction?: number
          tocItem?: TocItem
          location?: { current: number; total: number }
        }
        const fraction = clampFraction(Number(detail.fraction ?? 0))
        const place = detail.location
        const nextLocation = place && place.total > 0 ? { current: place.current, total: place.total } : null
        const chapterTitle = labelOf(detail.tocItem?.label)
        const nextLocator = detail.cfi ?? ''
        progressRef.current = fraction
        locatorRef.current = nextLocator
        if (!preview) {
          progressSaver.schedule({
            locator: nextLocator,
            progress: fraction,
            chapterTitle: chapterTitle || undefined,
          })
        }
        getTurner().invalidate()
        window.clearTimeout(prepareTimer.current)
        if (usesCapturedSlide(settingsRef.current, mobile, !!view?.isFixedLayout)) {
          prepareTimer.current = window.setTimeout(() => {
            void getTurner().prepare()
          }, 160)
        }
        // Mark footer/chrome state updates as an interruptible transition so
        // rapid consecutive swipes never stall behind a synchronous ReaderView render.
        startTransition(() => {
          setStatus('')
          setLocation((prev) => {
            if (!nextLocation) return prev === null ? prev : null
            return prev && prev.current === nextLocation.current && prev.total === nextLocation.total
              ? prev
              : nextLocation
          })
          setProgress(fraction)
          setCurrentToc(detail.tocItem)
          setChapter(chapterTitle)
          setLocator(nextLocator)
        })
      }) as EventListener)
      view.addEventListener('draw-annotation', ((event: Event) => {
        const detail = (event as CustomEvent).detail as {
          draw: (fn: typeof highlightDraw, options: { color?: string; dark?: boolean; eink?: boolean }) => void
          annotation: { color?: string }
        }
        const eink = Boolean(settingsRef.current.einkMode)
        detail.draw(highlightDraw, {
          color: detail.annotation.color ?? DEFAULT_HIGHLIGHT_COLOR,
          dark: !view?.isFixedLayout && !eink && isDarkReadingTheme(settingsRef.current.theme),
          eink,
        })
      }) as EventListener)
      view.addEventListener('create-overlay', ((event: Event) => {
        const sectionIndex = (event as CustomEvent<{ index?: number }>).detail?.index
        if (view) paintHighlights(view, sectionIndex)
        ttsRef.current.redrawHighlight()
      }) as EventListener)
      view.addEventListener('load', ((event: Event) => {
        const detail = (event as CustomEvent).detail as { doc?: Document; index?: number }
        const doc = detail.doc
        const currentView = view
        const frame = doc?.defaultView?.frameElement as HTMLElement | null
        if (!doc || !currentView || !frame) return
        if (currentView.renderer?.index === undefined || currentView.renderer.index === detail.index) {
          updateSelection(null)
        }
        void applyReadingFont(currentView, settingsRef.current, { mobile, applyStyles: false, doc })
        const index = detail.index ?? 0
        let mouseSelecting = false
        let pressedWhileSelected = false
        let hadSelectionOnPress = false
        let pressMoved = false
        let pressX = 0
        let pressY = 0
        let pressAt = 0
        let selectionRaf = 0
        const cancelSelectionRaf = () => {
          if (selectionRaf) {
            window.cancelAnimationFrame(selectionRaf)
            selectionRaf = 0
          }
        }
        signal.addEventListener('abort', cancelSelectionRaf, { once: true })
        const hasNativeSelection = () => {
          const sel = doc.getSelection()
          if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false
          return !!sel.toString().trim()
        }
        const readSelection = () => {
          cancelSelectionRaf()
          if (!frame.isConnected || mouseSelecting) return
          const native = doc.getSelection()
          const text = normalizeSelectedText(native?.toString() ?? '')
          if (!native?.rangeCount || !text) {
            // Keep the quote when a toolbar action moves focus out of the iframe.
            if (pressedWhileSelected) updateSelection(null)
            return
          }
          pressedWhileSelected = false
          const range = normalizeSelectionRange(native.getRangeAt(0))
          const anchor = selectionAtRange(
            frame,
            range,
            currentView.getCFI(index, range),
            text,
            host.getBoundingClientRect(),
          )
          if (anchor) {
            const { tocItem } = currentView.getProgressOf(index, range)
            updateSelection({
              ...anchor,
              range: range.cloneRange(),
              chapter: excerptChapter(tocItem, currentView.book?.toc, book.title),
            })
          }
        }
        const scheduleReadSelection = () => {
          if (mouseSelecting || selectionRaf) return
          selectionRaf = window.requestAnimationFrame(() => {
            selectionRaf = 0
            readSelection()
          })
        }
        doc.addEventListener('selectionchange', scheduleReadSelection, { signal })
        if (mobile) doc.addEventListener('contextmenu', (event) => {
          if (hasNativeSelection()) event.preventDefault()
        }, { signal, capture: true })
        doc.addEventListener('pointerdown', (event) => {
          mouseSelecting = event.pointerType === 'mouse' && (event.buttons === 1 || event.button === 0)
          const activeSelection = hasNativeSelection() || !!selectionRef.current
          pressedWhileSelected = activeSelection
          hadSelectionOnPress = activeSelection
          pressMoved = false
          pressX = event.screenX
          pressY = event.screenY
          pressAt = performance.now()
        }, { signal })
        doc.addEventListener('pointermove', (event) => {
          if (hadSelectionOnPress && !pressMoved) {
            if (Math.hypot(event.screenX - pressX, event.screenY - pressY) > TAP_SLOP_PX) {
              pressMoved = true
            }
          }
        }, { signal, passive: true })
        doc.addEventListener('pointercancel', () => {
          mouseSelecting = false
          pressedWhileSelected = false
          hadSelectionOnPress = false
          pressMoved = false
        }, { signal })
        const finishMouseSelection = () => {
          if (!mouseSelecting) return
          mouseSelecting = false
          if (hasNativeSelection()) readSelection()
        }
        doc.addEventListener('mouseup', finishMouseSelection, { signal })
        doc.addEventListener('pointerup', finishMouseSelection, { signal })
        window.addEventListener('mouseup', finishMouseSelection, { signal })
        window.addEventListener('pointerup', finishMouseSelection, { signal })
        window.addEventListener('blur', finishMouseSelection, { signal })
        doc.addEventListener('touchend', () => {
          if (selectionRaf) readSelection()
        }, { signal, passive: true })
        doc.addEventListener('keydown', (event) => keyRef.current(event), { signal })
        if (!mobile) doc.addEventListener('wheel', onWheel, { signal, passive: false })
        installViewportZoomLock(doc, { signal })
        bindTouch(doc, () => hasNativeSelection() || !!selectionRef.current, frame)
        doc.addEventListener('click', (event) => {
          const hasSelection = hasNativeSelection()
          const isDismissTap =
            hadSelectionOnPress
            && !pressMoved
            && performance.now() - pressAt < 350
          hadSelectionOnPress = false
          pressMoved = false
          if (isDismissTap) {
            pressedWhileSelected = false
            cancelSelectionRaf()
            clearSelection()
            event.preventDefault()
            event.stopImmediatePropagation()
            return
          }
          if (hasSelection || pressedWhileSelected) {
            if (!hasSelection) {
              pressedWhileSelected = false
              clearSelection()
            }
            event.preventDefault()
            event.stopImmediatePropagation()
            return
          }
          const targetNode = event.target as Node | null
          const element = targetNode?.nodeType === Node.ELEMENT_NODE ? targetNode as Element : null
          const readingTarget = element ? classifyReadingTarget(element) : null
          if (readingTarget?.kind === 'footnote') {
            const text = resolveFootnoteText(readingTarget.inline, readingTarget.hash, (id) => doc.getElementById(id)?.textContent ?? null)
            if (text) {
              event.preventDefault()
              event.stopImmediatePropagation()
              setFootnote(text)
              return
            }
          }
          if (readingTarget?.kind === 'image' && element) {
            const image = element.closest('img') as HTMLImageElement | null
            const src = image?.src || readingTarget.src
            if (src) {
              event.preventDefault()
              event.stopImmediatePropagation()
              setPicture({ src, alt: readingTarget.alt })
              return
            }
          }
          if (readingTarget?.kind === 'table' && element) {
            const source = element.closest('table')
            if (source) {
              event.preventDefault()
              event.stopImmediatePropagation()
              setTable(document.importNode(source, true) as HTMLTableElement)
              return
            }
          }
          if (event.button === 0 && !event.defaultPrevented) {
            const content = currentView.renderer.getContents?.().find((item) => item.doc === doc)
            const hit = content?.overlayer?.hitTest(event)
            const excerpt = hit?.length && excerptsRef.current.find((item) => item.locator === hit[0])
            if (hit?.length && excerpt) {
              const anchor = selectionAtRange(
                frame,
                hit[1],
                excerpt.locator,
                excerpt.quote,
                host.getBoundingClientRect(),
              )
              if (anchor) {
                chromeRef.current.hide()
                const { tocItem } = currentView.getProgressOf(index, hit[1])
                const resolvedChapter = excerptChapter(tocItem, currentView.book?.toc, book.title)
                updateSelection({
                  ...anchor,
                  range: hit[1].cloneRange(),
                  chapter: resolvedChapter.title ? resolvedChapter : excerpt.chapter ?? resolvedChapter,
                })
                event.preventDefault()
                event.stopImmediatePropagation()
                return
              }
            }
          }
          handleTap(event, frame)
        }, { signal, capture: true })
      }) as EventListener)
      await view.open(source)
      if (cancelled) return
      const initialToc = view.book?.toc ?? []
      startTransition(() => setToc(initialToc))
      setFixedLayout(!!view.isFixedLayout)
      if (isPdf) {
        setPdfCanReflow(Boolean(view.book?.pdfCanReflow))
        setPdfMode(view.book?.pdfMode === 'reflow' ? 'reflow' : 'original')
      }
      if (view.isFixedLayout && view.renderer) {
        const initialScale = view.renderer.scale
        if (typeof initialScale === 'number' && Number.isFinite(initialScale) && initialScale > 0) {
          pdfScaleRef.current = initialScale
          setPdfScale(initialScale)
        }
        view.renderer.addEventListener('zoom-change', ((event: Event) => {
          const nextScale = (event as CustomEvent<{ scale?: number }>).detail?.scale
          if (typeof nextScale === 'number' && Number.isFinite(nextScale) && nextScale > 0) {
            pdfScaleRef.current = nextScale
            setPdfScale(nextScale)
          }
        }) as EventListener, { signal })
      }
      void api.listExcerpts(book.id)
        .then(async (items) => {
          if (cancelled) return
          const updated = await cacheExcerptChapters(reader, book.id, items, {
            bookTitle: book.title,
          })
          if (updated && !cancelled) await reloadMarks()
        })
        .catch(console.warn)
      applyViewLayout(view, loaded, mobile, viewportRef.current)
      const metaTitle = view.book?.metadata?.title
      if (typeof metaTitle === 'string' && metaTitle.trim()) setTitle(metaTitle)
      await view.init({
        lastLocation: targetLocator,
        showTextStart: !targetLocator,
      })
      paintHighlights(view)
      if (!cancelled) {
        setStatus('')
        ready = true
        readingTimer.setActive(!preview && document.visibilityState === 'visible')
        const tocItems = view.book?.toc ?? []
        startTransition(() => setToc(tocItems))
      }
    }

    start().catch((cause) => {
      if (!cancelled) {
        setStatus('')
        setError(String(cause))
      }
    })

    return () => {
      cancelled = true
      unlistenHistory?.()
      events.abort()
      window.clearTimeout(prepareTimer.current)
      window.clearTimeout(saveTimer.current)
      window.clearTimeout(pullSettleTimer.current)
      turnQueue.current?.clear()
      updateSelection(null)
      applyBookmarkPullOffset(0)
      setBookmarkPull(null)
      window.clearInterval(readingInterval)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onVisibility)
      readingTimer.setActive(false)
      progressSaver.dispose()
      if (progressSaverRef.current === progressSaver) progressSaverRef.current = null
      flushReadingTime()
      fixedSwipe.dispose()
      getTurner().dispose()
      turner.current = null
      viewRef.current = null
      void view?.book?.destroy?.()
      view?.close()
      view?.remove()
      if (!isPdf) void api.closeEpub(book.id).catch(() => undefined)
    }
  }, [book.id, initialLocator, preview, pdfReloadKey, applyBookmarkPullOffset, clearSelection, updateSelection])

  useEffect(() => {
    if (mobile) return
    const onResize = () => {
      const next: ViewportSize = { width: window.innerWidth, height: window.innerHeight }
      const prev = viewportRef.current
      viewportRef.current = next
      const prevMargin = resolvePageMarginPx(false, prev)
      const nextMargin = resolvePageMarginPx(false, next)
      const prevDualEligible = resolveColumnCount({ columns: 2 }, false, prev)
      const nextDualEligible = resolveColumnCount({ columns: 2 }, false, next)
      const prevColumns = resolveColumnCount(settingsRef.current, false, prev)
      const nextColumns = resolveColumnCount(settingsRef.current, false, next)
      const prevCompactHeight = prev.height < COMPACT_DESKTOP_HEIGHT_PX
      const nextCompactHeight = next.height < COMPACT_DESKTOP_HEIGHT_PX
      const prevNarrowWidth = prev.width < NARROW_DESKTOP_CHROME_WIDTH_PX
      const nextNarrowWidth = next.width < NARROW_DESKTOP_CHROME_WIDTH_PX
      if (
        prevMargin !== nextMargin
        || prevDualEligible !== nextDualEligible
        || prevCompactHeight !== nextCompactHeight
        || prevNarrowWidth !== nextNarrowWidth
      ) {
        setViewport(next)
      }
      if (viewRef.current && (prevMargin !== nextMargin || prevColumns !== nextColumns)) {
        applyViewLayout(viewRef.current, settingsRef.current, false, next)
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [mobile])

  useEffect(() => {
    let stop: (() => void) | undefined
    const unsubscribeCustomFonts = subscribeCustomFonts(() => {
      const view = viewRef.current
      if (!view) return
      applyViewLayout(view, settingsRef.current, mobile, viewportRef.current)
      void applyReadingFont(view, settingsRef.current, { mobile })
      turner.current?.invalidate()
    })
    void listen('settings-synced', () => {
      void fetchSettings({ force: true }).then((next) => {
        settingsRef.current = next
        setSettings(next)
        const view = viewRef.current
        if (view) {
          applyViewLayout(view, next, mobile, viewportRef.current)
          void applyReadingFont(view, next, { mobile })
          turner.current?.invalidate()
        }
      })
    }).then((unlisten) => { stop = unlisten })
    return () => {
      unsubscribeCustomFonts()
      stop?.()
    }
  }, [mobile])

  const pickExcerpt = (picked: Excerpt[], index: number) => {
    const next = createExcerptNav(picked, index, 'sidebar')
    if (!next) return
    const target = next.items[next.index]
    searchNavRef.current = null
    setSearchNav(null)
    viewRef.current?.clearSearch()
    excerptNavRef.current = next
    setExcerptNav(next)
    setLastExcerptId(target.id)
    goTo(target.locator)
    chrome.hide()
  }

  const stepExcerpt = (delta: -1 | 1) => {
    const stepped = stepExcerptNav(excerptNavRef.current, delta)
    if (!stepped) return
    excerptNavRef.current = stepped.next
    setExcerptNav(stepped.next)
    setLastExcerptId(stepped.target.id)
    clearSelection()
    void viewRef.current?.goTo(stepped.target.locator)
  }

  const closeReader = () => {
    if (closingRef.current) return
    closingRef.current = true
    void ttsRef.current.stop()
    const pending = progressSaverRef.current?.flush()
    if (pending) {
      void pending.finally(onClose)
      return
    }
    onClose()
  }

  const returnToExcerptList = () => {
    const current = excerptNavRef.current
    if (!current) return
    const currentId = current.items[current.index]?.id ?? null
    if (currentId) setLastExcerptId(currentId)
    excerptNavRef.current = null
    setExcerptNav(null)
    clearSelection()
    if (current.returnTo === 'close') {
      closeReader()
      return
    }
    chrome.openSidebar('excerpts')
  }

  const handleBackAction = () => {
    const action = resolveReaderBackAction({
      hasOverlay: footnote !== null || picture !== null || table !== null || externalHref !== null,
      hasAiPanel: aiSource !== null,
      hasSelection: selectionRef.current !== null,
      sidebarOpen: chromeRef.current.sidebar,
      hasFooterPanel: chromeRef.current.footerTab !== 'none'
        && chromeRef.current.footerTab !== 'toc'
        && chromeRef.current.footerTab !== 'excerpts',
      excerptReturn: excerptNavRef.current?.returnTo ?? null,
      hasSearchNav: searchNavRef.current !== null,
      chromeVisible: chromeRef.current.visible,
    })
    switch (action) {
      case 'close-overlay':
        setFootnote(null)
        setPicture(null)
        setTable(null)
        setExternalHref(null)
        return
      case 'close-ai':
        setAiSource(null)
        return
      case 'clear-selection':
        clearSelection()
        return
      case 'close-sidebar':
        closeNavigation()
        return
      case 'close-footer-panel':
        chromeRef.current.setFooterTab('none')
        return
      case 'return-to-excerpts-sidebar':
        returnToExcerptList()
        return
      case 'clear-search-nav':
        searchNavRef.current = null
        setSearchNav(null)
        viewRef.current?.clearSearch()
        return
      case 'hide-chrome':
        chromeRef.current.hide()
        return
      case 'close-reader':
        closeReader()
        return
    }
  }

  useAndroidBackHandler(true, handleBackAction, {
    overlaySelector: READER_POPUP_OVERLAY_SELECTOR,
  })

  useVolumeKeyPaging({
    enabled: Boolean(settings.volumeKeyPageTurn),
    reversed: Boolean(settings.volumeKeyPageTurnReversed),
    sidebarOpen: chrome.sidebar,
    hasFooterPanel: chrome.footerTab !== 'none',
    hasModalOverlay:
      preview ||
      Boolean(status) ||
      footnote !== null ||
      picture !== null ||
      table !== null ||
      externalHref !== null ||
      aiSource !== null,
    ttsActive: tts.active,
    onStepPage: stepPage,
  })

  keyRef.current = (event: KeyboardEvent) => {
    if (chrome.sidebar || event.defaultPrevented) return
    const target = event.target as HTMLElement | null
    if (target?.closest?.('button, input, textarea, select') || target?.isContentEditable) {
      return
    }
    if (event.key === 'Escape') {
      handleBackAction()
      return
    }
    if (viewRef.current?.isFixedLayout && (event.ctrlKey || event.metaKey) && !event.altKey) {
      if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        patchSettings({ pdfZoom: stepPdfZoom(pdfScaleRef.current, PDF_ZOOM_STEP) })
        return
      }
      if (event.key === '-' || event.key === '_') {
        event.preventDefault()
        patchSettings({ pdfZoom: stepPdfZoom(pdfScaleRef.current, -PDF_ZOOM_STEP) })
        return
      }
      if (event.key === '0') {
        event.preventDefault()
        patchSettings({ pdfZoom: DEFAULT_PDF_ZOOM })
        return
      }
    }
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      turn(false)
      return
    }
    if (event.key === 'PageUp') {
      event.preventDefault()
      stepPage(false)
      return
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      turn(true)
      return
    }
    if (event.key === ' ') {
      if (ttsRef.current.active) {
        event.preventDefault()
        void ttsRef.current.toggle()
        return
      }
      event.preventDefault()
      stepPage(true)
      return
    }
    if (event.key === 'PageDown') {
      event.preventDefault()
      stepPage(true)
    }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keyRef.current(event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const saveExcerpt = async (selected: SelectionState, color: string, note?: string) => {
    if (savingExcerpt.current) return false
    savingExcerpt.current = true
    const view = viewRef.current
    try {
      const existing = excerptsRef.current.find((item) => item.locator === selected.cfi)
      const savedNote = note === undefined ? existing?.note ?? undefined : note || undefined
      let saved: Excerpt
      if (existing) {
        const nextChapter = selected.chapter?.title ? selected.chapter : existing.chapter
        if (
          selected.chapter?.title &&
          (!existing.chapter ||
            existing.chapter.title !== selected.chapter.title ||
            existing.chapter.key !== selected.chapter.key)
        ) {
          await api.cacheExcerptChapters(book.id, [[selected.cfi, selected.chapter]], {
            scheduleSync: false,
          })
        }
        await api.updateExcerpt({ id: existing.id, quote: existing.quote, note: savedNote, color })
        saved = { ...existing, note: savedNote, color, chapter: nextChapter }
      } else {
        const input = { bookId: book.id, locator: selected.cfi, quote: selected.text, note: savedNote, color, chapter: selected.chapter }
        const id = await api.createExcerpt(input)
        saved = { ...input, id, createdAt: new Date().toISOString() }
      }
      if (viewRef.current !== view) return true
      const next = sortExcerptsByBookOrder([
        saved,
        ...excerptsRef.current.filter((item) => item.id !== saved.id),
      ])
      excerptsRef.current = next
      setExcerpts(next)
      if (selectionRef.current?.cfi === selected.cfi) view?.deselect()
      await view?.addAnnotation({ value: selected.cfi, color }).catch(console.error)
      return true
    } catch {
      toast.error(t('reader.view.excerptSaveFailed'))
      return false
    } finally {
      savingExcerpt.current = false
    }
  }

  const removeExcerpt = async (excerpt: Excerpt) => {
    if (savingExcerpt.current) return
    savingExcerpt.current = true
    const view = viewRef.current
    try {
      await api.deleteExcerpt(excerpt.id)
      if (viewRef.current !== view) return
      const remaining = excerptsRef.current.filter((item) => item.id !== excerpt.id)
      excerptsRef.current = remaining
      setExcerpts(remaining)
      setExcerptNav((current) => reconcileExcerptNav(current, remaining))
      if (selectionRef.current?.cfi === excerpt.locator) clearSelection()
      const previous = remaining.find((item) => item.locator === excerpt.locator)
      if (previous) await view?.addAnnotation({ value: previous.locator, color: previous.color })
      else await view?.deleteAnnotation({ value: excerpt.locator })
    } catch {
      toast.error(t('reader.view.excerptRemoveFailed'))
    } finally {
      savingExcerpt.current = false
    }
  }

  const saveBookmark = async (operation: () => Promise<unknown>) => {
    if (savingBookmark.current) return
    savingBookmark.current = true
    try {
      await operation()
      await reloadMarks()
    } catch {
      toast.error(t('reader.view.bookmarkUpdateFailed'))
    } finally {
      savingBookmark.current = false
    }
  }

  const stepHistory = (forward: boolean) => {
    const history = viewRef.current?.history
    if (!history) return
    clearSelection()
    if (forward) history.forward()
    else history.back()
    chrome.hide()
  }

  const turnSection = (forward: boolean) => {
    const view = viewRef.current
    const renderer = view?.renderer
    if (!view || !renderer) return
    clearSelection()
    chrome.hide()
    if (forward) void (renderer.nextSection ? renderer.nextSection() : view.next())
    else void (renderer.prevSection ? renderer.prevSection() : view.prev())
  }

  const goToFraction = (value: number) => {
    const view = viewRef.current
    if (!view) return Promise.resolve()
    const target = clampFraction(value)
    clearSelection()
    return turnQueue.current!.run(async () => {
      if (viewRef.current !== view) return
      await view.goToFraction(target)
    })
  }

  const goToLocation = (page: number) => {
    const total = location?.total
    if (!total || page < 1 || page > total) return
    void goToFraction(Math.min(0.999, (page - 1) / total))
  }

  const showSearchHit = (index: number) => {
    const current = searchNavRef.current
    const hit = current?.hits[index]
    if (!current || !hit) return
    const next = { hits: current.hits, index }
    searchNavRef.current = next
    setSearchNav(next)
    goTo(hit.cfi)
  }

  const toggleBookmark = () => {
    const current = viewRef.current?.lastLocation?.cfi ?? locator
    if (!current || !canBookmark) return
    const existing = bookmarks.find((item) => item.locator === current)
    void saveBookmark(() => existing
      ? api.deleteBookmark(existing.id)
      : api.addBookmark(book.id, current, chapter || title))
  }

  addPageBookmarkRef.current = () => {
    const current = viewRef.current?.lastLocation?.cfi ?? locator
    if (!current || !canBookmark) return
    const existing = bookmarks.find((item) => item.locator === current)
    void saveBookmark(async () => {
      if (existing) {
        await api.deleteBookmark(existing.id)
      } else {
        const currentBookmarks = await api.listBookmarks(book.id)
        if (currentBookmarks.some((item) => item.locator === current)) return
        await api.addBookmark(book.id, current, chapter || title)
      }
    })
  }

  const selectedExcerpt = selection ? excerpts.find((item) => item.locator === selection.cfi) : undefined
  const effectiveColumns = resolveColumnCount(settings, mobile, viewport)
  const compactDesktopHeight = !mobile && viewport.height < COMPACT_DESKTOP_HEIGHT_PX
  const microDesktopHeight = !mobile && viewport.height < MICRO_DESKTOP_HEIGHT_PX
  const narrowDesktopWidth = !mobile && viewport.width < NARROW_DESKTOP_CHROME_WIDTH_PX
  const showDualGutter =
    !mobile
    && !settings.einkMode
    && !fixedLayout
    && (settings.flow ?? 'paginated') === 'paginated'
    && effectiveColumns === 2
  const warmPaperAtmosphere =
    !mobile
    && !settings.einkMode
    && (theme.bg === '#fbf8f1' || theme.bg === '#f4ecd8')

  return (
    <div
      className={mobile ? 'reader-shell is-mobile relative h-full overflow-hidden' : 'reader-shell relative h-full overflow-hidden'}
      style={{
        color: theme.fg,
        background: theme.bg,
        ['--reader-bg' as string]: theme.bg,
        ['--reader-fg' as string]: theme.fg,
      }}
    >
      <ReaderBookmarkPullTray
        trayRef={pullTrayRef}
        bookmarked={bookmarked}
        bookmarkPull={bookmarkPull}
      />

      <div
        ref={pullSheetRef}
        className="reader-pull-sheet absolute inset-0 z-1 overflow-hidden bg-inherit data-[pulling=true]:border-t data-[pulling=true]:border-current/10 data-[pulling=true]:shadow-[0_-8px_24px_-10px_rgba(0,0,0,0.2)]"
      >
        <div className="reader-stage absolute inset-0 isolate overflow-hidden bg-inherit outline-none" ref={hostRef} tabIndex={-1}>
          {warmPaperAtmosphere ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-1 bg-[radial-gradient(ellipse_at_center,transparent_62%,rgba(92,72,44,0.055)_100%)]"
            />
          ) : null}
          {showDualGutter ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-1/2 z-1 w-12 -translate-x-1/2 bg-gradient-to-r from-transparent via-black/[0.045] to-transparent dark:via-black/30"
            />
          ) : null}
          {status ? (
            <div className="pointer-events-none absolute inset-0 z-2 grid place-items-center p-6">
              <p role="status" className="rounded-full bg-current/6 px-4 py-2 text-xs tracking-wide opacity-70 backdrop-blur-xs">
                {status}
              </p>
            </div>
          ) : null}
        </div>
        <ReaderPageBands
          title={title}
          chapter={chapter}
          progress={progress}
          locationCurrent={location ? location.current + 1 : null}
          locationTotal={location?.total ?? null}
          pageMargin={settings.pageMargin}
          bookmarked={bookmarked}
          bookmarkPull={bookmarkPull}
          mobile={mobile}
          compactHeight={compactDesktopHeight}
          microHeight={microDesktopHeight}
          narrowWidth={narrowDesktopWidth}
        />
      </div>

      <ReaderChrome
        title={title}
        visible={preview || chrome.visible}
        preview={preview}
        backLabel={resolvedBackLabel}
        bookmarked={bookmarked}
        canBookmark={canBookmark}
        ttsActive={tts.active}
        ttsSupported={tts.supported && !status}
        mobile={mobile}
        compactHeight={compactDesktopHeight}
        microHeight={microDesktopHeight}
        narrowWidth={narrowDesktopWidth}
        onBack={closeReader}
        onToggleBookmark={toggleBookmark}
        onOpenExcerpts={() => chrome.openSidebar('excerpts')}
        onToggleTts={() => {
          if (tts.active) {
            void tts.stop()
          } else {
            chrome.hide()
            void tts.start()
          }
        }}
        onKeepVisible={chrome.show}
        onRequestHide={() => {
          if (chromeRef.current.footerTab === 'none') chrome.hide()
        }}
      />
      <ReaderFooter
        mobile={mobile}
        microHeight={microDesktopHeight}
        fixedLayout={fixedLayout}
        isPdf={isPdf}
        pdfCanReflow={pdfCanReflow}
        pdfMode={pdfMode}
        pdfScale={pdfScale}
        visible={chrome.visible}
        footerTab={chrome.footerTab}
        settings={settings}
        brightness={displayedBrightness}
        brightnessMin={brightnessMin}
        followSystemBrightness={supportsNativeBrightness && brightnessPref.followSystem}
        supportsSystemBrightness={supportsNativeBrightness}
        progress={progress}
        chapter={chapter}
        canGoBack={historyNav.back}
        canGoForward={historyNav.forward}
        locationCurrent={location ? location.current + 1 : null}
        locationTotal={location?.total ?? null}
        onOpenTab={chrome.openTab}
        onPatch={patchSettings}
        onPdfReflowChange={handlePdfReflowChange}
        onToggleDark={handleToggleDarkReadingTheme}
        onBrightnessChange={handleBrightnessChange}
        onFollowSystemBrightnessChange={handleFollowSystemBrightnessChange}
        onGoToFraction={goToFraction}
        onGoToLocation={goToLocation}
        onHistory={stepHistory}
        onSection={turnSection}
        onTurn={turn}
        onKeepVisible={chrome.show}
        onRequestHide={() => {
          if (chromeRef.current.footerTab === 'none') chrome.hide()
        }}
      />
      <ReaderSidebar
        open={chrome.sidebar}
        tab={chrome.sidebarTab}
        onTabChange={chrome.setSidebarTab}
        mobile={mobile}
        title={title}
        author={book.author}
        toc={toc}
        currentToc={currentToc}
        locator={locator}
        progress={progress}
        bookmarks={bookmarks}
        excerpts={excerpts}
        activeExcerptId={excerptNav?.items[excerptNav.index]?.id ?? lastExcerptId}
        settings={settings}
        canBookmark={canBookmark}
        onPatch={patchSettings}
        onSearch={searchBook}
        onClearSearch={clearBookSearch}
        searchSeed={searchSeed}
        onPickSearch={(hits, index) => {
          excerptNavRef.current = null
          setExcerptNav(null)
          const next = { hits, index }
          searchNavRef.current = next
          setSearchNav(next)
          goTo(hits[index]?.cfi ?? '')
          if (mobile) chrome.hide()
        }}
        onPickExcerpt={pickExcerpt}
        onGo={(target) => {
          excerptNavRef.current = null
          setExcerptNav(null)
          goTo(target)
          if (mobile) chrome.hide()
        }}
        onAddBookmark={toggleBookmark}
        onDeleteBookmark={(id) => void saveBookmark(() => api.deleteBookmark(id))}
        onClose={closeNavigation}
        onRestoreFocus={() => hostRef.current?.focus({ preventScroll: true })}
      />
      {selection ? (
        <SelectionPopup
          selection={selection}
          excerpt={selectedExcerpt}
          defaultColor={preferredHighlight.current}
          mobile={mobile}
          onAiExplain={() => {
            if (selection.text.length > 16_000) {
              toast.error(translate('reader.view.selectionTooLongForAi'))
              return
            }
            setAiSource({
              bookTitle: title,
              chapter: selection.chapter?.title || chapter,
              excerptChapter: selection.chapter,
              quote: selection.text,
              locator: selection.cfi,
            })
            clearSelection()
            chrome.hide()
          }}
          onCopy={() => {
            void navigator.clipboard.writeText(selection.text)
              .then(() => toast.success(translate('reader.view.copiedSelection')))
              .catch(() => toast.error(translate('reader.view.copyFailed')))
            clearSelection()
          }}
          onColor={async (color) => {
            const saved = await saveExcerpt(selection, color)
            if (saved) preferredHighlight.current = color
            return saved
          }}
          onOpenNote={() => viewRef.current?.deselect()}
          onSaveNote={(note) => saveExcerpt(selection, selectedExcerpt?.color || preferredHighlight.current, note)}
          onRemove={async () => {
            if (selectedExcerpt) await removeExcerpt(selectedExcerpt)
          }}
          onDismiss={() => {
            if (selectionRef.current?.cfi === selection.cfi) clearSelection()
          }}
          onSearch={() => {
            const query = selection.text.replace(/\s+/g, ' ').trim().slice(0, 80)
            if (!query) return
            setSearchSeed({ id: Date.now(), query })
            chrome.openSidebar()
            clearSelection()
          }}
          onReadAloud={
            tts.supported && !status
              ? () => {
                  const targetRange = selection.range?.cloneRange() ?? null
                  clearSelection()
                  chrome.hide()
                  void tts.start(targetRange)
                }
              : undefined
          }
          onLookupDictionary={
            settings.externalDictionaryEnabled
              ? () => {
                  const word = normalizeLookupWord(selection.text)
                  if (!word) return
                  const platform = detectDictionaryPlatform()
                  const mode = resolveDictionaryMode(settings.externalDictionaryMode, platform)
                  const urlTemplate = settings.externalDictionaryUrlTemplate
                  clearSelection()
                  if (!isTauriRuntime()) {
                    const built = buildExternalDictionaryUrl(word, urlTemplate)
                    if (!built.url) {
                      toast.error(
                        translate('reader.view.dictionaryLookupFailed', {
                          error: translate('reader.view.dictionaryTemplateRequired'),
                        }),
                      )
                      return
                    }
                    window.open(built.url, '_blank', 'noopener,noreferrer')
                    return
                  }
                  void api
                    .lookupExternalDictionary({ word, mode, urlTemplate })
                    .catch((cause) => {
                      toast.error(
                        translate('reader.view.dictionaryLookupFailed', {
                          error: translateBackendMessage(String(cause)),
                        }),
                      )
                    })
                }
              : undefined
          }
        />
      ) : null}
      {aiSource ? (
        <Suspense fallback={<p role="status" className="absolute right-4 bottom-4 left-4 z-20 text-sm text-muted-foreground">{translate('reader.view.loadingAiAssistant')}</p>}>
          <ReaderAiPanel key={`${book.id}:${aiSource.locator}`} bookId={book.id} source={aiSource}
            settings={settings} mobile={mobile} onClose={() => setAiSource(null)} onSaved={async () => {
              await reloadMarks()
              void viewRef.current?.addAnnotation({ value: aiSource.locator, color: '#488bc2' })
            }}
            onGo={(target) => { goTo(target); setAiSource(null) }} />
        </Suspense>
      ) : null}
      {searchNav && !chrome.sidebar && chrome.footerTab === 'none' ? (
        <ReaderFloatingNav
          mobile={mobile}
          label={translate('reader.view.searchResultsNav')}
          prevLabel={translate('reader.view.prevMatch')}
          nextLabel={translate('reader.view.nextMatch')}
          closeLabel={translate('reader.sidebar.closeSearch')}
          canPrev={searchNav.index > 0}
          canNext={searchNav.index < searchNav.hits.length - 1}
          onPrev={() => showSearchHit(searchNav.index - 1)}
          onNext={() => showSearchHit(searchNav.index + 1)}
          onClose={() => {
            searchNavRef.current = null
            setSearchNav(null)
            viewRef.current?.clearSearch()
          }}
        >
          <span
            className={cn(
              'font-medium tabular-nums',
              mobile ? 'px-3 text-sm' : 'px-2.5 text-xs',
            )}
          >
            {searchNav.index + 1} / {searchNav.hits.length}
          </span>
        </ReaderFloatingNav>
      ) : null}
      {excerptNav && !chrome.sidebar && !searchNav && chrome.footerTab === 'none' ? (
        <ReaderFloatingNav
          mobile={mobile}
          label={translate('reader.view.excerptNav')}
          prevLabel={translate('reader.view.prevExcerpt')}
          nextLabel={translate('reader.view.nextExcerpt')}
          closeLabel={translate('reader.view.closeExcerptNav')}
          canPrev={excerptNav.index > 0}
          canNext={excerptNav.index < excerptNav.items.length - 1}
          onPrev={() => stepExcerpt(-1)}
          onNext={() => stepExcerpt(1)}
          onClose={() => {
            excerptNavRef.current = null
            setExcerptNav(null)
          }}
        >
          <Button
            type="button"
            variant="ghost"
            size="lg"
            className={cn(
              'gap-1.5 rounded-full font-medium tabular-nums text-current hover:bg-current/10 hover:text-current active:bg-current/15',
              mobile ? 'h-10 px-3 text-sm' : 'h-9 px-2.5 text-xs',
            )}
            aria-label={translate('reader.view.backToExcerptList')}
            title={translate('reader.view.backToExcerptList')}
            onClick={returnToExcerptList}
          >
            <NotebookPen className={mobile ? 'size-4' : 'size-3.5'} />
            <span>{excerptNav.index + 1} / {excerptNav.items.length}</span>
          </Button>
        </ReaderFloatingNav>
      ) : null}
      {tts.active && !chrome.visible && !chrome.sidebar && !searchNav && !excerptNav ? (
        <ReaderTtsBar
          mobile={mobile}
          status={tts.status}
          rate={tts.rate}
          voices={tts.voices}
          voiceId={tts.voiceId}
          detectedLang={tts.detectedLang}
          sleepTimer={tts.sleepTimer}
          sleepRemainingSeconds={tts.sleepRemainingSeconds}
          onToggle={() => void tts.toggle()}
          onPrev={() => void tts.prev()}
          onNext={() => void tts.next()}
          onStop={() => void tts.stop()}
          onRateChange={tts.setRate}
          onSelectVoice={tts.selectVoice}
          onSleepTimerChange={tts.setSleepTimer}
        />
      ) : null}
      <ReadingOverlays
        footnote={footnote}
        picture={picture}
        table={table}
        externalHref={externalHref}
        onCloseFootnote={() => setFootnote(null)}
        onClosePicture={() => setPicture(null)}
        onCloseTable={() => setTable(null)}
        onCloseExternal={() => setExternalHref(null)}
        onOpenExternal={() => {
          if (externalHref) window.open(externalHref, '_blank', 'noopener,noreferrer')
          setExternalHref(null)
        }}
      />
      {error ? (
        <p role="alert" className="absolute right-4 bottom-4 left-4 z-20 rounded-lg border border-destructive/30 bg-background/95 px-3 py-2 text-sm text-destructive shadow-md">
          {error}
        </p>
      ) : null}
      {dimmerOpacity > 0 ? (
        <div
          aria-hidden="true"
          data-reader-dimmer=""
          className="pointer-events-none absolute inset-0 z-10 bg-black transition-opacity duration-100"
          style={{ opacity: dimmerOpacity }}
        />
      ) : null}
    </div>
  )
}
