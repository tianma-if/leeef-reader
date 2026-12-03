import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FONT_ID,
  READING_FONTS,
  facesForWeight,
  resolveFont,
  shouldOverrideBookFont,
} from './fonts'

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
