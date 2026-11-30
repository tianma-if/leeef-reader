import { describe, expect, it } from 'vitest'
import { hasBookProgress, isBookFinished, revealFileLabel } from './BookActionMenu'

describe('BookActionMenu helpers', () => {
  it('classifies reading progress states consistently with library filters', () => {
    expect(hasBookProgress(0)).toBe(false)
    expect(hasBookProgress(0.005)).toBe(false)
    expect(hasBookProgress(0.01)).toBe(true)
    expect(hasBookProgress(1)).toBe(true)

    expect(isBookFinished(0)).toBe(false)
    expect(isBookFinished(0.99)).toBe(false)
    expect(isBookFinished(0.999)).toBe(true)
    expect(isBookFinished(1)).toBe(true)
  })

  it('picks platform-idiomatic reveal labels', () => {
    expect(revealFileLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('在访达中显示')
    expect(revealFileLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('在资源管理器中显示')
    expect(revealFileLabel('Mozilla/5.0 (X11; Linux x86_64)')).toBe('打开文件所在位置')
  })
})
