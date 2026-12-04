import { describe, expect, it } from 'vitest'
import {
  computeOverlapRatio,
  findBestDropTarget,
  nextDefaultShelfName,
  type DropCandidate,
  type Rect,
} from './bookDragMerge'

describe('bookDragMerge', () => {
  it('computes exact intersection ratio against the smaller rect area', () => {
    const base: Rect = { left: 0, top: 0, right: 100, bottom: 150 }
    expect(computeOverlapRatio(base, { left: 100, top: 0, right: 200, bottom: 150 })).toBe(0)
    expect(computeOverlapRatio(base, base)).toBe(1)
    expect(computeOverlapRatio(base, { left: 50, top: 0, right: 150, bottom: 150 })).toBeCloseTo(0.5)
    expect(computeOverlapRatio(base, { left: 70, top: 0, right: 170, bottom: 150 })).toBeCloseTo(0.3)
  })

  it('requires entering threshold and applies hysteresis for the locked target', () => {
    const candidates: DropCandidate[] = [
      { kind: 'book', id: 'book-2', label: '三体', rect: { left: 100, top: 0, right: 200, bottom: 150 } },
      { kind: 'shelf', id: 'shelf-1', label: '科幻', rect: { left: 220, top: 0, right: 320, bottom: 150 } },
    ]

    // 30% overlap is below the 35% enter threshold -> no merge target yet.
    const lightOverlap: Rect = { left: 30, top: 0, right: 130, bottom: 150 }
    expect(findBestDropTarget(lightOverlap, candidates, null)).toBeNull()

    // 40% overlap crosses 35% enter threshold -> locks onto book-2.
    const strongOverlap: Rect = { left: 40, top: 0, right: 140, bottom: 150 }
    const locked = findBestDropTarget(strongOverlap, candidates, null)
    expect(locked?.id).toBe('book-2')
    expect(locked?.kind).toBe('book')

    // Backing off to 30% stays locked because 30% >= 25% stay threshold.
    const stayed = findBestDropTarget(lightOverlap, candidates, { kind: 'book', id: 'book-2' })
    expect(stayed?.id).toBe('book-2')

    // Backing off to 20% releases the lock.
    const released: Rect = { left: 20, top: 0, right: 120, bottom: 150 }
    expect(findBestDropTarget(released, candidates, { kind: 'book', id: 'book-2' })).toBeNull()
  })

  it('picks the candidate with the largest overlap when overlapping multiple cards', () => {
    const candidates: DropCandidate[] = [
      { kind: 'book', id: 'book-a', label: 'A', rect: { left: 0, top: 0, right: 100, bottom: 150 } },
      { kind: 'shelf', id: 'shelf-b', label: 'B', rect: { left: 100, top: 0, right: 200, bottom: 150 } },
    ]
    const dragged: Rect = { left: 60, top: 0, right: 160, bottom: 150 }
    // 40% over book-a, 60% over shelf-b -> shelf-b wins.
    expect(findBestDropTarget(dragged, candidates, null)?.id).toBe('shelf-b')
  })

  it('generates unique sequential default directory names', () => {
    expect(nextDefaultShelfName([])).toBe('新建目录')
    expect(nextDefaultShelfName([{ id: '1', name: '小说', sortOrder: 0 }])).toBe('新建目录')
    expect(nextDefaultShelfName([{ id: '1', name: '新建目录', sortOrder: 0 }])).toBe('新建目录 2')
    expect(
      nextDefaultShelfName([
        { id: '1', name: '新建目录', sortOrder: 0 },
        { id: '2', name: '新建目录 2', sortOrder: 1 },
      ]),
    ).toBe('新建目录 3')
  })
})
