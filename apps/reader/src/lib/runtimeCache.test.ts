import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type AppInfo, type ConnectorStatus, type Excerpt, type Session, type SettingsSyncStatus } from '../api'
import {
  fetchAppInfo,
  fetchConnectorStatus,
  fetchExcerpts,
  fetchSessions,
  fetchSyncStatus,
  readCachedAiMessages,
  readCachedAppInfo,
  readCachedConnectorStatus,
  readCachedExcerpts,
  readCachedSessions,
  readCachedSyncStatus,
  resetRuntimeCacheForTest,
  writeCachedAiMessages,
  writeCachedSyncStatus,
} from './runtimeCache'

afterEach(() => {
  resetRuntimeCacheForTest()
  vi.restoreAllMocks()
})

describe('runtimeCache', () => {
  it('caches getAppInfo as a process-lifetime singleton', async () => {
    const appInfo: AppInfo = {
      version: '2.17.0',
      platform: 'macos',
      osVersion: '15.0',
      arch: 'aarch64',
      debug: false,
      tauriVersion: '2.0.0',
      webviewVersion: '619',
    }
    const spy = vi.spyOn(api, 'getAppInfo').mockResolvedValue(appInfo)

    const [first, second] = await Promise.all([fetchAppInfo(), fetchAppInfo()])
    const third = await fetchAppInfo()

    expect(spy).toHaveBeenCalledTimes(1)
    expect(first).toEqual(appInfo)
    expect(second).toEqual(appInfo)
    expect(third).toEqual(appInfo)
    expect(readCachedAppInfo()).toEqual(appInfo)
  })

  it('deduplicates concurrent excerpts and sessions fetches and caches results', async () => {
    const excerpts: Excerpt[] = [
      {
        id: 'ex-1',
        bookId: 'book-1',
        locator: 'cfi',
        quote: '读书之法',
        note: null,
        color: 'yellow',
        createdAt: '1700000000',
      },
    ]
    const sessions: Session[] = [
      {
        id: 'sess-1',
        bookId: 'book-1',
        startedAt: '1700000000',
        endedAt: '1700000600',
        durationSeconds: 600,
      },
    ]
    const exSpy = vi.spyOn(api, 'listExcerpts').mockResolvedValue(excerpts)
    const sessSpy = vi.spyOn(api, 'listSessions').mockResolvedValue(sessions)

    await Promise.all([fetchExcerpts(), fetchExcerpts()])
    await Promise.all([fetchSessions(), fetchSessions()])

    expect(exSpy).toHaveBeenCalledTimes(1)
    expect(sessSpy).toHaveBeenCalledTimes(1)
    expect(readCachedExcerpts()).toEqual(excerpts)
    expect(readCachedSessions()).toEqual(sessions)
  })

  it('prevents stale sync status responses from overwriting newer writes', async () => {
    let resolveOld!: (status: SettingsSyncStatus) => void
    vi.spyOn(api, 'settingsSyncStatus').mockImplementation(
      () => new Promise<SettingsSyncStatus>((resolve) => {
        resolveOld = resolve
      }),
    )

    const oldPromise = fetchSyncStatus()
    const freshStatus: SettingsSyncStatus = {
      paired: true,
      pairedDevices: [],
      configured: true,
      autoSync: true,
      running: false,
      appliedValues: 1,
      libraryEnabled: true,
      progress: { phase: 'idle', completed: 0, total: 0 },
    }
    writeCachedSyncStatus(freshStatus)

    resolveOld({ ...freshStatus, configured: false })
    await oldPromise

    expect(readCachedSyncStatus()?.configured).toBe(true)
  })

  it('caches connector statuses across screens and persists AI messages in memory', async () => {
    const statuses: ConnectorStatus[] = [
      {
        id: 'ee-1',
        provider: 'edgeever',
        name: 'EdgeEver',
        portable: true,
        desktopOnly: false,
        enabled: true,
        excerptsEnabled: true,
        statsEnabled: false,
        configured: true,
        targetSummary: '读书笔记',
        pendingBooks: 0,
        errorCount: 0,
        lastAttempt: null,
      },
    ]
    const statusSpy = vi.spyOn(api, 'connectorStatus').mockResolvedValue(statuses)

    await Promise.all([fetchConnectorStatus(), fetchConnectorStatus()])
    expect(statusSpy).toHaveBeenCalledTimes(1)
    expect(readCachedConnectorStatus()).toEqual(statuses)

    expect(readCachedAiMessages()).toEqual([])
    const messages = [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] }] as never
    writeCachedAiMessages(messages)
    expect(readCachedAiMessages()).toEqual(messages)
  })
})
