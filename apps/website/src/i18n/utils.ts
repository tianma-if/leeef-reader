export type Locale = 'en' | 'zh'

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
  if (locale === 'en') {
    return normalized === '/' ? '/' : `${normalized}/`
  }
  return normalized === '/' ? '/zh/' : `/zh${normalized}/`
}

export function stripLocale(pathname: string): string {
  const normalized = normalizeRoute(pathname)
  if (normalized === '/zh') return '/'
  if (normalized.startsWith('/zh/')) return normalized.slice(3) || '/'
  return normalized
}

export function switchLocalePath(targetLocale: Locale, currentPathname: string): string {
  const baseRoute = stripLocale(currentPathname)
  return localePath(targetLocale, baseRoute)
}

export function isActiveNav(currentPathname: string, navRoute: string): boolean {
  const current = stripLocale(currentPathname)
  const target = normalizeRoute(navRoute)
  return current === target
}
