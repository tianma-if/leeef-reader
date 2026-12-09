import type { Book, Excerpt, Session } from '../api'
import { t, type MessageKey } from '../i18n'

export type StatsPeriod = 'week' | 'month' | 'year' | 'all'

export type HeatmapDayBook = {
  bookId: string
  title: string
  seconds: number
  minutes: number
}

export type HeatmapDay = {
  key: string
  date: Date
  seconds: number
  minutes: number
  level: 0 | 1 | 2 | 3 | 4
  inFuture: boolean
  isToday: boolean
  books: HeatmapDayBook[]
}

export type HeatmapMonthLabel = {
  weekIndex: number
  label: string
}

export type ReadingHeatmap = {
  weeks: HeatmapDay[][]
  monthLabels: HeatmapMonthLabel[]
  activeDays: number
  totalSeconds: number
  currentStreak: number
  longestStreak: number
}

export type TrendBucket = {
  key: string
  label: string
  showTickLabel: boolean
  fullLabel: string
  seconds: number
  minutes: number
  sessionCount: number
  bookCount: number
  isCurrent: boolean
  inFuture: boolean
}

export type ReadingTrend = {
  granularity: 'day' | 'month'
  subtitle: string
  averageLabel: string
  buckets: TrendBucket[]
  maxSeconds: number
  averageSeconds: number
  activeAverageSeconds: number
}

export type TimeSlotId = 'morning' | 'afternoon' | 'evening' | 'lateNight'

export type TimeSlotStat = {
  id: TimeSlotId
  label: string
  rangeLabel: string
  seconds: number
  minutes: number
  share: number
}

export type WeekdayStat = {
  index: number
  shortLabel: string
  label: string
  seconds: number
  minutes: number
  share: number
}

export type ReadingHabits = {
  timeSlots: TimeSlotStat[]
  weekdays: WeekdayStat[]
  topTimeSlot: TimeSlotStat | null
  topWeekday: WeekdayStat | null
  summary: string | null
}

export type RankedBookStat = {
  id: string
  book: Book
  title: string
  author?: string | null
  seconds: number
  minutes: number
  shareOfPeriod: number
  barPercentage: number
  progress: number
  status: 'finished' | 'reading' | 'unread'
  activeDays: number
  sessionCount: number
  excerptCount: number
  lastReadAt: Date
}

export type ReadingStatsSnapshot = {
  period: StatsPeriod
  periodLabel: string
  scopedSeconds: number
  todaySeconds: number
  scopedSessionCount: number
  scopedActiveDays: number
  allTimeActiveDays: number
  averageActiveDaySeconds: number
  currentStreak: number
  longestStreak: number
  scopedBooksRead: number
  library: {
    totalBooks: number
    readingBooks: number
    finishedBooks: number
    unreadBooks: number
  }
  excerpts: {
    totalExcerpts: number
    totalNotes: number
    totalExcerptBooks: number
    scopedExcerpts: number
    scopedNotes: number
    scopedExcerptBooks: number
  }
  trend: ReadingTrend
  habits: ReadingHabits
  rankedBooks: RankedBookStat[]
}

const WEEKDAY_SHORT_KEYS: readonly MessageKey[] = [
  'stats.weekday.short.mon',
  'stats.weekday.short.tue',
  'stats.weekday.short.wed',
  'stats.weekday.short.thu',
  'stats.weekday.short.fri',
  'stats.weekday.short.sat',
  'stats.weekday.short.sun',
]

const WEEKDAY_FULL_KEYS: readonly MessageKey[] = [
  'stats.weekday.full.mon',
  'stats.weekday.full.tue',
  'stats.weekday.full.wed',
  'stats.weekday.full.thu',
  'stats.weekday.full.fri',
  'stats.weekday.full.sat',
  'stats.weekday.full.sun',
]

const MONTH_KEYS: readonly MessageKey[] = [
  'stats.month.1',
  'stats.month.2',
  'stats.month.3',
  'stats.month.4',
  'stats.month.5',
  'stats.month.6',
  'stats.month.7',
  'stats.month.8',
  'stats.month.9',
  'stats.month.10',
  'stats.month.11',
  'stats.month.12',
]

