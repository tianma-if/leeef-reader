import {
  api,
  type AppInfo,
  type ConnectorStatus,
  type Excerpt,
  type McpStatus,
  type Session,
  type SettingsSyncStatus,
} from '../api'
import type { LeeefUIMessage } from '../ai/agent'

type SwrEntry<T> = {
  value: T | null
  inflight: Promise<T> | null
  seq: number
}

function createSwrEntry<T>(): SwrEntry<T> {
  return { value: null, inflight: null, seq: 0 }
}

function fetchSwr<T>(
  entry: SwrEntry<T>,
  loader: () => Promise<T>,
  force: boolean,
): Promise<T> {
  if (!force && entry.inflight) return entry.inflight

  const seq = ++entry.seq
  const promise = loader().then(
    (result) => {
      if (entry.inflight === promise) entry.inflight = null
      if (seq === entry.seq) {
        entry.value = result
      }
      return result
    },
    (error) => {
      if (entry.inflight === promise) entry.inflight = null
      throw error
    },
  )

  entry.inflight = promise
  return promise
}

function writeSwr<T>(entry: SwrEntry<T>, value: T): void {
  entry.seq += 1
  entry.value = value
}

const excerptsEntry = createSwrEntry<Excerpt[]>()
const sessionsEntry = createSwrEntry<Session[]>()
const syncStatusEntry = createSwrEntry<SettingsSyncStatus>()
const mcpStatusEntry = createSwrEntry<McpStatus>()
const connectorStatusEntry = createSwrEntry<ConnectorStatus[]>()

let cachedAppInfo: AppInfo | null = null
let inflightAppInfo: Promise<AppInfo> | null = null
let cachedAiMessages: LeeefUIMessage[] = []

export function readCachedExcerpts(): Excerpt[] | null {
  return excerptsEntry.value
}

export function writeCachedExcerpts(excerpts: Excerpt[]): void {
  writeSwr(excerptsEntry, excerpts)
}

export function fetchExcerpts(options?: { force?: boolean }): Promise<Excerpt[]> {
  return fetchSwr(excerptsEntry, () => api.listExcerpts(), options?.force ?? false)
}

export function readCachedSessions(): Session[] | null {
  return sessionsEntry.value
}

export function writeCachedSessions(sessions: Session[]): void {
  writeSwr(sessionsEntry, sessions)
}

export function fetchSessions(options?: { force?: boolean }): Promise<Session[]> {
  return fetchSwr(sessionsEntry, () => api.listSessions(), options?.force ?? false)
}

export function readCachedAppInfo(): AppInfo | null {
  return cachedAppInfo
}

export function fetchAppInfo(): Promise<AppInfo> {
  if (cachedAppInfo) return Promise.resolve(cachedAppInfo)
  if (inflightAppInfo) return inflightAppInfo

  const promise = api.getAppInfo().then(
    (info) => {
      cachedAppInfo = info
      if (inflightAppInfo === promise) inflightAppInfo = null
      return info
    },
    (error) => {
      if (inflightAppInfo === promise) inflightAppInfo = null
      throw error
    },
  )
  inflightAppInfo = promise
  return promise
}

export function readCachedSyncStatus(): SettingsSyncStatus | null {
  return syncStatusEntry.value
}

export function writeCachedSyncStatus(status: SettingsSyncStatus): void {
  writeSwr(syncStatusEntry, status)
}

export function fetchSyncStatus(options?: { force?: boolean }): Promise<SettingsSyncStatus> {
  return fetchSwr(syncStatusEntry, () => api.settingsSyncStatus(), options?.force ?? false)
}

export function readCachedMcpStatus(): McpStatus | null {
  return mcpStatusEntry.value
}

export function writeCachedMcpStatus(status: McpStatus): void {
  writeSwr(mcpStatusEntry, status)
}

export function fetchMcpStatus(options?: { force?: boolean }): Promise<McpStatus> {
  return fetchSwr(mcpStatusEntry, () => api.mcpStatus(), options?.force ?? false)
}

export function readCachedConnectorStatus(): ConnectorStatus[] | null {
  return connectorStatusEntry.value
}

export function writeCachedConnectorStatus(statuses: ConnectorStatus[]): void {
  writeSwr(connectorStatusEntry, statuses)
}

export function fetchConnectorStatus(options?: { force?: boolean }): Promise<ConnectorStatus[]> {
  return fetchSwr(connectorStatusEntry, () => api.connectorStatus(), options?.force ?? false)
}

export function readCachedAiMessages(): LeeefUIMessage[] {
  return cachedAiMessages
}

export function writeCachedAiMessages(messages: LeeefUIMessage[]): void {
  cachedAiMessages = messages
}

export function resetRuntimeCacheForTest(): void {
  for (const entry of [
    excerptsEntry,
    sessionsEntry,
    syncStatusEntry,
    mcpStatusEntry,
    connectorStatusEntry,
  ]) {
    entry.value = null
    entry.inflight = null
    entry.seq = 0
  }
  cachedAppInfo = null
  inflightAppInfo = null
  cachedAiMessages = []
}
