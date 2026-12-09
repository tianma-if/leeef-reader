import { describe, expect, it } from 'vitest'
import {
  buildReadingHeatmap,
  buildReadingStats,
  computeReadingStreaks,
  countReadingDays,
  formatDurationParts,
  formatRelativeDay,
  readingDay,
} from './readingDays'
import type { Book, Excerpt, Session } from '../api'

function makeBook(overrides: Partial<Book> & { id: string; title: string }): Book {
  return {
    sha256: overrides.id,
    mediaType: 'application/epub+zip',
    isAvailableLocally: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    progress: 0,
    tags: [],
    shelfIds: [],
    ...overrides,
  }
}

describe('reading days & stats model', () => {
  it('groups seconds and ISO dates by the local calendar day', () => {
    const morning = new Date(2026, 8, 22, 8)
    const evening = new Date(2026, 8, 22, 20)
    const nextDay = new Date(2026, 8, 23, 8)
    const sessions = [morning, evening, nextDay].map((date, index) => ({
      id: String(index),
      bookId: 'book',
      durationSeconds: 10,
      startedAt: index === 1 ? date.toISOString() : String(date.getTime() / 1000),
      endedAt: date.toISOString(),
    }))
    expect(countReadingDays(sessions)).toBe(2)
    expect(readingDay(morning.toISOString())).toBe('2026-9-22')
  })

  it('ignores invalid dates and empty sessions', () => {
    const sessions = [
      { startedAt: 'invalid', durationSeconds: 10 },
      { startedAt: '2026-09-22T12:00:00Z', durationSeconds: 0 },
    ] as Session[]
    expect(countReadingDays(sessions)).toBe(0)
  })

  it('builds a weekly heatmap, per-day book details, month labels, and streaks', () => {
    const now = new Date(2026, 8, 23, 18) // Wed Sep 23, 2026
    const books = new Map<string, Book>([
      ['b1', makeBook({ id: 'b1', title: '规则怪谈' })],
      ['b2', makeBook({ id: 'b2', title: '神秘复苏' })],
    ])
    const sessions: Session[] = [
      // Historical 4-day streak in August
      ...[10, 11, 12, 13].map((day, idx) => ({
        id: `aug-${idx}`,
        bookId: 'b2',
        durationSeconds: 1200,
        startedAt: new Date(2026, 7, day, 20).toISOString(),
        endedAt: new Date(2026, 7, day, 20, 20).toISOString(),
      })),
      {
        id: '1',
        bookId: 'b1',
        durationSeconds: 1800,
        startedAt: new Date(2026, 8, 22, 9).toISOString(),
        endedAt: new Date(2026, 8, 22, 9, 30).toISOString(),
      },
      {
        id: '2',
        bookId: 'b1',
        durationSeconds: 3600,
        startedAt: new Date(2026, 8, 23, 10).toISOString(),
        endedAt: new Date(2026, 8, 23, 11).toISOString(),
      },
      {
        id: 'deleted-session',
        bookId: 'missing-book',
        durationSeconds: 7200,
        startedAt: new Date(2026, 8, 23, 12).toISOString(),
        endedAt: new Date(2026, 8, 23, 14).toISOString(),
      },
    ]

    const heatmap = buildReadingHeatmap(sessions, 12, now, books)
    expect(heatmap.weeks).toHaveLength(12)
    expect(heatmap.activeDays).toBe(6)
    expect(heatmap.currentStreak).toBe(2)
    expect(heatmap.longestStreak).toBe(4)
    expect(heatmap.monthLabels.length).toBeGreaterThan(0)

    const todayCell = heatmap.weeks.flat().find((cell) => cell.isToday)
    expect(todayCell?.minutes).toBe(60)
    expect(todayCell?.books).toEqual([
      { bookId: 'b1', title: '规则怪谈', seconds: 3600, minutes: 60 },
    ])
  })

  it('computes current and longest streaks accurately when today has no reading yet', () => {
    const now = new Date(2026, 11, 9, 10)
    const dates = [
      new Date(2026, 10, 1),
      new Date(2026, 10, 2),
      new Date(2026, 10, 3),
      new Date(2026, 10, 4),
      new Date(2026, 10, 5),
      new Date(2026, 11, 7),
      new Date(2026, 11, 8),
    ]
    const streaks = computeReadingStreaks(dates, now)
    expect(streaks.currentStreak).toBe(2) // Dec 7-8 (yesterday) keeps streak alive
    expect(streaks.longestStreak).toBe(5)
  })

  it('aggregates period stats, filters deleted books, splits cross-hour habits, and ranks books', () => {
    const now = new Date(2026, 11, 9, 18, 0, 0) // Wed Dec 9, 2026
    const books: Book[] = [
      makeBook({ id: 'b1', title: '第一本书', author: '作者甲', progress: 0.45 }),
      makeBook({ id: 'b2', title: '第二本书', author: '作者乙', progress: 1 }),
      makeBook({ id: 'b3', title: '未读书籍', progress: 0 }),
    ]

    const sessions: Session[] = [
      // Cross-hour session on Monday Dec 7: 21:30 -> 22:30 (30m evening, 30m lateNight)
      {
        id: 's1',
        bookId: 'b1',
        durationSeconds: 3600,
        startedAt: new Date(2026, 11, 7, 21, 30, 0).toISOString(),
        endedAt: new Date(2026, 11, 7, 22, 30, 0).toISOString(),
      },
      // Today Wed Dec 9: 22:10 -> 23:10 (60m lateNight)
      {
        id: 's2',
        bookId: 'b1',
        durationSeconds: 3600,
        startedAt: new Date(2026, 11, 9, 22, 10, 0).toISOString(),
        endedAt: new Date(2026, 11, 9, 23, 10, 0).toISOString(),
      },
      // Earlier in November (excluded from 'week' & 'month', included in 'year' & 'all')
      {
        id: 's3',
        bookId: 'b2',
        durationSeconds: 5400,
        startedAt: new Date(2026, 10, 15, 9, 0, 0).toISOString(),
        endedAt: new Date(2026, 10, 15, 10, 30, 0).toISOString(),
      },
      // Deleted book session (must be ignored everywhere)
      {
        id: 's-deleted',
        bookId: 'deleted-id',
        durationSeconds: 9999,
        startedAt: new Date(2026, 11, 9, 8, 0, 0).toISOString(),
        endedAt: new Date(2026, 11, 9, 10, 46, 39).toISOString(),
      },
    ]

    const excerpts: Excerpt[] = [
      {
        id: 'e1',
        bookId: 'b1',
        locator: 'cfi1',
        quote: '摘录一',
        note: '我的想法',
        color: 'gold',
        createdAt: new Date(2026, 11, 9, 12, 0, 0).toISOString(),
      },
      {
        id: 'e2',
        bookId: 'b2',
        locator: 'cfi2',
        quote: '十一月摘录',
        note: '   ',
        color: 'gold',
        createdAt: new Date(2026, 10, 15, 10, 0, 0).toISOString(),
      },
      {
        id: 'e-deleted',
        bookId: 'deleted-id',
        locator: 'cfi3',
        quote: '已删书摘录',
        note: '不应计入',
        color: 'gold',
        createdAt: new Date(2026, 11, 9, 12, 0, 0).toISOString(),
      },
    ]

    const weekStats = buildReadingStats({
      sessions,
      books,
      excerpts,
      period: 'week',
      now,
    })

    expect(weekStats.scopedSeconds).toBe(7200)
    expect(weekStats.todaySeconds).toBe(3600)
    expect(weekStats.scopedActiveDays).toBe(2)
    expect(weekStats.allTimeActiveDays).toBe(3)
    expect(weekStats.library).toEqual({
      totalBooks: 3,
      readingBooks: 1,
      finishedBooks: 1,
      unreadBooks: 1,
    })
    expect(weekStats.excerpts).toEqual({
      totalExcerpts: 2,
      totalNotes: 1,
      totalExcerptBooks: 2,
      scopedExcerpts: 1,
      scopedNotes: 1,
      scopedExcerptBooks: 1,
    })

    // Cross-hour habit attribution: 1800s evening + 5400s lateNight
    const evening = weekStats.habits.timeSlots.find((s) => s.id === 'evening')
    const lateNight = weekStats.habits.timeSlots.find((s) => s.id === 'lateNight')
    expect(evening?.seconds).toBe(1800)
    expect(lateNight?.seconds).toBe(5400)
    expect(weekStats.habits.topTimeSlot?.id).toBe('lateNight')

    // Week trend has 7 daily buckets (Mon..Sun), Mon..Wed elapsed (3 days), sum=7200 -> avg=2400s
    expect(weekStats.trend.buckets).toHaveLength(7)
    expect(weekStats.trend.averageSeconds).toBe(2400)

    // Ranked books in week: only b1
    expect(weekStats.rankedBooks).toHaveLength(1)
    expect(weekStats.rankedBooks[0].id).toBe('b1')
    expect(weekStats.rankedBooks[0].excerptCount).toBe(1)
    expect(weekStats.rankedBooks[0].activeDays).toBe(2)

    // Year stats includes b2 from November and 12 monthly buckets
    const yearStats = buildReadingStats({
      sessions,
      books,
      excerpts,
      period: 'year',
      now,
    })
    expect(yearStats.scopedSeconds).toBe(12_600)
    expect(yearStats.trend.granularity).toBe('month')
    expect(yearStats.trend.buckets).toHaveLength(12)
    expect(yearStats.rankedBooks.map((b) => b.id)).toEqual(['b1', 'b2'])
  })

  it('formats durations and relative days cleanly', () => {
    expect(formatDurationParts(0)).toEqual({ value: '0', unit: '分钟', text: '0 分钟' })
    expect(formatDurationParts(1500)).toEqual({ value: '25', unit: '分钟', text: '25 分钟' })
    expect(formatDurationParts(54_720)).toEqual({ value: '15.2', unit: '小时', text: '15.2 小时' })

    const now = new Date(2026, 11, 9, 15, 0)
    expect(formatRelativeDay(new Date(2026, 11, 9, 8, 0), now)).toBe('今天')
    expect(formatRelativeDay(new Date(2026, 11, 8, 23, 0), now)).toBe('昨天')
    expect(formatRelativeDay(new Date(2026, 11, 6, 12, 0), now)).toBe('3 天前')
    expect(formatRelativeDay(new Date(2026, 10, 20, 12, 0), now)).toBe('11月20日')
  })
})
