import type { Settings } from '../api'
import { t } from '../i18n'
import { mountReadingFont, mountReadingFontOnView } from './fontLoader'
import { DEFAULT_FONT_ID, resolveFont, shouldOverrideBookFont } from './fonts'

export const THEMES = {
  paper: { fg: '#292b29', bg: '#fbf8f1', get name() { return t('readingTheme.paper') }, dark: false },
  snow: { fg: '#1f2328', bg: '#ffffff', get name() { return t('readingTheme.snow') }, dark: false },
  sepia: { fg: '#5b4636', bg: '#f4ecd8', get name() { return t('readingTheme.sepia') }, dark: false },
  sage: { fg: '#233027', bg: '#e6f0e8', get name() { return t('readingTheme.sage') }, dark: false },
  mist: { fg: '#263238', bg: '#eceff1', get name() { return t('readingTheme.mist') }, dark: false },
  blush: { fg: '#3f2c2c', bg: '#f7eceb', get name() { return t('readingTheme.blush') }, dark: false },
  charcoal: { fg: '#cfd4dc', bg: '#25272a', get name() { return t('readingTheme.charcoal') }, dark: true },
  dusk: { fg: '#d5c7b4', bg: '#201b17', get name() { return t('readingTheme.dusk') }, dark: true },
  night: { fg: '#d6d6d6', bg: '#121212', get name() { return t('readingTheme.night') }, dark: true },
} as const

export const EINK_THEME = {
  fg: '#000000',
  bg: '#ffffff',
  get name() { return t('readingTheme.eink') },
  dark: false,
} as const

export const isEinkMode = (settings: Pick<Settings, 'einkMode'>): boolean =>
  Boolean(settings.einkMode)

export type ThemeName = keyof typeof THEMES

export const THEME_NAMES = Object.keys(THEMES) as ThemeName[]
export const LIGHT_THEME_NAMES = THEME_NAMES.filter((name) => !THEMES[name].dark)
export const DARK_THEME_NAMES = THEME_NAMES.filter((name) => THEMES[name].dark)
export const QUICK_THEME_NAMES: readonly ThemeName[] = ['paper', 'sepia', 'blush', 'sage', 'night']

export const LIGHT_FONT_COLOR_PRESETS = [
  '#111111',
  '#292b29',
  '#5b4636',
  '#233027',
  '#2b3a4a',
] as const

export const DARK_FONT_COLOR_PRESETS = [
  '#f3f4f6',
  '#d6d6d6',
  '#e6d8c3',
  '#c8d6cc',
  '#c7d5e8',
] as const

const HEX_COLOR_3_RE = /^#([0-9a-f]{3})$/i
const HEX_COLOR_6_RE = /^#[0-9a-f]{6}$/i

export const normalizeCustomFontColor = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (HEX_COLOR_6_RE.test(trimmed)) return trimmed.toLowerCase()
  const short = trimmed.match(HEX_COLOR_3_RE)
  if (short) {
    const [r, g, b] = short[1]
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return null
}

export const fontColorSettingKey = (dark: boolean): 'darkFontColor' | 'lightFontColor' =>
  dark ? 'darkFontColor' : 'lightFontColor'

export const isLightHexColor = (hex: string): boolean => {
  const normalized = normalizeCustomFontColor(hex)
  if (!normalized) return false
  const r = parseInt(normalized.slice(1, 3), 16)
  const g = parseInt(normalized.slice(3, 5), 16)
  const b = parseInt(normalized.slice(5, 7), 16)
  return (r * 299 + g * 587 + b * 114) / 1000 >= 150
}

export type SpacingPresetId = 'compact' | 'balanced' | 'relaxed' | 'airy'

export type SpacingPreset = {
  id: SpacingPresetId
  label: string
  lineHeight: number
  paragraphSpacing: number
  pageMargin: number
}

export const SPACING_PRESETS: readonly SpacingPreset[] = [
  { id: 'compact', get label() { return t('spacing.compact') }, lineHeight: 1.45, paragraphSpacing: 0.5, pageMargin: 4 },
  { id: 'balanced', get label() { return t('spacing.balanced') }, lineHeight: 1.7, paragraphSpacing: 1.0, pageMargin: 6 },
  { id: 'relaxed', get label() { return t('spacing.relaxed') }, lineHeight: 1.9, paragraphSpacing: 1.3, pageMargin: 8 },
  { id: 'airy', get label() { return t('spacing.airy') }, lineHeight: 2.1, paragraphSpacing: 1.6, pageMargin: 10 },
]

export const matchSpacingPreset = (
  lineHeight: number,
  paragraphSpacing: number,
  pageMargin: number,
): SpacingPresetId | null => {
  const matched = SPACING_PRESETS.find(
    (preset) =>
      Math.abs(preset.lineHeight - lineHeight) < 0.015
      && Math.abs(preset.paragraphSpacing - paragraphSpacing) < 0.05
      && preset.pageMargin === pageMargin,
  )
  return matched?.id ?? null
}

