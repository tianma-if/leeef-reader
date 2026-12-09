import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { de } from './locales/de'
import { en } from './locales/en'
import { es } from './locales/es'
import { fr } from './locales/fr'
import { ja } from './locales/ja'
import { ptBR } from './locales/pt-BR'
import { zhCN, type MessageKey, type Messages } from './locales/zh-CN'
import { zhTW } from './locales/zh-TW'
import {
  LOCALE_ENDONYMS,
  SUPPORTED_LOCALES,
  UI_LOCALE_STORAGE_KEY,
  isSupportedLocale,
  isUiLocalePreference,
  type SupportedLocale,
  type UiLocalePreference,
} from './types'

export {
  LOCALE_ENDONYMS,
  SUPPORTED_LOCALES,
  UI_LOCALE_STORAGE_KEY,
  isSupportedLocale,
  isUiLocalePreference,
  type MessageKey,
  type Messages,
  type SupportedLocale,
  type UiLocalePreference,
}

export const CATALOGS: Record<SupportedLocale, Messages> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  en,
  ja,
  de,
  es,
  fr,
  'pt-BR': ptBR,
}

export function resolveSystemLocale(languages: readonly string[]): SupportedLocale {
  for (const raw of languages) {
    if (!raw) continue
    const tag = raw.trim().toLowerCase().replace(/_/g, '-')
    if (!tag) continue
    if (tag.startsWith('zh')) {
      if (
        tag.includes('-hant') ||
        tag.includes('-tw') ||
        tag.includes('-hk') ||
        tag.includes('-mo')
      ) {
        return 'zh-TW'
      }
      return 'zh-CN'
    }
    if (tag.startsWith('en')) return 'en'
    if (tag.startsWith('ja')) return 'ja'
    if (tag.startsWith('de')) return 'de'
    if (tag.startsWith('es')) return 'es'
    if (tag.startsWith('fr')) return 'fr'
    if (tag.startsWith('pt')) return 'pt-BR'
  }
  return 'en'
}

let testSystemLanguagesOverride: readonly string[] | null = null

export function setTestSystemLanguages(languages: readonly string[] | null): void {
  testSystemLanguagesOverride = languages
  notifyListeners()
}

function readNavigatorLanguages(): readonly string[] {
  if (testSystemLanguagesOverride !== null) {
    return testSystemLanguagesOverride
  }
  if (typeof navigator === 'undefined') return []
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    return navigator.languages
  }
  return navigator.language ? [navigator.language] : []
}

function readStoredPreference(): UiLocalePreference {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'system'
    const raw = window.localStorage.getItem(UI_LOCALE_STORAGE_KEY)
    if (isUiLocalePreference(raw)) return raw
  } catch {
    // Ignore storage errors in restricted environments.
  }
  return 'system'
}

let currentPreference: UiLocalePreference = readStoredPreference()
const listeners = new Set<() => void>()

function applyDocumentLang(locale: SupportedLocale): void {
  if (typeof document === 'undefined') return
  if (document.documentElement.lang !== locale) {
    document.documentElement.lang = locale
  }
}

function notifyListeners(): void {
  applyDocumentLang(getLocale())
  for (const listener of listeners) {
    listener()
  }
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getUiLocalePreference(): UiLocalePreference {
  return currentPreference
}

export function getSystemResolvedLocale(): SupportedLocale {
  if (import.meta.env.MODE === 'test' && testSystemLanguagesOverride === null) {
    return 'zh-CN'
  }
  return resolveSystemLocale(readNavigatorLanguages())
}

export function getLocale(): SupportedLocale {
  if (currentPreference !== 'system') {
    return currentPreference
  }
  return getSystemResolvedLocale()
}

export function setUiLocalePreference(next: UiLocalePreference): void {
  const normalized: UiLocalePreference = isUiLocalePreference(next) ? next : 'system'
  currentPreference = normalized
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (normalized === 'system') {
        window.localStorage.removeItem(UI_LOCALE_STORAGE_KEY)
      } else {
        window.localStorage.setItem(UI_LOCALE_STORAGE_KEY, normalized)
      }
    }
  } catch {
    // Ignore storage errors in restricted environments.
  }
  notifyListeners()
}

export function reloadUiLocalePreferenceFromStorage(): void {
  const stored = readStoredPreference()
  if (stored !== currentPreference) {
    currentPreference = stored
    notifyListeners()
  }
}

export function t(
  key: MessageKey,
  params?: Record<string, string | number>,
  localeOverride?: SupportedLocale,
): string {
  const locale = localeOverride ?? getLocale()
  const catalog = CATALOGS[locale] ?? zhCN
  const template = catalog[key] ?? zhCN[key] ?? key
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, token: string) =>
    Object.prototype.hasOwnProperty.call(params, token) ? String(params[token]) : match,
  )
}

export function formatDateTime(
  value: number | string | Date,
  options?: Intl.DateTimeFormatOptions,
  localeOverride?: SupportedLocale,
): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString(localeOverride ?? getLocale(), options)
}

export function compareLocaleStrings(
  left: string,
  right: string,
  localeOverride?: SupportedLocale,
): number {
  return left.localeCompare(right, localeOverride ?? getLocale())
}

function getLocaleSnapshot(): string {
  return `${currentPreference}:${getLocale()}`
}

export function useI18n() {
  useSyncExternalStore(subscribeLocale, getLocaleSnapshot, getLocaleSnapshot)
  const preference = currentPreference
  const locale = getLocale()

  const translate = useCallback(
    (key: MessageKey, params?: Record<string, string | number>) => t(key, params, locale),
    [locale],
  )

  const format = useCallback(
    (value: number | string | Date, options?: Intl.DateTimeFormatOptions) =>
      formatDateTime(value, options, locale),
    [locale],
  )

  const compare = useCallback(
    (left: string, right: string) => compareLocaleStrings(left, right, locale),
    [locale],
  )

  return {
    locale,
    preference,
    systemLocale: getSystemResolvedLocale(),
    setPreference: setUiLocalePreference,
    t: translate,
    formatDateTime: format,
    compareStrings: compare,
  }
}

export function I18nCoordinator() {
  const { locale } = useI18n()

  useEffect(() => {
    applyDocumentLang(locale)
  }, [locale])

  useEffect(() => {
    const onLanguageChange = () => {
      if (currentPreference === 'system') {
        notifyListeners()
      }
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === UI_LOCALE_STORAGE_KEY) {
        reloadUiLocalePreferenceFromStorage()
      }
    }
    window.addEventListener('languagechange', onLanguageChange)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('languagechange', onLanguageChange)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  return null
}

// Apply initial <html lang="..."> on module load in browser environments.
applyDocumentLang(getLocale())
