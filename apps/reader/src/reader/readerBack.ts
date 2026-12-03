import type { ExcerptNavReturn } from './excerptNav'

export type ReaderBackState = {
  hasOverlay: boolean
  hasAiPanel: boolean
  hasSelection: boolean
  sidebarOpen: boolean
  hasFooterPanel: boolean
  excerptReturn: ExcerptNavReturn | null
  hasSearchNav: boolean
  chromeVisible: boolean
}

export type ReaderBackAction =
  | 'close-overlay'
  | 'close-ai'
  | 'clear-selection'
  | 'close-sidebar'
  | 'close-footer-panel'
  | 'return-to-excerpts-sidebar'
  | 'clear-search-nav'
  | 'hide-chrome'
  | 'close-reader'

export function resolveReaderBackAction(state: ReaderBackState): ReaderBackAction {
  if (state.hasOverlay) return 'close-overlay'
  if (state.hasAiPanel) return 'close-ai'
  if (state.hasSelection) return 'clear-selection'
  if (state.sidebarOpen) return 'close-sidebar'
  if (state.hasFooterPanel) return 'close-footer-panel'
  if (state.excerptReturn === 'sidebar') return 'return-to-excerpts-sidebar'
  if (state.excerptReturn === 'close') return 'close-reader'
  if (state.hasSearchNav) return 'clear-search-nav'
  if (state.chromeVisible) return 'hide-chrome'
  return 'close-reader'
}
