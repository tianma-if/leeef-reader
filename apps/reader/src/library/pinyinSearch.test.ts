import { describe, expect, it } from 'vitest'
import { matchesTextQuery, normalizePinyinQuery, stripPinyinTone } from './pinyinSearch'

describe('pinyinSearch', () => {
  it('strips tones and normalizes ü to v', () => {
    expect(stripPinyinTone('chuán')).toBe('chuan')
    expect(stripPinyinTone('zhuàn')).toBe('zhuan')
    expect(stripPinyinTone('nǚ')).toBe('nv')
    expect(stripPinyinTone('lüè')).toBe('lve')
    expect(normalizePinyinQuery('San Ti 2')).toBe('santi2')
  })

  it('matches full pinyin, initial letters, and progressive prefixes', () => {
    expect(matchesTextQuery('三体', 'santi')).toBe(true)
    expect(matchesTextQuery('三体', 'san ti')).toBe(true)
    expect(matchesTextQuery('三体', 'st')).toBe(true)
    expect(matchesTextQuery('三体', 'sant')).toBe(true)
    expect(matchesTextQuery('三体', 'sa')).toBe(true)
    expect(matchesTextQuery('三体', 'ti')).toBe(true)
    expect(matchesTextQuery('红楼梦', 'hlm')).toBe(true)
    expect(matchesTextQuery('刘慈欣', 'liucixin')).toBe(true)
    expect(matchesTextQuery('刘慈欣', 'lcx')).toBe(true)
  })

  it('supports polyphonic characters and v/ü normalization', () => {
    expect(matchesTextQuery('重庆森林', 'chongqing')).toBe(true)
    expect(matchesTextQuery('重庆森林', 'cqsl')).toBe(true)
    expect(matchesTextQuery('银行', 'yinhang')).toBe(true)
    expect(matchesTextQuery('水浒传', 'shuihuzhuan')).toBe(true)
    expect(matchesTextQuery('水浒传', 'shuihuchuan')).toBe(true)
    expect(matchesTextQuery('长恨歌', 'changhenge')).toBe(true)
    expect(matchesTextQuery('女娲补天', 'nvwa')).toBe(true)
    expect(matchesTextQuery('女娲补天', 'nüwa')).toBe(true)
    expect(matchesTextQuery('绿洲', 'lvzhou')).toBe(true)
  })

  it('supports traditional Chinese and mixed Chinese/English/digit titles', () => {
    expect(matchesTextQuery('紅樓夢', 'hlm')).toBe(true)
    expect(matchesTextQuery('紅樓夢', 'hongloumeng')).toBe(true)
    expect(matchesTextQuery('Harry Potter 哈利波特', 'potter')).toBe(true)
    expect(matchesTextQuery('Harry Potter 哈利波特', 'hlbt')).toBe(true)
    expect(matchesTextQuery('Harry Potter 哈利波特', 'halibote')).toBe(true)
    expect(matchesTextQuery('三体 2：黑暗森林', 'st2')).toBe(true)
    expect(matchesTextQuery('三体 2：黑暗森林', 'hasl')).toBe(true)
  })

  it('avoids non-contiguous character skipping and respects exact non-ASCII queries', () => {
    expect(matchesTextQuery('三体前传', 'sqz')).toBe(false)
    expect(matchesTextQuery('三体前传', 'santiqz')).toBe(true)
    expect(matchesTextQuery('三体', 'sati')).toBe(false)
    expect(matchesTextQuery('三体', '体')).toBe(true)
    expect(matchesTextQuery('三体', '黑暗')).toBe(false)
  })
})