export function monthShortLabel(monthIndex: number): string {
  return t(MONTH_KEYS[((monthIndex % 12) + 12) % 12])
}

export function weekdayShortLabel(mondayIndex: number): string {
  return t(WEEKDAY_SHORT_KEYS[((mondayIndex % 7) + 7) % 7])
}

export function weekdayFullLabel(mondayIndex: number): string {
  return t(WEEKDAY_FULL_KEYS[((mondayIndex % 7) + 7) % 7])
}

export function formatStatsFullDateWeekday(date: Date): string {
  const monthIndex = date.getMonth()
  const weekday = weekdayFullLabel((date.getDay() + 6) % 7)
  return t('stats.date.fullDateWeekday', {
    year: date.getFullYear(),
    month: monthIndex + 1,
    monthName: monthShortLabel(monthIndex),
    day: date.getDate(),
    weekday,
  })
}

const TIME_SLOT_META: readonly { id: TimeSlotId; labelKey: MessageKey; rangeLabel: string }[] = [
  { id: 'morning', labelKey: 'stats.timeSlot.morning', rangeLabel: '05:00–11:00' },
  { id: 'afternoon', labelKey: 'stats.timeSlot.afternoon', rangeLabel: '11:00–17:00' },
  { id: 'evening', labelKey: 'stats.timeSlot.evening', rangeLabel: '17:00–22:00' },
  { id: 'lateNight', labelKey: 'stats.timeSlot.lateNight', rangeLabel: '22:00–05:00' },
]

export function parseStoredDate(value: string): Date | null {
  if (!value) return null
  const date = /^\d+(\.\d+)?$/.test(value) ? new Date(Number(value) * 1000) : new Date(value)
  return Number.isFinite(date.getTime()) ? date : null
}

export function dayKeyFromDate(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

export function readingDay(value: string): string | null {
  const date = parseStoredDate(value)
  if (!date) return null
  return dayKeyFromDate(date)
}

export function countReadingDays(sessions: Session[]): number {
  return new Set(
    sessions
      .filter((session) => session.durationSeconds > 0)
      .map((session) => readingDay(session.startedAt))
      .filter((day) => day !== null),
  ).size
}

export function bookReadingStatus(progress: number): 'finished' | 'reading' | 'unread' {
  if (progress >= 0.999) return 'finished'
  if (progress > 0.01) return 'reading'
  return 'unread'
}

export function formatDurationParts(seconds: number): {
  value: string
  unit: string
  text: string
} {
  const minUnit = t('stats.unit.minutes')
  const hrUnit = t('stats.unit.hours')
  if (seconds <= 0) {
    return { value: '0', unit: minUnit, text: t('stats.duration.minutes', { value: '0' }) }
  }
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) {
    return {
      value: String(minutes),
      unit: minUnit,
      text: t('stats.duration.minutes', { value: minutes }),
    }
  }
  const hours = (seconds / 3600).toFixed(1)
  return { value: hours, unit: hrUnit, text: t('stats.duration.hours', { value: hours }) }
}

export function formatCompactDuration(seconds: number): string {
  if (seconds <= 0) return t('stats.duration.minutes', { value: 0 })
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return t('stats.duration.minutes', { value: minutes })
  const hours = seconds / 3600
  const formattedHours = hours >= 10 ? Math.round(hours * 10) / 10 : hours.toFixed(1)
  return t('stats.duration.hours', { value: formattedHours })
}

export function formatRelativeDay(date: Date, now = new Date()): string {
  const targetUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const diffDays = Math.round((todayUtc - targetUtc) / 86_400_000)
  if (diffDays <= 0) return t('stats.relative.today')
  if (diffDays === 1) return t('stats.relative.yesterday')
  if (diffDays < 7) return t('stats.relative.daysAgo', { days: diffDays })
  const monthIndex = date.getMonth()
  if (date.getFullYear() === now.getFullYear()) {
    return t('stats.date.monthDay', {
      month: monthIndex + 1,
      monthName: monthShortLabel(monthIndex),
      day: date.getDate(),
    })
  }
  return t('stats.date.yearMonthDay', {
    year: date.getFullYear(),
    month: monthIndex + 1,
    monthName: monthShortLabel(monthIndex),
    day: date.getDate(),
  })
}

