import { describe, expect, it } from 'vitest'
import {
  availableDictionaryModes,
  buildExternalDictionaryUrl,
  defaultDictionaryMode,
  normalizeLookupWord,
  resolveDictionaryMode,
} from './externalDictionary'

describe('externalDictionary', () => {
  it('resolves platform defaults and valid modes', () => {
    expect(defaultDictionaryMode('android')).toBe('auto')
    expect(defaultDictionaryMode('ios')).toBe('system')
    expect(defaultDictionaryMode('desktop')).toBe('url')

    expect(availableDictionaryModes('android')).toEqual([
      'auto',
      'colordict',
      'process_text',
      'url',
    ])
    expect(resolveDictionaryMode('colordict', 'android')).toBe('colordict')
    expect(resolveDictionaryMode('colordict', 'ios')).toBe('system')
    expect(resolveDictionaryMode('system', 'desktop')).toBe('url')
  })

  it('normalizes lookup words and builds safe URL templates', () => {
    expect(normalizeLookupWord('  hello \n  world  ')).toBe('hello world')
    expect(normalizeLookupWord('   ')).toBeNull()

    expect(buildExternalDictionaryUrl('hello world', 'eudic://dict/{word}')).toEqual({
      url: 'eudic://dict/hello%20world',
    })
    expect(
      buildExternalDictionaryUrl('词典', 'https://dict.example.com/search?q={word}'),
    ).toEqual({
      url: 'https://dict.example.com/search?q=%E8%AF%8D%E5%85%B8',
    })

    expect(buildExternalDictionaryUrl('hello', '')).toEqual({ error: 'missingTemplate' })
    expect(buildExternalDictionaryUrl('hello', 'https://dict.example.com')).toEqual({
      error: 'missingPlaceholder',
    })
    expect(buildExternalDictionaryUrl('hello', 'javascript:alert("{word}")')).toEqual({
      error: 'unsafeScheme',
    })
    expect(buildExternalDictionaryUrl('hello', 'intent://{word}')).toEqual({
      error: 'unsafeScheme',
    })
  })
})
