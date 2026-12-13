export const TTS_VOICE_STORAGE_KEY = 'leeef_tts_voice_v1'
const STORAGE_VERSION = 1

export const TTS_RATE_MIN = 0.5
export const TTS_RATE_MAX = 2.0
export const TTS_RATE_STEP = 0.1
export const TTS_RATE_DEFAULT = 1.0

export type SleepTimerMode = 'off' | '15' | '30' | '60' | 'chapter'

export type TtsVoice = {
  id: string
  name: string
  lang: string
  local: boolean
  quality?: 'default' | 'enhanced' | 'premium' | string
}

type StorageReader = Pick<Storage, 'getItem'>
type StorageWriter = Pick<Storage, 'setItem' | 'removeItem'>

type PersistedVoices = {
  version: number
  defaultVoiceId: string | null
  byLang: Record<string, string>
}

function defaultStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    const storage = window.localStorage
    return storage && typeof storage.getItem === 'function' ? storage : null
  } catch {
    return null
  }
}

export function clampTtsRate(rate: number | undefined | null): number {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return TTS_RATE_DEFAULT
  const clamped = Math.min(TTS_RATE_MAX, Math.max(TTS_RATE_MIN, rate))
  return Math.round(clamped * 10) / 10
}

export function normalizeLangTag(lang: string | undefined | null): string {
  if (!lang) return ''
  return lang.trim().replace(/_/g, '-').toLowerCase()
}

export function baseLangOf(lang: string | undefined | null): string {
  const normalized = normalizeLangTag(lang)
  if (!normalized) return ''
  const dash = normalized.indexOf('-')
  return dash === -1 ? normalized : normalized.slice(0, dash)
}

function readStore(storage?: StorageReader | null): PersistedVoices {
  const empty: PersistedVoices = { version: STORAGE_VERSION, defaultVoiceId: null, byLang: {} }
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return empty
  try {
    const raw = target.getItem(TTS_VOICE_STORAGE_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<PersistedVoices> | null
    if (!parsed || typeof parsed !== 'object' || parsed.version !== STORAGE_VERSION) return empty
    const byLang: Record<string, string> = {}
    if (parsed.byLang && typeof parsed.byLang === 'object') {
      for (const [k, v] of Object.entries(parsed.byLang)) {
        if (typeof v === 'string' && v.trim()) byLang[k] = v
      }
    }
    return {
      version: STORAGE_VERSION,
      defaultVoiceId: typeof parsed.defaultVoiceId === 'string' && parsed.defaultVoiceId.trim()
        ? parsed.defaultVoiceId
        : null,
      byLang,
    }
  } catch {
    return empty
  }
}

export function readPreferredTtsVoice(
  lang?: string | null,
  storage?: StorageReader | null,
): string | null {
  const store = readStore(storage)
  const base = baseLangOf(lang)
  if (base && store.byLang[base]) return store.byLang[base]
  return store.defaultVoiceId
}

export function writePreferredTtsVoice(
  voiceId: string | null,
  lang?: string | null,
  storage?: StorageWriter & StorageReader | null,
): void {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return
  const store = readStore(target)
  const base = baseLangOf(lang)
  if (voiceId && voiceId.trim()) {
    if (base) store.byLang[base] = voiceId
    else store.defaultVoiceId = voiceId
  } else if (base) {
    delete store.byLang[base]
  } else {
    store.defaultVoiceId = null
  }
  try {
    target.setItem(TTS_VOICE_STORAGE_KEY, JSON.stringify(store))
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

function qualityScore(voice: TtsVoice): number {
  let score = 0
  if (voice.quality === 'premium') score += 30
  else if (voice.quality === 'enhanced') score += 20
  if (voice.local) score += 10
  return score
}

export function pickBestTtsVoice(
  voices: readonly TtsVoice[],
  options: {
    preferredVoiceId?: string | null
    bookLang?: string | null
    uiLang?: string | null
  } = {},
): TtsVoice | null {
  if (!voices.length) return null

  if (options.preferredVoiceId) {
    const exact = voices.find((v) => v.id === options.preferredVoiceId)
    if (exact) return exact
  }

  const candidates = [options.bookLang, options.uiLang].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  )

  for (const targetLang of candidates) {
    const normalized = normalizeLangTag(targetLang)
    const base = baseLangOf(targetLang)

    const exactMatches = voices.filter((v) => normalizeLangTag(v.lang) === normalized)
    if (exactMatches.length > 0) {
      return [...exactMatches].sort((a, b) => qualityScore(b) - qualityScore(a))[0]
    }

    const baseMatches = voices.filter((v) => baseLangOf(v.lang) === base)
    if (baseMatches.length > 0) {
      return [...baseMatches].sort((a, b) => qualityScore(b) - qualityScore(a))[0]
    }
  }

  return [...voices].sort((a, b) => qualityScore(b) - qualityScore(a))[0]
}

export function formatSleepTimerRemaining(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}
