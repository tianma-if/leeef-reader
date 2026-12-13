import { describe, expect, it } from 'vitest'
import {
  baseLangOf,
  clampTtsRate,
  formatSleepTimerRemaining,
  normalizeLangTag,
  pickBestTtsVoice,
  readPreferredTtsVoice,
  TTS_RATE_DEFAULT,
  TTS_RATE_MAX,
  TTS_RATE_MIN,
  writePreferredTtsVoice,
  type TtsVoice,
} from './ttsPreferences'

function createMemoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
}

describe('ttsPreferences', () => {
  it('clamps speaking rate to valid bounds and 1 decimal precision', () => {
    expect(clampTtsRate(undefined)).toBe(TTS_RATE_DEFAULT)
    expect(clampTtsRate(Number.NaN)).toBe(TTS_RATE_DEFAULT)
    expect(clampTtsRate(0.1)).toBe(TTS_RATE_MIN)
    expect(clampTtsRate(3.5)).toBe(TTS_RATE_MAX)
    expect(clampTtsRate(1.24)).toBe(1.2)
    expect(clampTtsRate(1.26)).toBe(1.3)
  })

  it('normalizes language tags and extracts base language', () => {
    expect(normalizeLangTag('zh_CN')).toBe('zh-cn')
    expect(baseLangOf('zh_Hans_CN')).toBe('zh')
    expect(baseLangOf('en-US')).toBe('en')
    expect(baseLangOf('')).toBe('')
  })

  it('persists preferred voice per language independently of default fallback', () => {
    const storage = createMemoryStorage()
    writePreferredTtsVoice('default-voice', null, storage)
    writePreferredTtsVoice('tingting', 'zh-CN', storage)
    writePreferredTtsVoice('samantha', 'en-US', storage)

    expect(readPreferredTtsVoice('zh-TW', storage)).toBe('tingting')
    expect(readPreferredTtsVoice('en-GB', storage)).toBe('samantha')
    expect(readPreferredTtsVoice('ja-JP', storage)).toBe('default-voice')
    expect(readPreferredTtsVoice(null, storage)).toBe('default-voice')

    writePreferredTtsVoice(null, 'zh-CN', storage)
    expect(readPreferredTtsVoice('zh-CN', storage)).toBe('default-voice')
  })

  it('picks preferred voice first, then best matching language and quality', () => {
    const voices: TtsVoice[] = [
      { id: 'en-basic', name: 'Alex', lang: 'en-US', local: true, quality: 'default' },
      { id: 'en-premium', name: 'Ava', lang: 'en-US', local: true, quality: 'premium' },
      { id: 'zh-net', name: 'Cloud ZH', lang: 'zh-CN', local: false, quality: 'default' },
      { id: 'zh-enh', name: 'Tingting', lang: 'zh-CN', local: true, quality: 'enhanced' },
    ]

    expect(pickBestTtsVoice(voices, { preferredVoiceId: 'en-basic', bookLang: 'zh-CN' })?.id).toBe(
      'en-basic',
    )
    expect(pickBestTtsVoice(voices, { preferredVoiceId: 'missing', bookLang: 'zh-CN' })?.id).toBe(
      'zh-enh',
    )
    expect(pickBestTtsVoice(voices, { bookLang: 'en-US' })?.id).toBe('en-premium')
    expect(pickBestTtsVoice(voices, { bookLang: 'fr-FR', uiLang: 'en-GB' })?.id).toBe('en-premium')
    expect(pickBestTtsVoice([], { bookLang: 'zh-CN' })).toBeNull()
  })

  it('formats remaining sleep timer seconds as MM:SS', () => {
    expect(formatSleepTimerRemaining(0)).toBe('00:00')
    expect(formatSleepTimerRemaining(65)).toBe('01:05')
    expect(formatSleepTimerRemaining(900)).toBe('15:00')
    expect(formatSleepTimerRemaining(-4)).toBe('00:00')
  })
})
