import { useEffect, useRef, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useTheme } from 'next-themes'
import { api, isMobile } from '../api'
import {
  fetchSettings,
  readCachedReadingSettings,
  saveSettingsCached,
  subscribeSettingsCache,
} from './settingsCache'
import { THEMES, isThemeName, type ThemeName } from '../reader/bookStyles'

export const APP_SYSTEM_BAR_COLORS = {
  light: '#f2f3f5',
  dark: '#111214',
} as const

export function isEinkModeActive(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement.classList.contains('eink')
}

export function applyEinkMode(enabled: boolean): void {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('eink', enabled)
}

export function syncMobileSystemBars(background: string, dark: boolean): void {
  if (!isMobile()) return
  void api.setSystemBars(background, dark).catch(() => undefined)
}

export function applyViewportTheme(background: string | null, dark?: boolean): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (background) {
    root.style.setProperty('--leeef-viewport-bg', background)
    if (dark !== undefined) {
      syncMobileSystemBars(background, dark)
    }
    return
  }
  root.style.removeProperty('--leeef-viewport-bg')
  const eink = isEinkModeActive()
  const appDark = !eink && root.classList.contains('dark')
  syncMobileSystemBars(
    eink ? '#ffffff' : appDark ? APP_SYSTEM_BAR_COLORS.dark : APP_SYSTEM_BAR_COLORS.light,
    appDark,
  )
}

export type AppThemeMode = 'system' | 'light' | 'dark'
export type ResolvedAppTheme = 'light' | 'dark'
export type LightReadingTheme = {
  [K in ThemeName]: (typeof THEMES)[K]['dark'] extends false ? K : never
}[ThemeName]
export type DarkReadingTheme = {
  [K in ThemeName]: (typeof THEMES)[K]['dark'] extends true ? K : never
}[ThemeName]

export const LIGHT_READING_THEME_STORAGE_KEY = 'leeef_light_reading_theme'
export const DARK_READING_THEME_STORAGE_KEY = 'leeef_dark_reading_theme'
const NEXT_THEMES_STORAGE_KEY = 'theme'

export function isLightReadingTheme(theme: unknown): theme is LightReadingTheme {
  return isThemeName(theme) && !THEMES[theme].dark
}

