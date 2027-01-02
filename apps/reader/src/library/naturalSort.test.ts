import { describe, expect, it } from 'vitest'
import { compareNaturalStrings, parseChineseNumeral, tokenizeNaturalSort } from './naturalSort'

describe('naturalSort', () => {
  it('parses Chinese numerals for ordinals, units, and multi-digit years', () => {
    expect(parseChineseNumeral('一')).toBe(1)
    expect(parseChineseNumeral('十')).toBe(10)
    expect(parseChineseNumeral('十一')).toBe(11)
    expect(parseChineseNumeral('二十五')).toBe(25)
    expect(parseChineseNumeral('一百零八')).toBe(108)
    expect(parseChineseNumeral('一百一十')).toBe(110)
    expect(parseChineseNumeral('一万两千三百四十五')).toBe(12345)
    expect(parseChineseNumeral('二零二六')).toBe(2026)
    expect(parseChineseNumeral('十十')).toBeNull()
  })

  it('sorts Arabic and Chinese numbered volumes in numeric order', () => {
    const chineseVolumes = ['第十卷', '第八卷', '第二卷', '第一卷', '第十一卷', '第十二卷']
    expect([...chineseVolumes].sort((a, b) => compareNaturalStrings(a, b, 'zh-CN'))).toEqual([
      '第一卷',
      '第二卷',
      '第八卷',
      '第十卷',
      '第十一卷',
      '第十二卷',
    ])

    const arabicVolumes = ['第10卷', '第2卷', '第1卷', '第20卷', '第3卷']
    expect([...arabicVolumes].sort((a, b) => compareNaturalStrings(a, b, 'zh-CN'))).toEqual([
      '第1卷',
      '第2卷',
      '第3卷',
      '第10卷',
      '第20卷',
    ])

    const prefixedVolumes = ['卷十', '卷二', '卷一', '卷十一']
    expect([...prefixedVolumes].sort((a, b) => compareNaturalStrings(a, b, 'zh-CN'))).toEqual([
      '卷一',
      '卷二',
      '卷十',
      '卷十一',
    ])

    const bracketedVolumes = ['三体（十）', '三体（二）', '三体（一）']
    expect([...bracketedVolumes].sort((a, b) => compareNaturalStrings(a, b, 'zh-CN'))).toEqual([
      '三体（一）',
      '三体（二）',
      '三体（十）',
    ])
  })

  it('normalizes Unicode Roman numerals and fullwidth digits', () => {
    const romanTitles = ['故事 Ⅹ', '故事 Ⅱ', '故事 Ⅸ', '故事 Ⅰ', '故事 Ⅳ']
    expect([...romanTitles].sort((a, b) => compareNaturalStrings(a, b, 'zh-CN'))).toEqual([
      '故事 Ⅰ',
      '故事 Ⅱ',
      '故事 Ⅳ',
      '故事 Ⅸ',
      '故事 Ⅹ',
    ])

    const fullwidth = ['第１０话', '第２话', '第１话']
    expect([...fullwidth].sort((a, b) => compareNaturalStrings(a, b, 'zh-CN'))).toEqual([
      '第１话',
      '第２话',
      '第１０话',
    ])
  })

  it('preserves locale sorting for ordinary Chinese words containing numerals', () => {
    expect(tokenizeNaturalSort('三体')).toEqual([{ kind: 'text', value: '三体' }])
    expect(tokenizeNaturalSort('百年孤独')).toEqual([{ kind: 'text', value: '百年孤独' }])
    expect(tokenizeNaturalSort('万历十五年')).toEqual([{ kind: 'text', value: '万历十五年' }])
    expect(tokenizeNaturalSort('三部曲')).toEqual([{ kind: 'text', value: '三部曲' }])

    const titles = ['三体', '百年孤独', '阿Q正传', '万历十五年']
    expect([...titles].sort((a, b) => compareNaturalStrings(a, b, 'zh-CN'))).toEqual([
      '阿Q正传',
      '百年孤独',
      '三体',
      '万历十五年',
    ])
  })

  it('keeps deterministic weak ordering across mixed Arabic and Chinese equivalents', () => {
    const mixed = ['第01卷', '第一卷', '第1卷', '第2卷', '第十卷']
    const sortedForward = [...mixed].sort((a, b) => compareNaturalStrings(a, b, 'zh-CN'))
    const sortedReverse = [...mixed].reverse().sort((a, b) => compareNaturalStrings(a, b, 'zh-CN'))
    expect(sortedForward).toEqual(sortedReverse)
    expect(sortedForward.slice(3)).toEqual(['第2卷', '第十卷'])
  })
})
