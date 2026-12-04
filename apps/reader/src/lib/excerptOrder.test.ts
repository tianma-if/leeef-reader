import { describe, expect, it } from 'vitest'
import type { Excerpt } from '../api'
import {
  compareExcerptsByBookOrder,
  compareExcerptsByTime,
  excerptChapterGroupKey,
  excerptChapterTitle,
  parseCfiPosition,
  sortExcerptsByBookOrder,
} from './excerptOrder'

const makeExcerpt = (overrides: Partial<Excerpt>): Excerpt => ({
  id: 'e1',
  bookId: 'book-1',
  locator: 'epubcfi(/6/2!/4/2/1:0)',
  quote: 'quote',
  color: '#c4a35a',
  createdAt: '2026-10-01T08:00:00Z',
  ...overrides,
})

describe('parseCfiPosition', () => {
  it('parses point and range CFIs while ignoring assertions and escapes', () => {
    const range = parseCfiPosition('epubcfi(/6/14[ch^,7]!/4/2[p^]1],/1:4,/1:18)')
    expect(range).toEqual({
      start: [[[6, 0], [14, 0]], [[4, 0], [2, 0], [1, 4]]],
      end: [[[6, 0], [14, 0]], [[4, 0], [2, 0], [1, 18]]],
    })

    const point = parseCfiPosition('epubcfi(/6/4!/4/2/1:12~1.5@0:0)')
    expect(point).toEqual({
      start: [[[6, 0], [4, 0]], [[4, 0], [2, 0], [1, 12]]],
      end: [[[6, 0], [4, 0]], [[4, 0], [2, 0], [1, 12]]],
    })
  })

  it('rejects malformed or non-CFI locators', () => {
    expect(parseCfiPosition('chapter-1')).toBeNull()
    expect(parseCfiPosition('epubcfi(/6/2[unclosed)')).toBeNull()
    expect(parseCfiPosition('epubcfi(/6/2,invalid)')).toBeNull()
  })
})

describe('sortExcerptsByBookOrder', () => {
  it('orders excerpts by chapter/spine position and in-chapter offset regardless of createdAt', () => {
    const ch10 = makeExcerpt({
      id: 'ch10',
      locator: 'epubcfi(/6/20!/4/2,/1:0,/1:12)',
      createdAt: '2026-10-01T08:00:00Z',
    })
    const ch2Later = makeExcerpt({
      id: 'ch2-later',
      locator: 'epubcfi(/6/4!/4/6,/1:10,/1:25)',
      createdAt: '2026-10-02T08:00:00Z',
    })
    const ch2Earlier = makeExcerpt({
      id: 'ch2-earlier',
      locator: 'epubcfi(/6/4!/4/2,/1:5,/1:20)',
      createdAt: '2026-10-03T08:00:00Z',
    })
    const ch2SameParagraphLonger = makeExcerpt({
      id: 'ch2-longer',
      locator: 'epubcfi(/6/4!/4/2,/1:5,/1:30)',
      createdAt: '2026-10-01T09:00:00Z',
    })

    const sorted = sortExcerptsByBookOrder([ch10, ch2Later, ch2SameParagraphLonger, ch2Earlier])
    expect(sorted.map((item) => item.id)).toEqual([
      'ch2-earlier',
      'ch2-longer',
      'ch2-later',
      'ch10',
    ])
  })

  it('handles numeric spine indices greater than 9 without lexicographic glitches', () => {
    const spine2 = makeExcerpt({ id: 's2', locator: 'epubcfi(/6/4!/4/2/1:0)' })
    const spine10 = makeExcerpt({ id: 's10', locator: 'epubcfi(/6/20!/4/2/1:0)' })
    const spine5 = makeExcerpt({ id: 's5', locator: 'epubcfi(/6/10!/4/2/1:0)' })

    expect(sortExcerptsByBookOrder([spine10, spine5, spine2]).map((e) => e.id)).toEqual([
      's2',
      's5',
      's10',
    ])
  })

  it('places valid CFIs before non-CFI locators and falls back to oldest timestamp', () => {
    const valid = makeExcerpt({
      id: 'valid',
      locator: 'epubcfi(/6/6!/4/2/1:0)',
      createdAt: '2026-10-05T08:00:00Z',
    })
    const invalidEarly = makeExcerpt({
      id: 'invalid-early',
      locator: 'legacy-1',
      createdAt: '2026-10-01T08:00:00Z',
    })
    const invalidLate = makeExcerpt({
      id: 'invalid-late',
      locator: 'legacy-2',
      createdAt: '2026-10-02T08:00:00Z',
    })

    expect(sortExcerptsByBookOrder([invalidLate, valid, invalidEarly]).map((e) => e.id)).toEqual([
      'valid',
      'invalid-early',
      'invalid-late',
    ])
  })

  it('breaks equal-position ties by creation time ascending and then id', () => {
    const first = makeExcerpt({ id: 'b', createdAt: '2026-10-01T08:00:00Z' })
    const second = makeExcerpt({ id: 'a', createdAt: '2026-10-02T08:00:00Z' })
    expect(compareExcerptsByBookOrder(first, second)).toBeLessThan(0)
    expect(compareExcerptsByTime(first, second, 'newest')).toBeGreaterThan(0)
    expect(compareExcerptsByTime(first, second, 'oldest')).toBeLessThan(0)
  })
})

describe('chapter helpers', () => {
  it('normalizes chapter titles and keys', () => {
    expect(excerptChapterTitle({ chapter: { key: 'ch1.xhtml', title: '  第一章\n  序言  ' } })).toBe('第一章 序言')
    expect(excerptChapterGroupKey({ chapter: { key: 'ch1.xhtml', title: '第一章' } })).toBe('ch1.xhtml')
    expect(excerptChapterGroupKey({ chapter: { key: '', title: '第一章' } })).toBe('第一章')
    expect(excerptChapterGroupKey({ chapter: { key: 'ch1.xhtml', title: '   ' } })).toBe('')
    expect(excerptChapterGroupKey({ chapter: null })).toBe('')
  })
})
