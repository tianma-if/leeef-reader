import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  BookCheck,
  BookOpen,
  Calendar,
  Clock,
  Flame,
  TrendingUp,
} from 'lucide-react'
import { isMacOS, type Book, type Session } from '../api'
import { useAndroidBackHandler } from '../lib/androidBack'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { buildReadingHeatmap, countReadingDays } from './readingDays'
import { useLibraryRefresh } from '../lib/useLibraryRefresh'
import { fetchBooks, readLibrarySnapshot } from '../library/libraryCache'
import { fetchSessions, readCachedSessions } from '../lib/runtimeCache'
import { CoverImage } from '../library/CoverImage'
import { cn } from '@/lib/utils'

type Props = {
  onBack?: () => void
  onOpenBook?: (bookId: string) => void
}

const HEATMAP_LEVEL_CLASS = [
  'bg-muted/75',
  'bg-primary/25',
  'bg-primary/45',
  'bg-primary/70',
  'bg-primary',
] as const

const WEEKDAY_LABELS = ['一', '', '三', '', '五', '', '日'] as const

export function StatsScreen({ onBack, onOpenBook }: Props = {}) {
  const [initialSessions] = useState(() => readCachedSessions())
  const [sessions, setSessions] = useState<Session[]>(() => initialSessions ?? [])
  const [books, setBooks] = useState<Book[]>(() => readLibrarySnapshot()?.books ?? [])
  const [loaded, setLoaded] = useState(() => initialSessions !== null)
  const macDesktop = isMacOS()

  useAndroidBackHandler(Boolean(onBack), () => {
    onBack?.()
  })

  useEffect(() => {
    if (!onBack) return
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
      onBack()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onBack])

  useEffect(() => {
    let active = true
    void Promise.all([fetchSessions({ force: true }), fetchBooks()])
      .then(([nextSessions, nextBooks]) => {
        if (!active) return
        setSessions(nextSessions)
        setBooks(nextBooks)
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoaded(true)
      })
    return () => {
      active = false
    }
  }, [])

  useLibraryRefresh(async () => {
    const [nextSessions, nextBooks] = await Promise.all([
      fetchSessions({ force: true }),
      fetchBooks({ force: true }),
    ])
    setSessions(nextSessions)
    setBooks(nextBooks)
    setLoaded(true)
  })

  const booksById = useMemo(() => new Map(books.map((book) => [book.id, book])), [books])
  const totalSeconds = sessions.reduce((sum, item) => sum + item.durationSeconds, 0)
  const totalMinutes = Math.round(totalSeconds / 60)
  const totalHours = (totalMinutes / 60).toFixed(1)
  const days = countReadingDays(sessions)
  const finishedBooks = books.filter((book) => book.progress >= 0.999).length
  const readingBooks = books.filter((b) => b.progress > 0.01 && b.progress < 0.999).length

  const heatmap = useMemo(() => buildReadingHeatmap(sessions, 16), [sessions])

  const byBook = useMemo(() => {
    const map = new Map<string, number>()
    for (const session of sessions) {
      map.set(session.bookId, (map.get(session.bookId) ?? 0) + session.durationSeconds)
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([id, seconds]) => {
        const book = booksById.get(id)
        return {
          id,
          book,
          title: book?.title ?? id,
          author: book?.author,
          seconds,
          minutes: Math.round(seconds / 60),
        }
      })
  }, [sessions, booksById])

  const maxBookSeconds = byBook[0]?.seconds || 1

  const cards = [
    {
      label: '累计阅读',
      value: totalHours,
      unit: '小时',
      subtext: `${totalMinutes} 分钟`,
      icon: Clock,
      iconBg: 'bg-highlight-gold/15 text-highlight-gold',
    },
    {
      label: '阅读天数',
      value: days,
      unit: '天',
      subtext: heatmap.currentStreak > 0 ? `连续 ${heatmap.currentStreak} 天` : '开启日常阅读',
      icon: Calendar,
      iconBg: 'bg-primary/12 text-primary',
    },
    {
      label: '书库藏书',
      value: books.length,
      unit: '本',
      subtext: `${readingBooks} 本在读`,
      icon: BookOpen,
      iconBg: 'bg-muted text-foreground/75',
    },
    {
      label: '已读完',
      value: finishedBooks,
      unit: '本',
      subtext: books.length > 0 ? `完读率 ${Math.round((finishedBooks / books.length) * 100)}%` : '0%',
      icon: BookCheck,
      iconBg: 'bg-primary/12 text-primary',
    },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div
          data-tauri-drag-region={macDesktop ? '' : undefined}
          className="sticky top-0 z-30 border-b border-black/[0.06] bg-background/72 shadow-[0_1px_12px_-4px_rgba(20,24,36,0.06),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/[0.08] dark:bg-background/68 dark:shadow-[0_1px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]"
        >
          <div
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className={cn(
              'mx-auto flex min-h-[58px] max-w-4xl items-center justify-between gap-3 px-5 py-2.5 md:px-8 md:py-3',
              macDesktop && 'pl-[5rem] lg:pl-8',
            )}
          >
            <header
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className="flex min-w-0 items-center gap-1"
            >
              {onBack ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
                    onClick={onBack}
                    aria-label="返回书架"
                  >
                    <ArrowLeft className="size-4" />
                    <span>书架</span>
                  </Button>
                  <span className="shrink-0 text-muted-foreground/50">/</span>
                </>
              ) : null}
              <h1
                data-tauri-drag-region={macDesktop ? '' : undefined}
                className="font-heading truncate text-lg font-semibold tracking-tight md:text-xl"
              >
                阅读统计
              </h1>
            </header>

            <div className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border/55 bg-card/85 px-3 py-1.5 text-xs text-foreground/80 shadow-2xs">
              <Flame className="size-3.5 fill-highlight-gold text-highlight-gold" />
              <span className="tabular-nums">
                {heatmap.currentStreak > 0
                  ? `连续阅读 ${heatmap.currentStreak} 天`
                  : days > 0
                    ? `累计阅读 ${days} 天`
                    : '开启第一天阅读'}
              </span>
            </div>
          </div>
        </div>

        <main className="mx-auto max-w-4xl px-5 pt-5 pb-10 md:px-8 md:pt-6">

      {/* Warm Metric Cards Grid */}
      <div className="mb-6 grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-border/55 bg-card/85 p-4 shadow-2xs transition-colors"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
                <span className={cn('grid size-7 place-items-center rounded-full', card.iconBg)}>
                  <Icon className="size-3.5" />
                </span>
              </div>
              <div className="flex items-baseline gap-1">
                {loaded ? (
                  <>
                    <span className="font-heading text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                      {card.value}
                    </span>
                    <span className="text-xs font-medium text-muted-foreground">{card.unit}</span>
                  </>
                ) : (
                  <Skeleton className="h-9 w-16 bg-muted/70" />
                )}
              </div>
              {loaded ? (
                <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">{card.subtext}</p>
              ) : (
                <Skeleton className="mt-1.5 h-3 w-20 bg-muted/55" />
              )}
            </div>
          )
        })}
      </div>

      {/* 16-Week Reading Heatmap */}
      <section className="mb-6 rounded-2xl border border-border/55 bg-card/85 p-5 shadow-2xs">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-heading text-base font-semibold tracking-tight">阅读足迹</h2>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              近 16 周共有 {heatmap.activeDays} 天留下阅读记录
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span>少</span>
            {HEATMAP_LEVEL_CLASS.map((cls, index) => (
              <span
                key={index}
                aria-hidden="true"
                className={cn('size-2.5 rounded-[3px]', cls)}
              />
            ))}
            <span>多</span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="inline-flex items-start gap-2">
            <div className="grid grid-rows-7 gap-1.5 pt-0.5 text-[10px] leading-none text-muted-foreground/75">
              {WEEKDAY_LABELS.map((label, index) => (
                <span key={index} className="grid h-3.5 items-center">
                  {label}
                </span>
              ))}
            </div>
            <div
              className="grid gap-1.5"
              style={{ gridTemplateColumns: `repeat(${heatmap.weeks.length}, minmax(0, 1fr))` }}
              role="img"
              aria-label={`近 16 周阅读热力图，共有 ${heatmap.activeDays} 天阅读记录`}
            >
              {heatmap.weeks.map((week, weekIndex) => (
                <div key={weekIndex} className="grid grid-rows-7 gap-1.5">
                  {week.map((day) => {
                    const label = `${day.date.getFullYear()}年${day.date.getMonth() + 1}月${day.date.getDate()}日：${
                      day.minutes > 0 ? `阅读 ${day.minutes} 分钟` : '无记录'
                    }`
                    return (
                      <span
                        key={day.key}
                        title={day.inFuture ? undefined : label}
                        className={cn(
                          'size-3.5 rounded-[4px] transition-colors',
                          day.inFuture ? 'bg-transparent' : HEATMAP_LEVEL_CLASS[day.level],
                        )}
                      />
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Top Read Books - Tactile Cover + Bar */}
      <section className="rounded-2xl border border-border/55 bg-card/85 p-5 shadow-2xs">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="size-4 text-primary" />
            <h2 className="font-heading text-base font-semibold tracking-tight">阅读时长排行</h2>
          </div>
          {byBook.length > 0 ? (
            <span className="text-xs text-muted-foreground tabular-nums">TOP {byBook.length}</span>
          ) : null}
        </div>

        {!loaded ? (
          <div aria-busy="true" aria-label="正在加载阅读时长排行" className="space-y-3.5">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} aria-hidden="true" className="flex items-center gap-3.5 p-2 -mx-2">
                <Skeleton className="h-4 w-4 rounded bg-muted/60" />
                <Skeleton className="h-11 w-8 shrink-0 rounded-[3px] bg-muted/70" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-1/3 max-w-44 bg-muted/70" />
                  <Skeleton className="h-1.5 w-full rounded-full bg-muted/60" />
                </div>
              </div>
            ))}
          </div>
        ) : byBook.length === 0 ? (
          <div className="py-10 text-center text-xs text-muted-foreground">
            暂无阅读时长数据，打开一本书开始阅读吧。
          </div>
        ) : (
          <div className="space-y-3.5">
            {byBook.map((item, index) => {
              const percentage = Math.max(6, Math.round((item.seconds / maxBookSeconds) * 100))
              const clickable = Boolean(onOpenBook && item.book)
              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex items-center gap-3.5 rounded-xl p-2 -mx-2 transition-colors',
                    clickable && 'hover:bg-muted/45',
                  )}
                >
                  <span className="w-4 shrink-0 text-center font-mono text-xs font-medium text-muted-foreground/80 tabular-nums">
                    {index + 1}
                  </span>

                  <div className="h-11 w-8 shrink-0 overflow-hidden rounded-[3px] shadow-xs ring-1 ring-inset ring-black/8 dark:ring-white/10">
                    {item.book ? (
                      <CoverImage book={item.book} compact />
                    ) : (
                      <div className="grid size-full place-items-center bg-muted text-muted-foreground">
                        <BookOpen className="size-3.5" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="flex min-w-0 items-baseline gap-1.5">
                        {clickable ? (
                          <button
                            type="button"
                            className="font-heading truncate text-left text-sm font-semibold transition-colors hover:text-primary cursor-pointer"
                            onClick={() => onOpenBook?.(item.id)}
                          >
                            {item.title}
                          </button>
                        ) : (
                          <strong className="font-heading truncate text-sm font-semibold">
                            {item.title}
                          </strong>
                        )}
                        {item.author ? (
                          <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                            · {item.author}
                          </span>
                        ) : null}
                      </div>
                      <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                        {item.minutes >= 60
                          ? `${(item.minutes / 60).toFixed(1)} 小时`
                          : `${item.minutes} 分钟`}
                      </span>
                    </div>

                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-highlight-gold/85 to-primary transition-all duration-500"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
        </main>
      </div>
    </div>
  )
}
