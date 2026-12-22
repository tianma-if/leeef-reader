import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_FONT_ID,
  READING_FONTS,
  facesForWeight,
  resolveFont,
  setCustomFonts,
  shouldOverrideBookFont,
} from './fonts'

afterEach(() => {
  setCustomFonts([])
})

describe('resolveFont', () => {
  it('defaults to LXGW WenKai', () => {
    expect(resolveFont().id).toBe(DEFAULT_FONT_ID)
    expect(resolveFont('').family).toBe('LXGW WenKai')
  })

  it('accepts catalog ids and family names', () => {
    expect(resolveFont('lxgw-wenkai').label).toBe('霞鹜文楷')
    expect(resolveFont('Noto Sans SC').id).toBe('noto-sans-sc')
  })

  it('selects matching weight faces and falls back to 400 when 500 is absent', () => {
    expect(facesForWeight(resolveFont('lxgw-wenkai'), 500)).toEqual([
      { file: 'lxgw-wenkai/medium.woff2', weight: '500' },
    ])
    expect(facesForWeight(resolveFont('lxgw-wenkai'), 400)).toEqual([
      { file: 'lxgw-wenkai/regular.woff2', weight: '400' },
    ])
    expect(facesForWeight(resolveFont('zhuque-fangsong'), 500)).toEqual([
      { file: 'zhuque-fangsong/regular.ttf', weight: '400' },
    ])
  })

  it('resolves installed custom fonts and falls back missing custom ids to default', () => {
    setCustomFonts([
      {
        id: 'custom:0123456789abcdef01234567',
        name: '方正仿宋',
        format: 'ttf',
        byteSize: 1024,
      },
    ])

    const installed = resolveFont('custom:0123456789abcdef01234567')
    expect(installed.id).toBe('custom:0123456789abcdef01234567')
    expect(installed.label).toBe('方正仿宋')
    expect(installed.group).toBe('custom')
    expect(installed.family).toBe('LeeefCustom_0123456789abcdef01234567')
    expect(installed.files).toEqual([
      { file: 'custom:0123456789abcdef01234567', weight: '400', custom: true },
    ])
    expect(shouldOverrideBookFont(installed)).toBe(true)

    // Synced from another device where this custom font is not installed
    const missing = resolveFont('custom:deadbeefcafebabe00000000')
    expect(missing.id).toBe(DEFAULT_FONT_ID)
    expect(missing.family).toBe('LXGW WenKai')
  })

  it('passes through unknown CSS stacks', () => {
    const custom = resolveFont('Palatino, serif')
    expect(custom.id).toBe('custom')
    expect(custom.stack).toBe('Palatino, serif')
    expect(shouldOverrideBookFont(custom)).toBe(true)
  })

  it('does not override publisher faces', () => {
    expect(shouldOverrideBookFont(resolveFont('publisher'))).toBe(false)
    expect(READING_FONTS.some((font) => font.files.length > 0)).toBe(true)
  })
})
