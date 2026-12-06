import { describe, expect, it } from 'vitest'
import type { SettingsSyncStatus } from '../api'
import { isBookDownloading, resolveLibrarySyncBanner } from './syncBanner'

function makeStatus(overrides: Partial<SettingsSyncStatus> = {}): SettingsSyncStatus {
  return {
    paired: true,
    pairedDevices: [],
    configured: true,
    autoSync: true,
    running: false,
    appliedValues: 0,
    libraryEnabled: true,
    progress: { phase: 'complete', completed: 0, total: 0 },
    ...overrides,
  }
}

describe('isBookDownloading', () => {
  it('returns false when book is already available locally', () => {
    const status = makeStatus({
      running: true,
      progress: { phase: 'downloading', completed: 0, total: 2, currentBookHash: 'abc' },
    })
    expect(
      isBookDownloading({ id: '1', sha256: 'abc', isAvailableLocally: true }, status, new Set(['1'])),
    ).toBe(false)
  })

  it('detects both on-demand download and active background sync download', () => {
    const status = makeStatus({
      running: true,
      progress: { phase: 'downloading', completed: 1, total: 3, currentBookHash: 'hash-a' },
    })
    expect(
      isBookDownloading({ id: '1', sha256: 'hash-a', isAvailableLocally: false }, status, new Set()),
    ).toBe(true)
    expect(
      isBookDownloading(
        { id: '2', sha256: 'hash-b', isAvailableLocally: false },
        status,
        new Set(['2']),
      ),
    ).toBe(true)
    expect(
      isBookDownloading({ id: '3', sha256: 'hash-c', isAvailableLocally: false }, status, new Set()),
    ).toBe(false)
  })
})

describe('resolveLibrarySyncBanner', () => {
  it('returns null when idle with no pending books', () => {
    expect(resolveLibrarySyncBanner(makeStatus(), 0)).toBeNull()
    expect(resolveLibrarySyncBanner(null, 0)).toBeNull()
  })

  it('shows metadata phase while discovering or merging', () => {
    const banner = resolveLibrarySyncBanner(
      makeStatus({
        running: true,
        progress: { phase: 'discovering', completed: 0, total: 0 },
      }),
      0,
    )
    expect(banner).toEqual({
      mode: 'syncing',
      title: '正在同步书架目录…',
      detail: '书名与目录会优先同步到书架，文件随后在后台传输',
      percent: null,
    })
  })

  it('shows file progress and current item during download', () => {
    const banner = resolveLibrarySyncBanner(
      makeStatus({
        running: true,
        progress: {
          phase: 'downloading',
          completed: 3,
          total: 10,
          currentItem: '三体',
          currentBookHash: 'hash-1',
        },
      }),
      7,
    )
    expect(banner).toEqual({
      mode: 'syncing',
      title: '正在同步书籍文件（3 / 10）',
      detail: '当前：三体',
      percent: 30,
    })
  })

  it('shows pending banner when idle but placeholder books remain', () => {
    const banner = resolveLibrarySyncBanner(makeStatus({ running: false }), 4)
    expect(banner).toEqual({
      mode: 'pending',
      title: '有 4 本书等待同步文件',
      detail: '书名已同步到书架，点击书籍可优先下载阅读',
      percent: null,
    })
  })
})
