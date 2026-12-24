import { beforeEach, describe, expect, it } from 'vitest'
import {
  DARK_READING_THEME_STORAGE_KEY,
  LIGHT_READING_THEME_STORAGE_KEY,
  appThemeForReadingTheme,
  applyEinkMode,
  getPreferredDarkReadingTheme,
  getPreferredLightReadingTheme,
  readingThemeForAppMode,
  rememberDarkReadingTheme,
  rememberLightReadingTheme,
  rememberReadingTheme,
  resolveAppThemeMode,
  resolveStartupThemeAction,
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
    expect(appThemeForReadingTheme('charcoal')).toBe('dark')
    expect(appThemeForReadingTheme('dusk')).toBe('dark')
    expect(appThemeForReadingTheme('paper')).toBe('light')
    expect(appThemeForReadingTheme('snow')).toBe('light')
    expect(appThemeForReadingTheme('sepia')).toBe('light')
    expect(appThemeForReadingTheme('sage')).toBe('light')
    expect(appThemeForReadingTheme('mist')).toBe('light')
    expect(appThemeForReadingTheme('blush')).toBe('light')
  })

  it('remembers preferred light and dark reading themes independently', () => {
    expect(getPreferredLightReadingTheme()).toBe('paper')
    expect(getPreferredDarkReadingTheme()).toBe('night')

    rememberLightReadingTheme('sage')
    expect(localStorage.getItem(LIGHT_READING_THEME_STORAGE_KEY)).toBe('sage')
    expect(getPreferredLightReadingTheme()).toBe('sage')

    // Dark themes should not overwrite the remembered light reading theme.
    rememberLightReadingTheme('charcoal')
    expect(getPreferredLightReadingTheme()).toBe('sage')

    rememberDarkReadingTheme('dusk')
    expect(localStorage.getItem(DARK_READING_THEME_STORAGE_KEY)).toBe('dusk')
    expect(getPreferredDarkReadingTheme()).toBe('dusk')

    // Light themes should not overwrite the remembered dark reading theme.
    rememberDarkReadingTheme('sepia')
    expect(getPreferredDarkReadingTheme()).toBe('dusk')

    rememberReadingTheme('mist')
    rememberReadingTheme('charcoal')
    expect(getPreferredLightReadingTheme()).toBe('mist')
    expect(getPreferredDarkReadingTheme()).toBe('charcoal')

    expect(readingThemeForAppMode('dark', 'sepia')).toBe('charcoal')
    expect(readingThemeForAppMode('dark', 'dusk')).toBe('dusk')
    expect(readingThemeForAppMode('light', 'night')).toBe('mist')
    expect(readingThemeForAppMode('light', 'paper')).toBe('paper')
  })

  it('resolves explicit and system app theme modes', () => {
    expect(resolveAppThemeMode('dark', 'light')).toBe('dark')
    expect(resolveAppThemeMode('light', 'dark')).toBe('light')
    expect(resolveAppThemeMode('system', 'dark')).toBe('dark')
    expect(resolveAppThemeMode('system', 'light')).toBe('light')
  })

  it('aligns startup theme only from local preferences and OS mode', () => {
    rememberLightReadingTheme('sepia')
    rememberDarkReadingTheme('dusk')

    // Legacy upgrade without stored app theme adopts dark mode if reading theme was dark.
    expect(resolveStartupThemeAction(null, 'night', 'light')).toEqual({ kind: 'adopt-dark-app' })
    expect(resolveStartupThemeAction(null, 'paper', 'dark')).toEqual({ kind: 'none' })
    // Fresh install with no saved reading theme matches dark OS.
    expect(resolveStartupThemeAction(null, undefined, 'dark')).toEqual({
      kind: 'align-reading',
      target: 'dusk',
    })
    expect(resolveStartupThemeAction(null, undefined, 'light')).toEqual({ kind: 'none' })

    // Explicit system mode aligns local reading theme when OS switched while closed.
    expect(resolveStartupThemeAction('system', 'night', 'light')).toEqual({
      kind: 'align-reading',
      target: 'sepia',
    })
    expect(resolveStartupThemeAction('system', 'paper', 'dark')).toEqual({
      kind: 'align-reading',
      target: 'dusk',
    })
    expect(resolveStartupThemeAction('system', 'sepia', 'light')).toEqual({ kind: 'none' })

    // Explicit light/dark mode never overrides reading theme on startup.
    expect(resolveStartupThemeAction('light', 'paper', 'dark')).toEqual({ kind: 'none' })
    expect(resolveStartupThemeAction('dark', 'night', 'light')).toEqual({ kind: 'none' })
  })

  it('toggles the eink class on documentElement cleanly', () => {
    const classes = new Set<string>()
    const prevDocument = (globalThis as Record<string, unknown>).document
    ;(globalThis as Record<string, unknown>).document = {
      documentElement: {
        classList: {
          toggle: (name: string, force?: boolean) => {
            if (force) classes.add(name)
            else classes.delete(name)
          },
          contains: (name: string) => classes.has(name),
        },
      },
    }
    try {
      applyEinkMode(true)
      expect(classes.has('eink')).toBe(true)
      applyEinkMode(false)
      expect(classes.has('eink')).toBe(false)
    } finally {
      ;(globalThis as Record<string, unknown>).document = prevDocument
    }
  })
})