function intensityLevel(minutes: number): 0 | 1 | 2 | 3 | 4 {
  if (minutes <= 0) return 0
  if (minutes < 15) return 1
  if (minutes < 35) return 2
  if (minutes < 60) return 3
  return 4
}

function weekdayMondayIndex(date: Date): number {
  return (date.getDay() + 6) % 7 // Mon=0 .. Sun=6
}

function utcDayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000)
}

export function computeReadingStreaks(
  activeDates: Iterable<Date>,
  now = new Date(),
): { currentStreak: number; longestStreak: number } {
  const dayNumbers = [...new Set([...activeDates].map(utcDayNumber))].sort((a, b) => a - b)
  if (dayNumbers.length === 0) {
    return { currentStreak: 0, longestStreak: 0 }
  }

  let longestStreak = 1
  let run = 1
  for (let i = 1; i < dayNumbers.length; i += 1) {
    if (dayNumbers[i] - dayNumbers[i - 1] === 1) {
      run += 1
      if (run > longestStreak) longestStreak = run
    } else {
      run = 1
    }
  }

  const daySet = new Set(dayNumbers)
  const todayNum = utcDayNumber(now)
  let cursor = daySet.has(todayNum) ? todayNum : todayNum - 1
  let currentStreak = 0
  while (daySet.has(cursor)) {
    currentStreak += 1
    cursor -= 1
  }

  return { currentStreak, longestStreak }
}

export function buildReadingHeatmap(
  sessions: Session[],
  weekCount = 14,
  now = new Date(),
  booksById?: ReadonlyMap<string, Book>,
): ReadingHeatmap {
  const secondsByDay = new Map<string, number>()
  const booksByDay = new Map<string, Map<string, number>>()
  const activeDates: Date[] = []

  for (const session of sessions) {
    if (session.durationSeconds <= 0) continue
    if (booksById && !booksById.has(session.bookId)) continue
    const parsed = parseStoredDate(session.startedAt)
    if (!parsed) continue
    const dayDate = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate())
    const key = dayKeyFromDate(dayDate)
    if (!secondsByDay.has(key)) {
      activeDates.push(dayDate)
    }
    secondsByDay.set(key, (secondsByDay.get(key) ?? 0) + session.durationSeconds)

    let dayBookMap = booksByDay.get(key)
    if (!dayBookMap) {
      dayBookMap = new Map()
      booksByDay.set(key, dayBookMap)
    }
    dayBookMap.set(session.bookId, (dayBookMap.get(session.bookId) ?? 0) + session.durationSeconds)
  }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const todayKey = dayKeyFromDate(today)
  const todayWeekday = weekdayMondayIndex(today)
  const endOfGrid = new Date(today)
  endOfGrid.setDate(today.getDate() + (6 - todayWeekday))
  const startOfGrid = new Date(endOfGrid)
  startOfGrid.setDate(endOfGrid.getDate() - weekCount * 7 + 1)

  const weeks: HeatmapDay[][] = []
  const rawMonthLabels: HeatmapMonthLabel[] = []
  let prevMonth = -1
  let activeDays = 0
  let totalSeconds = 0

  for (let w = 0; w < weekCount; w += 1) {
    const col: HeatmapDay[] = []
    let monthChangedInWeek: number | null = null

    for (let d = 0; d < 7; d += 1) {
      const date = new Date(startOfGrid)
      date.setDate(startOfGrid.getDate() + w * 7 + d)
      const inFuture = date.getTime() > today.getTime()
      if (!inFuture && date.getDate() === 1) {
        monthChangedInWeek = date.getMonth()
      }
      const key = dayKeyFromDate(date)
      const seconds = inFuture ? 0 : (secondsByDay.get(key) ?? 0)
      const minutes = seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0
      if (minutes > 0) {
        activeDays += 1
        totalSeconds += seconds
      }

      const dayBookEntries = inFuture ? undefined : booksByDay.get(key)
      const books: HeatmapDayBook[] = dayBookEntries
        ? [...dayBookEntries.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([bookId, bookSeconds]) => ({
              bookId,
              title: booksById?.get(bookId)?.title ?? bookId,
              seconds: bookSeconds,
              minutes: Math.max(1, Math.round(bookSeconds / 60)),
            }))
        : []

      col.push({
        key,
        date,
        seconds,
        minutes,
        level: intensityLevel(minutes),
        inFuture,
        isToday: key === todayKey,
        books,
      })
    }

    if (w === 0) {
      prevMonth = col[0].date.getMonth()
      rawMonthLabels.push({ weekIndex: 0, label: monthShortLabel(prevMonth) })
    } else if (monthChangedInWeek !== null && monthChangedInWeek !== prevMonth) {
      prevMonth = monthChangedInWeek
      rawMonthLabels.push({ weekIndex: w, label: monthShortLabel(monthChangedInWeek) })
    }

    weeks.push(col)
  }

  // Prevent adjacent month labels at the start from colliding
  const monthLabels: HeatmapMonthLabel[] = []
  for (let i = 0; i < rawMonthLabels.length; i += 1) {
    const current = rawMonthLabels[i]
    const next = rawMonthLabels[i + 1]
    if (i === 0 && next && next.weekIndex - current.weekIndex < 3) {
      continue
    }
    const lastAccepted = monthLabels[monthLabels.length - 1]
    if (lastAccepted && current.weekIndex - lastAccepted.weekIndex < 3) {
      continue
    }
    monthLabels.push(current)
  }

  const { currentStreak, longestStreak } = computeReadingStreaks(activeDates, today)

  return {
    weeks,
    monthLabels,
    activeDays,
    totalSeconds,
    currentStreak,
    longestStreak,
  }
}

