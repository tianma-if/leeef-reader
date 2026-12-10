import { strToU8 } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { txtToEpub } from './txtToEpub'

describe('txtToEpub determinism', () => {
  it('produces identical EPUB bytes across repeated conversions of the same TXT file', () => {
    const sample = strToU8('第一章 初见\n清晨的湖面笼罩着薄雾。\n第二章 远行\n风吹过松林。')
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
      const first = txtToEpub(sample, '瓦尔登湖.txt')

      vi.setSystemTime(new Date('2026-06-15T12:34:56Z'))
      const second = txtToEpub(sample, '瓦尔登湖.txt')

      expect(first).toEqual(second)

      const different = txtToEpub(strToU8('第一章 另一本书\n内容不同。'), '瓦尔登湖.txt')
      expect(first).not.toEqual(different)
    } finally {
      vi.useRealTimers()
    }
  })
})
