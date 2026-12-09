import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Highlighter,
  Moon,
  Sun,
  Sunrise,
  Sunset,
  TrendingUp,
  X,
} from 'lucide-react'
import { isMacOS, type Book, type Excerpt, type Session } from '../api'
import { useAndroidBackHandler } from '../lib/androidBack'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  buildReadingHeatmap,
  buildReadingStats,
  formatCompactDuration,
  formatDurationParts,
  formatRelativeDay,
  formatStatsFullDateWeekday,
  weekdayShortLabel,
  type HeatmapDay,
  type StatsPeriod,
  type TimeSlotId,
} from './readingDays'
import { t as translate, useI18n } from '../i18n'
import { useLibraryRefresh } from '../lib/useLibraryRefresh'
import { fetchBooks, readLibrarySnapshot } from '../library/libraryCache'
import {
  fetchExcerpts,
  fetchSessions,
  readCachedExcerpts,
  readCachedSessions,
} from '../lib/runtimeCache'
import { CoverImage } from '../library/CoverImage'
import { cn } from '@/lib/utils'

type Props = {
  onBack?: () => void
  onOpenBook?: (bookId: string) => void
  onOpenNotes?: () => void
}

const HEATMAP_WEEKS = 52
const INITIAL_RANK_LIMIT = 6

const PERIOD_OPTIONS: readonly { value: StatsPeriod; label: string }[] = [
  {
    value: 'week',
    get label() {
      return translate('stats.period.week')
    },
  },
  {
    value: 'month',
    get label() {
      return translate('stats.period.month')
    },
  },
  {
    value: 'year',
    get label() {
      return translate('stats.period.year')
    },
  },
  {
    value: 'all',
    get label() {
      return translate('stats.period.all')
    },
  },
]

const HEATMAP_LEVEL_CLASS = [
  'bg-muted/75 hover:bg-muted',
  'bg-primary/25 hover:bg-primary/35',
  'bg-primary/45 hover:bg-primary/55',
  'bg-primary/70 hover:bg-primary/80',
  'bg-primary hover:bg-primary/90',
] as const

const LEGEND_LEVEL_CLASS = [
  'bg-muted/75',
  'bg-primary/25',
  'bg-primary/45',
  'bg-primary/70',
  'bg-primary',
] as const

const HEATMAP_AXIS_MONDAY_INDICES: readonly (number | null)[] = [0, null, 2, null, 4, null, 6]

const TIME_SLOT_ICON: Record<TimeSlotId, typeof Sunrise> = {
  morning: Sunrise,
  afternoon: Sun,
  evening: Sunset,
  lateNight: Moon,
}

