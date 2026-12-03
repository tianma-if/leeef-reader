import { describe, expect, it } from 'vitest'
import { createExcerptNav, reconcileExcerptNav, stepExcerptNav } from './excerptNav'
import { resolveReaderBackAction, type ReaderBackState } from './readerBack'

const sample = [
  { id: 'e1', locator: 'cfi-1' },
  { id: 'e2', locator: 'cfi-2' },
  { id: 'e3', locator: 'cfi-3' },
]

describe('excerptNav', () => {
  it('creates clamped navigation state and steps prev/next within bounds', () => {
    const nav = createExcerptNav(sample, 1, 'sidebar')
    expect(nav).toEqual({ items: sample, index: 1, returnTo: 'sidebar' })

    const prev = stepExcerptNav(nav, -1)
    expect(prev?.target).toEqual({ id: 'e1', locator: 'cfi-1' })
    expect(prev?.next.index).toBe(0)
    expect(stepExcerptNav(prev!.next, -1)).toBeNull()

    const next = stepExcerptNav(nav, 1)
    expect(next?.target).toEqual({ id: 'e3', locator: 'cfi-3' })
    expect(next?.next.index).toBe(2)
    expect(stepExcerptNav(next!.next, 1)).toBeNull()
  })

  it('reconciles deleted excerpts while preserving the active item when possible', () => {
    const nav = createExcerptNav(sample, 1, 'sidebar')
    const afterFirstDeleted = reconcileExcerptNav(nav, [sample[1], sample[2]])
    expect(afterFirstDeleted).toEqual({
      items: [sample[1], sample[2]],
      index: 0,
      returnTo: 'sidebar',
    })

    const afterActiveDeleted = reconcileExcerptNav(afterFirstDeleted, [sample[2]])
    expect(afterActiveDeleted).toEqual({
      items: [sample[2]],
      index: 0,
      returnTo: 'sidebar',
    })

    expect(reconcileExcerptNav(afterActiveDeleted, [])).toBeNull()
  })
})

describe('resolveReaderBackAction', () => {
  const idle: ReaderBackState = {
    hasOverlay: false,
    hasAiPanel: false,
    hasSelection: false,
    sidebarOpen: false,
    hasFooterPanel: false,
    excerptReturn: null,
    hasSearchNav: false,
    chromeVisible: false,
  }

  it('returns to the excerpts sidebar when browsing excerpts opened from the reader sidebar', () => {
    expect(resolveReaderBackAction({ ...idle, excerptReturn: 'sidebar' })).toBe('return-to-excerpts-sidebar')
    expect(resolveReaderBackAction({ ...idle, excerptReturn: 'sidebar', chromeVisible: true })).toBe('return-to-excerpts-sidebar')
  })

  it('closes the reader directly when browsing excerpts opened from NotesScreen', () => {
    expect(resolveReaderBackAction({ ...idle, excerptReturn: 'close' })).toBe('close-reader')
    expect(resolveReaderBackAction({ ...idle, excerptReturn: 'close', chromeVisible: true })).toBe('close-reader')
  })

  it('closes sidebar before exiting the reader', () => {
    expect(resolveReaderBackAction({ ...idle, sidebarOpen: true })).toBe('close-sidebar')
  })

  it('unwinds overlays, AI panel, selection, and footer panels before returning to excerpts', () => {
    expect(resolveReaderBackAction({ ...idle, hasOverlay: true, excerptReturn: 'sidebar' })).toBe('close-overlay')
    expect(resolveReaderBackAction({ ...idle, hasAiPanel: true, excerptReturn: 'sidebar' })).toBe('close-ai')
    expect(resolveReaderBackAction({ ...idle, hasSelection: true, excerptReturn: 'sidebar' })).toBe('clear-selection')
    expect(resolveReaderBackAction({ ...idle, hasFooterPanel: true, excerptReturn: 'sidebar' })).toBe('close-footer-panel')
  })

  it('hides chrome or clears search nav before closing reader during normal reading', () => {
    expect(resolveReaderBackAction({ ...idle, hasSearchNav: true })).toBe('clear-search-nav')
    expect(resolveReaderBackAction({ ...idle, chromeVisible: true })).toBe('hide-chrome')
    expect(resolveReaderBackAction(idle)).toBe('close-reader')
  })
})
