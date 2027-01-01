import { describe, expect, it, vi } from 'vitest'
import {
  applyViewLayout,
  bookCss,
  customFontColorForTheme,
  DEFAULT_FONT_SIZE,
  DEFAULT_FONT_WEIGHT,
  DEFAULT_LINE_HEIGHT,
  DEFAULT_PAGE_MARGIN,
  DEFAULT_PARAGRAPH_SPACING,
  DEFAULT_PDF_ZOOM,
  fontColorSettingKey,
  highlightDraw,
  isLightHexColor,
  matchSpacingPreset,
  MAX_PDF_ZOOM,
  MIN_PDF_ZOOM,
  normalizeCustomFontColor,
  PAGE_MARGIN_PX,
  resolveColumnCount,
  resolveFontWeight,
  resolvePageMargin,
  resolvePageMarginPx,
  resolveParagraphSpacing,
  resolvePdfCropMargins,
  resolvePdfReflow,
  resolvePdfZoom,
  resolveTextColor,
  SPACING_PRESETS,
  stepPdfZoom,
  themeOf,
  usesCapturedSlide,
} from './bookStyles'

const fakeView = (isFixedLayout = false) => {
  const attrs = new Map<string, string>()
  const render = vi.fn()
  const renderer = {
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => {
      attrs.set(name, value)
    },
    removeAttribute: (name: string) => {
      attrs.delete(name)
    },
    setStyles: () => undefined,
    render,
  }
  const view = {
    renderer,
    isFixedLayout,
    setAttribute: (name: string, value: string) => {
      attrs.set(`view:${name}`, value)
    },
    removeAttribute: (name: string) => {
      attrs.delete(`view:${name}`)
    },
  }
  return { view: view as unknown as FoliateViewElement, attrs, render }
}

