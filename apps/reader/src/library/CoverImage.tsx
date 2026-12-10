import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, type Book } from '../api'
import { useI18n } from '../i18n'

type CoverPalette = {
  cloth: string
  accent: string
}

const COVER_PALETTES: CoverPalette[] = [
  { cloth: 'bg-[#7389a1]', accent: 'bg-[#516880]' }, // 雾霾蓝
  { cloth: 'bg-[#6f9094]', accent: 'bg-[#4f6f73]' }, // 青瓷灰
  { cloth: 'bg-[#779287]', accent: 'bg-[#567065]' }, // 鼠尾草灰绿
  { cloth: 'bg-[#867c96]', accent: 'bg-[#655b75]' }, // 烟薰紫灰
  { cloth: 'bg-[#6c7d99]', accent: 'bg-[#4e5e78]' }, // 海盐靛
  { cloth: 'bg-[#7f8a94]', accent: 'bg-[#5d6873]' }, // 苍岩灰
  { cloth: 'bg-[#947d88]', accent: 'bg-[#735c67]' }, // 藕荷灰粉
  { cloth: 'bg-[#6c868f]', accent: 'bg-[#4d6670]' }, // 松烟灰青
]

const MAX_CACHE_ENTRIES = 300
const coverCache = new Map<string, string | null>()

function setCachedCover(key: string, value: string | null) {
  if (coverCache.has(key)) {
    coverCache.delete(key)
  } else if (coverCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = coverCache.keys().next().value
    if (oldestKey !== undefined) {
      const oldestUrl = coverCache.get(oldestKey)
      if (oldestUrl && oldestUrl.startsWith('blob:')) URL.revokeObjectURL(oldestUrl)
      coverCache.delete(oldestKey)
    }
  }
  coverCache.set(key, value)
}

function tryAssetCoverUrl(coverPath: string): string | null {
  try {
    const url = api.bookFileUrl(coverPath)
    return url || null
  } catch {
    return null
  }
}

