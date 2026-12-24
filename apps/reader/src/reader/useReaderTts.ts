import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { toast } from 'sonner'
import { t, useI18n } from '../i18n'
import { isDarkReadingTheme } from '../lib/appTheme'
import { createTtsEngine, type TtsEngine, type TtsEngineEvent } from './ttsEngine'
import {
  baseLangOf,
  clampTtsRate,
  pickBestTtsVoice,
  readPreferredTtsVoice,
  writePreferredTtsVoice,
  type SleepTimerMode,
  type TtsVoice,
} from './ttsPreferences'
import {
  extractDocumentTtsSegments,
  findStartSegmentIndex,
  isSegmentVisibleInViewport,
  type TtsSegment,
} from './ttsSegments'

export const TTS_HIGHLIGHT_KEY = '__leeef_tts_active__'
const NATIVE_LOOKAHEAD = 2
const MAX_EMPTY_SECTION_SKIPS = 5

export type TtsStatus = 'idle' | 'playing' | 'paused'

export function ttsHighlightDraw(
  rects: DOMRectList | DOMRect[],
  options: Record<string, unknown> = {},
): SVGElement {
  const dark = Boolean(options.dark)
  const eink = Boolean(options.eink)
  const ns = 'http://www.w3.org/2000/svg'
  const group = document.createElementNS(ns, 'g')
  const fill = dark ? '#58a6ff' : '#2563eb'
  const underline = eink ? '#000000' : dark ? '#79c0ff' : '#1d4ed8'

  for (const rect of Array.from(rects)) {
    if (rect.width <= 0 || rect.height <= 0) continue
    if (!eink) {
      const bg = document.createElementNS(ns, 'rect')
      bg.setAttribute('x', String(rect.left - 2))
      bg.setAttribute('y', String(rect.top - 1))
      bg.setAttribute('width', String(rect.width + 4))
      bg.setAttribute('height', String(rect.height + 2))
      bg.setAttribute('rx', '3')
      bg.setAttribute('ry', '3')
      bg.setAttribute('fill', fill)
      bg.setAttribute('fill-opacity', dark ? '0.24' : '0.14')
      group.append(bg)
    }

    const bar = document.createElementNS(ns, 'rect')
    bar.setAttribute('x', String(rect.left - 1))
    bar.setAttribute('y', String(rect.bottom - 1))
    bar.setAttribute('width', String(rect.width + 2))
    bar.setAttribute('height', '2')
    bar.setAttribute('rx', eink ? '0' : '1')
    bar.setAttribute('fill', underline)
    bar.setAttribute('fill-opacity', eink ? '1' : dark ? '0.75' : '0.55')
    group.append(bar)
  }

  return group
}

type BookLangRaw = unknown

function resolveBookMetadataLang(raw: BookLangRaw): string | undefined {
  if (typeof raw === 'string' && raw.trim()) return raw.trim()
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) return item.trim()
    }
  }
  return undefined
}

type SectionContext = {
  doc: Document
  index: number
  overlayer?: {
    add?: (
      key: string,
      range: Range,
      draw: (rects: DOMRectList | DOMRect[], options?: Record<string, unknown>) => SVGElement,
      options?: Record<string, unknown>,
    ) => void
    remove?: (key: string) => void
  }
}

export type UseReaderTtsOptions = {
  bookId: string
  title: string
  author?: string | null
  chapter: string
  theme?: string
  einkMode?: boolean
  rate: number
  viewRef: RefObject<FoliateViewElement | null>
  hostRef: RefObject<HTMLDivElement | null>
  onRateChange: (rate: number) => void
}

export type ReaderTtsState = {
  status: TtsStatus
  active: boolean
  supported: boolean
  voices: TtsVoice[]
  voiceId: string | null
  detectedLang: string
  rate: number
  sleepTimer: SleepTimerMode
  sleepRemainingSeconds: number | null
  currentText: string
  activeIndex: number
  totalSegments: number
  start: (selectionRange?: Range | null) => Promise<void>
  toggle: () => Promise<void>
  pause: () => Promise<void>
  resume: () => Promise<void>
  stop: () => Promise<void>
  prev: () => Promise<void>
  next: () => Promise<void>
  setRate: (rate: number) => void
  selectVoice: (voiceId: string) => void
  setSleepTimer: (mode: SleepTimerMode) => void
  redrawHighlight: () => void
}