export function isDarkReadingTheme(theme: unknown): theme is DarkReadingTheme {
  return isThemeName(theme) && THEMES[theme].dark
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

export function getPreferredDarkReadingTheme(): DarkReadingTheme {
  try {
    const stored = localStorage.getItem(DARK_READING_THEME_STORAGE_KEY)
    if (isDarkReadingTheme(stored)) return stored
  } catch {
    // Ignore storage errors in restricted environments.
  }
  return 'night'
}

export function rememberLightReadingTheme(theme: ThemeName | undefined): void {
  if (!isLightReadingTheme(theme)) return
  try {
    localStorage.setItem(LIGHT_READING_THEME_STORAGE_KEY, theme)
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function rememberDarkReadingTheme(theme: ThemeName | undefined): void {
  if (!isDarkReadingTheme(theme)) return
  try {
    localStorage.setItem(DARK_READING_THEME_STORAGE_KEY, theme)
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function rememberReadingTheme(theme: ThemeName | undefined): void {
  if (isDarkReadingTheme(theme)) {
    rememberDarkReadingTheme(theme)
  } else {
    rememberLightReadingTheme(theme)
  }
}

export function appThemeForReadingTheme(readingTheme: ThemeName): ResolvedAppTheme {
  return isDarkReadingTheme(readingTheme) ? 'dark' : 'light'
}

export function readingThemeForAppMode(
  resolved: ResolvedAppTheme,
  currentReadingTheme?: ThemeName,
): ThemeName {
  if (resolved === 'dark') {
    if (isDarkReadingTheme(currentReadingTheme)) return currentReadingTheme
    return getPreferredDarkReadingTheme()
  }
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
  const settings = await fetchSettings()
  rememberReadingTheme(settings.theme)
  const target = readingThemeForAppMode(resolved, settings.theme)
  if (settings.theme !== target) {
    await saveSettingsCached({ ...settings, theme: target })
  }
  return target
}

export type StartupThemeAction =
  | { kind: 'none' }
  | { kind: 'adopt-dark-app' }
  | { kind: 'align-reading'; target: ThemeName }

export function resolveStartupThemeAction(
  storedAppTheme: string | null,
  settingsTheme: ThemeName | undefined,
  systemTheme?: string,
): StartupThemeAction {
  if (storedAppTheme === null) {
    if (isDarkReadingTheme(settingsTheme)) {
      return { kind: 'adopt-dark-app' }
    }
    if (!settingsTheme) {
      const resolved = resolveAppThemeMode('system', systemTheme)
      if (resolved === 'dark') {
        return { kind: 'align-reading', target: readingThemeForAppMode('dark', settingsTheme) }
      }
    }
    return { kind: 'none' }
  }
  if (storedAppTheme === 'system') {
    const resolved = resolveAppThemeMode('system', systemTheme)
    const target = readingThemeForAppMode(resolved, settingsTheme)
    if (settingsTheme !== target) {
      return { kind: 'align-reading', target }
    }
  }
  return { kind: 'none' }
}

/**
 * Keeps the native desktop window theme, next-themes (.dark class), and persisted
 * local reading theme (`settings.theme`) aligned across startup and OS theme changes.
 * Themes are device-local and intentionally never overwritten by cross-device sync.
 */
export function AppThemeCoordinator() {
  const { theme, resolvedTheme, systemTheme, setTheme } = useTheme()
  const [einkMode, setEinkMode] = useState<boolean>(() =>
    Boolean(readCachedReadingSettings().einkMode),
  )
  const prevResolvedRef = useRef<string | undefined>(undefined)

  useEffect(() => {
    applyEinkMode(einkMode)
  }, [einkMode])

  useEffect(() => {
    return subscribeSettingsCache((settings) => {
      const nextEink = Boolean(settings.einkMode)
      setEinkMode(nextEink)
      applyEinkMode(nextEink)
    })
  }, [])

  // Sync desktop native window chrome (titlebar) with the selected app theme,
  // and sync mobile system bars when no reader viewport background is active.
  useEffect(() => {
    if (isMobile()) {
      if (!einkMode && resolvedTheme !== 'dark' && resolvedTheme !== 'light') return
      if (typeof document !== 'undefined' && document.documentElement.style.getPropertyValue('--leeef-viewport-bg')) {
        return
      }
      const dark = !einkMode && resolvedTheme === 'dark'
      syncMobileSystemBars(
        einkMode ? '#ffffff' : dark ? APP_SYSTEM_BAR_COLORS.dark : APP_SYSTEM_BAR_COLORS.light,
        dark,
      )
      return
    }
    const nativeTheme = einkMode ? 'light' : theme === 'dark' ? 'dark' : theme === 'light' ? 'light' : null
    void getCurrentWindow().setTheme(nativeTheme).catch(() => undefined)
  }, [theme, resolvedTheme, einkMode])

  // On startup, migrate legacy dark reading themes without an explicit app theme preference,
  // and align the local reading theme when following the OS light/dark mode.
  useEffect(() => {
    let disposed = false
    void fetchSettings()
      .then((settings) => {
        if (disposed) return
        const nextEink = Boolean(settings.einkMode)
        setEinkMode(nextEink)
        applyEinkMode(nextEink)
        if (settings.theme) {
          rememberReadingTheme(settings.theme)
        }
        let storedAppTheme: string | null = null
        try {
          storedAppTheme = localStorage.getItem(NEXT_THEMES_STORAGE_KEY)
        } catch {
          // Ignore storage errors.
        }
        const action = resolveStartupThemeAction(storedAppTheme, settings.theme)
        if (action.kind === 'adopt-dark-app') {
          setTheme('dark')
        } else if (action.kind === 'align-reading') {
          void saveSettingsCached({ ...settings, theme: action.target }).catch(() => undefined)
        }
      })
      .catch(() => undefined)
    return () => {
      disposed = true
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
