import { beforeEach, describe, expect, it } from 'vitest'
import {
  LIGHT_READING_THEME_STORAGE_KEY,
  appThemeForReadingTheme,
  getPreferredLightReadingTheme,
  readingThemeForAppMode,
  rememberLightReadingTheme,
  resolveAppThemeMode,
} from './appTheme'

function installLocalStorage() {
  const store = new Map<string, string>()
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => {
      store.clear()
    },
  }
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  })
}

describe('appTheme helpers', () => {
  beforeEach(() => {
    installLocalStorage()
  })

  it('maps reading themes to app light/dark modes', () => {
    expect(appThemeForReadingTheme('night')).toBe('dark')
    expect(appThemeForReadingTheme('paper')).toBe('light')
    expect(appThemeForReadingTheme('sepia')).toBe('light')
  })

  it('remembers preferred light reading theme and restores it when leaving night mode', () => {
    expect(getPreferredLightReadingTheme()).toBe('paper')
    rememberLightReadingTheme('sepia')
    expect(localStorage.getItem(LIGHT_READING_THEME_STORAGE_KEY)).toBe('sepia')
    expect(getPreferredLightReadingTheme()).toBe('sepia')

    // Night mode should not overwrite the remembered light reading theme.
    rememberLightReadingTheme('night')
    expect(getPreferredLightReadingTheme()).toBe('sepia')

    expect(readingThemeForAppMode('dark', 'sepia')).toBe('night')
    expect(readingThemeForAppMode('light', 'night')).toBe('sepia')
    expect(readingThemeForAppMode('light', 'paper')).toBe('paper')
  })

  it('resolves explicit and system app theme modes', () => {
    expect(resolveAppThemeMode('dark', 'light')).toBe('dark')
    expect(resolveAppThemeMode('light', 'dark')).toBe('light')
    expect(resolveAppThemeMode('system', 'dark')).toBe('dark')
    expect(resolveAppThemeMode('system', 'light')).toBe('light')
  })
})
