import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DARK_FONT_COLOR_PRESETS, LIGHT_FONT_COLOR_PRESETS, THEMES } from './bookStyles'
import { FontColorControl } from './FontColorControl'

describe('FontColorControl', () => {
  it('renders dark ink presets and marks preset mode checked by default on dark themes', () => {
    const html = renderToStaticMarkup(
      createElement(FontColorControl, {
        theme: 'charcoal',
        customColor: null,
        onChange: vi.fn(),
      }),
    )

    expect(html).toContain('role="radiogroup"')
    expect(html).toContain(`background-color:${THEMES.charcoal.fg}`)
    expect(html).toContain('aria-checked="true"')
    expect(html).toContain(`value="${THEMES.charcoal.fg}"`)
    for (const color of DARK_FONT_COLOR_PRESETS) {
      expect(html).toContain(color.toUpperCase())
    }
  })

  it('renders light ink presets and highlights arbitrary custom color on the picker swatch', () => {
    const html = renderToStaticMarkup(
      createElement(FontColorControl, {
        theme: 'paper',
        customColor: '#3a5f7d',
        surface: 'settings',
        onChange: vi.fn(),
      }),
    )

    for (const color of LIGHT_FONT_COLOR_PRESETS) {
      expect(html).toContain(color.toUpperCase())
    }
    expect(html).toContain('background-color:#3a5f7d')
    expect(html).toContain('value="#3a5f7d"')
  })
})
