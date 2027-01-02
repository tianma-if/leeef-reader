import { describe, expect, it } from 'vitest'
import {
  defaultSortDirection,
  isDefaultSortPreference,
  LIBRARY_SORT_DIRECTION_STORAGE_KEY,
  LIBRARY_SORT_STORAGE_KEY,
  readLibrarySortPreference,
  writeLibrarySortPreference,
} from './librarySortPreferences'

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    dump: () => Object.fromEntries(store),
  }
}

describe('librarySortPreferences', () => {
  it('provides sensible default directions per sort key', () => {
    expect(defaultSortDirection('updated')).toBe('desc')
    expect(defaultSortDirection('progress')).toBe('desc')
    expect(defaultSortDirection('created')).toBe('desc')
    expect(defaultSortDirection('title')).toBe('asc')
    expect(defaultSortDirection('author')).toBe('asc')

    expect(isDefaultSortPreference('updated', 'desc')).toBe(true)
    expect(isDefaultSortPreference('updated', 'asc')).toBe(false)
    expect(isDefaultSortPreference('title', 'asc')).toBe(false)
  })

  it('persists and restores valid sort key and direction preferences', () => {
    const storage = createMemoryStorage()
    writeLibrarySortPreference('title', 'desc', storage)
    expect(storage.dump()).toEqual({
      [LIBRARY_SORT_STORAGE_KEY]: 'title',
      [LIBRARY_SORT_DIRECTION_STORAGE_KEY]: 'desc',
    })
    expect(readLibrarySortPreference(storage)).toEqual({ sort: 'title', direction: 'desc' })
  })

  it('falls back gracefully when stored sort values are missing or invalid', () => {
    expect(readLibrarySortPreference(createMemoryStorage())).toEqual({
      sort: 'updated',
      direction: 'desc',
    })
    expect(
      readLibrarySortPreference(
        createMemoryStorage({
          [LIBRARY_SORT_STORAGE_KEY]: 'title',
          [LIBRARY_SORT_DIRECTION_STORAGE_KEY]: 'bogus',
        }),
      ),
    ).toEqual({
      sort: 'title',
      direction: 'asc',
    })
    expect(
      readLibrarySortPreference(
        createMemoryStorage({
          [LIBRARY_SORT_STORAGE_KEY]: 'unknown',
          [LIBRARY_SORT_DIRECTION_STORAGE_KEY]: 'asc',
        }),
      ),
    ).toEqual({
      sort: 'updated',
      direction: 'asc',
    })

    const throwingStorage = {
      getItem: () => {
        throw new Error('storage disabled')
      },
      setItem: () => {
        throw new Error('storage disabled')
      },
    }
    expect(readLibrarySortPreference(throwingStorage)).toEqual({
      sort: 'updated',
      direction: 'desc',
    })
    expect(() => writeLibrarySortPreference('progress', 'asc', throwingStorage)).not.toThrow()
  })
})
