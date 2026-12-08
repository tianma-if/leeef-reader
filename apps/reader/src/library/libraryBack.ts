export type LibraryBackState = {
  isDraggingBook: boolean
  isSelecting: boolean
  activeShelfId: string | null
  parentShelfId: string | null
}

export type LibraryBackAction =
  | { type: 'cancel-drag' }
  | { type: 'exit-selection' }
  | { type: 'navigate-shelf'; shelfId: string | null }
  | { type: 'none' }

export function canLibraryGoBack(
  state: Pick<LibraryBackState, 'isDraggingBook' | 'isSelecting' | 'activeShelfId'>,
): boolean {
  return state.isDraggingBook || state.isSelecting || state.activeShelfId !== null
}

export function resolveLibraryBackAction(state: LibraryBackState): LibraryBackAction {
  if (state.isDraggingBook) return { type: 'cancel-drag' }
  if (state.isSelecting) return { type: 'exit-selection' }
  if (state.activeShelfId !== null) {
    return { type: 'navigate-shelf', shelfId: state.parentShelfId }
  }
  return { type: 'none' }
}