function hashString(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function compactMicroLabel(title: string, fallback: string): string {
  const trimmed = title.trim()
  if (!trimmed) return fallback
  const cleaned = trimmed
    .replace(/^[\s《〈「『【\[（("“‘'·\-—]+/, '')
    .replace(/[\s》〉」』】\]）)"”’']+$/g, '')
    .trim()
  const chars = Array.from(cleaned || trimmed)
  return chars.slice(0, 2).join('') || fallback
}

const formatLabel = (mediaType: string) => {
  const lower = mediaType.toLowerCase()
  if (lower.includes('pdf')) return 'PDF'
  if (lower.includes('text/plain') || lower.includes('txt')) return 'TXT'
  if (lower.includes('mobi') || lower.includes('mobipocket')) return 'MOBI'
  if (lower.includes('azw')) return 'AZW3'
  if (lower.includes('fb2') || lower.includes('fictionbook')) return 'FB2'
  return 'EPUB'
}

export function CoverImage({ book, compact = false }: { book: Book; compact?: boolean }) {
  const { t } = useI18n()
  const coverPath = book.coverPath?.trim() ?? ''
  const hasCoverPath = Boolean(coverPath)
  const cacheKey = `${book.id}:${coverPath}`
  const cached = hasCoverPath ? coverCache.get(cacheKey) : null
  const containerRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const mountedRef = useRef(true)
  const activeKeyRef = useRef(cacheKey)
  activeKeyRef.current = cacheKey

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const [visible, setVisible] = useState(
    () => !hasCoverPath || cached !== undefined || typeof IntersectionObserver === 'undefined',
  )
  const [status, setStatus] = useState<'loading' | 'loaded' | 'empty'>(() => {
    if (!hasCoverPath) return 'empty'
    if (cached === undefined) return 'loading'
    return cached ? 'loaded' : 'empty'
  })
  const [url, setUrl] = useState<string | null>(() => (cached ? cached : null))
  const [sourceKind, setSourceKind] = useState<'asset' | 'ipc'>(() =>
    cached && cached.startsWith('blob:') ? 'ipc' : 'asset',
  )
  const [imageReady, setImageReady] = useState(() => Boolean(cached))
  const [animateReveal, setAnimateReveal] = useState(() => !cached)

  useEffect(() => {
    if (visible || !hasCoverPath) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const element = containerRef.current
    if (!element) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '900px 0px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [visible, hasCoverPath, cacheKey])

  const loadViaIpc = (targetKey: string, bookId: string, isCancelled: () => boolean) => {
    setSourceKind('ipc')
    setStatus('loading')
    setUrl(null)
    setImageReady(false)
    setAnimateReveal(true)

    void api
      .bookCover(bookId)
      .then((bytes) => {
        if (isCancelled() || activeKeyRef.current !== targetKey) return
        if (bytes.byteLength === 0) {
          setCachedCover(targetKey, null)
          setUrl(null)
          setStatus('empty')
          return
        }
        const objectUrl = URL.createObjectURL(new Blob([bytes]))
        setCachedCover(targetKey, objectUrl)
        setUrl(objectUrl)
        setStatus('loaded')
      })
      .catch(() => {
        if (isCancelled() || activeKeyRef.current !== targetKey) return
        setCachedCover(targetKey, null)
        setUrl(null)
        setStatus('empty')
      })
  }

  useEffect(() => {
    if (!hasCoverPath) {
      setUrl(null)
      setImageReady(false)
      setStatus('empty')
      return
    }

    const hit = coverCache.get(cacheKey)
    if (hit !== undefined) {
      setUrl(hit)
      setSourceKind(hit && hit.startsWith('blob:') ? 'ipc' : 'asset')
      setImageReady(Boolean(hit))
      setAnimateReveal(false)
      setStatus(hit ? 'loaded' : 'empty')
      return
    }

    if (!visible) {
      setStatus('loading')
      setUrl(null)
      setImageReady(false)
      setAnimateReveal(true)
      return
    }

    let cancelled = false
    const assetUrl = tryAssetCoverUrl(coverPath)
    if (assetUrl) {
      setSourceKind('asset')
      setUrl(assetUrl)
      setImageReady(false)
      setAnimateReveal(true)
      setStatus('loaded')
      return () => {
        cancelled = true
      }
    }

    loadViaIpc(cacheKey, book.id, () => cancelled)
    return () => {
      cancelled = true
    }
  }, [book.id, cacheKey, coverPath, hasCoverPath, visible])

  useLayoutEffect(() => {
    if (status !== 'loaded' || !url || imageReady) return
    const img = imgRef.current
    if (img && img.complete && img.naturalWidth > 0) {
      setCachedCover(cacheKey, url)
      setAnimateReveal(false)
      setImageReady(true)
    }
  }, [cacheKey, imageReady, status, url])

  if (status === 'loaded' && url) {
    return (
      <div ref={containerRef} className="relative size-full overflow-hidden bg-muted/60">
        <img
          ref={imgRef}
          src={url}
          alt=""
          draggable={false}
          onLoad={() => {
            if (activeKeyRef.current === cacheKey) {
              setCachedCover(cacheKey, url)
              setImageReady(true)
            }
          }}
          onError={() => {
            if (activeKeyRef.current !== cacheKey) return
            if (sourceKind === 'asset') {
              loadViaIpc(cacheKey, book.id, () => !mountedRef.current)
              return
            }
            setCachedCover(cacheKey, null)
            setUrl(null)
            setImageReady(false)
            setStatus('empty')
          }}
          className={`size-full object-cover ${
            animateReveal ? 'transition-opacity duration-150' : ''
          } ${imageReady ? 'opacity-100' : 'opacity-0'}`}
        />
        {/* Subtle physical book spine crease (avoid horizontal 1px hairlines that shimmer during vertical scroll) */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/18 via-black/5 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 left-[7px] w-px bg-white/15" />
      </div>
    )
  }

  if (status === 'loading') {
    return <div ref={containerRef} className="size-full bg-muted/60" />
  }

  const palette = COVER_PALETTES[hashString(`${book.id}:${book.title}`) % COVER_PALETTES.length]
  const displayTitle = book.title.trim() || t('library.untitledBook')

  if (compact) {
    const microLabel = compactMicroLabel(displayTitle, t('library.bookInitialFallback'))
    return (
      <div
        className={`@container relative flex size-full flex-col overflow-hidden ${palette.cloth} select-none`}
      >
        {/* Subtle paper-cloth lighting */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/14 via-transparent to-slate-950/12" />

        {/* Top cloth band */}
        <div className="h-[12%] shrink-0" />

        {/* Miniature Penguin-inspired neutral paper title band */}
        <div className="relative z-0 flex h-[58%] shrink-0 flex-col justify-center overflow-hidden border-y border-slate-900/[0.07] bg-[#f7f9fb] px-0.5 shadow-2xs @min-[24px]:py-0.5 @min-[24px]:pr-0.5 @min-[24px]:pl-1.5 @min-[32px]:pr-1 @min-[38px]:py-1 @min-[38px]:pl-2 @min-[60px]:justify-start @min-[60px]:pr-1.5 @min-[60px]:pl-2.5 @min-[64px]:py-1.5">
          <div
            className={`mb-1 hidden h-[1.5px] w-2.5 shrink-0 rounded-full @min-[60px]:block ${palette.accent}`}
          />
          {/* Ultra-small thumbnails (<24px): crisp 2-char label without cramped ellipsis */}
          <span className="block text-center font-serif text-[6.5px] font-bold leading-none tracking-tighter text-[#1e2530] whitespace-nowrap @min-[24px]:hidden">
            {microLabel}
          </span>
          {/* Small to medium thumbnails (>=24px): multi-line title scaling with cover width */}
          <div className="hidden min-w-0 @min-[24px]:block">
            <p className="font-serif text-[7px] font-bold leading-[1.15] tracking-tight text-[#1e2530] [overflow-wrap:anywhere] line-clamp-2 @min-[32px]:text-[8px] @min-[32px]:leading-[1.18] @min-[38px]:text-[8.5px] @min-[38px]:leading-[1.2] @min-[48px]:text-[9px] @min-[48px]:leading-[1.22] @min-[48px]:line-clamp-3 @min-[60px]:text-[10px] @min-[60px]:leading-[1.25]">
              {displayTitle}
            </p>
          </div>
        </div>

        {/* Bottom cloth band */}
        <div className="flex-1" />

        {/* Book spine crease */}
        <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-0.5 bg-gradient-to-r from-slate-950/20 to-transparent @min-[24px]:w-1 @min-[60px]:w-1.5" />
        <div className="pointer-events-none absolute inset-y-0 left-0.5 z-10 w-px bg-white/25 @min-[24px]:left-1 @min-[60px]:left-1.5" />
      </div>
    )
  }

  return (
    <div
      className={`relative flex size-full flex-col overflow-hidden ${palette.cloth} select-none`}
    >
      {/* Subtle paper-cloth lighting */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/14 via-transparent to-slate-950/12" />

      {/* Top cloth band (keeps top-right clear for hover actions / selection badge) */}
      <div className="h-[12%] shrink-0" />

      {/* Classic Penguin-inspired neutral paper title band (fixed height keeps a whole row aligned) */}
      <div className="relative z-0 flex h-[56%] shrink-0 flex-col justify-between overflow-hidden border-y border-slate-900/[0.07] bg-[#f7f9fb] py-2 pr-2 pl-3.5 shadow-2xs">
        <div>
          <div className={`mb-1.5 h-[2px] w-4 rounded-full ${palette.accent}`} />
          <p className="font-serif text-[13.5px] font-bold leading-[1.28] tracking-tight text-[#1e2530] line-clamp-3 break-words">
            {displayTitle}
          </p>
        </div>

        <p className="mt-1 truncate text-[10px] font-medium text-[#5c6675]">
          {book.author?.trim() || t('common.unknownAuthor')}
        </p>
      </div>

      {/* Bottom cloth band */}
      <div className="relative z-0 flex flex-1 items-end justify-between pb-2 pr-2 pl-3.5">
        <span className="font-mono text-[9px] font-medium uppercase tracking-[0.16em] text-white/80">
          {formatLabel(book.mediaType)}
        </span>
      </div>

      {/* Book spine crease layered over the band without horizontal 1px shimmer lines */}
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-2.5 bg-gradient-to-r from-slate-950/16 via-slate-950/5 to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 left-2.5 z-10 w-px bg-white/22" />
    </div>
  )
}
