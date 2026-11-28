import { useEffect, useRef } from 'react'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useTheme } from 'next-themes'
import { api, isMobile } from '../api'
import type { ThemeName } from '../reader/bookStyles'

export type AppThemeMode = 'system' | 'light' | 'dark'
export type ResolvedAppTheme = 'light' | 'dark'
export type LightReadingTheme = 'paper' | 'sepia'

export const LIGHT_READING_THEME_STORAGE_KEY = 'leeef_light_reading_theme'
const NEXT_THEMES_STORAGE_KEY = 'theme'

export function isLightReadingTheme(theme: unknown): theme is LightReadingTheme {
  return theme === 'paper' || theme === 'sepia'
}

export function getPreferredLightReadingTheme(): LightReadingTheme {
  try {
    const stored = localStorage.getItem(LIGHT_READING_THEME_STORAGE_KEY)
    if (isLightReadingTheme(stored)) return stored
  } catch {
    // Ignore storage errors in restricted environments.
  }
  return 'paper'
}

export function rememberLightReadingTheme(theme: ThemeName | undefined): void {
  if (!isLightReadingTheme(theme)) return
  try {
    localStorage.setItem(LIGHT_READING_THEME_STORAGE_KEY, theme)
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function appThemeForReadingTheme(readingTheme: ThemeName): ResolvedAppTheme {
  return readingTheme === 'night' ? 'dark' : 'light'
}

export function readingThemeForAppMode(
  resolved: ResolvedAppTheme,
  currentReadingTheme?: ThemeName,
): ThemeName {
  if (resolved === 'dark') return 'night'
  if (isLightReadingTheme(currentReadingTheme)) return currentReadingTheme
  return getPreferredLightReadingTheme()
}

export function resolveAppThemeMode(
  mode: string | undefined,
  systemTheme?: string,
): ResolvedAppTheme {
  if (mode === 'dark') return 'dark'
  if (mode === 'light') return 'light'
  if (systemTheme === 'dark' || systemTheme === 'light') return systemTheme
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'light'
}

export async function syncReadingThemeWithAppMode(
  mode: string,
  systemTheme?: string,
): Promise<ThemeName> {
  const resolved = resolveAppThemeMode(mode, systemTheme)
  const settings = await api.getSettings()
  if (isLightReadingTheme(settings.theme)) {
    rememberLightReadingTheme(settings.theme)
  }
  const target = readingThemeForAppMode(resolved, settings.theme)
  if (settings.theme !== target) {
    await api.saveSettings({ ...settings, theme: target })
  }
  return target
}

/**
 * Keeps the native desktop window theme, next-themes (.dark class), and persisted
 * reading theme (`settings.theme`) aligned across startup, OS theme changes, and
 * cross-device settings sync.
 */
export function AppThemeCoordinator() {
  const { theme, resolvedTheme, systemTheme, setTheme } = useTheme()
  const prevResolvedRef = useRef<string | undefined>(undefined)

  // Sync desktop native window chrome (titlebar) with the selected app theme.
  useEffect(() => {
    if (isMobile()) return
    const nativeTheme = theme === 'dark' ? 'dark' : theme === 'light' ? 'light' : null
    void getCurrentWindow().setTheme(nativeTheme).catch(() => undefined)
  }, [theme])

  // On first launch after upgrading, align app theme if user had saved `night` reading theme
  // without an explicit app theme preference yet.
  useEffect(() => {
    let disposed = false
    void api
      .getSettings()
      .then((settings) => {
        if (disposed || !settings.theme) return
        if (isLightReadingTheme(settings.theme)) {
          rememberLightReadingTheme(settings.theme)
        }
        let hasStoredAppTheme = false
        try {
          hasStoredAppTheme = localStorage.getItem(NEXT_THEMES_STORAGE_KEY) !== null
        } catch {
          // Ignore storage errors.
        }
        if (!hasStoredAppTheme && settings.theme === 'night') {
          setTheme('dark')
        }
      })
      .catch(() => undefined)
    return () => {
      disposed = true
    }
  }, [setTheme])

  // When cross-device sync updates settings.theme, align the app theme accordingly.
  useEffect(() => {
    let disposed = false
    const subscription = listen('settings-synced', () => {
      void api
        .getSettings()
        .then((settings) => {
          if (disposed || !settings.theme) return
          rememberLightReadingTheme(settings.theme)
          setTheme(appThemeForReadingTheme(settings.theme))
        })
        .catch(() => undefined)
    })
    return () => {
      disposed = true
      void subscription.then((unlisten) => unlisten()).catch(() => undefined)
    }
  }, [setTheme])

  // When following the system theme and the OS switches light/dark, keep reading theme aligned.
  useEffect(() => {
    const previous = prevResolvedRef.current
    prevResolvedRef.current = resolvedTheme
    if (!previous || previous === resolvedTheme) return
    if (theme !== 'system') return
    void syncReadingThemeWithAppMode('system', systemTheme ?? resolvedTheme).catch(() => undefined)
  }, [theme, resolvedTheme, systemTheme])

  return null
}