function slotForHour(hour: number): TimeSlotId {
  if (hour >= 5 && hour < 11) return 'morning'
  if (hour >= 11 && hour < 17) return 'afternoon'
  if (hour >= 17 && hour < 22) return 'evening'
  return 'lateNight'
}

function distributeSessionToTimeSlots(
  start: Date,
  durationSeconds: number,
  slotSeconds: Record<TimeSlotId, number>,
): void {
  if (durationSeconds <= 0) return
  // For multi-hour sessions up to 24h, split across hour boundaries for accurate slot attribution
  if (durationSeconds > 60 && durationSeconds <= 86_400) {
    let cursorMs = start.getTime()
    const endMs = cursorMs + durationSeconds * 1000
    while (cursorMs < endMs) {
      const cursorDate = new Date(cursorMs)
      const nextHour = new Date(
        cursorDate.getFullYear(),
        cursorDate.getMonth(),
        cursorDate.getDate(),
        cursorDate.getHours() + 1,
        0,
        0,
        0,
      ).getTime()
      const stepEnd = Math.min(endMs, nextHour)
      const chunkSeconds = Math.max(0, (stepEnd - cursorMs) / 1000)
      slotSeconds[slotForHour(cursorDate.getHours())] += chunkSeconds
      if (stepEnd <= cursorMs) break
      cursorMs = stepEnd
    }
    return
  }
  slotSeconds[slotForHour(start.getHours())] += durationSeconds
}

function periodBounds(period: StatsPeriod, now: Date): { start: Date | null; end: Date | null; label: string } {
  const year = now.getFullYear()
  const month = now.getMonth()
  const date = now.getDate()
  if (period === 'week') {
    const weekday = weekdayMondayIndex(now)
    const start = new Date(year, month, date - weekday, 0, 0, 0, 0)
    const end = new Date(year, month, date - weekday + 7, 0, 0, 0, 0)
    return { start, end, label: t('stats.period.week') }
  }
  if (period === 'month') {
    const start = new Date(year, month, 1, 0, 0, 0, 0)
    const end = new Date(year, month + 1, 1, 0, 0, 0, 0)
    return { start, end, label: t('stats.period.month') }
  }
  if (period === 'year') {
    const start = new Date(year, 0, 1, 0, 0, 0, 0)
    const end = new Date(year + 1, 0, 1, 0, 0, 0, 0)
    return { start, end, label: t('stats.period.year') }
  }
  return { start: null, end: null, label: t('stats.period.cumulative') }
}

type DailyAgg = {
  seconds: number
  sessionCount: number
  books: Set<string>
}

