import { describe, expect, it } from 'vitest'
import type { Shelf } from '../api'
import { normalizedShelfParentId } from './libraryFolders'
import { canLibraryGoBack, resolveLibraryBackAction, type LibraryBackState } from './libraryBack'

describe('libraryBack', () => {
  const shelves: Shelf[] = [
    { id: 'genre', parentId: null, name: '类型小说', sortOrder: 0 },
    { id: 'mystery', parentId: 'genre', name: '悬疑推理与志怪', sortOrder: 0 },
    { id: 'noir', parentId: 'mystery', name: '硬汉派', sortOrder: 0 },
  ]

  const baseRootState: LibraryBackState = {
    isDraggingBook: false,
    isSelecting: false,
    hasSearchQuery: false,
    hasStatusFilter: false,
    filtersOpen: false,
    activeShelfId: null,
    parentShelfId: null,
  }

  it('steps up one folder level at a time until reaching bookshelf root', () => {
    // Depth 3 -> Depth 2
    const step1State: LibraryBackState = {
      ...baseRootState,
      activeShelfId: 'noir',
      parentShelfId: normalizedShelfParentId(shelves, 'noir'),
    }
    expect(canLibraryGoBack(step1State)).toBe(true)
    expect(resolveLibraryBackAction(step1State)).toEqual({
      type: 'navigate-shelf',
      shelfId: 'mystery',
    })

    // Depth 2 -> Depth 1
    const step2State: LibraryBackState = {
      ...baseRootState,
      activeShelfId: 'mystery',
      parentShelfId: normalizedShelfParentId(shelves, 'mystery'),
    }
    expect(canLibraryGoBack(step2State)).toBe(true)
    expect(resolveLibraryBackAction(step2State)).toEqual({
      type: 'navigate-shelf',
      shelfId: 'genre',
    })

    // Depth 1 -> Root (null)
    const step3State: LibraryBackState = {
      ...baseRootState,
      activeShelfId: 'genre',
      parentShelfId: normalizedShelfParentId(shelves, 'genre'),
    }
    expect(canLibraryGoBack(step3State)).toBe(true)
    expect(resolveLibraryBackAction(step3State)).toEqual({
      type: 'navigate-shelf',
      shelfId: null,
    })

    // Root -> allow Android default app exit
    expect(canLibraryGoBack(baseRootState)).toBe(false)
    expect(resolveLibraryBackAction(baseRootState)).toEqual({ type: 'none' })
  })

  it('returns to bookshelf root by resetting search query or status filter instead of exiting app', () => {
    const searchAtRoot: LibraryBackState = {
      ...baseRootState,
      hasSearchQuery: true,
    }
    expect(canLibraryGoBack(searchAtRoot)).toBe(true)
    expect(resolveLibraryBackAction(searchAtRoot)).toEqual({ type: 'reset-filters' })

    const statusFilterAtRoot: LibraryBackState = {
      ...baseRootState,
      hasStatusFilter: true,
      filtersOpen: true,
    }
    expect(canLibraryGoBack(statusFilterAtRoot)).toBe(true)
    expect(resolveLibraryBackAction(statusFilterAtRoot)).toEqual({ type: 'reset-filters' })
  })

  it('collapses expanded filter bar when no search query or status filter is active', () => {
    const filterBarOpenAtRoot: LibraryBackState = {
      ...baseRootState,
      filtersOpen: true,
    }
    expect(canLibraryGoBack(filterBarOpenAtRoot)).toBe(true)
    expect(resolveLibraryBackAction(filterBarOpenAtRoot)).toEqual({ type: 'close-filters' })
  })

  it('clears search/filter inside a subfolder before stepping up to the parent folder', () => {
    const searchingInSubfolder: LibraryBackState = {
      ...baseRootState,
      hasSearchQuery: true,
      activeShelfId: 'mystery',
      parentShelfId: 'genre',
    }
    expect(canLibraryGoBack(searchingInSubfolder)).toBe(true)
    expect(resolveLibraryBackAction(searchingInSubfolder)).toEqual({ type: 'reset-filters' })

    const afterResetInSubfolder: LibraryBackState = {
      ...searchingInSubfolder,
      hasSearchQuery: false,
    }
    expect(canLibraryGoBack(afterResetInSubfolder)).toBe(true)
    expect(resolveLibraryBackAction(afterResetInSubfolder)).toEqual({
      type: 'navigate-shelf',
      shelfId: 'genre',
    })
  })

  it('exits batch selection mode before clearing search/filter or leaving the current subfolder', () => {
    const state: LibraryBackState = {
      ...baseRootState,
      isSelecting: true,
      hasSearchQuery: true,
      activeShelfId: 'mystery',
      parentShelfId: 'genre',
    }
    expect(canLibraryGoBack(state)).toBe(true)
    expect(resolveLibraryBackAction(state)).toEqual({ type: 'exit-selection' })
  })

  it('cancels active book drag before exiting selection, clearing search, or leaving the subfolder', () => {
    const state: LibraryBackState = {
      ...baseRootState,
      isDraggingBook: true,
      isSelecting: true,
      hasSearchQuery: true,
      activeShelfId: 'mystery',
      parentShelfId: 'genre',
    }
    expect(canLibraryGoBack(state)).toBe(true)
    expect(resolveLibraryBackAction(state)).toEqual({ type: 'cancel-drag' })
  })
})
