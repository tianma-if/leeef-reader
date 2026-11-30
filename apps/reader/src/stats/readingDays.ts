import type { Session } from '../api'

export function readingDay(value: string): string | null {
  const date = /^\d+$/.test(value) ? new Date(Number(value) * 1000) : new Date(value)
  if (!Number.isFinite(date.getTime())) return null
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

export function countReadingDays(sessions: Session[]): number {
  return new Set(sessions
    .filter((session) => session.durationSeconds > 0)
    .map((session) => readingDay(session.startedAt))
    .filter((day) => day !== null)).size
}

export type HeatmapDay = {
  key: string
  date: Date
  minutes: number
  level: 0 | 1 | 2 | 3 | 4
  inFuture: boolean
}

export type ReadingHeatmap = {
  weeks: HeatmapDay[][]
  activeDays: number
  currentStreak: number
}

function dayKeyFromDate(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

function intensityLevel(minutes: number): 0 | 1 | 2 | 3 | 4 {
  if (minutes <= 0) return 0
  if (minutes < 15) return 1
  if (minutes < 35) return 2
  if (minutes < 60) return 3
  return 4
}

export function buildReadingHeatmap(
  sessions: Session[],
  weekCount = 14,
  now = new Date(),
): ReadingHeatmap {
  const secondsByDay = new Map<string, number>()
  for (const session of sessions) {
    if (session.durationSeconds <= 0) continue
    const key = readingDay(session.startedAt)
    if (!key) continue
    secondsByDay.set(key, (secondsByDay.get(key) ?? 0) + session.durationSeconds)
  }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const todayWeekday = (today.getDay() + 6) % 7 // Mon=0 .. Sun=6
  const endOfGrid = new Date(today)
  endOfGrid.setDate(today.getDate() + (6 - todayWeekday))
  const startOfGrid = new Date(endOfGrid)
  startOfGrid.setDate(endOfGrid.getDate() - weekCount * 7 + 1)

  const weeks: HeatmapDay[][] = []
  let activeDays = 0
  for (let w = 0; w < weekCount; w += 1) {
    const col: HeatmapDay[] = []
    for (let d = 0; d < 7; d += 1) {
      const date = new Date(startOfGrid)
      date.setDate(startOfGrid.getDate() + w * 7 + d)
      const inFuture = date.getTime() > today.getTime()
      const key = dayKeyFromDate(date)
      const seconds = inFuture ? 0 : (secondsByDay.get(key) ?? 0)
      const minutes = seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0
      if (minutes > 0) activeDays += 1
      col.push({
        key,
        date,
        minutes,
        level: intensityLevel(minutes),
        inFuture,
      })
    }
    weeks.push(col)
  }

  // Compute current consecutive reading streak ending today or yesterday
  let currentStreak = 0
  const cursor = new Date(today)
  if (!secondsByDay.has(dayKeyFromDate(cursor))) {
    cursor.setDate(cursor.getDate() - 1)
  }
  while (secondsByDay.has(dayKeyFromDate(cursor))) {
    currentStreak += 1
    cursor.setDate(cursor.getDate() - 1)
  }

  return { weeks, activeDays, currentStreak }
}