function buildTrend(
  period: StatsPeriod,
  now: Date,
  dailyMap: ReadonlyMap<string, DailyAgg>,
  monthlyMap: ReadonlyMap<string, DailyAgg>,
  distinctActiveMonthCount: number,
): ReadingTrend {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const todayKey = dayKeyFromDate(today)
  const buckets: TrendBucket[] = []

  const useMonthly =
    period === 'year' || (period === 'all' && distinctActiveMonthCount >= 3)

  if (useMonthly) {
    const startMonthOffset = period === 'year' ? -now.getMonth() : -11
    const count = 12
    for (let i = 0; i < count; i += 1) {
      const monthDate = new Date(now.getFullYear(), now.getMonth() + startMonthOffset + i, 1)
      const y = monthDate.getFullYear()
      const m = monthDate.getMonth()
      const monthKey = `${y}-${m + 1}`
      const inFuture =
        y > today.getFullYear() || (y === today.getFullYear() && m > today.getMonth())
      const isCurrent = y === today.getFullYear() && m === today.getMonth()
      const agg = inFuture ? undefined : monthlyMap.get(monthKey)
      const seconds = agg?.seconds ?? 0
      const monthName = monthShortLabel(m)
      buckets.push({
        key: monthKey,
        label: monthName,
        showTickLabel: true,
        fullLabel: t('stats.date.yearMonth', { year: y, month: m + 1, monthName }),
        seconds,
        minutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0,
        sessionCount: agg?.sessionCount ?? 0,
        bookCount: agg?.books.size ?? 0,
        isCurrent,
        inFuture,
      })
    }

    const elapsed = buckets.filter((b) => !b.inFuture)
    const active = elapsed.filter((b) => b.seconds > 0)
    const sum = elapsed.reduce((acc, b) => acc + b.seconds, 0)
    const maxSeconds = Math.max(0, ...buckets.map((b) => b.seconds))
    return {
      granularity: 'month',
      subtitle:
        period === 'year'
          ? t('stats.trend.yearMonthlySubtitle', { year: now.getFullYear() })
          : t('stats.trend.last12MonthsSubtitle'),
      averageLabel: t('stats.trend.monthlyAverage'),
      buckets,
      maxSeconds,
      averageSeconds: elapsed.length > 0 ? Math.round(sum / elapsed.length) : 0,
      activeAverageSeconds: active.length > 0 ? Math.round(sum / active.length) : 0,
    }
  }

  if (period === 'week') {
    const weekday = weekdayMondayIndex(today)
    const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - weekday)
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)
      const key = dayKeyFromDate(d)
      const inFuture = d.getTime() > today.getTime()
      const agg = inFuture ? undefined : dailyMap.get(key)
      const seconds = agg?.seconds ?? 0
      const wd = weekdayFullLabel(i)
      buckets.push({
        key,
        label: wd,
        showTickLabel: true,
        fullLabel: t('stats.date.monthDayWeekday', {
          month: d.getMonth() + 1,
          monthName: monthShortLabel(d.getMonth()),
          day: d.getDate(),
          weekday: wd,
        }),
        seconds,
        minutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0,
        sessionCount: agg?.sessionCount ?? 0,
        bookCount: agg?.books.size ?? 0,
        isCurrent: key === todayKey,
        inFuture,
      })
    }
  } else if (period === 'month') {
    const year = today.getFullYear()
    const month = today.getMonth()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    for (let day = 1; day <= daysInMonth; day += 1) {
      const d = new Date(year, month, day)
      const key = dayKeyFromDate(d)
      const inFuture = d.getTime() > today.getTime()
      const agg = inFuture ? undefined : dailyMap.get(key)
      const seconds = agg?.seconds ?? 0
      const wd = weekdayFullLabel(weekdayMondayIndex(d))
      const showTickLabel = day === 1 || day === daysInMonth || day % 5 === 0
      buckets.push({
        key,
        label: `${day}`,
        showTickLabel,
        fullLabel: t('stats.date.monthDayWeekday', {
          month: month + 1,
          monthName: monthShortLabel(month),
          day,
          weekday: wd,
        }),
        seconds,
        minutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0,
        sessionCount: agg?.sessionCount ?? 0,
        bookCount: agg?.books.size ?? 0,
        isCurrent: key === todayKey,
        inFuture,
      })
    }
  } else {
    // 'all' with < 3 active months: show last 30 days daily trend
    for (let offset = 29; offset >= 0; offset -= 1) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset)
      const key = dayKeyFromDate(d)
      const agg = dailyMap.get(key)
      const seconds = agg?.seconds ?? 0
      const wd = weekdayFullLabel(weekdayMondayIndex(d))
      const showTickLabel = offset === 0 || offset === 29 || offset % 6 === 0
      buckets.push({
        key,
        label: offset === 0 ? t('stats.relative.today') : `${d.getMonth() + 1}/${d.getDate()}`,
        showTickLabel,
        fullLabel: t('stats.date.monthDayWeekday', {
          month: d.getMonth() + 1,
          monthName: monthShortLabel(d.getMonth()),
          day: d.getDate(),
          weekday: wd,
        }),
        seconds,
        minutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0,
        sessionCount: agg?.sessionCount ?? 0,
        bookCount: agg?.books.size ?? 0,
        isCurrent: key === todayKey,
        inFuture: false,
      })
    }
  }

  const elapsed = buckets.filter((b) => !b.inFuture)
  const active = elapsed.filter((b) => b.seconds > 0)
  const sum = elapsed.reduce((acc, b) => acc + b.seconds, 0)
  const maxSeconds = Math.max(0, ...buckets.map((b) => b.seconds))
  const subtitle =
    period === 'week'
      ? t('stats.trend.weekDailySubtitle')
      : period === 'month'
        ? t('stats.trend.monthDailySubtitle', {
            month: today.getMonth() + 1,
            monthName: monthShortLabel(today.getMonth()),
          })
        : t('stats.trend.last30DaysSubtitle')

  return {
    granularity: 'day',
    subtitle,
    averageLabel: t('stats.trend.dailyAverage'),
    buckets,
    maxSeconds,
    averageSeconds: elapsed.length > 0 ? Math.round(sum / elapsed.length) : 0,
    activeAverageSeconds: active.length > 0 ? Math.round(sum / active.length) : 0,
  }
}

