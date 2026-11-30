import { useEffect, useState } from 'react'
import { api, type Book } from '../api'

type CoverPalette = {
  cloth: string
  accent: string
}

const COVER_PALETTES: CoverPalette[] = [
  { cloth: 'bg-[#c46b4b]', accent: 'bg-[#9c492c]' }, // 陶土橘红
  { cloth: 'bg-[#5c7a6b]', accent: 'bg-[#3e574a]' }, // 鼠尾草绿
  { cloth: 'bg-[#526f8a]', accent: 'bg-[#364d63]' }, // 雾霾蓝
  { cloth: 'bg-[#b38652]', accent: 'bg-[#875f32]' }, // 暖赭驼
  { cloth: 'bg-[#7d6278]', accent: 'bg-[#594255]' }, // 烟紫藕荷
  { cloth: 'bg-[#456c70]', accent: 'bg-[#2c4a4e]' }, // 松烟青
  { cloth: 'bg-[#965056]', accent: 'bg-[#6e353a]' }, // 砖红绛
  { cloth: 'bg-[#737a52]', accent: 'bg-[#515737]' }, // 橄榄苔
  { cloth: 'bg-[#4a5d80]', accent: 'bg-[#31405c]' }, // 群青靛
  { cloth: 'bg-[#8c7a6b]', accent: 'bg-[#665649]' }, // 燕麦灰褐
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
      if (oldestUrl) URL.revokeObjectURL(oldestUrl)
      coverCache.delete(oldestKey)
    }
  }
  coverCache.set(key, value)
}

function hashString(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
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
  const hasCoverPath = Boolean(book.coverPath)
  const cacheKey = `${book.id}:${book.coverPath ?? ''}`
  const cached = hasCoverPath ? coverCache.get(cacheKey) : null

  const [status, setStatus] = useState<'loading' | 'loaded' | 'empty'>(() => {
    if (!hasCoverPath) return 'empty'
    if (cached === undefined) return 'loading'
    return cached ? 'loaded' : 'empty'
  })
  const [url, setUrl] = useState<string | null>(() => (cached ? cached : null))
  const [imageReady, setImageReady] = useState(() => Boolean(cached))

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
      setImageReady(Boolean(hit))
      setStatus(hit ? 'loaded' : 'empty')
      return
    }

    let cancelled = false
    setStatus('loading')
    setUrl(null)
    setImageReady(false)

    void api
      .bookCover(book.id)
      .then((bytes) => {
        if (cancelled) return
        if (bytes.byteLength === 0) {
          setCachedCover(cacheKey, null)
          setUrl(null)
          setStatus('empty')
          return
        }
        const objectUrl = URL.createObjectURL(new Blob([bytes]))
        setCachedCover(cacheKey, objectUrl)
        setUrl(objectUrl)
        setStatus('loaded')
      })
      .catch(() => {
        if (cancelled) return
        setCachedCover(cacheKey, null)
        setUrl(null)
        setStatus('empty')
      })

    return () => {
      cancelled = true
    }
  }, [book.id, cacheKey, hasCoverPath])

  if (status === 'loaded' && url) {
    return (
      <div className="relative size-full overflow-hidden bg-muted/70">
        <img
          src={url}
          alt=""
          onLoad={() => setImageReady(true)}
          className={`size-full object-cover transition-opacity duration-300 ${
            imageReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
        {/* Subtle physical book spine crease & paper edge sheen */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/20 via-black/6 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 left-[7px] w-px bg-white/25" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-px bg-white/30 dark:bg-white/12" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/30 dark:bg-white/12" />
      </div>
    )
  }

  if (status === 'loading') {
    return <div className="size-full animate-pulse bg-muted/70" />
  }

  const palette = COVER_PALETTES[hashString(`${book.id}:${book.title}`) % COVER_PALETTES.length]
  const displayTitle = book.title.trim() || '未命名书籍'
  const firstChar = Array.from(displayTitle)[0] ?? '书'

  if (compact) {
    return (
      <div
        className={`relative flex size-full flex-col justify-center overflow-hidden ${palette.cloth} select-none`}
      >
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/12 via-transparent to-black/18" />
        <div className="relative flex items-center justify-center bg-[#faf6ee] py-1 pl-1 shadow-2xs">
          <span className="font-serif text-[11px] font-semibold leading-none text-[#24201c]">
            {firstChar}
          </span>
        </div>
        {/* Book spine crease */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/25 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 left-1.5 w-px bg-white/25" />
      </div>
    )
  }

  return (
    <div
      className={`relative flex size-full flex-col overflow-hidden ${palette.cloth} select-none`}
    >
      {/* Subtle paper-cloth lighting */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/12 via-transparent to-black/18" />

      {/* Top cloth band (keeps top-right clear for hover actions / selection badge) */}
      <div className="h-[12%] shrink-0" />

      {/* Classic Penguin-inspired cream title band (fixed height keeps a whole row aligned) */}
      <div className="relative z-0 flex h-[56%] shrink-0 flex-col justify-between overflow-hidden border-y border-black/10 bg-[#faf6ee] py-2.5 pr-2.5 pl-4 shadow-xs">
        <div>
          <div className={`mb-2 h-[2px] w-5 rounded-full ${palette.accent}`} />
          <p className="font-serif text-[16px] font-bold leading-[1.28] tracking-tight text-[#24201c] line-clamp-3 break-words">
            {displayTitle}
          </p>
        </div>

        <p className="mt-1.5 truncate text-[10px] font-medium text-[#6f6559]">
          {book.author?.trim() || '未知作者'}
        </p>
      </div>

      {/* Bottom cloth band */}
      <div className="relative z-0 flex flex-1 items-end justify-between pb-2.5 pr-2.5 pl-4.5">
        <span className="font-mono text-[9px] font-medium uppercase tracking-[0.16em] text-white/70">
          {formatLabel(book.mediaType)}
        </span>
      </div>

      {/* Book spine crease & outer page edge layered over the band for realistic physical depth */}
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-2.5 bg-gradient-to-r from-black/22 via-black/8 to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 left-2.5 z-10 w-px bg-white/28" />
      <div className="pointer-events-none absolute inset-y-0 left-[11px] z-10 w-px bg-black/10" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-px bg-white/28" />
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-px bg-white/25" />
    </div>
  )
}