describe('bookCss', () => {
  it('injects paper colors and default type', () => {
    const css = bookCss({})
    expect(css).toContain('#292b29')
    expect(css).toContain('#fbf8f1')
    expect(css).toContain(`${DEFAULT_FONT_SIZE}px`)
    expect(css).toContain(`font-weight: ${DEFAULT_FONT_WEIGHT} !important`)
    expect(css).toContain(String(DEFAULT_LINE_HEIGHT))
    expect(css).toContain(`margin-bottom: ${DEFAULT_PARAGRAPH_SPACING}em !important`)
    expect(css).toContain('color-scheme: light')
    expect(css).toContain('LXGW WenKai')
    expect(css).toContain('orphans: 1 !important')
    expect(css).toContain('widows: 1 !important')
    expect(css).toContain('font-family: inherit !important')
    expect(css).toContain('text-wrap: pretty')
    expect(css).toContain('text-rendering: optimizeLegibility')
    expect(css).not.toContain('-webkit-font-smoothing: antialiased')

    const mobileCss = bookCss({}, true)
    expect(mobileCss).not.toContain('text-wrap: pretty')
    expect(mobileCss).not.toContain('text-rendering: optimizeLegibility')
  })

  it('applies custom font weights and falls back for unsupported weights', () => {
    expect(bookCss({ fontWeight: 400 })).toContain('font-weight: 400 !important')
    expect(bookCss({ fontWeight: 600 })).toContain('font-weight: 600 !important')
    expect(resolveFontWeight(300)).toBe(DEFAULT_FONT_WEIGHT)
  })

  it('applies custom paragraph spacing and clamps extremes', () => {
    expect(bookCss({ paragraphSpacing: 0 })).toContain('margin-bottom: 0em !important')
    expect(bookCss({ paragraphSpacing: 1.2 })).toContain('margin-bottom: 1.2em !important')
    expect(resolveParagraphSpacing(-1)).toBe(0)
    expect(resolveParagraphSpacing(5)).toBe(2)
    expect(resolvePageMargin(1)).toBe(3)
    expect(resolvePageMargin(30)).toBe(12)
  })

  it('keeps publisher faces when 书籍原字体 is selected', () => {
    const css = bookCss({ fontFamily: 'publisher' })
    expect(css).not.toContain('font-family: inherit !important')
    expect(css).toContain('Georgia')
  })

  it('applies a bundled reading face', () => {
    const css = bookCss({ fontFamily: 'lxgw-wenkai' })
    expect(css).toContain('LXGW WenKai')
    expect(css).toContain('orphans: 1 !important')
    expect(css).toContain('widows: 1 !important')
    expect(css).toContain('font-family: inherit !important')
  })

  it('falls back to default font when a synced custom font is not installed locally', () => {
    const css = bookCss({ fontFamily: 'custom:missing000000000000000000' })
    expect(css).toContain('LXGW WenKai')
    expect(css).not.toContain('missing000000000000000000')
  })

  it('uses night palette and dark color-scheme and overrides book text and element backgrounds', () => {
    const css = bookCss({ theme: 'night', fontSize: 22, lineHeight: 1.8 })
    expect(css).toContain('#d6d6d6')
    expect(css).toContain('#121212')
    expect(css).toContain('22px')
    expect(css).toContain('1.8')
    expect(css).toContain('color-scheme: dark')
    expect(css).toContain('html body *:not(#__leeef_noop__):not(svg):not(svg *)')
    expect(css).toContain('color: #d6d6d6 !important;')
    expect(css).toContain('background-color: transparent !important;')
  })

  it('applies dark color-scheme and descendant overrides for all dark themes while keeping light themes non-destructive', () => {
    const charcoalCss = bookCss({ theme: 'charcoal' })
    expect(charcoalCss).toContain('#25272a')
    expect(charcoalCss).toContain('#cfd4dc')
    expect(charcoalCss).toContain('color-scheme: dark')
    expect(charcoalCss).toContain('html body *:not(#__leeef_noop__):not(svg):not(svg *)')
    expect(charcoalCss).toContain('background-color: transparent !important;')

    const duskCss = bookCss({ theme: 'dusk' })
    expect(duskCss).toContain('#201b17')
    expect(duskCss).toContain('#d5c7b4')
    expect(duskCss).toContain('color-scheme: dark')
    expect(duskCss).toContain('color: #d5c7b4 !important;')

    const sageCss = bookCss({ theme: 'sage' })
    expect(sageCss).toContain('#e6f0e8')
    expect(sageCss).toContain('#233027')
    expect(sageCss).toContain('color-scheme: light')
    expect(sageCss).not.toContain('html body *:not(#__leeef_noop__):not(svg):not(svg *)')
    expect(sageCss).not.toContain('background-color: transparent !important;')
  })

  it('applies custom font colors per light/dark polarity without leaking across modes', () => {
    const darkWithCustom = bookCss({
      theme: 'charcoal',
      darkFontColor: '#F3F4F6',
      lightFontColor: '#111111',
    })
    expect(darkWithCustom).toContain('color: #f3f4f6 !important;')
    expect(darkWithCustom).not.toContain('#111111')
    expect(darkWithCustom).toContain('html body *:not(#__leeef_noop__):not(svg):not(svg *)')
    expect(darkWithCustom).toContain('background-color: transparent !important;')

    const lightWithCustom = bookCss({
      theme: 'paper',
      darkFontColor: '#f3f4f6',
      lightFontColor: '#5B4636',
    })
    expect(lightWithCustom).toContain('color: #5b4636 !important;')
    expect(lightWithCustom).not.toContain('#f3f4f6')
    expect(lightWithCustom).toContain('html body *:not(#__leeef_noop__):not(svg):not(svg *)')
    expect(lightWithCustom).not.toContain('background-color: transparent !important;')

    const darkWithEmptyOrInvalid = bookCss({
      theme: 'dusk',
      darkFontColor: 'not-a-color',
    })
    expect(darkWithEmptyOrInvalid).toContain('color: #d5c7b4 !important;')
  })
})

