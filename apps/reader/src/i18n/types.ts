export type SupportedLocale =
  | 'zh-CN'
  | 'zh-TW'
  | 'en'
  | 'ja'
  | 'de'
  | 'es'
  | 'fr'
  | 'pt-BR'

export type UiLocalePreference = 'system' | SupportedLocale

export const SUPPORTED_LOCALES: readonly SupportedLocale[] = [
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'de',
  'es',
  'fr',
  'pt-BR',
] as const

export const LOCALE_ENDONYMS: Record<SupportedLocale, string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  en: 'English',
  ja: '日本語',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  'pt-BR': 'Português (Brasil)',
}

export const UI_LOCALE_STORAGE_KEY = 'leeef_ui_locale_v1'

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value)
}

export function isUiLocalePreference(value: unknown): value is UiLocalePreference {
  return value === 'system' || isSupportedLocale(value)
}