export function buildReadingStats(input: {
  sessions: Session[]
  books: Book[]
  excerpts?: Excerpt[]
  period: StatsPeriod
  now?: Date
}): ReadingStatsSnapshot {
  const { sessions, books, excerpts = [], period, now = new Date() } = input
  const booksById = new Map(books.map((book) => [book.id, book]))
  const { start: periodStart, end: periodEnd, label: periodLabel } = periodBounds(period, now)

  let readingBooks = 0
  let finishedBooks = 0
  let unreadBooks = 0
  for (const book of books) {
    const status = bookReadingStatus(book.progress)
    if (status === 'finished') finishedBooks += 1
    else if (status === 'reading') readingBooks += 1
    else unreadBooks += 1
  }

  let totalExcerpts = 0
  let totalNotes = 0
  const totalExcerptBookSet = new Set<string>()
  let scopedExcerpts = 0
  let scopedNotes = 0
  const scopedExcerptBookSet = new Set<string>()
  const excerptCountByBook = new Map<string, number>()

  for (const excerpt of excerpts) {
    if (!booksById.has(excerpt.bookId)) continue
    const hasNote = Boolean(excerpt.note?.trim())
    totalExcerpts += 1
    if (hasNote) totalNotes += 1
    totalExcerptBookSet.add(excerpt.bookId)

    const created = parseStoredDate(excerpt.createdAt)
    const inPeriod =
      period === 'all' ||
      (created !== null &&
        (periodStart === null || created >= periodStart) &&
        (periodEnd === null || created < periodEnd))

    if (inPeriod) {
      scopedExcerpts += 1
      if (hasNote) scopedNotes += 1
      scopedExcerptBookSet.add(excerpt.bookId)
      excerptCountByBook.set(excerpt.bookId, (excerptCountByBook.get(excerpt.bookId) ?? 0) + 1)
    }
  }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const todayKey = dayKeyFromDate(today)
  const allActiveDates: Date[] = []
  const allActiveDayKeys = new Set<string>()
  const allActiveMonths = new Set<string>()
  const allDailyMap = new Map<string, DailyAgg>()
  const allMonthlyMap = new Map<string, DailyAgg>()

  let todaySeconds = 0
  let scopedSeconds = 0
  let scopedSessionCount = 0
  const scopedActiveDayKeys = new Set<string>()

  const slotSeconds: Record<TimeSlotId, number> = {
    morning: 0,
    afternoon: 0,
    evening: 0,
    lateNight: 0,
  }
  const weekdaySeconds = [0, 0, 0, 0, 0, 0, 0]

  type BookAccum = {
    seconds: number
    sessionCount: number
    days: Set<string>
    lastReadAt: Date
  }
  const bookAccumById = new Map<string, BookAccum>()

  for (const session of sessions) {
    if (session.durationSeconds <= 0) continue
    if (!booksById.has(session.bookId)) continue
    const started = parseStoredDate(session.startedAt)
    if (!started) continue

    const dayDate = new Date(started.getFullYear(), started.getMonth(), started.getDate())
    const dayKey = dayKeyFromDate(dayDate)
    const monthKey = `${started.getFullYear()}-${started.getMonth() + 1}`

    if (!allActiveDayKeys.has(dayKey)) {
      allActiveDayKeys.add(dayKey)
      allActiveDates.push(dayDate)
    }
    allActiveMonths.add(monthKey)

    if (dayKey === todayKey) {
      todaySeconds += session.durationSeconds
    }

    let dailyEntry = allDailyMap.get(dayKey)
    if (!dailyEntry) {
      dailyEntry = { seconds: 0, sessionCount: 0, books: new Set() }
      allDailyMap.set(dayKey, dailyEntry)
    }
    dailyEntry.seconds += session.durationSeconds
    dailyEntry.sessionCount += 1
    dailyEntry.books.add(session.bookId)

    let monthlyEntry = allMonthlyMap.get(monthKey)
    if (!monthlyEntry) {
      monthlyEntry = { seconds: 0, sessionCount: 0, books: new Set() }
      allMonthlyMap.set(monthKey, monthlyEntry)
    }
    monthlyEntry.seconds += session.durationSeconds
    monthlyEntry.sessionCount += 1
    monthlyEntry.books.add(session.bookId)

    // Clip session to period window if period !== 'all'
    let effectiveStart = started
    let effectiveSeconds = session.durationSeconds
    if (periodStart !== null && periodEnd !== null) {
      const parsedEnd = parseStoredDate(session.endedAt)
      const sessionEnd =
        parsedEnd && parsedEnd.getTime() > started.getTime()
          ? parsedEnd
          : new Date(started.getTime() + session.durationSeconds * 1000)
      const clippedStartMs = Math.max(started.getTime(), periodStart.getTime())
      const clippedEndMs = Math.min(sessionEnd.getTime(), periodEnd.getTime())
      const overlapSeconds = Math.min(
        session.durationSeconds,
        Math.floor((clippedEndMs - clippedStartMs) / 1000),
      )
      if (overlapSeconds <= 0) continue
      effectiveStart = new Date(clippedStartMs)
      effectiveSeconds = overlapSeconds
    }

    const effectiveDayKey = dayKeyFromDate(effectiveStart)
    scopedSeconds += effectiveSeconds
    scopedSessionCount += 1
    scopedActiveDayKeys.add(effectiveDayKey)

    distributeSessionToTimeSlots(effectiveStart, effectiveSeconds, slotSeconds)
    weekdaySeconds[weekdayMondayIndex(effectiveStart)] += effectiveSeconds

    const parsedEnded = parseStoredDate(session.endedAt)
    const lastMoment =
      parsedEnded && parsedEnded.getTime() >= effectiveStart.getTime()
        ? parsedEnded
        : effectiveStart

    const existingBook = bookAccumById.get(session.bookId)
    if (existingBook) {
      existingBook.seconds += effectiveSeconds
      existingBook.sessionCount += 1
      existingBook.days.add(effectiveDayKey)
      if (lastMoment.getTime() > existingBook.lastReadAt.getTime()) {
        existingBook.lastReadAt = lastMoment
      }
    } else {
      bookAccumById.set(session.bookId, {
        seconds: effectiveSeconds,
        sessionCount: 1,
        days: new Set([effectiveDayKey]),
        lastReadAt: lastMoment,
      })
    }
  }

  const { currentStreak, longestStreak } = computeReadingStreaks(allActiveDates, today)
  const scopedActiveDays = scopedActiveDayKeys.size
  const averageActiveDaySeconds =
    scopedActiveDays > 0 ? Math.round(scopedSeconds / scopedActiveDays) : 0

  const trend = buildTrend(period, now, allDailyMap, allMonthlyMap, allActiveMonths.size)

  const totalSlotSeconds =
    slotSeconds.morning + slotSeconds.afternoon + slotSeconds.evening + slotSeconds.lateNight
  const timeSlots: TimeSlotStat[] = TIME_SLOT_META.map((meta) => {
    const secs = Math.round(slotSeconds[meta.id])
    return {
      id: meta.id,
      label: t(meta.labelKey),
      rangeLabel: meta.rangeLabel,
      seconds: secs,
      minutes: secs > 0 ? Math.max(1, Math.round(secs / 60)) : 0,
      share: totalSlotSeconds > 0 ? Math.round((secs / totalSlotSeconds) * 100) : 0,
    }
  })

  const totalWeekdaySeconds = weekdaySeconds.reduce((acc, s) => acc + s, 0)
  const weekdays: WeekdayStat[] = WEEKDAY_SHORT_KEYS.map((shortKey, index) => {
    const secs = weekdaySeconds[index]
    return {
      index,
      shortLabel: t(shortKey),
      label: weekdayFullLabel(index),
      seconds: secs,
      minutes: secs > 0 ? Math.max(1, Math.round(secs / 60)) : 0,
      share: totalWeekdaySeconds > 0 ? Math.round((secs / totalWeekdaySeconds) * 100) : 0,
    }
  })

  const topTimeSlot =
    totalSlotSeconds > 0
      ? [...timeSlots].sort((a, b) => b.seconds - a.seconds)[0] ?? null
      : null
  const topWeekday =
    totalWeekdaySeconds > 0
      ? [...weekdays].sort((a, b) => b.seconds - a.seconds)[0] ?? null
      : null
  const habitSummary =
    topTimeSlot && topWeekday
      ? t('stats.habits.summary', { slot: topTimeSlot.label, weekday: topWeekday.label })
      : null

  const sortedBooks = [...bookAccumById.entries()]
    .filter(([id]) => booksById.has(id))
    .sort((a, b) => {
      if (b[1].seconds !== a[1].seconds) return b[1].seconds - a[1].seconds
      return b[1].lastReadAt.getTime() - a[1].lastReadAt.getTime()
    })

  const maxBookSeconds = sortedBooks[0]?.[1].seconds ?? 1
  const rankedBooks: RankedBookStat[] = sortedBooks.map(([id, accum]) => {
    const book = booksById.get(id)!
    return {
      id,
      book,
      title: book.title,
      author: book.author,
      seconds: accum.seconds,
      minutes: Math.max(1, Math.round(accum.seconds / 60)),
      shareOfPeriod: scopedSeconds > 0 ? Math.round((accum.seconds / scopedSeconds) * 100) : 0,
      barPercentage: Math.max(5, Math.round((accum.seconds / maxBookSeconds) * 100)),
      progress: book.progress,
      status: bookReadingStatus(book.progress),
      activeDays: accum.days.size,
      sessionCount: accum.sessionCount,
      excerptCount: excerptCountByBook.get(id) ?? 0,
      lastReadAt: accum.lastReadAt,
    }
  })

  return {
    period,
    periodLabel,
    scopedSeconds,
    todaySeconds,
    scopedSessionCount,
    scopedActiveDays,
    allTimeActiveDays: allActiveDayKeys.size,
    averageActiveDaySeconds,
    currentStreak,
    longestStreak,
    scopedBooksRead: rankedBooks.length,
    library: {
      totalBooks: books.length,
      readingBooks,
      finishedBooks,
      unreadBooks,
    },
    excerpts: {
      totalExcerpts,
      totalNotes,
      totalExcerptBooks: totalExcerptBookSet.size,
      scopedExcerpts,
      scopedNotes,
      scopedExcerptBooks: scopedExcerptBookSet.size,
    },
    trend,
    habits: {
      timeSlots,
      weekdays,
      topTimeSlot,
      topWeekday,
      summary: habitSummary,
    },
    rankedBooks,
  }
}
