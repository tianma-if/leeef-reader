import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type Settings } from '../api'
import {
  READING_SETTINGS_STORAGE_KEY,
  extractPersistedReadingSettings,
  fetchSettings,
  readCachedReadingSettings,
  readCachedSettings,
  resetSettingsCacheForTest,
  saveSettingsCached,
  subscribeSettingsCache,
  writeCachedSettings,
} from './settingsCache'

function makeMemoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
}

afterEach(() => {
  resetSettingsCacheForTest()
  vi.restoreAllMocks()
})

describe('settingsCache persistence safety', () => {
  it('persists only non-sensitive reading appearance fields and strips credentials', () => {
    const storage = makeMemoryStorage()
    const fullSettings: Settings = {
      theme: 'night',
      lightFontColor: '#292b29',
      darkFontColor: '#e6d8c3',
      fontSize: 19,
      fontWeight: 500,
      lineHeight: 1.8,
      paragraphSpacing: 0.9,
      pageMargin: 7,
      fontFamily: 'noto-serif-sc',
      flow: 'paginated',
      columns: 2,
      aiEndpoint: 'https://api.openai.com/v1',
      aiKey: 'sk-secret-key',
      aiModel: 'gpt-5',
      syncPassword: 'secret-password',
      syncSecretKey: 'secret-s3-key',
      noteConnectors: [
        {
          id: 'ee-1',
          provider: 'edgeever',
          name: 'EdgeEver',
          syncExcerpts: true,
          syncStats: false,
          endpoint: 'https://notes.example.com',
          token: 'secret-edgeever-token',
          notebookId: '',
        },
        {
          id: 'nt-1',
          provider: 'notion',
          name: 'Notion',
          syncExcerpts: true,
          syncStats: false,
          token: 'ntn_secret_token',
          targetType: 'database',
          targetId: '11111111-2222-3333-4444-555555555555',
        },
      ],
      localNoteConnectors: [
        {
          id: 'ob-1',
          provider: 'obsidian',
          name: 'Obsidian',
          syncExcerpts: true,
          syncStats: false,
          vaultPath: '/Users/alice/PrivateVault',
          excerptsFolder: 'Leeef Reader',
          statsFilePath: 'Leeef Reader/阅读统计.md',
          filenameTemplate: 'title',
          includeFrontmatter: true,
        },
      ],
    }

    writeCachedSettings(fullSettings, storage)

    const raw = storage.getItem(READING_SETTINGS_STORAGE_KEY)
    expect(raw).not.toBeNull()
    expect(raw).not.toContain('sk-secret-key')
    expect(raw).not.toContain('secret-password')
    expect(raw).not.toContain('secret-s3-key')
    expect(raw).not.toContain('secret-edgeever-token')
    expect(raw).not.toContain('ntn_secret_token')
    expect(raw).not.toContain('PrivateVault')
    expect(raw).not.toContain('openai.com')

    const restored = readCachedReadingSettings(storage)
    expect(restored).toEqual({
      theme: 'night',
      lightFontColor: '#292b29',
      darkFontColor: '#e6d8c3',
      fontSize: 19,
      fontWeight: 500,
      lineHeight: 1.8,
      paragraphSpacing: 0.9,
      pageMargin: 7,
      fontFamily: 'noto-serif-sc',
      flow: 'paginated',
      columns: 2,
    })
  })

  it('ignores malformed storage payloads gracefully', () => {
    const storage = makeMemoryStorage()
    storage.setItem(READING_SETTINGS_STORAGE_KEY, '{broken')
    expect(readCachedReadingSettings(storage)).toEqual({})

    storage.setItem(
      READING_SETTINGS_STORAGE_KEY,
      JSON.stringify({ version: 99, settings: { theme: 'night' } }),
    )
    expect(readCachedReadingSettings(storage)).toEqual({})
  })

  it('extractPersistedReadingSettings whitelists only display keys', () => {
    const extracted = extractPersistedReadingSettings({
      theme: 'sepia',
      einkMode: true,
      volumeKeyPageTurn: true,
      volumeKeyPageTurnReversed: true,
      chinese: 'simplified',
      pdfZoom: 'fit-width',
      pdfCropMargins: false,
      aiKey: 'should-not-pass',
      syncAccessKey: 'should-not-pass',
    })
    expect(extracted).toEqual({
      theme: 'sepia',
      einkMode: true,
      volumeKeyPageTurn: true,
      volumeKeyPageTurnReversed: true,
      chinese: 'simplified',
      pdfZoom: 'fit-width',
      pdfCropMargins: false,
    })
  })
})

describe('settingsCache deduplication and updates', () => {
  it('deduplicates concurrent getSettings calls and caches full settings in memory', async () => {
    let resolveSettings!: (value: Settings) => void
    const spy = vi.spyOn(api, 'getSettings').mockImplementation(
      () => new Promise<Settings>((resolve) => {
        resolveSettings = resolve
      }),
    )

    const first = fetchSettings()
    const second = fetchSettings()
    expect(spy).toHaveBeenCalledTimes(1)

    const expected: Settings = { theme: 'charcoal', aiKey: 'sk-live' }
    resolveSettings(expected)

    const [a, b] = await Promise.all([first, second])
    expect(a).toEqual(expected)
    expect(b).toEqual(expected)
    expect(readCachedSettings()).toEqual(expected)
    expect(readCachedReadingSettings()).toEqual(expected)
  })

  it('updates cached settings after saveSettingsCached', async () => {
    const saveSpy = vi.spyOn(api, 'saveSettings').mockResolvedValue(undefined)
    const next: Settings = { theme: 'paper', fontSize: 18 }

    await saveSettingsCached(next)

    expect(saveSpy).toHaveBeenCalledWith(next)
    expect(readCachedSettings()).toEqual(next)
  })

  it('notifies subscribers when settings cache is updated and stops after unsubscribe', async () => {
    vi.spyOn(api, 'saveSettings').mockResolvedValue(undefined)
    const received: Settings[] = []
    const unsubscribe = subscribeSettingsCache((settings) => {
      received.push(settings)
    })

    const first: Settings = { aiEndpoint: 'https://api.example.com/v1', aiKey: 'sk-test' }
    await saveSettingsCached(first)
    expect(received).toEqual([first])

    unsubscribe()
    await saveSettingsCached({ theme: 'night' })
    expect(received).toEqual([first])
  })
})
