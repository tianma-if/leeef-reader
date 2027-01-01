export const LOCALES = ['en', 'zh', 'zh-tw', 'ja', 'de', 'es', 'fr', 'pt-br'] as const
export type Locale = (typeof LOCALES)[number]

export interface LocaleMeta {
  code: Locale
  htmlLang: string
  hreflang: string
  ogLocale: string
  label: string
  shortLabel: string
  prefix: string
}

export const LOCALE_META: Record<Locale, LocaleMeta> = {
  en: {
    code: 'en',
    htmlLang: 'en',
    hreflang: 'en',
    ogLocale: 'en_US',
    label: 'English',
    shortLabel: 'EN',
    prefix: '',
  },
  zh: {
    code: 'zh',
    htmlLang: 'zh-CN',
    hreflang: 'zh-CN',
    ogLocale: 'zh_CN',
    label: '简体中文',
    shortLabel: '中文',
    prefix: '/zh',
  },
  'zh-tw': {
    code: 'zh-tw',
    htmlLang: 'zh-TW',
    hreflang: 'zh-Hant',
    ogLocale: 'zh_TW',
    label: '繁體中文',
    shortLabel: '繁中',
    prefix: '/zh-tw',
  },
  ja: {
    code: 'ja',
    htmlLang: 'ja',
    hreflang: 'ja',
    ogLocale: 'ja_JP',
    label: '日本語',
    shortLabel: '日本語',
    prefix: '/ja',
  },
  de: {
    code: 'de',
    htmlLang: 'de',
    hreflang: 'de',
    ogLocale: 'de_DE',
    label: 'Deutsch',
    shortLabel: 'DE',
    prefix: '/de',
  },
  es: {
    code: 'es',
    htmlLang: 'es',
    hreflang: 'es',
    ogLocale: 'es_ES',
    label: 'Español',
    shortLabel: 'ES',
    prefix: '/es',
  },
  fr: {
    code: 'fr',
    htmlLang: 'fr',
    hreflang: 'fr',
    ogLocale: 'fr_FR',
    label: 'Français',
    shortLabel: 'FR',
    prefix: '/fr',
  },
  'pt-br': {
    code: 'pt-br',
    htmlLang: 'pt-BR',
    hreflang: 'pt-BR',
    ogLocale: 'pt_BR',
    label: 'Português (BR)',
    shortLabel: 'PT',
    prefix: '/pt-br',
  },
}

const LOCALE_PREFIX_RE = /^\/(zh-tw|pt-br|zh|ja|de|es|fr)(?=\/|$)/

export function pickLocale<T>(locale: Locale, map: Record<Locale, T>): T {
  return map[locale]
}

export function normalizeRoute(path: string): string {
  if (!path || path === '/') return '/'
  const cleaned = path.replace(/\/+$/, '')
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`
}

export function withTrailingSlash(path: string): string {
  const normalized = normalizeRoute(path)
  return normalized === '/' ? '/' : `${normalized}/`
}

export function localePath(locale: Locale, route: string): string {
  const normalized = normalizeRoute(route)
  const prefix = LOCALE_META[locale].prefix
  if (!prefix) {
    return normalized === '/' ? '/' : `${normalized}/`
  }
  return normalized === '/' ? `${prefix}/` : `${prefix}${normalized}/`
}

export function stripLocale(pathname: string): string {
  const normalized = normalizeRoute(pathname)
  const stripped = normalized.replace(LOCALE_PREFIX_RE, '')
  return stripped || '/'
}

export function switchLocalePath(targetLocale: Locale, currentPathname: string): string {
  const baseRoute = stripLocale(currentPathname)
  return localePath(targetLocale, baseRoute === '/404' ? '/' : baseRoute)
}

export function isActiveNav(currentPathname: string, navRoute: string): boolean {
  const current = stripLocale(currentPathname)
  const target = normalizeRoute(navRoute)
  return current === target
}