export function useReaderTts({
  bookId,
  title,
  author,
  chapter,
  theme,
  einkMode = false,
  rate: rawRate,
  viewRef,
  hostRef,
  onRateChange,
}: UseReaderTtsOptions): ReaderTtsState {
  const { locale } = useI18n()
  const rate = clampTtsRate(rawRate)

  const [status, setStatus] = useState<TtsStatus>('idle')
  const [voices, setVoices] = useState<TtsVoice[]>([])
  const [voiceId, setVoiceId] = useState<string | null>(null)
  const [detectedLang, setDetectedLang] = useState<string>('zh-CN')
  const [sleepTimer, setSleepTimerState] = useState<SleepTimerMode>('off')
  const [sleepRemainingSeconds, setSleepRemainingSeconds] = useState<number | null>(null)
  const [currentText, setCurrentText] = useState('')
  const [activeIndex, setActiveIndex] = useState(-1)
  const [totalSegments, setTotalSegments] = useState(0)

  const engineRef = useRef<TtsEngine | null>(null)
  if (!engineRef.current) {
    engineRef.current = createTtsEngine()
  }

  const statusRef = useRef<TtsStatus>('idle')
  const rateRef = useRef(rate)
  const voiceIdRef = useRef<string | null>(voiceId)
  const voicesRef = useRef<TtsVoice[]>(voices)
  const langRef = useRef(detectedLang)
  const titleRef = useRef(title)
  const authorRef = useRef(author ?? undefined)
  const chapterRef = useRef(chapter)
  const themeRef = useRef(theme)
  const einkModeRef = useRef(einkMode)
  const localeRef = useRef(locale)

  rateRef.current = rate
  voiceIdRef.current = voiceId
  voicesRef.current = voices
  langRef.current = detectedLang
  titleRef.current = title
  authorRef.current = author ?? undefined
  chapterRef.current = chapter
  themeRef.current = theme
  einkModeRef.current = einkMode
  localeRef.current = locale

  const segmentsRef = useRef<TtsSegment[]>([])
  const sectionDocRef = useRef<Document | null>(null)
  const sectionIndexRef = useRef<number>(-1)
  const activeIndexRef = useRef<number>(-1)
  const sessionTokenRef = useRef<number>(0)
  const utteranceSeqRef = useRef<number>(0)
  const utteranceToSegmentRef = useRef<Map<string, { token: number; segmentIndex: number }>>(
    new Map(),
  )
  const queuedUpToRef = useRef<number>(-1)
  const activeHighlightOverlayerRef = useRef<SectionContext['overlayer'] | null>(null)
  const sleepTimerRef = useRef<SleepTimerMode>('off')
  const sleepEndsAtRef = useRef<number | null>(null)
  const advancingRef = useRef(false)
  const pausedDirtyRef = useRef(false)

  const setStatusSync = useCallback((next: TtsStatus) => {
    statusRef.current = next
    setStatus(next)
  }, [])

  const clearHighlight = useCallback(() => {
    try {
      activeHighlightOverlayerRef.current?.remove?.(TTS_HIGHLIGHT_KEY)
    } catch {
      // Ignore detached overlayer errors.
    }
    activeHighlightOverlayerRef.current = null
    const contents = viewRef.current?.renderer?.getContents?.() ?? []
    for (const item of contents) {
      try {
        item.overlayer?.remove?.(TTS_HIGHLIGHT_KEY)
      } catch {
        // Ignore.
      }
    }
  }, [viewRef])

  const getCurrentSectionContext = useCallback((): SectionContext | null => {
    const view = viewRef.current
    const contents = view?.renderer?.getContents?.()
    if (!contents?.length) return null
    const targetIndex = view?.isFixedLayout ? view.renderer?.index : undefined
    const matched =
      (typeof targetIndex === 'number'
        ? contents.find((c) => c.index === targetIndex && c.doc)
        : undefined) ?? contents.find((c) => c.doc)
    if (!matched?.doc) return null
    return {
      doc: matched.doc,
      index: typeof matched.index === 'number' ? matched.index : 0,
      overlayer: matched.overlayer,
    }
  }, [viewRef])

  const applyHighlight = useCallback(
    (segment: TtsSegment | undefined, scrollIfNeeded: boolean) => {
      clearHighlight()
      if (!segment) return
      const ctx = getCurrentSectionContext()
      if (!ctx || ctx.doc !== sectionDocRef.current) return

      const view = viewRef.current
      const eink = Boolean(einkModeRef.current)
      const dark = !view?.isFixedLayout && !eink && isDarkReadingTheme(themeRef.current)
      try {
        ctx.overlayer?.add?.(TTS_HIGHLIGHT_KEY, segment.range, ttsHighlightDraw, { dark, eink })
        activeHighlightOverlayerRef.current = ctx.overlayer ?? null
      } catch {
        // Ignore transient overlayer failure.
      }

      if (scrollIfNeeded && view?.renderer?.scrollToAnchor) {
        const frame = ctx.doc.defaultView?.frameElement as HTMLElement | null
        const viewportRect = hostRef.current?.getBoundingClientRect() ?? null
        const visible = isSegmentVisibleInViewport(segment.range, frame, viewportRect)
        if (!visible) {
          void Promise.resolve(view.renderer.scrollToAnchor(segment.range, false)).catch(() => {})
        }
      }
    },
    [clearHighlight, getCurrentSectionContext, hostRef, viewRef],
  )

  const redrawHighlight = useCallback(() => {
    if (statusRef.current === 'idle') return
    const seg = segmentsRef.current[activeIndexRef.current]
    if (seg) applyHighlight(seg, false)
  }, [applyHighlight])

  const ensureVoicesLoaded = useCallback(async (detectedLanguage: string): Promise<string | null> => {
    const engine = engineRef.current
    if (!engine || !engine.isSupported()) return null

    let list = voicesRef.current
    if (list.length === 0) {
      try {
        list = await engine.listVoices()
        voicesRef.current = list
        setVoices(list)
      } catch {
        list = []
      }
    }

    const currentSelected = voiceIdRef.current
    const currentVoice = currentSelected ? list.find((v) => v.id === currentSelected) : null
    const langMatchesCurrent =
      currentVoice && baseLangOf(currentVoice.lang) === baseLangOf(detectedLanguage)

    if (langMatchesCurrent && currentVoice) {
      return currentVoice.id
    }

    const preferred = readPreferredTtsVoice(detectedLanguage)
    const picked = pickBestTtsVoice(list, {
      preferredVoiceId: preferred,
      bookLang: detectedLanguage,
      uiLang: localeRef.current,
    })
    const nextId = picked?.id ?? null
    voiceIdRef.current = nextId
    setVoiceId(nextId)
    return nextId
  }, [])

  const stopInternal = useCallback(
    async (clearTimer = true) => {
      sessionTokenRef.current += 1
      advancingRef.current = false
      pausedDirtyRef.current = false
      utteranceToSegmentRef.current.clear()
      queuedUpToRef.current = -1
      segmentsRef.current = []
      sectionDocRef.current = null
      sectionIndexRef.current = -1
      activeIndexRef.current = -1
      setActiveIndex(-1)
      setTotalSegments(0)
      setCurrentText('')
      setStatusSync('idle')
      clearHighlight()
      if (clearTimer) {
        sleepTimerRef.current = 'off'
        sleepEndsAtRef.current = null
        setSleepTimerState('off')
        setSleepRemainingSeconds(null)
      }
      try {
        await engineRef.current?.stop()
      } catch {
        // Ignore stop errors.
      }
    },
    [clearHighlight, setStatusSync],
  )

  const loadSectionSegments = useCallback((): {
    segments: TtsSegment[]
    language: string
    ctx: SectionContext
  } | null => {
    const ctx = getCurrentSectionContext()
    if (!ctx) return null
    const bookLang = resolveBookMetadataLang(viewRef.current?.book?.metadata?.language)
    const { segments, language } = extractDocumentTtsSegments(ctx.doc, bookLang)
    sectionDocRef.current = ctx.doc
    sectionIndexRef.current = ctx.index
    segmentsRef.current = segments
    langRef.current = language
    setDetectedLang(language)
    setTotalSegments(segments.length)
    return { segments, language, ctx }
  }, [getCurrentSectionContext, viewRef])

  const enqueueSegment = useCallback(
    async (segmentIndex: number, token: number, queue: boolean) => {
      const engine = engineRef.current
      const segment = segmentsRef.current[segmentIndex]
      if (!engine || !segment || sessionTokenRef.current !== token) return

      utteranceSeqRef.current += 1
      const utteranceId = `tts-${token}-${utteranceSeqRef.current}`
      utteranceToSegmentRef.current.set(utteranceId, { token, segmentIndex })
      queuedUpToRef.current = Math.max(queuedUpToRef.current, segmentIndex)

      try {
        await engine.speak({
          utteranceId,
          text: segment.text,
          lang: segment.lang || langRef.current,
          voiceId: voiceIdRef.current ?? undefined,
          rate: rateRef.current,
          queue,
          title: titleRef.current,
          subtitle: chapterRef.current || undefined,
          author: authorRef.current,
        })
      } catch (err) {
        if (sessionTokenRef.current !== token) return
        console.error('TTS speak error:', err)
        toast.error(t('reader.tts.playbackFailed'))
        await stopInternal(false)
      }
    },
    [stopInternal],
  )

  const speakFromIndex = useCallback(
    async (index: number) => {
      const segments = segmentsRef.current
      if (index < 0 || index >= segments.length) return
      const engine = engineRef.current
      if (!engine) return

      sessionTokenRef.current += 1
      const token = sessionTokenRef.current
      pausedDirtyRef.current = false
      utteranceToSegmentRef.current.clear()
      queuedUpToRef.current = index - 1
      activeIndexRef.current = index
      setActiveIndex(index)
      setCurrentText(segments[index].text)
      setStatusSync('playing')
      applyHighlight(segments[index], true)

      await enqueueSegment(index, token, false)

      if (engine.isNative) {
        const lookaheadEnd = Math.min(segments.length - 1, index + NATIVE_LOOKAHEAD)
        for (let nextIdx = index + 1; nextIdx <= lookaheadEnd; nextIdx += 1) {
          if (sessionTokenRef.current !== token) break
          await enqueueSegment(nextIdx, token, true)
        }
      }
    },
    [applyHighlight, enqueueSegment, setStatusSync],
  )

  const waitForNextSection = useCallback(
    async (prevDoc: Document | null, prevIndex: number, direction: 1 | -1): Promise<boolean> => {
      const view = viewRef.current
      if (!view?.renderer) return false
      if (direction === 1 && view.renderer.atEnd) return false
      if (direction === -1 && view.renderer.atStart) return false

      try {
        if (view.isFixedLayout) {
          if (direction === 1) await view.next()
          else await view.prev()
        } else if (direction === 1 && view.renderer.nextSection) {
          await view.renderer.nextSection()
        } else if (direction === -1 && view.renderer.prevSection) {
          await view.renderer.prevSection()
        } else {
          if (direction === 1) await view.next()
          else await view.prev()
        }
      } catch {
        return false
      }

      const deadline = Date.now() + 1800
      while (Date.now() < deadline) {
        const ctx = getCurrentSectionContext()
        if (ctx && (ctx.doc !== prevDoc || ctx.index !== prevIndex)) {
          // Give newly loaded section a short tick for styles/layout to settle.
          await new Promise((resolve) => window.setTimeout(resolve, 60))
          return true
        }
        await new Promise((resolve) => window.setTimeout(resolve, 40))
      }
      return false
    },
    [getCurrentSectionContext, viewRef],
  )

  const advanceToAdjacentSection = useCallback(
    async (direction: 1 | -1, landAtEnd: boolean, autoPlay: boolean): Promise<boolean> => {
      if (advancingRef.current) return false
      advancingRef.current = true
      const startToken = sessionTokenRef.current
      try {
        for (let attempt = 0; attempt < MAX_EMPTY_SECTION_SKIPS; attempt += 1) {
          if (sessionTokenRef.current !== startToken && autoPlay) return false
          const moved = await waitForNextSection(
            sectionDocRef.current,
            sectionIndexRef.current,
            direction,
          )
          if (!moved) return false
          if (sessionTokenRef.current !== startToken && autoPlay) return false

          const loaded = loadSectionSegments()
          if (!loaded || loaded.segments.length === 0) {
            continue
          }
          await ensureVoicesLoaded(loaded.language)
          const targetIdx = landAtEnd ? loaded.segments.length - 1 : 0
          if (autoPlay) {
            await speakFromIndex(targetIdx)
          } else {
            pausedDirtyRef.current = true
            activeIndexRef.current = targetIdx
            setActiveIndex(targetIdx)
            setCurrentText(loaded.segments[targetIdx].text)
            applyHighlight(loaded.segments[targetIdx], true)
          }
          return true
        }
        return false
      } finally {
        advancingRef.current = false
      }
    },
    [applyHighlight, ensureVoicesLoaded, loadSectionSegments, speakFromIndex, waitForNextSection],
  )

  const start = useCallback(
    async (selectionRange?: Range | null) => {
      const engine = engineRef.current
      if (!engine || !engine.isSupported()) {
        toast.error(t('reader.tts.unsupported'))
        return
      }

      let loaded = loadSectionSegments()
      if (!loaded || loaded.segments.length === 0) {
        // Try advancing past a cover or full-page illustration.
        for (let i = 0; i < MAX_EMPTY_SECTION_SKIPS; i += 1) {
          const moved = await waitForNextSection(
            sectionDocRef.current,
            sectionIndexRef.current,
            1,
          )
          if (!moved) break
          loaded = loadSectionSegments()
          if (loaded && loaded.segments.length > 0) break
        }
      }

      if (!loaded || loaded.segments.length === 0) {
        toast.info(t('reader.tts.noReadableText'))
        return
      }

      await ensureVoicesLoaded(loaded.language)

      const frame = loaded.ctx.doc.defaultView?.frameElement as HTMLElement | null
      const startIdx = findStartSegmentIndex(loaded.segments, {
        doc: loaded.ctx.doc,
        selectionRange,
        locationRange: selectionRange ? null : viewRef.current?.lastLocation?.range ?? null,
        viewportRect: hostRef.current?.getBoundingClientRect() ?? null,
        frameRect: frame?.getBoundingClientRect() ?? null,
      })

      await speakFromIndex(Math.max(0, startIdx))
    },
    [ensureVoicesLoaded, hostRef, loadSectionSegments, speakFromIndex, viewRef, waitForNextSection],
  )

  const pause = useCallback(async () => {
    if (statusRef.current !== 'playing') return
    setStatusSync('paused')
    try {
      await engineRef.current?.pause()
      await engineRef.current?.updateMetadata({
        title: titleRef.current,
        subtitle: chapterRef.current || undefined,
        author: authorRef.current,
        playing: false,
        rate: rateRef.current,
      })
    } catch {
      // Ignore pause errors.
    }
  }, [setStatusSync])

  const resume = useCallback(async () => {
    if (statusRef.current !== 'paused') return
    const idx = activeIndexRef.current
    if (idx < 0 || idx >= segmentsRef.current.length) {
      await start()
      return
    }
    if (pausedDirtyRef.current) {
      await speakFromIndex(idx)
      return
    }
    setStatusSync('playing')
    applyHighlight(segmentsRef.current[idx], true)
    try {
      await engineRef.current?.resume()
      await engineRef.current?.updateMetadata({
        title: titleRef.current,
        subtitle: chapterRef.current || undefined,
        author: authorRef.current,
        playing: true,
        rate: rateRef.current,
      })
    } catch {
      // Fallback: restart from paused sentence.
      await speakFromIndex(idx)
    }
  }, [applyHighlight, setStatusSync, speakFromIndex, start])

  const toggle = useCallback(async () => {
    if (statusRef.current === 'playing') {
      await pause()
    } else if (statusRef.current === 'paused') {
      await resume()
    } else {
      await start()
    }
  }, [pause, resume, start])

  const stepSentence = useCallback(
    async (delta: 1 | -1) => {
      if (statusRef.current === 'idle') return
      const wasPlaying = statusRef.current === 'playing'
      const nextIdx = activeIndexRef.current + delta
      if (nextIdx >= 0 && nextIdx < segmentsRef.current.length) {
        if (wasPlaying) {
          await speakFromIndex(nextIdx)
        } else {
          sessionTokenRef.current += 1
          pausedDirtyRef.current = true
          utteranceToSegmentRef.current.clear()
          activeIndexRef.current = nextIdx
          setActiveIndex(nextIdx)
          setCurrentText(segmentsRef.current[nextIdx].text)
          applyHighlight(segmentsRef.current[nextIdx], true)
          await engineRef.current?.pause().catch(() => {})
        }
        return
      }

      const moved = await advanceToAdjacentSection(delta, delta === -1, wasPlaying)
      if (!moved && delta === 1 && wasPlaying) {
        toast.info(t('reader.tts.finishedBook'))
        await stopInternal()
      }
    },
    [advanceToAdjacentSection, applyHighlight, speakFromIndex, stopInternal],
  )

  const prev = useCallback(() => stepSentence(-1), [stepSentence])
  const next = useCallback(() => stepSentence(1), [stepSentence])

  const setRate = useCallback(
    (nextRate: number) => {
      const clamped = clampTtsRate(nextRate)
      if (clamped === rateRef.current) return
      rateRef.current = clamped
      onRateChange(clamped)
      if (statusRef.current === 'playing' && activeIndexRef.current >= 0) {
        void speakFromIndex(activeIndexRef.current)
      } else if (statusRef.current === 'paused') {
        pausedDirtyRef.current = true
        void engineRef.current?.updateMetadata({
          title: titleRef.current,
          subtitle: chapterRef.current || undefined,
          author: authorRef.current,
          playing: false,
          rate: clamped,
        })
      }
    },
    [onRateChange, speakFromIndex],
  )

  const selectVoice = useCallback(
    (nextVoiceId: string) => {
      voiceIdRef.current = nextVoiceId
      setVoiceId(nextVoiceId)
      writePreferredTtsVoice(nextVoiceId, langRef.current)
      if (statusRef.current === 'playing' && activeIndexRef.current >= 0) {
        void speakFromIndex(activeIndexRef.current)
      } else if (statusRef.current === 'paused') {
        pausedDirtyRef.current = true
      }
    },
    [speakFromIndex],
  )

  const setSleepTimer = useCallback((mode: SleepTimerMode) => {
    sleepTimerRef.current = mode
    setSleepTimerState(mode)
    if (mode === 'off' || mode === 'chapter') {
      sleepEndsAtRef.current = null
      setSleepRemainingSeconds(null)
    } else {
      const minutes = Number(mode)
      const seconds = minutes * 60
      sleepEndsAtRef.current = Date.now() + seconds * 1000
      setSleepRemainingSeconds(seconds)
    }
  }, [])

  // Handle engine events (utterance lifecycle + lock-screen/notification remote controls).
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    const unsub = engine.subscribe((event: TtsEngineEvent) => {
      switch (event.type) {
        case 'start': {
          const entry = utteranceToSegmentRef.current.get(event.utteranceId)
          if (!entry || entry.token !== sessionTokenRef.current) return
          activeIndexRef.current = entry.segmentIndex
          setActiveIndex(entry.segmentIndex)
          const seg = segmentsRef.current[entry.segmentIndex]
          if (seg) {
            setCurrentText(seg.text)
            applyHighlight(seg, true)
          }
          setStatusSync('playing')
          break
        }

        case 'finish': {
          const entry = utteranceToSegmentRef.current.get(event.utteranceId)
          utteranceToSegmentRef.current.delete(event.utteranceId)
          if (!entry || entry.token !== sessionTokenRef.current) return
          if (statusRef.current !== 'playing') return

          // Check wall-clock sleep timer (accurate even if background timers were throttled).
          if (sleepEndsAtRef.current !== null && Date.now() >= sleepEndsAtRef.current) {
            toast.info(t('reader.tts.sleepTimerEnded'))
            void stopInternal()
            return
          }

          const nextIdx = entry.segmentIndex + 1
          const total = segmentsRef.current.length
          if (nextIdx < total) {
            if (engine.isNative) {
              // Top up lookahead queue so background playback never hits an empty queue.
              const lookaheadTarget = Math.min(total - 1, nextIdx + NATIVE_LOOKAHEAD)
              for (let q = queuedUpToRef.current + 1; q <= lookaheadTarget; q += 1) {
                void enqueueSegment(q, entry.token, true)
              }
            } else {
              activeIndexRef.current = nextIdx
              setActiveIndex(nextIdx)
              setCurrentText(segmentsRef.current[nextIdx].text)
              applyHighlight(segmentsRef.current[nextIdx], true)
              void enqueueSegment(nextIdx, entry.token, false)
            }
          } else {
            // Reached end of section/chapter.
            if (sleepTimerRef.current === 'chapter') {
              toast.info(t('reader.tts.sleepTimerEnded'))
              void stopInternal()
              return
            }
            void advanceToAdjacentSection(1, false, true).then((moved) => {
              if (!moved && sessionTokenRef.current === entry.token) {
                toast.info(t('reader.tts.finishedBook'))
                void stopInternal()
              }
            })
          }
          break
        }

        case 'cancel': {
          utteranceToSegmentRef.current.delete(event.utteranceId)
          break
        }

        case 'pause': {
          if (statusRef.current === 'playing') {
            setStatusSync('paused')
          }
          break
        }

        case 'resume': {
          if (statusRef.current === 'paused') {
            setStatusSync('playing')
          }
          break
        }

        case 'error': {
          if (event.utteranceId) {
            const entry = utteranceToSegmentRef.current.get(event.utteranceId)
            utteranceToSegmentRef.current.delete(event.utteranceId)
            if (entry && entry.token !== sessionTokenRef.current) return
          }
          if (statusRef.current === 'playing') {
            toast.error(t('reader.tts.playbackFailed'))
            void stopInternal(false)
          }
          break
        }

        case 'remotePlay':
          void resume()
          break
        case 'remotePause':
          void pause()
          break
        case 'remoteToggle':
          void toggle()
          break
        case 'remoteNext':
          void next()
          break
        case 'remotePrev':
          void prev()
          break
        case 'remoteStop':
          void stopInternal()
          break
      }
    })
    return unsub
  }, [
    advanceToAdjacentSection,
    applyHighlight,
    enqueueSegment,
    next,
    pause,
    prev,
    resume,
    setStatusSync,
    stopInternal,
    toggle,
  ])

  // Update lock-screen / notification metadata when chapter or title changes during playback.
  useEffect(() => {
    if (status === 'idle') return
    void engineRef.current?.updateMetadata({
      title,
      subtitle: chapter || undefined,
      author: author ?? undefined,
      playing: status === 'playing',
      rate,
    })
  }, [author, chapter, rate, status, title])

  // Sleep timer UI countdown + auto-stop while foregrounded.
  useEffect(() => {
    if (status === 'idle' || sleepTimer === 'off' || sleepTimer === 'chapter') return
    const tick = () => {
      const endsAt = sleepEndsAtRef.current
      if (endsAt === null) return
      const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))
      setSleepRemainingSeconds(remaining)
      if (remaining <= 0) {
        toast.info(t('reader.tts.sleepTimerEnded'))
        void stopInternal()
      }
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [sleepTimer, status, stopInternal])

  // Stop cleanly when switching books or closing the reader.
  useEffect(() => {
    return () => {
      void stopInternal()
    }
  }, [bookId, stopInternal])

  // Dispose engine on unmount.
  useEffect(() => {
    const engine = engineRef.current
    return () => {
      engine?.dispose()
    }
  }, [])

  return {
    status,
    active: status !== 'idle',
    supported: engineRef.current.isSupported(),
    voices,
    voiceId,
    detectedLang,
    rate,
    sleepTimer,
    sleepRemainingSeconds,
    currentText,
    activeIndex,
    totalSegments,
    start,
    toggle,
    pause,
    resume,
    stop: () => stopInternal(),
    prev,
    next,
    setRate,
    selectVoice,
    setSleepTimer,
    redrawHighlight,
  }
}
