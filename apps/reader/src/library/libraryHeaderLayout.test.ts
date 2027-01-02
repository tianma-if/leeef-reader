import { describe, expect, it } from 'vitest'
import {
  getLibraryHeaderClassName,
  getLibrarySearchContainerClassName,
} from './libraryHeaderLayout'

describe('libraryHeaderLayout', () => {
  it('keeps the root library search bar fluid on a single row without fixed width caps or focus jumps', () => {
    const headerClasses = getLibraryHeaderClassName({ inFolder: false }).split(/\s+/)
    const searchClasses = getLibrarySearchContainerClassName({ inFolder: false }).split(/\s+/)

    expect(headerClasses).toContain('flex-nowrap')
    expect(headerClasses).not.toContain('flex-wrap')

    expect(searchClasses).toContain('flex-1')
    expect(searchClasses).toContain('min-w-0')
    expect(searchClasses.some((cls) => cls.startsWith('max-w-'))).toBe(false)
    expect(searchClasses.some((cls) => cls.includes('focus-within:'))).toBe(false)
    expect(searchClasses.some((cls) => cls.includes('order-last') || cls.includes('basis-full'))).toBe(
      false,
    )
  })

  it('preserves folder header wrapping on small viewports', () => {
    const headerClasses = getLibraryHeaderClassName({ inFolder: true }).split(/\s+/)
    const searchClasses = getLibrarySearchContainerClassName({ inFolder: true }).split(/\s+/)

    expect(headerClasses).toContain('flex-wrap')
    expect(headerClasses).toContain('sm:flex-nowrap')
    expect(searchClasses).toContain('order-last')
    expect(searchClasses).toContain('w-full')
  })
})