describe('custom font color helpers', () => {
  it('normalizes valid hex strings and rejects invalid ones', () => {
    expect(normalizeCustomFontColor(' #ABC ')).toBe('#aabbcc')
    expect(normalizeCustomFontColor('#E6D8C3')).toBe('#e6d8c3')
    expect(normalizeCustomFontColor('')).toBeNull()
    expect(normalizeCustomFontColor('red')).toBeNull()
    expect(normalizeCustomFontColor('#12345')).toBeNull()
    expect(normalizeCustomFontColor(undefined)).toBeNull()
  })

  it('resolves text colors and polarity keys accurately', () => {
    expect(fontColorSettingKey(false)).toBe('lightFontColor')
    expect(fontColorSettingKey(true)).toBe('darkFontColor')
    expect(isLightHexColor('#f3f4f6')).toBe(true)
    expect(isLightHexColor('#111111')).toBe(false)

    expect(customFontColorForTheme({ theme: 'night', darkFontColor: '#fff' })).toBe('#ffffff')
    expect(customFontColorForTheme({ theme: 'paper', darkFontColor: '#fff' })).toBeNull()
    expect(resolveTextColor({ theme: 'night' })).toBe('#d6d6d6')
    expect(resolveTextColor({ theme: 'night', darkFontColor: '#e6d8c3' })).toBe('#e6d8c3')
    expect(resolveTextColor({ theme: 'paper', darkFontColor: '#e6d8c3' })).toBe('#292b29')
  })
})

describe('themeOf', () => {
  it('falls back to paper for empty or unknown themes', () => {
    expect(themeOf({}).name).toBe('纸张')
    expect(themeOf({ theme: 'sepia' }).bg).toBe('#f4ecd8')
    expect(themeOf({ theme: 'dusk' }).dark).toBe(true)
    expect(themeOf({ theme: 'unknown' as never }).name).toBe('纸张')
  })
})