export function StatsScreen({ onBack, onOpenBook, onOpenNotes }: Props) {
  const { t, locale } = useI18n()
  const [initialSessions] = useState(() => readCachedSessions())
  const [initialSnapshot] = useState(() => readLibrarySnapshot())
  const [sessions, setSessions] = useState<Session[]>(() => initialSessions ?? [])
  const [books, setBooks] = useState<Book[]>(() => initialSnapshot?.books ?? [])
  const [excerpts, setExcerpts] = useState<Excerpt[]>(() => readCachedExcerpts() ?? [])
  const [loaded, setLoaded] = useState(
    () => initialSessions !== null && initialSnapshot !== null,
  )
  const [period, setPeriod] = useState<StatsPeriod>('all')
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null)
  const [expandedBooks, setExpandedBooks] = useState(false)
  const heatmapScrollRef = useRef<HTMLDivElement | null>(null)
  const macDesktop = typeof navigator !== 'undefined' && isMacOS()

  useAndroidBackHandler(Boolean(onBack), () => {
    onBack?.()
  })

  useEffect(() => {
    if (!onBack || typeof window === 'undefined') return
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
    void Promise.all([fetchSessions({ force: true }), fetchBooks(), fetchExcerpts()])
      .then(([nextSessions, nextBooks, nextExcerpts]) => {
        if (!active) return
        setSessions(nextSessions)
        setBooks(nextBooks)
        setExcerpts(nextExcerpts)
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
    const [nextSessions, nextBooks, nextExcerpts] = await Promise.all([
      fetchSessions({ force: true }),
      fetchBooks({ force: true }),
      fetchExcerpts({ force: true }),
    ])
    setSessions(nextSessions)
    setBooks(nextBooks)
    setExcerpts(nextExcerpts)
    setLoaded(true)
  })

  useEffect(() => {
    const el = heatmapScrollRef.current
    if (!el) return
    if (el.scrollWidth > el.clientWidth) {
      el.scrollLeft = el.scrollWidth
    }
  }, [loaded])

  const booksById = useMemo(() => new Map(books.map((book) => [book.id, book])), [books])

  const stats = useMemo(
    () =>
      buildReadingStats({
        sessions,
        books,
        excerpts,
        period,
      }),
    [sessions, books, excerpts, period, locale],
  )

  const heatmap = useMemo(
    () => buildReadingHeatmap(sessions, HEATMAP_WEEKS, undefined, booksById),
    [sessions, booksById, locale],
  )

  const selectedDay = useMemo<HeatmapDay | null>(() => {
    if (!selectedDayKey) return null
    for (const week of heatmap.weeks) {
      for (const day of week) {
        if (day.key === selectedDayKey && !day.inFuture) return day
      }
    }
    return null
  }, [heatmap.weeks, selectedDayKey])

  const scopedDuration = formatDurationParts(stats.scopedSeconds)
  const activeDaysValue = period === 'all' ? stats.allTimeActiveDays : stats.scopedActiveDays

  const durationSubtext =
    stats.todaySeconds > 0
      ? t('stats.card.durationTodayAndAvg', {
          today: formatCompactDuration(stats.todaySeconds),
          avg: formatCompactDuration(stats.averageActiveDaySeconds),
        })
      : stats.averageActiveDaySeconds > 0
        ? t('stats.card.durationActiveAvg', {
            avg: formatCompactDuration(stats.averageActiveDaySeconds),
          })
        : t('stats.card.noReadingToday')

  const streakSubtext =
    stats.longestStreak > 0
      ? t('stats.card.streakSummary', {
          current: stats.currentStreak,
          longest: stats.longestStreak,
        })
      : t('stats.card.startFirstDay')

  const librarySubtext =
    stats.library.totalBooks > 0
      ? t('stats.card.libraryComposition', {
          reading: stats.library.readingBooks,
          finished: stats.library.finishedBooks,
        })
      : t('stats.card.libraryEmpty')

  const excerptsCount =
    period === 'all' ? stats.excerpts.totalExcerpts : stats.excerpts.scopedExcerpts
  const excerptsSubtext =
    period === 'all'
      ? stats.excerpts.totalExcerpts > 0
        ? t('stats.card.excerptsNotesAndBooks', {
            notes: stats.excerpts.totalNotes,
            books: stats.excerpts.totalExcerptBooks,
          })
        : t('stats.card.excerptsEmptyHint')
      : stats.excerpts.scopedExcerpts > 0
        ? t('stats.card.excerptsScopedWithNotes', {
            notes: stats.excerpts.scopedNotes,
            total: stats.excerpts.totalExcerpts,
          })
        : t('stats.card.excerptsCumulative', { total: stats.excerpts.totalExcerpts })

  const chartCeiling = Math.max(1, stats.trend.maxSeconds, stats.trend.averageSeconds) * 1.14
  const averageLinePercent =
    stats.trend.averageSeconds > 0
      ? Math.min(92, Math.max(6, Math.round((stats.trend.averageSeconds / chartCeiling) * 100)))
      : 0

  const maxWeekdaySeconds = Math.max(1, ...stats.habits.weekdays.map((w) => w.seconds))
  const displayedBooks = expandedBooks
    ? stats.rankedBooks
    : stats.rankedBooks.slice(0, INITIAL_RANK_LIMIT)
  const hasMoreBooks = stats.rankedBooks.length > INITIAL_RANK_LIMIT
  const canOpenNotes = Boolean(onOpenNotes && stats.excerpts.totalExcerpts > 0)

  const finishedRatio =
    stats.library.totalBooks > 0
      ? Math.round((stats.library.finishedBooks / stats.library.totalBooks) * 100)
      : 0
  const readingRatio =
    stats.library.totalBooks > 0
      ? Math.round((stats.library.readingBooks / stats.library.totalBooks) * 100)
      : 0

  return (
    <TooltipProvider delayDuration={120}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* Top Sticky Bar */}
          <div
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className="sticky top-0 z-30 border-b border-black/[0.06] bg-background/72 shadow-[0_1px_12px_-4px_rgba(20,24,36,0.06),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/[0.08] dark:bg-background/68 dark:shadow-[0_1px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]"
          >
            <div
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className={cn(
                'mx-auto flex min-h-[58px] max-w-4xl flex-wrap items-center justify-between gap-2.5 py-2.5 pr-5 md:py-3 md:pr-8',
                macDesktop ? 'pl-[5.25rem] lg:pl-8' : 'pl-5 md:pl-8',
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
                      aria-label={t('notes.header.backToLibraryAria')}
                    >
                      <ArrowLeft className="size-4" />
                      <span>{t('library.header.title')}</span>
                    </Button>
                    <span className="shrink-0 text-muted-foreground/50">/</span>
                  </>
                ) : null}
                <h1
                  data-tauri-drag-region={macDesktop ? '' : undefined}
                  className="font-heading truncate text-lg font-semibold tracking-tight md:text-xl"
                >
                  {t('stats.header.title')}
                </h1>
              </header>

              <ToggleGroup
                type="single"
                size="sm"
                spacing={1}
                aria-label={t('stats.header.periodAria')}
                value={period}
                onValueChange={(next) => {
                  if (
                    next === 'week' ||
                    next === 'month' ||
                    next === 'year' ||
                    next === 'all'
                  ) {
                    setPeriod(next)
                    setExpandedBooks(false)
                  }
                }}
                className="inline-flex gap-0.5 rounded-lg bg-muted/80 p-0.5"
              >
                {PERIOD_OPTIONS.map((option) => (
                  <ToggleGroupItem
                    key={option.value}
                    value={option.value}
                    className={cn(
                      'h-7 rounded-md px-2.5 text-xs font-normal text-muted-foreground transition-all',
                      'hover:bg-transparent hover:text-foreground',
                      'aria-pressed:bg-card data-[state=on]:bg-card data-[state=on]:font-medium data-[state=on]:text-foreground data-[state=on]:shadow-2xs',
                      'dark:aria-pressed:bg-background dark:data-[state=on]:bg-background',
                    )}
                  >
                    {option.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </div>

          <main className="mx-auto max-w-4xl px-5 pt-5 pb-12 md:px-8 md:pt-6">
            {/* 1. Core Metric Cards */}
            <div className="mb-5 grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              {/* Card 1: Reading Duration */}
              <div className="rounded-2xl border border-border/55 bg-card/85 p-4 shadow-2xs transition-colors">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t(`stats.card.readingTime.${period}`)}
                  </span>
                  <span className="grid size-7 place-items-center rounded-full bg-highlight-gold/15 text-highlight-gold">
                    <Clock className="size-3.5" />
                  </span>
                </div>
                <div className="flex items-baseline gap-1">
                  {loaded ? (
                    <>
                      <span className="font-heading text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                        {scopedDuration.value}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {scopedDuration.unit}
                      </span>
                    </>
                  ) : (
                    <Skeleton className="h-9 w-16 bg-muted/70" />
                  )}
                </div>
                {loaded ? (
                  <p className="mt-1.5 truncate text-[11px] text-muted-foreground tabular-nums">
                    {durationSubtext}
                  </p>
                ) : (
                  <Skeleton className="mt-1.5 h-3 w-24 bg-muted/55" />
                )}
              </div>

              {/* Card 2: Active Days & Streaks */}
              <div className="rounded-2xl border border-border/55 bg-card/85 p-4 shadow-2xs transition-colors">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t(`stats.card.activeDays.${period}`)}
                  </span>
                  <span
                    className={cn(
                      'grid size-7 place-items-center rounded-full',
                      stats.currentStreak > 0
                        ? 'bg-highlight-gold/15 text-highlight-gold'
                        : 'bg-primary/12 text-primary',
                    )}
                  >
                    {stats.currentStreak > 0 ? (
                      <Flame className="size-3.5 fill-highlight-gold/30" />
                    ) : (
                      <Calendar className="size-3.5" />
                    )}
                  </span>
                </div>
                <div className="flex items-baseline gap-1">
                  {loaded ? (
                    <>
                      <span className="font-heading text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                        {activeDaysValue}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {t('stats.unit.days')}
                      </span>
                    </>
                  ) : (
                    <Skeleton className="h-9 w-14 bg-muted/70" />
                  )}
                </div>
                {loaded ? (
                  <p className="mt-1.5 truncate text-[11px] text-muted-foreground tabular-nums">
                    {streakSubtext}
                  </p>
                ) : (
                  <Skeleton className="mt-1.5 h-3 w-24 bg-muted/55" />
                )}
              </div>

              {/* Card 3: Library & Books Composition */}
              <div className="rounded-2xl border border-border/55 bg-card/85 p-4 shadow-2xs transition-colors">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {period === 'all'
                      ? t('stats.card.libraryAll')
                      : t('stats.card.booksReadInPeriod')}
                  </span>
                  <span className="grid size-7 place-items-center rounded-full bg-primary/12 text-primary">
                    <BookOpen className="size-3.5" />
                  </span>
                </div>
                <div className="flex items-baseline gap-1">
                  {loaded ? (
                    <>
                      <span className="font-heading text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                        {period === 'all' ? stats.library.totalBooks : stats.scopedBooksRead}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {t('stats.unit.books')}
                      </span>
                    </>
                  ) : (
                    <Skeleton className="h-9 w-14 bg-muted/70" />
                  )}
                </div>
                {loaded ? (
                  <div>
                    <p className="mt-1.5 truncate text-[11px] text-muted-foreground tabular-nums">
                      {librarySubtext}
                    </p>
                    {stats.library.totalBooks > 0 ? (
                      <div
                        aria-hidden="true"
                        className="mt-2 flex h-1 w-full overflow-hidden rounded-full bg-muted/80"
                      >
                        {stats.library.finishedBooks > 0 ? (
                          <span
                            className="h-full bg-primary transition-all"
                            style={{ width: `${Math.max(4, finishedRatio)}%` }}
                          />
                        ) : null}
                        {stats.library.readingBooks > 0 ? (
                          <span
                            className="h-full bg-highlight-gold transition-all"
                            style={{ width: `${Math.max(4, readingRatio)}%` }}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <Skeleton className="mt-1.5 h-3 w-20 bg-muted/55" />
                )}
              </div>

              {/* Card 4: Excerpts & Notes */}
              <div
                role={canOpenNotes ? 'button' : undefined}
                tabIndex={canOpenNotes ? 0 : undefined}
                onClick={canOpenNotes ? onOpenNotes : undefined}
                onKeyDown={
                  canOpenNotes
                    ? (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          onOpenNotes?.()
                        }
                      }
                    : undefined
                }
                aria-label={canOpenNotes ? t('stats.card.viewAllNotesAria') : undefined}
                className={cn(
                  'rounded-2xl border border-border/55 bg-card/85 p-4 shadow-2xs transition-colors',
                  canOpenNotes &&
                    'cursor-pointer hover:border-border hover:bg-card focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
                )}
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t(`stats.card.excerpts.${period}`)}
                  </span>
                  <span className="grid size-7 place-items-center rounded-full bg-primary/12 text-primary">
                    <Highlighter className="size-3.5" />
                  </span>
                </div>
                <div className="flex items-baseline gap-1">
                  {loaded ? (
                    <>
                      <span className="font-heading text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                        {excerptsCount}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {t('stats.unit.items')}
                      </span>
                    </>
                  ) : (
                    <Skeleton className="h-9 w-14 bg-muted/70" />
                  )}
                </div>
                {loaded ? (
                  <p className="mt-1.5 truncate text-[11px] text-muted-foreground tabular-nums">
                    {excerptsSubtext}
                  </p>
                ) : (
                  <Skeleton className="mt-1.5 h-3 w-24 bg-muted/55" />
                )}
              </div>
            </div>

            {/* 2. Reading Trend + Reading Habits */}
            <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Trend Bar Chart */}
              <section className="flex flex-col justify-between rounded-2xl border border-border/55 bg-card/85 p-5 shadow-2xs lg:col-span-7">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <BarChart3 className="size-4 text-primary" />
                      <h2 className="font-heading text-base font-semibold tracking-tight">
                        {t('stats.trend.title')}
                      </h2>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{stats.trend.subtitle}</p>
                  </div>

                  {loaded && stats.trend.averageSeconds > 0 ? (
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-border/50 bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground tabular-nums">
                      <span className="w-3 border-t border-dashed border-highlight-gold" />
                      <span>
                        {stats.trend.averageLabel}{' '}
                        {formatCompactDuration(stats.trend.averageSeconds)}
                      </span>
                    </div>
                  ) : null}
                </div>

                {!loaded ? (
                  <div className="flex h-40 items-end gap-2 pt-4">
                    {Array.from({ length: 12 }, (_, idx) => (
                      <Skeleton
                        key={idx}
                        className="flex-1 rounded-t-sm bg-muted/60"
                        style={{ height: `${25 + ((idx * 19) % 65)}%` }}
                      />
                    ))}
                  </div>
                ) : stats.trend.maxSeconds === 0 ? (
                  <div className="flex h-40 flex-col items-center justify-center rounded-xl border border-dashed border-border/55 bg-muted/20 text-xs text-muted-foreground">
                    <span>{t('stats.trend.emptyPeriod')}</span>
                  </div>
                ) : (
                  <div>
                    <div className="relative h-40 pt-2">
                      {/* Subtle background guide lines */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-2 border-t border-border/30"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-border/30"
                      />

                      {/* Average dashed reference line */}
                      {stats.trend.averageSeconds > 0 ? (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-highlight-gold/90 transition-all duration-300"
                          style={{ bottom: `${averageLinePercent}%` }}
                        />
                      ) : null}

                      {/* Bars */}
                      <div
                        className={cn(
                          'relative z-20 flex h-full items-end',
                          stats.trend.buckets.length > 16 ? 'gap-[3px] sm:gap-1' : 'gap-1.5 sm:gap-2.5',
                        )}
                      >
                        {stats.trend.buckets.map((bucket) => {
                          const heightPercent =
                            bucket.seconds > 0
                              ? Math.max(7, Math.round((bucket.seconds / chartCeiling) * 100))
                              : 0
                          return (
                            <Tooltip key={bucket.key}>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`${bucket.fullLabel}: ${
                                    bucket.seconds > 0
                                      ? formatCompactDuration(bucket.seconds)
                                      : t('stats.trend.noRecordShort')
                                  }`}
                                  className="group flex h-full min-w-0 flex-1 items-end justify-center focus:outline-none"
                                >
                                  {bucket.inFuture ? (
                                    <span className="h-[2px] w-full max-w-7 rounded-full bg-muted/35" />
                                  ) : bucket.seconds === 0 ? (
                                    <span className="h-[3px] w-full max-w-7 rounded-full bg-muted/85 transition-colors group-hover:bg-muted-foreground/40" />
                                  ) : (
                                    <span
                                      className={cn(
                                        'w-full max-w-7 rounded-t-[4px] rounded-b-[1.5px] transition-all duration-300',
                                        bucket.isCurrent
                                          ? 'bg-gradient-to-t from-highlight-gold/85 to-highlight-gold shadow-2xs group-hover:brightness-105'
                                          : 'bg-gradient-to-t from-primary/70 to-primary/95 group-hover:from-primary/85 group-hover:to-primary',
                                      )}
                                      style={{ height: `${heightPercent}%` }}
                                    />
                                  )}
                                </button>
                              </TooltipTrigger>
                              <TooltipContent side="top" sideOffset={6}>
                                <span className="font-medium">{bucket.fullLabel}</span>
                                <span className="text-background/75">·</span>
                                <span className="tabular-nums">
                                  {bucket.seconds > 0
                                    ? `${formatCompactDuration(bucket.seconds)}${
                                        bucket.bookCount > 0
                                          ? t('stats.trend.booksParen', { count: bucket.bookCount })
                                          : ''
                                      }`
                                    : t('stats.trend.noReadingRecord')}
                                </span>
                              </TooltipContent>
                            </Tooltip>
                          )
                        })}
                      </div>
                    </div>

                    {/* X-Axis Labels */}
                    <div
                      className={cn(
                        'mt-2 flex items-center text-[10px] text-muted-foreground/80 tabular-nums',
                        stats.trend.buckets.length > 16 ? 'gap-[3px] sm:gap-1' : 'gap-1.5 sm:gap-2.5',
                      )}
                    >
                      {stats.trend.buckets.map((bucket) => (
                        <div key={bucket.key} className="relative flex min-w-0 flex-1 justify-center">
                          {bucket.showTickLabel ? (
                            <span
                              className={cn(
                                'whitespace-nowrap',
                                bucket.isCurrent && 'font-medium text-foreground',
                              )}
                            >
                              {bucket.label}
                            </span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Reading Habits Card */}
              <section className="flex flex-col justify-between rounded-2xl border border-border/55 bg-card/85 p-5 shadow-2xs lg:col-span-5">
                <div className="mb-3.5">
                  <h2 className="font-heading text-base font-semibold tracking-tight">
                    {t('stats.habits.title')}
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {loaded
                      ? (stats.habits.summary ?? t('stats.habits.emptyHint'))
                      : t('stats.habits.analyzing')}
                  </p>
                </div>

                {!loaded ? (
                  <div className="space-y-3 py-2">
                    {Array.from({ length: 4 }, (_, idx) => (
                      <Skeleton key={idx} className="h-4 w-full bg-muted/60" />
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col justify-between">
                    {/* Time-of-day 4 slots */}
                    <div className="space-y-2.5">
                      {stats.habits.timeSlots.map((slot) => {
                        const Icon = TIME_SLOT_ICON[slot.id]
                        const isTop =
                          stats.habits.topTimeSlot?.id === slot.id && slot.seconds > 0
                        return (
                          <Tooltip key={slot.id}>
                            <TooltipTrigger asChild>
                              <div className="flex items-center gap-2.5 text-xs">
                                <div className="flex w-14 shrink-0 items-center gap-1.5 text-muted-foreground">
                                  <Icon
                                    className={cn(
                                      'size-3.5 shrink-0',
                                      isTop ? 'text-highlight-gold' : 'text-muted-foreground/75',
                                    )}
                                  />
                                  <span
                                    className={cn(
                                      'text-[11px]',
                                      isTop && 'font-medium text-foreground',
                                    )}
                                  >
                                    {slot.label}
                                  </span>
                                </div>
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted/75">
                                  <div
                                    className={cn(
                                      'h-full rounded-full transition-all duration-300',
                                      isTop ? 'bg-highlight-gold' : 'bg-primary/70',
                                    )}
                                    style={{
                                      width: `${slot.seconds > 0 ? Math.max(6, slot.share) : 0}%`,
                                    }}
                                  />
                                </div>
                                <span
                                  className={cn(
                                    'w-9 shrink-0 text-right text-[11px] tabular-nums',
                                    isTop
                                      ? 'font-medium text-foreground'
                                      : 'text-muted-foreground',
                                  )}
                                >
                                  {slot.share}%
                                </span>
                              </div>
                            </TooltipTrigger>
                            <TooltipContent side="top" sideOffset={4}>
                              <span>
                                {slot.label} ({slot.rangeLabel}):{' '}
                                {formatCompactDuration(slot.seconds)}
                              </span>
                            </TooltipContent>
                          </Tooltip>
                        )
                      })}
                    </div>

                    {/* Weekday distribution strip */}
                    <div className="mt-4 border-t border-border/45 pt-3.5">
                      <div className="grid grid-cols-7 gap-1.5">
                        {stats.habits.weekdays.map((wd) => {
                          const isTop =
                            stats.habits.topWeekday?.index === wd.index && wd.seconds > 0
                          const barHeight =
                            wd.seconds > 0
                              ? Math.max(16, Math.round((wd.seconds / maxWeekdaySeconds) * 100))
                              : 0
                          return (
                            <Tooltip key={wd.index}>
                              <TooltipTrigger asChild>
                                <div className="flex flex-col items-center gap-1">
                                  <div className="flex h-8 w-full items-end rounded-md bg-muted/55 p-0.5">
                                    {wd.seconds > 0 ? (
                                      <span
                                        className={cn(
                                          'w-full rounded-[3px] transition-all duration-300',
                                          isTop ? 'bg-highlight-gold' : 'bg-primary/70',
                                        )}
                                        style={{ height: `${barHeight}%` }}
                                      />
                                    ) : null}
                                  </div>
                                  <span
                                    className={cn(
                                      'text-[10px] leading-none tabular-nums',
                                      isTop
                                        ? 'font-semibold text-foreground'
                                        : 'text-muted-foreground/80',
                                    )}
                                  >
                                    {wd.shortLabel}
                                  </span>
                                </div>
                              </TooltipTrigger>
                              <TooltipContent side="top" sideOffset={4}>
                                <span>
                                  {wd.label}:{' '}
                                  {wd.seconds > 0
                                    ? `${formatCompactDuration(wd.seconds)} (${wd.share}%)`
                                    : t('stats.trend.noReadingRecord')}
                                </span>
                              </TooltipContent>
                            </Tooltip>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>

            {/* 3. Full-Width 52-Week Reading Heatmap */}
            <section className="mb-5 rounded-2xl border border-border/55 bg-card/85 p-5 shadow-2xs">
              <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-heading text-base font-semibold tracking-tight">
                    {t('stats.heatmap.title')}
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {t('stats.heatmap.subtitle', {
                      days: heatmap.activeDays,
                      duration: formatCompactDuration(heatmap.totalSeconds),
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span>{t('stats.heatmap.less')}</span>
                  {LEGEND_LEVEL_CLASS.map((cls, index) => (
                    <span
                      key={index}
                      aria-hidden="true"
                      className={cn('size-2.5 rounded-[3px]', cls)}
                    />
                  ))}
                  <span>{t('stats.heatmap.more')}</span>
                </div>
              </div>

              <div ref={heatmapScrollRef} className="overflow-x-auto pb-1">
                <div className="min-w-[620px]">
                  {/* Month Labels Axis */}
                  <div className="mb-1.5 flex items-center gap-2">
                    <span aria-hidden="true" className="w-3.5 shrink-0" />
                    <div
                      className="grid flex-1 gap-[3.5px] text-[10px] leading-none text-muted-foreground/75"
                      style={{
                        gridTemplateColumns: `repeat(${heatmap.weeks.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {heatmap.monthLabels.map((item) => (
                        <span
                          key={`${item.weekIndex}-${item.label}`}
                          className="whitespace-nowrap"
                          style={{ gridColumnStart: item.weekIndex + 1 }}
                        >
                          {item.label}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Weekday Axis + 52-Column Grid */}
                  <div className="flex items-stretch gap-2">
                    <div className="grid w-3.5 shrink-0 grid-rows-7 gap-[3.5px] text-[10px] leading-none text-muted-foreground/75">
                      {HEATMAP_AXIS_MONDAY_INDICES.map((mondayIndex, index) => (
                        <span key={index} className="flex items-center">
                          {mondayIndex !== null ? weekdayShortLabel(mondayIndex) : ''}
                        </span>
                      ))}
                    </div>

                    <div
                      className="grid flex-1 gap-[3.5px]"
                      style={{
                        gridTemplateColumns: `repeat(${heatmap.weeks.length}, minmax(0, 1fr))`,
                      }}
                      role="group"
                      aria-label={t('stats.heatmap.aria', { days: heatmap.activeDays })}
                    >
                      {heatmap.weeks.map((week, weekIndex) => (
                        <div key={weekIndex} className="grid grid-rows-7 gap-[3.5px]">
                          {week.map((day) => {
                            if (day.inFuture) {
                              return (
                                <span
                                  key={day.key}
                                  aria-hidden="true"
                                  className="aspect-square w-full rounded-[3px] bg-transparent"
                                />
                              )
                            }
                            const dateText = formatStatsFullDateWeekday(day.date)
                            const statusText =
                              day.seconds > 0
                                ? t('stats.heatmap.readDuration', {
                                    duration: formatCompactDuration(day.seconds),
                                  })
                                : t('stats.trend.noRecordShort')
                            const isSelected = selectedDayKey === day.key

                            return (
                              <Tooltip key={day.key}>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    aria-label={`${dateText}: ${statusText}`}
                                    aria-pressed={isSelected}
                                    onClick={() =>
                                      setSelectedDayKey((prev) =>
                                        prev === day.key ? null : day.key,
                                      )
                                    }
                                    className={cn(
                                      'aspect-square w-full cursor-pointer rounded-[3px] transition-all focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
                                      HEATMAP_LEVEL_CLASS[day.level],
                                      day.isToday && !isSelected && 'ring-1 ring-foreground/30',
                                      isSelected &&
                                        'ring-2 ring-highlight-gold ring-offset-1 ring-offset-card',
                                    )}
                                  />
                                </TooltipTrigger>
                                <TooltipContent side="top" sideOffset={5}>
                                  <span>{dateText}</span>
                                  <span className="text-background/75">·</span>
                                  <span className="tabular-nums">
                                    {statusText}
                                    {day.books.length > 0
                                      ? t('stats.trend.booksParen', { count: day.books.length })
                                      : ''}
                                  </span>
                                </TooltipContent>
                              </Tooltip>
                            )
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Selected Day Inline Breakdown */}
              {selectedDay ? (
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/55 bg-muted/35 px-3.5 py-2.5 text-xs">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground tabular-nums">
                      {formatStatsFullDateWeekday(selectedDay.date)}
                    </span>
                    <span className="text-muted-foreground">·</span>
                    {selectedDay.seconds > 0 ? (
                      <>
                        <span className="text-muted-foreground tabular-nums">
                          {t('stats.heatmap.selectedDayTotal', {
                            duration: formatCompactDuration(selectedDay.seconds),
                          })}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {selectedDay.books.map((entry) => {
                            const canOpen = Boolean(onOpenBook && booksById.has(entry.bookId))
                            return canOpen ? (
                              <button
                                key={entry.bookId}
                                type="button"
                                onClick={() => onOpenBook?.(entry.bookId)}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border/60 bg-card px-2.5 py-0.5 text-[11px] text-foreground transition-colors hover:border-primary/40 hover:text-primary"
                              >
                                <span className="max-w-40 truncate font-medium">
                                  {entry.title}
                                </span>
                                <span className="text-muted-foreground tabular-nums">
                                  {formatCompactDuration(entry.seconds)}
                                </span>
                              </button>
                            ) : (
                              <span
                                key={entry.bookId}
                                className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-card px-2.5 py-0.5 text-[11px]"
                              >
                                <span className="max-w-40 truncate">{entry.title}</span>
                                <span className="text-muted-foreground tabular-nums">
                                  {formatCompactDuration(entry.seconds)}
                                </span>
                              </span>
                            )
                          })}
                        </div>
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        {t('stats.heatmap.selectedDayEmpty')}
                      </span>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedDayKey(null)}
                    aria-label={t('stats.heatmap.closeSelectedDayAria')}
                    className="h-6 w-6 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              ) : null}
            </section>

            {/* 4. Top Read Books */}
            <section className="rounded-2xl border border-border/55 bg-card/85 p-5 shadow-2xs">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TrendingUp className="size-4 text-primary" />
                  <h2 className="font-heading text-base font-semibold tracking-tight">
                    {t('stats.rank.title')}
                  </h2>
                  {period !== 'all' ? (
                    <Badge variant="secondary" className="h-5 px-2 text-[11px] font-normal">
                      {stats.periodLabel}
                    </Badge>
                  ) : null}
                </div>
                {stats.rankedBooks.length > 0 ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {t('stats.rank.totalBooks', { count: stats.rankedBooks.length })}
                  </span>
                ) : null}
              </div>

              {!loaded ? (
                <div
                  aria-busy="true"
                  aria-label={t('stats.rank.loadingAria')}
                  className="space-y-3.5"
                >
                  {Array.from({ length: 3 }, (_, index) => (
                    <div
                      key={index}
                      aria-hidden="true"
                      className="-mx-2 flex items-center gap-3.5 p-2"
                    >
                      <Skeleton className="h-4 w-4 rounded bg-muted/60" />
                      <Skeleton className="h-12 w-8.5 shrink-0 rounded-[3px] bg-muted/70" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <Skeleton className="h-4 w-1/3 max-w-44 bg-muted/70" />
                        <Skeleton className="h-1.5 w-full rounded-full bg-muted/60" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : stats.rankedBooks.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground">
                  {period === 'all'
                    ? t('stats.rank.emptyAll')
                    : t('stats.rank.emptyPeriod', { period: stats.periodLabel })}
                </div>
              ) : (
                <div>
                  <div className="space-y-2.5">
                    {displayedBooks.map((item, index) => {
                      const clickable = Boolean(onOpenBook)
                      const progressPercent = Math.round(item.progress * 100)
                      const rowContent = (
                        <>
                          <span
                            className={cn(
                              'w-5 shrink-0 text-center font-mono text-xs tabular-nums',
                              index === 0
                                ? 'font-semibold text-highlight-gold'
                                : index < 3
                                  ? 'font-semibold text-foreground/85'
                                  : 'font-medium text-muted-foreground/75',
                            )}
                          >
                            {index + 1}
                          </span>

                          <div className="h-12 w-8.5 shrink-0 overflow-hidden rounded-[3px] shadow-xs ring-1 ring-black/8 transition-transform ring-inset group-hover:scale-[1.02] dark:ring-white/10">
                            <CoverImage book={item.book} compact />
                          </div>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-baseline justify-between gap-3">
                              <div className="flex min-w-0 items-baseline gap-1.5">
                                <strong
                                  className={cn(
                                    'font-heading truncate text-sm font-semibold text-foreground transition-colors',
                                    clickable && 'group-hover:text-primary',
                                  )}
                                >
                                  {item.title}
                                </strong>
                                {item.author ? (
                                  <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                                    · {item.author}
                                  </span>
                                ) : null}
                              </div>
                              <span className="shrink-0 text-xs font-medium text-foreground/85 tabular-nums">
                                {formatCompactDuration(item.seconds)}
                              </span>
                            </div>

                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-highlight-gold/85 to-primary transition-all duration-500"
                                style={{ width: `${item.barPercentage}%` }}
                              />
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
                              {item.status === 'finished' ? (
                                <span className="font-medium text-primary">
                                  {t('library.filter.statusFinished')}
                                </span>
                              ) : (
                                <span>
                                  {t('stats.rank.progress', {
                                    percent: item.progress > 0 ? Math.max(1, progressPercent) : 0,
                                  })}
                                </span>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>{t('stats.rank.readDays', { days: item.activeDays })}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {t('stats.rank.lastRead', {
                                  when: formatRelativeDay(item.lastReadAt),
                                })}
                              </span>
                              {item.excerptCount > 0 ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {t('stats.rank.excerptsCount', { count: item.excerptCount })}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>
                        </>
                      )

                      return clickable ? (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onOpenBook?.(item.id)}
                          className="group -mx-2.5 flex w-[calc(100%+1.25rem)] cursor-pointer items-center gap-3.5 rounded-xl p-2.5 text-left transition-colors hover:bg-muted/45 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          {rowContent}
                        </button>
                      ) : (
                        <div
                          key={item.id}
                          className="-mx-2.5 flex items-center gap-3.5 rounded-xl p-2.5"
                        >
                          {rowContent}
                        </div>
                      )
                    })}
                  </div>

                  {hasMoreBooks ? (
                    <div className="mt-3 flex justify-center border-t border-border/40 pt-3">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setExpandedBooks((prev) => !prev)}
                        className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                      >
                        {expandedBooks ? (
                          <>
                            <span>{t('stats.rank.collapse')}</span>
                            <ChevronUp className="size-3.5" />
                          </>
                        ) : (
                          <>
                            <span>
                              {t('stats.rank.expandAll', { count: stats.rankedBooks.length })}
                            </span>
                            <ChevronDown className="size-3.5" />
                          </>
                        )}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}
            </section>
          </main>
        </div>
      </div>
    </TooltipProvider>
  )
}
