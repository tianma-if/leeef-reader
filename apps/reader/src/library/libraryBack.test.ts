import { describe, expect, it } from 'vitest'
import type { Shelf } from '../api'
import { normalizedShelfParentId } from './libraryFolders'
import { canLibraryGoBack, resolveLibraryBackAction } from './libraryBack'

describe('libraryBack', () => {
  const shelves: Shelf[] = [
    { id: 'genre', parentId: null, name: '类型小说', sortOrder: 0 },
    { id: 'mystery', parentId: 'genre', name: '悬疑推理与志怪', sortOrder: 0 },
    { id: 'noir', parentId: 'mystery', name: '硬汉派', sortOrder: 0 },
  ]

  it('steps up one folder level at a time until reaching bookshelf root', () => {
    // Depth 3 -> Depth 2
    const step1State = {
      isDraggingBook: false,
      isSelecting: false,
      activeShelfId: 'noir',
      parentShelfId: normalizedShelfParentId(shelves, 'noir'),
    }
    expect(canLibraryGoBack(step1State)).toBe(true)
    expect(resolveLibraryBackAction(step1State)).toEqual({
      type: 'navigate-shelf',
      shelfId: 'mystery',
    })

    // Depth 2 -> Depth 1
    const step2State = {
      isDraggingBook: false,
      isSelecting: false,
      activeShelfId: 'mystery',
      parentShelfId: normalizedShelfParentId(shelves, 'mystery'),
    }
    expect(canLibraryGoBack(step2State)).toBe(true)
    expect(resolveLibraryBackAction(step2State)).toEqual({
      type: 'navigate-shelf',
      shelfId: 'genre',
    })

    // Depth 1 -> Root (null)
    const step3State = {
      isDraggingBook: false,
      isSelecting: false,
      activeShelfId: 'genre',
      parentShelfId: normalizedShelfParentId(shelves, 'genre'),
    }
    expect(canLibraryGoBack(step3State)).toBe(true)
    expect(resolveLibraryBackAction(step3State)).toEqual({
      type: 'navigate-shelf',
      shelfId: null,
    })

    // Root -> allow Android default app exit
    const rootState = {
      isDraggingBook: false,
      isSelecting: false,
      activeShelfId: null,
      parentShelfId: null,
    }
    expect(canLibraryGoBack(rootState)).toBe(false)
    expect(resolveLibraryBackAction(rootState)).toEqual({ type: 'none' })
  })

  it('exits batch selection mode before leaving the current subfolder', () => {
    const state = {
      isDraggingBook: false,
      isSelecting: true,
      activeShelfId: 'mystery',
      parentShelfId: 'genre',
    }
    expect(canLibraryGoBack(state)).toBe(true)
    expect(resolveLibraryBackAction(state)).toEqual({ type: 'exit-selection' })
  })

  it('cancels active book drag before exiting selection or leaving the subfolder', () => {
    const state = {
      isDraggingBook: true,
      isSelecting: true,
      activeShelfId: 'mystery',
      parentShelfId: 'genre',
    }
    expect(canLibraryGoBack(state)).toBe(true)
    expect(resolveLibraryBackAction(state)).toEqual({ type: 'cancel-drag' })
  })
})