describe('applyViewLayout', () => {
  it('uses comfortable breathing margins and paginator push on mobile', () => {
    const { view, attrs, render } = fakeView()
    applyViewLayout(view, { flow: 'paginated' }, true)
    expect(attrs.get('margin')).toBe(`${PAGE_MARGIN_PX.mobile}px`)
    expect(attrs.get('gap')).toBe(`${DEFAULT_PAGE_MARGIN}%`)
    expect(attrs.get('max-inline-size')).toBe('10000px')
    expect(attrs.get('max-column-count')).toBe('1')
    expect(attrs.has('animated')).toBe(true)
    expect(attrs.has('view:no-swipe')).toBe(false)
    expect(render).toHaveBeenCalledTimes(1)
    expect(usesCapturedSlide({ flow: 'paginated' }, true)).toBe(false)

    applyViewLayout(view, { flow: 'paginated', pageMargin: 8 }, true)
    expect(attrs.get('gap')).toBe('8%')
    expect(render).toHaveBeenCalledTimes(2)
  })

  it('keeps the captured sheet only for the slide style', () => {
    const { view, attrs } = fakeView()
    applyViewLayout(view, { flow: 'paginated', pageTurn: 'slide' }, true)
    expect(attrs.get('max-inline-size')).toBe('10000px')
    expect(attrs.has('view:no-swipe')).toBe(true)
    expect(attrs.has('animated')).toBe(false)
    expect(usesCapturedSlide({ pageTurn: 'slide' }, true)).toBe(true)
  })

  it('keeps the wider desktop page margin', () => {
    const { view, attrs } = fakeView()
    applyViewLayout(view, { flow: 'paginated', columns: 2 }, false, { width: 1080, height: 720 })
    expect(attrs.get('margin')).toBe(`${PAGE_MARGIN_PX.desktop}px`)
    expect(attrs.get('gap')).toBe(`${DEFAULT_PAGE_MARGIN}%`)
    expect(attrs.get('max-column-count')).toBe('2')
    expect(attrs.get('max-inline-size')).toBe('640px')
    expect(attrs.has('animated')).toBe(true)

    for (const viewport of [
      { width: 760, height: 500 },
      { width: 1080, height: 720 },
      { width: 1280, height: 800 },
    ]) {
      applyViewLayout(view, { flow: 'paginated', columns: 2 }, false, viewport)
      const maxInlineSize = Number.parseFloat(attrs.get('max-inline-size') ?? '0')
      expect(Math.min(2, Math.ceil(viewport.width / maxInlineSize))).toBe(2)
    }
  })

  it('tightens margins and falls back to single column on compact desktop windows', () => {
    const { view, attrs, render } = fakeView()
    applyViewLayout(view, { flow: 'paginated', columns: 2 }, false, { width: 1080, height: 720 })
    expect(render).toHaveBeenCalledTimes(1)

    applyViewLayout(view, { flow: 'paginated', columns: 2 }, false, { width: 520, height: 420 })
    expect(attrs.get('margin')).toBe(`${PAGE_MARGIN_PX.compact}px`)
    expect(attrs.get('max-column-count')).toBe('1')
    expect(attrs.get('max-inline-size')).toBe('720px')
    expect(render).toHaveBeenCalledTimes(2)

    applyViewLayout(view, { flow: 'paginated', columns: 2 }, false, { width: 320, height: 220 })
    expect(attrs.get('margin')).toBe(`${PAGE_MARGIN_PX.ultraCompact}px`)
    expect(attrs.get('max-column-count')).toBe('1')
    expect(render).toHaveBeenCalledTimes(3)

    applyViewLayout(view, { flow: 'paginated', columns: 2 }, false, { width: 220, height: 96 })
    expect(attrs.get('margin')).toBe(`${PAGE_MARGIN_PX.micro}px`)
    expect(attrs.get('max-column-count')).toBe('1')
    expect(render).toHaveBeenCalledTimes(4)

    expect(resolvePageMarginPx(true, { width: 220, height: 96 })).toBe(PAGE_MARGIN_PX.mobile)
    expect(resolveColumnCount({ columns: 2 }, false, { width: 760, height: 900 })).toBe(1)
    expect(resolveColumnCount({ columns: 2 }, false, { width: 760, height: 500 })).toBe(2)
  })

  it('defaults fixed-layout PDFs to single-page fit-width with margin cropping and respects overrides', () => {
    const { view, attrs } = fakeView(true)
    applyViewLayout(view, {}, false, { width: 1080, height: 720 })
    expect(attrs.get('zoom')).toBe(DEFAULT_PDF_ZOOM)
    expect(attrs.get('spread')).toBe('none')
    expect(attrs.get('crop')).toBe('auto')
    expect(attrs.get('paper-bg')).toBe('#fbf8f1')
    expect(attrs.get('paper-dark')).toBe('false')
    expect(attrs.has('flow')).toBe(false)
    expect(attrs.has('view:no-swipe')).toBe(false)

    applyViewLayout(view, { theme: 'night', pdfZoom: 'fit-page', pageTurn: 'slide', columns: 2, pdfCropMargins: false }, false, { width: 1080, height: 720 })
    expect(attrs.get('zoom')).toBe('fit-page')
    expect(attrs.get('spread')).toBe('auto')
    expect(attrs.get('crop')).toBe('none')
    expect(attrs.get('paper-bg')).toBe('#121212')
    expect(attrs.get('paper-dark')).toBe('true')
    expect(usesCapturedSlide({ pageTurn: 'slide' }, true, true)).toBe(false)

    expect(resolvePdfReflow(undefined, true)).toBe(true)
    expect(resolvePdfReflow(undefined, false)).toBe(false)
    expect(resolvePdfReflow(false, true)).toBe(false)
    expect(resolvePdfReflow(true, false)).toBe(true)

    // Narrow desktop and mobile fall back to single-page spread even when columns is 2.
    applyViewLayout(view, { columns: 2 }, false, { width: 640, height: 800 })
    expect(attrs.get('spread')).toBe('none')
    applyViewLayout(view, { columns: 2 }, true)
    expect(attrs.get('spread')).toBe('none')

    applyViewLayout(view, { pdfZoom: 1.5 }, false)
    expect(attrs.get('zoom')).toBe('1.5')

    expect(resolvePdfZoom(undefined)).toBe('fit-width')
    expect(resolvePdfZoom(0.1)).toBe(MIN_PDF_ZOOM)
    expect(resolvePdfZoom(5)).toBe(MAX_PDF_ZOOM)
    expect(resolvePdfCropMargins(undefined)).toBe(true)
    expect(resolvePdfCropMargins(false)).toBe(false)
    expect(stepPdfZoom(0.82, 0.15)).toBe(0.95)
    expect(stepPdfZoom(1.81, -0.15)).toBe(1.65)
    expect(stepPdfZoom(2.95, 0.15)).toBe(MAX_PDF_ZOOM)
    expect(stepPdfZoom(0.55, -0.15)).toBe(MIN_PDF_ZOOM)
  })
})

