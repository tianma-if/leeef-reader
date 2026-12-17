import { useEffect, useState } from 'react'
import { BookOpen } from 'lucide-react'
import { api } from '../api'
import { cn } from '@/lib/utils'

const MAX_BLOB_CACHE = 160
const blobUrlCache = new Map<string, string | null>()
const inflightCoverLoads = new Map<string, Promise<string | null>>()

function cacheKey(sourceId: string, url: string) {
  return `${sourceId}\n${url}`
}

function setCachedCover(key: string, value: string | null) {
  if (blobUrlCache.has(key)) {
    blobUrlCache.delete(key)
  } else if (blobUrlCache.size >= MAX_BLOB_CACHE) {
    const oldestKey = blobUrlCache.keys().next().value
    if (oldestKey !== undefined) {
      const oldestUrl = blobUrlCache.get(oldestKey)
      if (oldestUrl) URL.revokeObjectURL(oldestUrl)
      blobUrlCache.delete(oldestKey)
    }
  }
  blobUrlCache.set(key, value)
}

async function loadNetworkCover(sourceId: string, url: string): Promise<string | null> {
  const key = cacheKey(sourceId, url)
  if (blobUrlCache.has(key)) {
    return blobUrlCache.get(key) ?? null
  }
  const existing = inflightCoverLoads.get(key)
  if (existing) return existing

  const promise = api
    .networkLibraryCover(sourceId, url)
    .then((bytes) => {
      if (!bytes.length) {
        setCachedCover(key, null)
        return null
      }
      const objectUrl = URL.createObjectURL(new Blob([bytes]))
      setCachedCover(key, objectUrl)
      return objectUrl
    })
    .catch(() => {
      setCachedCover(key, null)
      return null
    })
    .finally(() => {
      inflightCoverLoads.delete(key)
    })

  inflightCoverLoads.set(key, promise)
  return promise
}

type Props = {
  sourceId: string
  url?: string | null
  title: string
  author?: string | null
  formatLabel?: string | null
  compact?: boolean
  className?: string
}

export function NetworkLibraryCover({
  sourceId,
  url,
  title,
  author,
  formatLabel,
  compact = false,
  className,
}: Props) {
  const normalizedUrl = url?.trim() || null
  const key = normalizedUrl ? cacheKey(sourceId, normalizedUrl) : null
  const [src, setSrc] = useState<string | null>(() =>
    key && blobUrlCache.has(key) ? (blobUrlCache.get(key) ?? null) : null,
  )

  useEffect(() => {
    if (!normalizedUrl) {
      setSrc(null)
      return
    }
    const currentKey = cacheKey(sourceId, normalizedUrl)
    if (blobUrlCache.has(currentKey)) {
      setSrc(blobUrlCache.get(currentKey) ?? null)
      return
    }
    let cancelled = false
    setSrc(null)
    void loadNetworkCover(sourceId, normalizedUrl).then((resolved) => {
      if (!cancelled) setSrc(resolved)
    })
    return () => {
      cancelled = true
    }
  }, [sourceId, normalizedUrl])

  if (src) {
    return (
      <div
        className={cn(
          'relative overflow-hidden rounded-lg border border-border/60 bg-muted/40 shadow-xs',
          compact ? 'aspect-[2/3] w-11 shrink-0' : 'aspect-[2/3] w-full',
          className,
        )}
      >
        <img
          src={src}
          alt={title}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
          onError={() => setSrc(null)}
        />
      </div>
    )
  }

  return (
    <div
      className={cn(
        'relative flex flex-col justify-between overflow-hidden rounded-lg border border-border/70 bg-gradient-to-br from-muted/85 via-muted/45 to-accent/60 text-foreground shadow-xs',
        compact ? 'aspect-[2/3] w-11 shrink-0 items-center justify-center p-1' : 'aspect-[2/3] w-full p-3',
        className,
      )}
    >
      {compact ? (
        <span className="flex flex-col items-center gap-0.5 text-muted-foreground">
          <BookOpen className="size-3.5" />
          {formatLabel ? (
            <span className="text-[9px] font-medium tracking-tight">{formatLabel}</span>
          ) : null}
        </span>
      ) : (
        <>
          <div className="flex items-center justify-between gap-1">
            <BookOpen className="size-3.5 text-muted-foreground/80" />
            {formatLabel ? (
              <span className="rounded bg-background/75 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {formatLabel}
              </span>
            ) : null}
          </div>
          <div className="space-y-1">
            <p className="line-clamp-3 font-heading text-xs font-semibold leading-snug text-foreground">
              {title}
            </p>
            {author ? (
              <p className="line-clamp-1 text-[11px] text-muted-foreground">{author}</p>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
