import { api, type Settings } from '../api'

export const READING_SETTINGS_STORAGE_KEY = 'leeef_reading_settings_v1'
const STORAGE_VERSION = 1

type StorageReader = Pick<Storage, 'getItem'>
type StorageWriter = Pick<Storage, 'setItem' | 'removeItem'>

type PersistedReadingSettings = {
  version: number
  settings: Partial<Settings>
}

const READING_SETTING_KEYS = [
  'theme',
  'einkMode',
  'volumeKeyPageTurn',
  'volumeKeyPageTurnReversed',
  'externalDictionaryEnabled',
  'externalDictionaryMode',
  'externalDictionaryUrlTemplate',
  'lightFontColor',
  'darkFontColor',
  'fontSize',
  'fontWeight',
  'lineHeight',
  'paragraphSpacing',
  'pageMargin',
  'fontFamily',
  'flow',
  'pageTurn',
  'columns',
  'pdfZoom',
  'pdfCropMargins',
  'pdfReflow',
  'ttsRate',
  'chinese',
] as const

let memorySettings: Settings | null = null
let inflightSettings: Promise<Settings> | null = null
let settingsSeq = 0
const settingsListeners = new Set<(settings: Settings) => void>()

export function subscribeSettingsCache(listener: (settings: Settings) => void): () => void {
  settingsListeners.add(listener)
  return () => {
    settingsListeners.delete(listener)
  }
}

function defaultStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    const storage = window.localStorage
    return storage && typeof storage.getItem === 'function' ? storage : null
  } catch {
    return null
  }
}

export function extractPersistedReadingSettings(settings: Settings): Partial<Settings> {
  const safe: Record<string, unknown> = {}
  for (const key of READING_SETTING_KEYS) {
    const value = settings[key]
    if (value !== undefined) {
      safe[key] = value
    }
  }
  return safe as Partial<Settings>
}

function readPersistedReadingSettings(storage?: StorageReader | null): Settings {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return {}

  try {
    const raw = target.getItem(READING_SETTINGS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Partial<PersistedReadingSettings> | null
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.version !== STORAGE_VERSION ||
      !parsed.settings ||
      typeof parsed.settings !== 'object'
    ) {
      return {}
    }
    return extractPersistedReadingSettings(parsed.settings as Settings)
  } catch {
    return {}
  }
}

function writePersistedReadingSettings(
  settings: Settings,
  storage?: StorageWriter | null,
): void {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return

  const payload: PersistedReadingSettings = {
    version: STORAGE_VERSION,
    settings: extractPersistedReadingSettings(settings),
  }

  try {
    target.setItem(READING_SETTINGS_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    try {
      target.removeItem(READING_SETTINGS_STORAGE_KEY)
    } catch {
      // Ignore storage errors in restricted environments.
    }
  }
}

/**
 * Returns full Settings if already loaded in this session, otherwise null.
 */
export function readCachedSettings(): Settings | null {
  return memorySettings
}

/**
 * Returns full in-memory Settings if loaded, otherwise the non-sensitive
 * reading appearance settings persisted in localStorage.
 */
export function readCachedReadingSettings(storage?: StorageReader | null): Settings {
  if (storage === undefined && memorySettings !== null) {
    return memorySettings
  }
  return readPersistedReadingSettings(storage)
}

export function writeCachedSettings(
  settings: Settings,
  storage?: StorageWriter | null,
): void {
  if (storage === undefined) {
    memorySettings = settings
    for (const listener of settingsListeners) {
      listener(settings)
    }
  }
  writePersistedReadingSettings(settings, storage)
}

export function fetchSettings(options?: { force?: boolean }): Promise<Settings> {
  const force = options?.force ?? false
  if (!force && inflightSettings) return inflightSettings

  const seq = ++settingsSeq
  const promise = api.getSettings().then(
    (settings) => {
      if (inflightSettings === promise) inflightSettings = null
      if (seq === settingsSeq) {
        writeCachedSettings(settings)
      }
      return settings
    },
    (error) => {
      if (inflightSettings === promise) inflightSettings = null
      throw error
    },
  )

  inflightSettings = promise
  return promise
}

export async function saveSettingsCached(settings: Settings): Promise<void> {
  const seq = ++settingsSeq
  await api.saveSettings(settings)
  if (seq === settingsSeq) {
    writeCachedSettings(settings)
  }
}

export function resetSettingsCacheForTest(): void {
  memorySettings = null
  inflightSettings = null
  settingsSeq = 0
  settingsListeners.clear()
}
