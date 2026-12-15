export const LOCALES = ['en', 'zh', 'ja', 'de', 'es'] as const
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
}

const LOCALE_PREFIX_RE = /^\/(zh|ja|de|es)(?=\/|$)/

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
