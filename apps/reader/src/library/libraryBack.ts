export type LibraryBackState = {
  isDraggingBook: boolean
  isSelecting: boolean
  hasSearchQuery: boolean
  hasStatusFilter: boolean
  filtersOpen: boolean
  activeShelfId: string | null
  parentShelfId: string | null
}

export type LibraryBackAction =
  | { type: 'cancel-drag' }
  | { type: 'exit-selection' }
  | { type: 'reset-filters' }
  | { type: 'close-filters' }
  | { type: 'navigate-shelf'; shelfId: string | null }
  | { type: 'none' }

export function canLibraryGoBack(
  state: Pick<
    LibraryBackState,
    | 'isDraggingBook'
    | 'isSelecting'
    | 'hasSearchQuery'
    | 'hasStatusFilter'
    | 'filtersOpen'
    | 'activeShelfId'
  >,
): boolean {
  return (
    state.isDraggingBook ||
    state.isSelecting ||
    state.hasSearchQuery ||
    state.hasStatusFilter ||
    state.filtersOpen ||
    state.activeShelfId !== null
  )
}

export function resolveLibraryBackAction(state: LibraryBackState): LibraryBackAction {
  if (state.isDraggingBook) return { type: 'cancel-drag' }
  if (state.isSelecting) return { type: 'exit-selection' }
  if (state.hasSearchQuery || state.hasStatusFilter) return { type: 'reset-filters' }
  if (state.filtersOpen) return { type: 'close-filters' }
  if (state.activeShelfId !== null) {
    return { type: 'navigate-shelf', shelfId: state.parentShelfId }
  }
  return { type: 'none' }
}
