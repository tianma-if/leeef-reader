export type ExternalDictionaryMode = 'auto' | 'colordict' | 'process_text' | 'system' | 'url'

export type DictionaryPlatform = 'android' | 'ios' | 'desktop'

const BLOCKED_SCHEMES = new Set([
  'javascript',
  'data',
  'vbscript',
  'file',
  'content',
  'about',
  'blob',
  'intent',
  'android-app',
])

const MODES_BY_PLATFORM: Record<DictionaryPlatform, readonly ExternalDictionaryMode[]> = {
  android: ['auto', 'colordict', 'process_text', 'url'],
  ios: ['system', 'url'],
  desktop: ['url'],
}

export function detectDictionaryPlatform(): DictionaryPlatform {
  if (typeof navigator === 'undefined') return 'desktop'
  const ua = navigator.userAgent
  if (/Android/i.test(ua)) return 'android'
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
  return 'desktop'
}

export function defaultDictionaryMode(platform: DictionaryPlatform): ExternalDictionaryMode {
  if (platform === 'android') return 'auto'
  if (platform === 'ios') return 'system'
  return 'url'
}

export function availableDictionaryModes(
  platform: DictionaryPlatform,
): readonly ExternalDictionaryMode[] {
  return MODES_BY_PLATFORM[platform]
}

export function resolveDictionaryMode(
  rawMode: string | undefined,
  platform: DictionaryPlatform,
): ExternalDictionaryMode {
  const allowed = MODES_BY_PLATFORM[platform]
  if (rawMode && allowed.includes(rawMode as ExternalDictionaryMode)) {
    return rawMode as ExternalDictionaryMode
  }
  return defaultDictionaryMode(platform)
}

export function normalizeLookupWord(raw: string): string | null {
  const normalized = raw.replace(/\s+/g, ' ').trim().slice(0, 200).trim()
  return normalized.length > 0 ? normalized : null
}

export type DictionaryUrlBuildResult =
  | { url: string; error?: undefined }
  | {
      url?: undefined
      error: 'emptyWord' | 'missingTemplate' | 'missingPlaceholder' | 'unsafeScheme' | 'invalidUrl'
    }

export function buildExternalDictionaryUrl(
  word: string,
  template?: string,
): DictionaryUrlBuildResult {
  const normalized = normalizeLookupWord(word)
  if (!normalized) return { error: 'emptyWord' }
  const cleanTemplate = template?.trim() ?? ''
  if (!cleanTemplate) return { error: 'missingTemplate' }
  if (!cleanTemplate.includes('{word}')) return { error: 'missingPlaceholder' }

  const resolved = cleanTemplate.split('{word}').join(encodeURIComponent(normalized))
  if (/[\r\n\0]/.test(resolved)) return { error: 'invalidUrl' }
  const colonIndex = resolved.indexOf(':')
  if (colonIndex <= 0) return { error: 'invalidUrl' }
  const scheme = resolved.slice(0, colonIndex)
  if (!/^[a-z][a-z0-9+.-]*$/i.test(scheme)) return { error: 'invalidUrl' }
  const schemeLower = scheme.toLowerCase()
  if (BLOCKED_SCHEMES.has(schemeLower)) return { error: 'unsafeScheme' }
  const rest = resolved.slice(colonIndex + 1)
  if (!rest.trim()) return { error: 'invalidUrl' }
  if (schemeLower === 'http' || schemeLower === 'https') {
    const authority = rest.startsWith('//') ? rest.slice(2) : ''
    const host = authority.split(/[/?#]/, 1)[0]?.trim() ?? ''
    if (!host) return { error: 'invalidUrl' }
  }
  return { url: resolved }
}