export const isThemeName = (value: unknown): value is ThemeName =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEMES, value)

export const resolveThemeName = (theme: unknown): ThemeName =>
  isThemeName(theme) ? theme : 'paper'

export type ReadingFontWeight = 400 | 500 | 600

export const DEFAULT_FONT_SIZE = 20
export const DEFAULT_FONT_WEIGHT: ReadingFontWeight = 500
export const DEFAULT_LINE_HEIGHT = 1.7
export const DEFAULT_PARAGRAPH_SPACING = 1.0
export const DEFAULT_PAGE_MARGIN = 6
export const DEFAULT_FONT_FAMILY = DEFAULT_FONT_ID
export const DEFAULT_PDF_ZOOM = 'fit-width' as const
export const DEFAULT_PDF_CROP_MARGINS = true
export const MIN_PDF_ZOOM = 0.5
export const MAX_PDF_ZOOM = 3
export const PDF_ZOOM_STEP = 0.15
export type ViewportSize = {
  width: number
  height: number
}

export const COMPACT_DESKTOP_WIDTH_PX = 760
export const COMPACT_DESKTOP_HEIGHT_PX = 480
export const ULTRA_COMPACT_DESKTOP_HEIGHT_PX = 320
export const MICRO_DESKTOP_HEIGHT_PX = 180
export const NARROW_DESKTOP_CHROME_WIDTH_PX = 460
export const PAGE_MARGIN_PX = {
  mobile: 30,
  desktop: 48,
  compact: 30,
  ultraCompact: 24,
  micro: 8,
} as const

export const resolvePageMarginPx = (mobile: boolean, viewport?: ViewportSize) => {
  if (mobile) return PAGE_MARGIN_PX.mobile
  if (!viewport) return PAGE_MARGIN_PX.desktop
  if (viewport.height < MICRO_DESKTOP_HEIGHT_PX) return PAGE_MARGIN_PX.micro
  if (viewport.height < ULTRA_COMPACT_DESKTOP_HEIGHT_PX) return PAGE_MARGIN_PX.ultraCompact
  if (viewport.height < COMPACT_DESKTOP_HEIGHT_PX) return PAGE_MARGIN_PX.compact
  return PAGE_MARGIN_PX.desktop
}

export const resolveColumnCount = (
  settings: Settings,
  mobile: boolean,
  viewport?: ViewportSize,
): 1 | 2 => {
  if (mobile) return 1
  if ((settings.columns ?? 1) !== 2) return 1
  if (viewport && (viewport.width < COMPACT_DESKTOP_WIDTH_PX || viewport.width <= viewport.height)) {
    return 1
  }
  return 2
}

export const FONT_WEIGHT_OPTIONS: ReadonlyArray<{ value: ReadingFontWeight; readonly label: string }> = [
  { value: 400, get label() { return t('fontWeight.regular') } },
  { value: 500, get label() { return t('fontWeight.medium') } },
  { value: 600, get label() { return t('fontWeight.semibold') } },
]

export const resolveFontWeight = (value?: number): ReadingFontWeight => {
  if (value === 400 || value === 500 || value === 600) return value
  return DEFAULT_FONT_WEIGHT
}

export const resolveParagraphSpacing = (value?: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_PARAGRAPH_SPACING
  return Math.min(2, Math.max(0, Math.round(value * 10) / 10))
}

export const resolvePageMargin = (value?: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_PAGE_MARGIN
  return Math.min(12, Math.max(3, Math.round(value)))
}

export const resolvePdfZoom = (value?: Settings['pdfZoom']): 'fit-page' | 'fit-width' | number => {
  if (value === 'fit-page' || value === 'fit-width') return value
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(MAX_PDF_ZOOM, Math.max(MIN_PDF_ZOOM, Number(value.toFixed(2))))
  }
  return DEFAULT_PDF_ZOOM
}

export const resolvePdfCropMargins = (value?: boolean) =>
  typeof value === 'boolean' ? value : DEFAULT_PDF_CROP_MARGINS

export const resolvePdfReflow = (value: boolean | undefined, mobile: boolean) =>
  typeof value === 'boolean' ? value : mobile

export const stepPdfZoom = (currentScale: number, delta: number) => {
  const base = Number.isFinite(currentScale) && currentScale > 0 ? currentScale : 1
  const snapped = Math.round((base + delta) * 20) / 20
  return Math.min(MAX_PDF_ZOOM, Math.max(MIN_PDF_ZOOM, Number(snapped.toFixed(2))))
}

export const themeOf = (settings: Settings) =>
  isEinkMode(settings) ? EINK_THEME : THEMES[resolveThemeName(settings.theme)]