describe('highlightDraw', () => {
  it('skips zero-sized rects produced by PDF line breaks', () => {
    const prevDocument = (globalThis as Record<string, unknown>).document
    ;(globalThis as Record<string, unknown>).document = {
      createElementNS: (_ns: string, tag: string) => ({
        tag,
        attrs: {} as Record<string, string>,
        children: [] as unknown[],
        style: {} as Record<string, string>,
        setAttribute(k: string, v: string) { this.attrs[k] = v },
        append(child: unknown) { this.children.push(child) },
      }),
    }
    try {
      const group = highlightDraw([
        { left: 10, top: 20, width: 80, height: 14 } as DOMRect,
        { left: 0, top: 0, width: 0, height: 14 } as DOMRect,
        { left: 0, top: 0, width: 10, height: 0 } as DOMRect,
      ], { color: '#c4a35a', dark: false }) as unknown as { children: unknown[]; style: Record<string, string> }
      expect(group.children).toHaveLength(1)
      expect(group.style.mixBlendMode).toBe('multiply')
    } finally {
      ;(globalThis as Record<string, unknown>).document = prevDocument
    }
  })

  it('matches default and custom spacing presets accurately', () => {
    expect(matchSpacingPreset(DEFAULT_LINE_HEIGHT, DEFAULT_PARAGRAPH_SPACING, DEFAULT_PAGE_MARGIN)).toBe('balanced')
    for (const preset of SPACING_PRESETS) {
      expect(matchSpacingPreset(preset.lineHeight, preset.paragraphSpacing, preset.pageMargin)).toBe(preset.id)
    }
    expect(matchSpacingPreset(1.85, 0.7, 5)).toBeNull()
  })
})

describe('einkMode', () => {
  it('forces pure black-on-white reading styles and disables turn animations', () => {
    expect(themeOf({ theme: 'night', einkMode: true })).toMatchObject({
      fg: '#000000',
      bg: '#ffffff',
      dark: false,
    })
    expect(resolveTextColor({ theme: 'night', darkFontColor: '#d6d6d6', einkMode: true })).toBe('#000000')
    expect(usesCapturedSlide({ flow: 'paginated', pageTurn: 'slide', einkMode: true }, true)).toBe(false)

    const { view, attrs } = fakeView()
    applyViewLayout(view, { flow: 'paginated', pageTurn: 'push', einkMode: true }, true)
    expect(attrs.has('animated')).toBe(false)
    expect(attrs.has('view:no-swipe')).toBe(false)

    applyViewLayout(view, { flow: 'paginated', einkMode: true }, false, { width: 1080, height: 720 })
    expect(attrs.has('animated')).toBe(false)

    const css = bookCss({ theme: 'night', einkMode: true })
    expect(css).toContain('color-scheme: light;')
    expect(css).toContain('color: #000000 !important;')
    expect(css).toContain('background: #ffffff !important;')
    expect(css).toContain('html body *:not(#__leeef_noop__):not(svg):not(svg *)')
  })

  it('draws high-contrast black underline annotations in einkMode', () => {
    const prevDocument = (globalThis as Record<string, unknown>).document
    ;(globalThis as Record<string, unknown>).document = {
      createElementNS: (_ns: string, tag: string) => ({
        tag,
        attrs: {} as Record<string, string>,
        children: [] as unknown[],
        style: {} as Record<string, string>,
        setAttribute(k: string, v: string) { this.attrs[k] = v },
        append(child: unknown) { this.children.push(child) },
      }),
    }
    try {
      const group = highlightDraw([
        { left: 10, top: 20, bottom: 34, width: 80, height: 14 } as DOMRect,
      ], { color: '#c4a35a', dark: false, eink: true }) as unknown as {
        attrs: Record<string, string>
        children: Array<{ attrs: Record<string, string> }>
        style: Record<string, string>
      }
      expect(group.attrs.fill).toBe('#000000')
      expect(group.style.opacity).toBe('1')
      expect(group.style.mixBlendMode).toBeUndefined()
      expect(group.children).toHaveLength(1)
      expect(group.children[0].attrs.y).toBe('33')
      expect(group.children[0].attrs.height).toBe('2')
    } finally {
      ;(globalThis as Record<string, unknown>).document = prevDocument
    }
  })
})
