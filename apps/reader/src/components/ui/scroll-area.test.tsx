import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ScrollArea } from './scroll-area'

describe('ScrollArea layout constraints', () => {
  it('constrains viewport inside max-height roots via flex column + overflow clipping', () => {
    const html = renderToStaticMarkup(
      createElement(
        ScrollArea,
        { className: 'max-h-[42vh]' },
        createElement('div', null, 'book-row'),
      ),
    )

    // Root must establish a flex column + overflow-hidden so max-h-* caps the viewport
    // instead of letting percentage height (size-full) resolve to auto and spill over siblings.
    expect(html).toContain('data-slot="scroll-area"')
    expect(html).toMatch(/data-slot="scroll-area"[^>]*class="[^"]*\bflex\b[^"]*\bflex-col\b[^"]*\boverflow-hidden\b/)
    expect(html).toMatch(
      /data-slot="scroll-area-viewport"[^>]*class="[^"]*\bmin-h-0\b[^"]*\bflex-auto\b[^"]*\[&amp;&gt;div\]:block!/,
    )
  })
})