export const customFontColorForTheme = (
  settings: Settings,
  dark = themeOf(settings).dark,
): string | null =>
  normalizeCustomFontColor(dark ? settings.darkFontColor : settings.lightFontColor)

export const resolveTextColor = (settings: Settings): string => {
  if (isEinkMode(settings)) return EINK_THEME.fg
  const theme = themeOf(settings)
  return customFontColorForTheme(settings, theme.dark) ?? theme.fg
}

export const bookCss = (settings: Settings, mobile = false) => {
  const eink = isEinkMode(settings)
  const theme = themeOf(settings)
  const customColor = eink ? null : customFontColorForTheme(settings, theme.dark)
  const textColor = customColor ?? theme.fg
  const fontSize = settings.fontSize ?? DEFAULT_FONT_SIZE
  const fontWeight = resolveFontWeight(settings.fontWeight)
  const lineHeight = settings.lineHeight ?? DEFAULT_LINE_HEIGHT
  const paragraphSpacing = resolveParagraphSpacing(settings.paragraphSpacing)
  const font = resolveFont(settings.fontFamily)
  const night = !eink && theme.dark
  const overrideTextColor = eink || night || customColor !== null
  const override = shouldOverrideBookFont(font)
  return `
html:not(#__leeef_noop__) {
  color-scheme: ${night ? 'dark' : 'light'};
  color: ${textColor} !important;
  background: ${theme.bg} !important;
  touch-action: pan-x pan-y;
${mobile ? '' : '  text-rendering: optimizeLegibility;\n'}  hanging-punctuation: allow-end;
}
html body:not(#__leeef_noop__) {
  color: ${textColor} !important;
  background: ${theme.bg} !important;
  font-size: ${fontSize}px !important;
  font-weight: ${fontWeight} !important;
  line-height: ${lineHeight} !important;
  font-family: ${font.stack} !important;
  orphans: 1 !important;
  widows: 1 !important;
}
${
  overrideTextColor
    ? `html body *:not(#__leeef_noop__):not(svg):not(svg *) {
  color: ${textColor} !important;
}
html body a:not(#__leeef_noop__),
html body a:not(#__leeef_noop__):link,
html body a:not(#__leeef_noop__):visited {
  color: ${textColor} !important;
}`
    : ''
}
${
  night
    ? `html body *:not(#__leeef_noop__):not(svg):not(svg *):not(img):not(video):not(canvas) {
  background-color: transparent !important;
}`
    : ''
}
p, div, blockquote, li {
  orphans: 1 !important;
  widows: 1 !important;
}
p {
  text-align: justify;
${mobile ? '' : '  text-wrap: pretty;\n'}  font-weight: ${fontWeight} !important;
  margin-top: 0 !important;
  margin-bottom: ${paragraphSpacing}em !important;
}
b, strong {
  font-weight: 700 !important;
}
li p, td p, th p {
  margin-bottom: 0 !important;
}
hr {
  border: none;
  border-top: 1px solid currentColor;
  opacity: ${eink ? '0.45' : '0.16'};
  width: 32%;
  margin: 1.6em auto;
}
${
  override
    ? `body *:not(code):not(pre):not(kbd):not(samp) {
  font-family: inherit !important;
}
code, pre, kbd, samp {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important;
}`
    : ''
}
a { color: inherit; }
img, svg, video { max-width: 100%; }
`
}

/** Captured-sheet slide is opt-in. The default mobile turn is the paginator push. */
export const usesCapturedSlide = (
  settings: Settings,
  mobile: boolean,
  fixedLayout = false,
) =>
  !isEinkMode(settings)
  && !fixedLayout
  && mobile
  && (settings.flow ?? 'paginated') === 'paginated'
  && (settings.pageTurn ?? 'push') === 'slide'

export const applyViewLayout = (
  view: FoliateViewElement,
  settings: Settings,
  mobile: boolean,
  viewport?: ViewportSize,
) => {
  const renderer = view.renderer
  if (!renderer) return
  if (view.isFixedLayout) {
    const theme = themeOf(settings)
    const zoom = resolvePdfZoom(settings.pdfZoom)
    const spread = resolveColumnCount(settings, mobile, viewport) === 2 ? 'auto' : 'none'
    const crop = resolvePdfCropMargins(settings.pdfCropMargins) ? 'auto' : 'none'
    renderer.setAttribute('spread', spread)
    renderer.setAttribute('crop', crop)
    renderer.setAttribute('zoom', String(zoom))
    renderer.setAttribute('paper-bg', theme.bg)
    renderer.setAttribute('paper-dark', theme.dark ? 'true' : 'false')
    view.removeAttribute('no-swipe')
    renderer.removeAttribute('no-swipe')
    return
  }
  const flow = settings.flow ?? 'paginated'
  const paginated = flow === 'paginated'
  const columnCount = resolveColumnCount(settings, mobile, viewport)
  const nextMargin = `${resolvePageMarginPx(mobile, viewport)}px`
  const nextGap = `${resolvePageMargin(settings.pageMargin)}%`
  const prevMargin = renderer.getAttribute?.('margin')
  const prevGap = renderer.getAttribute?.('gap')
  const prevColumnCount = renderer.getAttribute?.('max-column-count')
  const prevMaxInlineSize = renderer.getAttribute?.('max-inline-size')
  renderer.setAttribute('flow', flow)
  renderer.setAttribute('max-column-count', String(columnCount))
  renderer.setAttribute('margin', nextMargin)
  renderer.setAttribute('gap', nextGap)
  renderer.setAttribute('max-block-size', '10000px')
  if (usesCapturedSlide(settings, mobile)) {
    renderer.setAttribute('max-inline-size', '10000px')
    view.setAttribute('no-swipe', '')
    renderer.setAttribute('no-swipe', '')
    renderer.removeAttribute('animated')
  } else if (paginated && mobile) {
    renderer.setAttribute('max-inline-size', '10000px')
    view.removeAttribute('no-swipe')
    renderer.removeAttribute('no-swipe')
    if (isEinkMode(settings)) renderer.removeAttribute('animated')
    else renderer.setAttribute('animated', '')
  } else if (paginated) {
    // foliate-js treats max-inline-size as the per-column maximum and sets
    // --_max-width = max-inline-size * max-column-count, so 640px gives a 1280px
    // two-column spread while keeping divisor === 2 at every >=760px dual-column width.
    renderer.setAttribute('max-inline-size', columnCount === 1 ? '720px' : '640px')
    view.removeAttribute('no-swipe')
    renderer.removeAttribute('no-swipe')
    if (isEinkMode(settings)) renderer.removeAttribute('animated')
    else renderer.setAttribute('animated', '')
  } else {
    renderer.setAttribute('max-inline-size', mobile ? '10000px' : '720px')
    view.removeAttribute('no-swipe')
    renderer.removeAttribute('no-swipe')
    renderer.removeAttribute('animated')
  }
  const nextMaxInlineSize = renderer.getAttribute?.('max-inline-size')
  if (
    prevMargin !== nextMargin
    || prevGap !== nextGap
    || prevColumnCount !== String(columnCount)
    || prevMaxInlineSize !== nextMaxInlineSize
  ) {
    renderer.render?.()
  }
  renderer.setStyles?.(bookCss(settings, mobile))
}

export const applyReadingFont = async (
  view: FoliateViewElement | null | undefined,
  settings: Settings,
  options?: { mobile?: boolean; applyStyles?: boolean; doc?: Document },
) => {
  if (view?.isFixedLayout) return
  const weight = resolveFontWeight(settings.fontWeight)
  if (options?.doc) {
    await mountReadingFont(options.doc, settings.fontFamily, weight).catch(() => undefined)
  } else {
    await mountReadingFontOnView(view, settings.fontFamily, weight)
  }
  if (options?.applyStyles !== false) {
    view?.renderer?.setStyles?.(bookCss(settings, options?.mobile ?? false))
  }
}

export const highlightDraw = (
  rects: DOMRectList | DOMRect[],
  options: { color?: string; dark?: boolean; eink?: boolean } = {},
) => {
  const ns = 'http://www.w3.org/2000/svg'
  const group = document.createElementNS(ns, 'g')
  if (options.eink) {
    group.setAttribute('fill', '#000000')
    group.style.opacity = '1'
    for (const rect of Array.from(rects)) {
      if (rect.width <= 0 || rect.height <= 0) continue
      const el = document.createElementNS(ns, 'rect')
      el.setAttribute('x', String(rect.left - 1))
      el.setAttribute('y', String(rect.bottom - 1))
      el.setAttribute('width', String(rect.width + 2))
      el.setAttribute('height', '2')
      group.append(el)
    }
    return group
  }
  group.setAttribute('fill', options.color ?? '#c4a35a')
  group.style.opacity = options.dark ? '0.42' : '0.32'
  group.style.mixBlendMode = options.dark ? 'screen' : 'multiply'
  for (const rect of Array.from(rects)) {
    if (rect.width <= 0 || rect.height <= 0) continue
    const el = document.createElementNS(ns, 'rect')
    el.setAttribute('x', String(rect.left - 1))
    el.setAttribute('y', String(rect.top - 1))
    el.setAttribute('width', String(rect.width + 2))
    el.setAttribute('height', String(rect.height + 2))
    el.setAttribute('rx', '3')
    el.setAttribute('ry', '3')
    group.append(el)
  }
  return group
}

export const labelOf = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return labelOf(value[0])
  return ''
}
