export type SortKey = 'updated' | 'title' | 'author' | 'progress' | 'created'
export type SortDirection = 'asc' | 'desc'

export const LIBRARY_SORT_STORAGE_KEY = 'leeef_library_sort'
export const LIBRARY_SORT_DIRECTION_STORAGE_KEY = 'leeef_library_sort_dir'

const VALID_SORT_KEYS = new Set<SortKey>(['updated', 'title', 'author', 'progress', 'created'])

export function isSortKey(value: unknown): value is SortKey {
  return typeof value === 'string' && VALID_SORT_KEYS.has(value as SortKey)
}

export function isSortDirection(value: unknown): value is SortDirection {
  return value === 'asc' || value === 'desc'
}

export function defaultSortDirection(sort: SortKey): SortDirection {
  return sort === 'title' || sort === 'author' ? 'asc' : 'desc'
}

export function isDefaultSortPreference(sort: SortKey, direction: SortDirection): boolean {
  return sort === 'updated' && direction === 'desc'
}

function resolveReadableStorage(storage?: Pick<Storage, 'getItem'> | null): Pick<Storage, 'getItem'> | null {
  if (storage !== undefined) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

function resolveWritableStorage(storage?: Pick<Storage, 'setItem'> | null): Pick<Storage, 'setItem'> | null {
  if (storage !== undefined) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function readLibrarySortPreference(
  storage?: Pick<Storage, 'getItem'> | null,
): { sort: SortKey; direction: SortDirection } {
  const target = resolveReadableStorage(storage)
  let rawSort: string | null = null
  let rawDirection: string | null = null
  try {
    rawSort = target?.getItem(LIBRARY_SORT_STORAGE_KEY) ?? null
    rawDirection = target?.getItem(LIBRARY_SORT_DIRECTION_STORAGE_KEY) ?? null
  } catch {
    return { sort: 'updated', direction: 'desc' }
  }
  const sort: SortKey = isSortKey(rawSort) ? rawSort : 'updated'
  const direction: SortDirection = isSortDirection(rawDirection)
    ? rawDirection
    : defaultSortDirection(sort)
  return { sort, direction }
}

export function writeLibrarySortPreference(
  sort: SortKey,
  direction: SortDirection,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const target = resolveWritableStorage(storage)
  if (!target) return
  try {
    target.setItem(LIBRARY_SORT_STORAGE_KEY, sort)
    target.setItem(LIBRARY_SORT_DIRECTION_STORAGE_KEY, direction)
  } catch {
    // Ignore storage errors in restricted environments.
  }
}
