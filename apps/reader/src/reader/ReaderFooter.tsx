import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  List,
  Moon,
  Redo2,
  Settings as SettingsIcon,
  Sun,
  SunDim,
  SunMedium,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import type { Settings } from '../api'
import { t, useI18n } from '../i18n'
import {
  DARK_THEME_NAMES,
  DEFAULT_FONT_SIZE,
  DEFAULT_LINE_HEIGHT,
  FONT_WEIGHT_OPTIONS,
  LIGHT_THEME_NAMES,
  MAX_PDF_ZOOM,
  MIN_PDF_ZOOM,
  PDF_ZOOM_STEP,
  QUICK_THEME_NAMES,
  SPACING_PRESETS,
  THEMES,
  customFontColorForTheme,
  fontColorSettingKey,
  matchSpacingPreset,
  resolveFontWeight,
  resolvePageMargin,
  resolveParagraphSpacing,
  resolvePdfCropMargins,
  resolvePdfZoom,
  resolveThemeName,
  stepPdfZoom,
  type SpacingPresetId,
  type ThemeName,
} from './bookStyles'
import { FontColorControl } from './FontColorControl'
import { FontPicker } from './FontPicker'
import { useCustomFonts } from './customFonts'
import { resolveFont } from './fonts'
import {
  clampFraction,
  fractionToSliderValue,
  PROGRESS_SLIDER_MAX,
  ProgressScrubController,
} from './progressScrub'
import type { FooterTab } from './useReaderChrome'

type Props = {
  mobile: boolean
  microHeight?: boolean
  fixedLayout?: boolean
  isPdf?: boolean
  pdfCanReflow?: boolean
  pdfMode?: 'reflow' | 'original'
  pdfScale?: number
  visible: boolean
  footerTab: FooterTab
  settings: Settings
  brightness: number
  brightnessMin: number
  followSystemBrightness: boolean
  supportsSystemBrightness: boolean
  progress: number
  chapter: string
  canGoBack: boolean
  canGoForward: boolean
  locationCurrent: number | null
  locationTotal: number | null
  onOpenTab: (tab: FooterTab) => void
  onPatch: (partial: Partial<Settings>) => void
  onPdfReflowChange?: (reflow: boolean) => void
  onToggleDark: () => void
  onBrightnessChange: (value: number) => void
  onFollowSystemBrightnessChange: (follow: boolean) => void
  onGoToFraction: (value: number) => Promise<void> | void
  onGoToLocation: (page: number) => void
  onHistory: (forward: boolean) => void
  onSection: (forward: boolean) => void
  onTurn: (forward: boolean) => void
  onKeepVisible: () => void
  onRequestHide: () => void
}

type SettingsDetail = 'none' | 'font' | 'spacing' | 'themes'

const MIN_FONT_SIZE = 14
const MAX_FONT_SIZE = 28

const THEME_GROUPS: ReadonlyArray<{ readonly label: string; names: readonly ThemeName[] }> = [
  { get label() { return t('reader.footer.themeLightGroup') }, names: LIGHT_THEME_NAMES },
  { get label() { return t('reader.footer.themeDarkGroup') }, names: DARK_THEME_NAMES },
]

function SpacingPresetIcon({ id }: { id: SpacingPresetId }) {
  const ys =
    id === 'compact'
      ? [4.5, 8, 11.5, 15]
      : id === 'balanced'
        ? [5, 10, 15]
        : id === 'relaxed'
          ? [4, 10, 16]
          : [6.5, 13.5]
  return (
    <svg className="size-4" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      {ys.map((y) => (
        <line
          key={y}
          x1="3.5"
          y1={y}
          x2="16.5"
          y2={y}
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      ))}
    </svg>
  )
}

function BrightnessControl({
  brightness,
  min,
  followSystem,
  showFollowSystem,
  onChange,
  onFollowSystemChange,
}: {
  brightness: number
  min: number
  followSystem: boolean
  showFollowSystem: boolean
  onChange: (value: number) => void
  onFollowSystemChange: (follow: boolean) => void
}) {
  const stepDown = () => onChange(Math.max(min, brightness - 10))
  const stepUp = () => onChange(Math.min(100, brightness + 10))

  return (
    <div className="grid gap-2.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-2">
          <span className="font-medium opacity-65">{t('reader.footer.brightness')}</span>
          <span className="font-mono tabular-nums opacity-75">
            {followSystem ? t('common.followSystem') : `${brightness}%`}
          </span>
        </span>
        {showFollowSystem ? (
          <label className="flex cursor-pointer items-center gap-2 select-none">
            <span className="opacity-65">{t('common.followSystem')}</span>
            <Switch
              size="sm"
              checked={followSystem}
              aria-label={t('reader.footer.followSystemBrightnessAria')}
              onCheckedChange={onFollowSystemChange}
            />
          </label>
        ) : brightness < 100 ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 rounded-full px-2 text-xs text-current opacity-75 hover:bg-current/10 hover:text-current hover:opacity-100"
            onClick={() => onChange(100)}
          >
            {t('reader.footer.resetDefault')}
          </Button>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="size-7 shrink-0 rounded-full text-current opacity-70 hover:bg-current/10 hover:text-current hover:opacity-100"
          aria-label={t('reader.footer.decreaseBrightness')}
          disabled={!followSystem && brightness <= min}
          onClick={stepDown}
        >
          <SunDim className="size-4" />
        </Button>
        <Slider
          className="flex-1"
          min={min}
          max={100}
          step={1}
          thumbLabel={t('reader.footer.readingBrightness')}
          value={[brightness]}
          onValueChange={([value]) => onChange(value)}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="size-7 shrink-0 rounded-full text-current opacity-70 hover:bg-current/10 hover:text-current hover:opacity-100"
          aria-label={t('reader.footer.increaseBrightness')}
          disabled={!followSystem && brightness >= 100}
          onClick={stepUp}
        >
          <Sun className="size-4" />
        </Button>
      </div>
    </div>
  )
}

function EinkModeToggleRow({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 text-xs select-none">
      <span className="font-medium opacity-80">{t('reader.footer.einkMode')}</span>
      <Switch
        size="sm"
        checked={checked}
        aria-label={t('reader.footer.einkMode')}
        onCheckedChange={onChange}
      />
    </label>
  )
}

function ThemeSwatches({
  theme,
  disabled = false,
  onSelect,
}: {
  theme: ThemeName
  disabled?: boolean
  onSelect: (name: ThemeName) => void
}) {
  return (
    <div
      className={cn('grid gap-2.5', disabled && 'pointer-events-none opacity-45')}
      role="radiogroup"
      aria-disabled={disabled || undefined}
      aria-label={t('reader.footer.readingBackgroundAria')}
    >
      {THEME_GROUPS.map((group) => (
        <div key={group.label} className="grid gap-1.5">
          <span className="text-[11px] font-medium opacity-60">{group.label}</span>
          <div className="grid grid-cols-3 gap-2">
            {group.names.map((name) => {
              const swatch = THEMES[name]
              const active = theme === name
              return (
                <button
                  key={name}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={disabled}
                  style={{ backgroundColor: swatch.bg, color: swatch.fg }}
                  className={cn(
                    'flex h-8 cursor-pointer items-center justify-center gap-1 rounded-full border px-2 font-serif text-xs font-medium transition-all',
                    active
                      ? 'border-primary ring-2 ring-primary/30'
                      : swatch.dark
                        ? 'border-white/15 hover:border-white/35'
                        : 'border-black/10 hover:border-black/30',
                  )}
                  onClick={() => onSelect(name)}
                >
                  <span className="truncate">{swatch.name}</span>
                  {active && <Check className="size-3 shrink-0" aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function QuickThemeRow({
  theme,
  moreOpen,
  hasCustomFontColor = false,
  disabled = false,
  pillClass,
  activePillClass,
  onSelect,
  onToggleMore,
}: {
  theme: ThemeName
  moreOpen: boolean
  hasCustomFontColor?: boolean
  disabled?: boolean
  pillClass: string
  activePillClass: string
  onSelect: (name: ThemeName) => void
  onToggleMore: () => void
}) {
  const isExtraThemeActive = !QUICK_THEME_NAMES.includes(theme)
  return (
    <div className="flex items-center gap-2" role="radiogroup" aria-label={t('reader.footer.quickBackgroundAria')}>
      <div className={cn('grid flex-1 grid-cols-5 gap-2', disabled && 'pointer-events-none opacity-45')}>
        {QUICK_THEME_NAMES.map((name) => {
          const swatch = THEMES[name]
          const active = theme === name
          return (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              aria-label={swatch.name}
              title={swatch.name}
              style={{ backgroundColor: swatch.bg, color: swatch.fg }}
              className={cn(
                'flex h-8 cursor-pointer items-center justify-center rounded-full border transition-all',
                active
                  ? 'border-current ring-2 ring-current/35'
                  : swatch.dark
                    ? 'border-white/18 hover:border-white/40'
                    : 'border-black/12 hover:border-black/30',
              )}
              onClick={() => onSelect(name)}
            >
              {active && <Check className="size-3.5 shrink-0" aria-hidden="true" />}
            </button>
          )
        })}
      </div>
      <button
        type="button"
        aria-expanded={moreOpen}
        className={cn(
          'flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors',
          moreOpen || isExtraThemeActive || hasCustomFontColor ? activePillClass : pillClass,
        )}
        onClick={onToggleMore}
      >
        <span>{t('reader.footer.moreThemes')}</span>
      </button>
    </div>
  )
}

function PdfZoomControls({
  zoom,
  effectiveScale,
  cropMargins,
  columns,
  mobile,
  pillClass,
  onZoomChange,
  onCropMarginsChange,
  onColumnsChange,
}: {
  zoom: 'fit-page' | 'fit-width' | number
  effectiveScale: number
  cropMargins: boolean
  columns: 1 | 2
  mobile: boolean
  pillClass: string
  onZoomChange: (zoom: 'fit-page' | 'fit-width' | number) => void
  onCropMarginsChange: (crop: boolean) => void
  onColumnsChange: (columns: 1 | 2) => void
}) {
  const currentScale = typeof zoom === 'number'
    ? zoom
    : Number.isFinite(effectiveScale) && effectiveScale > 0
      ? effectiveScale
      : 1
  const displayPercent = Math.round(currentScale * 100)
  const sliderPercent = Math.min(MAX_PDF_ZOOM * 100, Math.max(MIN_PDF_ZOOM * 100, displayPercent))
  const fitValue = typeof zoom === 'string' ? zoom : ''
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-label={t('reader.footer.zoomOutPage')}
            disabled={currentScale <= MIN_PDF_ZOOM + 0.005}
            className={cn(
              'flex h-8 w-10 cursor-pointer items-center justify-center rounded-full border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              pillClass,
            )}
            onClick={() => onZoomChange(stepPdfZoom(currentScale, -PDF_ZOOM_STEP))}
          >
            <ZoomOut className="size-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-xs font-medium tabular-nums">
            {displayPercent}%
          </span>
          <button
            type="button"
            aria-label={t('reader.footer.zoomInPage')}
            disabled={currentScale >= MAX_PDF_ZOOM - 0.005}
            className={cn(
              'flex h-8 w-10 cursor-pointer items-center justify-center rounded-full border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              pillClass,
            )}
            onClick={() => onZoomChange(stepPdfZoom(currentScale, PDF_ZOOM_STEP))}
          >
            <ZoomIn className="size-3.5" />
          </button>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={fitValue}
          onValueChange={(value) => {
            if (value === 'fit-page' || value === 'fit-width') onZoomChange(value)
          }}
        >
          <ToggleGroupItem value="fit-width">{t('reader.footer.fitWidth')}</ToggleGroupItem>
          <ToggleGroupItem value="fit-page">{t('reader.footer.fitPage')}</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <label className="grid gap-1.5 text-sm">
        <Slider
          min={MIN_PDF_ZOOM * 100}
          max={MAX_PDF_ZOOM * 100}
          step={5}
          thumbLabel={t('reader.footer.zoomScaleThumb')}
          value={[sliderPercent]}
          onValueChange={([value]) => onZoomChange(Number((value / 100).toFixed(2)))}
        />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex cursor-pointer items-center gap-2 text-xs select-none">
          <span className="font-medium opacity-75">{t('reader.footer.autoCropMargins')}</span>
          <Switch
            size="sm"
            checked={cropMargins}
            aria-label={t('reader.footer.autoCropMargins')}
            onCheckedChange={onCropMarginsChange}
          />
        </label>
        {!mobile ? (
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={String(columns)}
            onValueChange={(value) => {
              if (value === '1' || value === '2') onColumnsChange(Number(value) as 1 | 2)
            }}
          >
            <ToggleGroupItem value="1">{t('reader.footer.singlePage')}</ToggleGroupItem>
            <ToggleGroupItem value="2">{t('reader.footer.doublePage')}</ToggleGroupItem>
          </ToggleGroup>
        ) : null}
      </div>
    </div>
  )
}

function PdfModeToggle({
  pdfMode,
  pdfCanReflow,
  onChange,
}: {
  pdfMode: 'reflow' | 'original'
  pdfCanReflow: boolean
  onChange?: (reflow: boolean) => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="font-medium opacity-75">{t('reader.footer.pdfView')}</span>
        {!pdfCanReflow ? (
          <span className="opacity-55">{t('reader.footer.scannedPdfOriginalOnly')}</span>
        ) : null}
      </div>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={pdfMode}
        onValueChange={(value) => {
          if (value === 'reflow' && pdfCanReflow && pdfMode !== 'reflow') {
            onChange?.(true)
          } else if (value === 'original' && pdfMode !== 'original') {
            onChange?.(false)
          }
        }}
      >
        <ToggleGroupItem value="reflow" disabled={!pdfCanReflow}>
          {t('reader.footer.pdfReflow')}
        </ToggleGroupItem>
        <ToggleGroupItem value="original">{t('reader.footer.pdfOriginal')}</ToggleGroupItem>
      </ToggleGroup>
    </div>
  )
}

function ReaderSettingsPanel({
  mobile,
  fixedLayout,
  isPdf,
  pdfCanReflow,
  pdfMode,
  pdfScale,
  settings,
  onPatch,
  onPdfReflowChange,
}: {
  mobile: boolean
  fixedLayout: boolean
  isPdf: boolean
  pdfCanReflow: boolean
  pdfMode: 'reflow' | 'original'
  pdfScale: number
  settings: Settings
  onPatch: (partial: Partial<Settings>) => void
  onPdfReflowChange?: (reflow: boolean) => void
}) {
  const [detail, setDetail] = useState<SettingsDetail>('none')
  const theme = resolveThemeName(settings.theme)
  const einkMode = Boolean(settings.einkMode)
  const themeDark = !einkMode && THEMES[theme].dark
  const customFontColor = customFontColorForTheme(settings, themeDark)
  const fontSize = settings.fontSize ?? DEFAULT_FONT_SIZE
  const fontWeight = resolveFontWeight(settings.fontWeight)
  const lineHeight = settings.lineHeight ?? DEFAULT_LINE_HEIGHT
  const paragraphSpacing = resolveParagraphSpacing(settings.paragraphSpacing)
  const pageMargin = resolvePageMargin(settings.pageMargin)
  const flow = settings.flow ?? 'paginated'
  const columns = settings.columns ?? 1
  const pageTurn = settings.pageTurn ?? 'push'
  const pdfZoom = resolvePdfZoom(settings.pdfZoom)
  const pdfCropMargins = resolvePdfCropMargins(settings.pdfCropMargins)
  useCustomFonts()
  const currentFont = resolveFont(settings.fontFamily)
  const activeSpacingPreset = matchSpacingPreset(lineHeight, paragraphSpacing, pageMargin)

  const toggleDetail = (next: Exclude<SettingsDetail, 'none'>) =>
    setDetail((current) => (current === next ? 'none' : next))

  const pillClass = 'border-transparent bg-current/7 text-current hover:bg-current/12'
  const activePillClass = 'border-current/45 bg-current/14 text-current'

  if (fixedLayout) {
    return (
      <div className="grid gap-3.5">
        {isPdf ? (
          <>
            <PdfModeToggle
              pdfMode={pdfMode}
              pdfCanReflow={pdfCanReflow}
              onChange={onPdfReflowChange}
            />
            <Separator className="bg-current/10" />
          </>
        ) : null}
        <PdfZoomControls
          zoom={pdfZoom}
          effectiveScale={pdfScale}
          cropMargins={pdfCropMargins}
          columns={columns}
          mobile={mobile}
          pillClass={pillClass}
          onZoomChange={(next) => onPatch({ pdfZoom: next })}
          onCropMarginsChange={(next) => onPatch({ pdfCropMargins: next })}
          onColumnsChange={(next) => onPatch({ columns: next })}
        />
        <QuickThemeRow
          theme={theme}
          moreOpen={detail === 'themes'}
          disabled={einkMode}
          pillClass={pillClass}
          activePillClass={activePillClass}
          onSelect={(name) => onPatch({ theme: name })}
          onToggleMore={() => toggleDetail('themes')}
        />
        {detail === 'themes' ? (
          <div className="grid gap-3 pt-1">
            <EinkModeToggleRow
              checked={einkMode}
              onChange={(checked) => onPatch({ einkMode: checked })}
            />
            <ThemeSwatches theme={theme} disabled={einkMode} onSelect={(name) => onPatch({ theme: name })} />
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="grid gap-3">
      {isPdf ? (
        <>
          <PdfModeToggle
            pdfMode={pdfMode}
            pdfCanReflow={pdfCanReflow}
            onChange={onPdfReflowChange}
          />
          <Separator className="bg-current/10" />
        </>
      ) : null}
      {/* Row 1: A- / size / A+ + Font picker trigger */}
      <div className="flex items-center gap-2">
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-label={t('reader.footer.decreaseFontSize')}
            disabled={fontSize <= MIN_FONT_SIZE}
            className={cn(
              'flex h-8 w-11 cursor-pointer items-center justify-center rounded-full border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              pillClass,
            )}
            onClick={() => onPatch({ fontSize: Math.max(MIN_FONT_SIZE, fontSize - 1) })}
          >
            A-
          </button>
          <span className="w-7 text-center font-mono text-xs font-medium tabular-nums">
            {fontSize}
          </span>
          <button
            type="button"
            aria-label={t('reader.footer.increaseFontSize')}
            disabled={fontSize >= MAX_FONT_SIZE}
            className={cn(
              'flex h-8 w-11 cursor-pointer items-center justify-center rounded-full border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              pillClass,
            )}
            onClick={() => onPatch({ fontSize: Math.min(MAX_FONT_SIZE, fontSize + 1) })}
          >
            A+
          </button>
        </div>
        <button
          type="button"
          aria-expanded={detail === 'font'}
          className={cn(
            'flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-between gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
            detail === 'font' ? activePillClass : pillClass,
          )}
          onClick={() => toggleDetail('font')}
        >
          <span className="truncate">{currentFont.label}</span>
          <ChevronDown
            className={cn('size-3.5 shrink-0 opacity-65 transition-transform', detail === 'font' && 'rotate-180')}
          />
        </button>
      </div>

      {/* Row 2: Spacing density presets + More spacing */}
      <div className="flex items-center gap-2">
        <div className="grid flex-1 grid-cols-4 gap-1.5" role="radiogroup" aria-label={t('reader.footer.spacingPresetsAria')}>
          {SPACING_PRESETS.map((preset) => {
            const active = activeSpacingPreset === preset.id
            const itemTitle = t('reader.footer.spacingPresetItem', { label: preset.label })
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={itemTitle}
                title={itemTitle}
                className={cn(
                  'flex h-8 cursor-pointer items-center justify-center rounded-full border transition-colors',
                  active ? activePillClass : pillClass,
                )}
                onClick={() =>
                  onPatch({
                    lineHeight: preset.lineHeight,
                    paragraphSpacing: preset.paragraphSpacing,
                    pageMargin: preset.pageMargin,
                  })
                }
              >
                <SpacingPresetIcon id={preset.id} />
              </button>
            )
          })}
        </div>
        <button
          type="button"
          aria-expanded={detail === 'spacing'}
          className={cn(
            'flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors',
            detail === 'spacing' || activeSpacingPreset === null ? activePillClass : pillClass,
          )}
          onClick={() => toggleDetail('spacing')}
        >
          <span>{t('reader.footer.moreSpacing')}</span>
        </button>
      </div>

      {/* Row 3: Quick color pills + More themes */}
      <QuickThemeRow
        theme={theme}
        moreOpen={detail === 'themes'}
        hasCustomFontColor={customFontColor !== null}
        disabled={einkMode}
        pillClass={pillClass}
        activePillClass={activePillClass}
        onSelect={(name) => onPatch({ theme: name })}
        onToggleMore={() => toggleDetail('themes')}
      />

      {/* Expandable detail drawer (mutually exclusive) */}
      {detail === 'font' ? (
        <div className="grid gap-3 pt-1">
          <Separator className="bg-current/10" />
          <FontPicker
            value={settings.fontFamily}
            fontWeight={fontWeight}
            onChange={(fontFamily) => onPatch({ fontFamily })}
          />
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="opacity-65">{t('reader.footer.fontWeight')}</span>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={String(fontWeight)}
              onValueChange={(value) => {
                const next = Number(value)
                if (next === 400 || next === 500 || next === 600) {
                  onPatch({ fontWeight: next })
                }
              }}
            >
              {FONT_WEIGHT_OPTIONS.map((option) => (
                <ToggleGroupItem key={option.value} value={String(option.value)}>
                  {option.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
      ) : null}

      {detail === 'spacing' ? (
        <div className="grid gap-3 pt-1">
          <Separator className="bg-current/10" />
          <label className="grid gap-2 text-sm">
            <span className="flex items-center justify-between text-xs">
              <span className="opacity-65">{t('reader.footer.lineHeight')}</span>
              <span className="font-mono opacity-75">{lineHeight.toFixed(2)}</span>
            </span>
            <Slider
              min={1.3}
              max={2.2}
              step={0.05}
              value={[lineHeight]}
              onValueChange={([value]) => onPatch({ lineHeight: value })}
            />
          </label>
          <label className="grid gap-2 text-sm">
            <span className="flex items-center justify-between text-xs">
              <span className="opacity-65">{t('reader.footer.paragraphSpacing')}</span>
              <span className="font-mono opacity-75">{paragraphSpacing.toFixed(1)} em</span>
            </span>
            <Slider
              min={0}
              max={2}
              step={0.1}
              value={[paragraphSpacing]}
              onValueChange={([value]) => onPatch({ paragraphSpacing: value })}
            />
          </label>
          <label className="grid gap-2 text-sm">
            <span className="flex items-center justify-between text-xs">
              <span className="opacity-65">{t('reader.footer.pageMargin')}</span>
              <span className="font-mono opacity-75">{pageMargin}%</span>
            </span>
            <Slider
              min={3}
              max={12}
              step={1}
              value={[pageMargin]}
              onValueChange={([value]) => onPatch({ pageMargin: value })}
            />
          </label>
        </div>
      ) : null}

      {detail === 'themes' ? (
        <div className="grid gap-3 pt-1">
          <Separator className="bg-current/10" />
          <EinkModeToggleRow
            checked={einkMode}
            onChange={(checked) => onPatch({ einkMode: checked })}
          />
          <ThemeSwatches theme={theme} disabled={einkMode} onSelect={(name) => onPatch({ theme: name })} />
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium opacity-60">{t('reader.footer.fontColor')}</span>
              <span className="font-mono opacity-55">
                {((einkMode ? '#000000' : customFontColor) ?? (einkMode ? '#000000' : THEMES[theme].fg)).toUpperCase()}
              </span>
            </div>
            <FontColorControl
              theme={theme}
              customColor={customFontColor}
              disabled={einkMode}
              onChange={(nextColor) => onPatch({ [fontColorSettingKey(themeDark)]: nextColor })}
            />
          </div>
        </div>
      ) : null}

      {/* Row 4: Flow & pagination / column controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={flow}
          onValueChange={(value) => {
            if (value === 'paginated' || value === 'scrolled') onPatch({ flow: value })
          }}
        >
          <ToggleGroupItem value="paginated">{t('reader.footer.flowPaginated')}</ToggleGroupItem>
          <ToggleGroupItem value="scrolled">{t('reader.footer.flowScrolled')}</ToggleGroupItem>
        </ToggleGroup>
        {mobile ? (
          flow === 'paginated' ? (
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              disabled={einkMode}
              value={pageTurn}
              onValueChange={(value) => {
                if (value === 'push' || value === 'slide') onPatch({ pageTurn: value })
              }}
            >
              <ToggleGroupItem value="push">{t('reader.footer.turnPush')}</ToggleGroupItem>
              <ToggleGroupItem value="slide">{t('reader.footer.turnSlide')}</ToggleGroupItem>
            </ToggleGroup>
          ) : null
        ) : (
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={String(columns)}
            onValueChange={(value) => {
              if (value === '1' || value === '2') onPatch({ columns: Number(value) as 1 | 2 })
            }}
          >
            <ToggleGroupItem value="1">{t('reader.footer.singleColumn')}</ToggleGroupItem>
            <ToggleGroupItem value="2">{t('reader.footer.doubleColumn')}</ToggleGroupItem>
          </ToggleGroup>
        )}
      </div>
    </div>
  )
}

export const ReaderFooter = memo(function ReaderFooter({
  mobile,
  microHeight = false,
  fixedLayout = false,
  isPdf = false,
  pdfCanReflow = false,
  pdfMode = 'original',
  pdfScale = 1,
  visible,
  footerTab,
  settings,
  brightness,
  brightnessMin,
  followSystemBrightness,
  supportsSystemBrightness,
  progress,
  chapter,
  canGoBack,
  canGoForward,
  locationCurrent,
  locationTotal,
  onOpenTab,
  onPatch,
  onPdfReflowChange,
  onToggleDark,
  onBrightnessChange,
  onFollowSystemBrightnessChange,
  onGoToFraction,
  onGoToLocation,
  onHistory,
  onSection,
  onTurn,
  onKeepVisible,
  onRequestHide,
}: Props) {
  useI18n()
  const theme = resolveThemeName(settings.theme)
  const einkMode = Boolean(settings.einkMode)
  const dark = !einkMode && THEMES[theme].dark
  const [scrubValue, setScrubValue] = useState<number | null>(null)
  const onGoToFractionRef = useRef(onGoToFraction)
  onGoToFractionRef.current = onGoToFraction
  const scrubRef = useRef<ProgressScrubController | null>(null)
  scrubRef.current ??= new ProgressScrubController(
    (next) => setScrubValue(next),
    (fraction) => onGoToFractionRef.current(fraction),
  )

  useEffect(() => {
    if (!visible || footerTab !== 'none') scrubRef.current?.reset()
  }, [visible, footerTab])

  const safeProgress = clampFraction(progress)
  const sliderValue = scrubValue ?? fractionToSliderValue(safeProgress)
  const displayedProgress = scrubValue !== null ? scrubValue / PROGRESS_SLIDER_MAX : safeProgress

  const tabClass = (active: boolean) =>
    cn(
      'flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium text-current transition-colors hover:bg-current/8 hover:text-current',
      mobile ? 'h-13' : microHeight ? 'h-9 flex-row gap-1 text-[10px]' : 'h-12',
      active ? 'bg-current/10 opacity-100' : 'opacity-80',
    )

  return (
    <footer
      className={cn(
        'reader-footer reader-chrome-surface absolute z-12 transition-[opacity,transform] duration-200 ease-out **:data-[slot=slider-track]:bg-current/15',
        mobile
          ? 'inset-x-0 bottom-0 rounded-t-3xl border-t shadow-[0_-8px_28px_-12px_rgba(20,16,10,0.2)]'
          : cn(
              'left-1/2 max-h-[calc(100dvh-2.75rem)] w-[min(36rem,calc(100%-0.75rem))] -translate-x-1/2 overflow-y-auto border shadow-[0_16px_42px_-12px_rgba(20,16,10,0.28)] sm:bottom-4 sm:w-[min(36rem,calc(100%-2.5rem))]',
              microHeight ? 'bottom-1 rounded-xl' : 'bottom-2 rounded-2xl',
            ),
        !visible && 'is-hidden pointer-events-none translate-y-2 scale-[0.985] opacity-0',
      )}
      onMouseEnter={!mobile ? onKeepVisible : undefined}
      onMouseLeave={
        !mobile
          ? () => {
              if (footerTab === 'none' && scrubValue === null && !scrubRef.current?.isPointerActive) {
                onRequestHide()
              }
            }
          : undefined
      }
    >
      {footerTab === 'brightness' ? (
        <div className="max-h-[min(58dvh,calc(100dvh-6rem))] overflow-y-auto px-2.5 pt-2.5 pb-2 min-[260px]:px-3 sm:px-4 sm:pt-3.5 sm:pb-2.5">
          <BrightnessControl
            brightness={brightness}
            min={brightnessMin}
            followSystem={followSystemBrightness}
            showFollowSystem={supportsSystemBrightness}
            onChange={onBrightnessChange}
            onFollowSystemChange={onFollowSystemBrightnessChange}
          />
        </div>
      ) : footerTab === 'font' ? (
        <div className="max-h-[min(58dvh,calc(100dvh-6rem))] overflow-auto px-2.5 pt-2.5 pb-2 min-[260px]:px-3 sm:px-4 sm:pt-3.5 sm:pb-2.5">
          <ReaderSettingsPanel
            mobile={mobile}
            fixedLayout={fixedLayout}
            isPdf={isPdf}
            pdfCanReflow={pdfCanReflow}
            pdfMode={pdfMode}
            pdfScale={pdfScale}
            settings={settings}
            onPatch={onPatch}
            onPdfReflowChange={onPdfReflowChange}
          />
        </div>
      ) : (
        <div className={cn('grid gap-2 px-2.5 pt-2 pb-1.5 min-[260px]:px-3 sm:px-4 sm:pt-3 sm:pb-2', microHeight && 'gap-1 py-1.5')}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 flex-1 truncate opacity-75">{chapter || t('reader.footer.readingProgress')}</span>
            <div className="flex shrink-0 items-center gap-0.5">
              {canGoBack ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="rounded-full text-current hover:bg-current/10 hover:text-current"
                  aria-label={t('reader.footer.backLocation')}
                  title={t('reader.footer.backLocation')}
                  onClick={() => onHistory(false)}
                >
                  <Undo2 />
                </Button>
              ) : null}
              {canGoForward ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="rounded-full text-current hover:bg-current/10 hover:text-current"
                  aria-label={t('reader.footer.forwardLocation')}
                  title={t('reader.footer.forwardLocation')}
                  onClick={() => onHistory(true)}
                >
                  <Redo2 />
                </Button>
              ) : null}
              {locationTotal ? (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-6 rounded-full px-2 font-mono text-xs tabular-nums text-current opacity-80 hover:bg-current/10 hover:text-current"
                      title={t('reader.footer.jumpPageTitle')}
                    >
                      {scrubValue === null && locationCurrent
                        ? `${locationCurrent} / ${locationTotal}`
                        : `${(displayedProgress * 100).toFixed(1)}%`}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent side="top" align="end" className="w-52 p-3" onMouseEnter={!mobile ? onKeepVisible : undefined}>
                    <LocationJumpForm
                      locationCurrent={locationCurrent}
                      locationTotal={locationTotal}
                      onGoToLocation={onGoToLocation}
                    />
                  </PopoverContent>
                </Popover>
              ) : (
                <span className="font-mono text-xs tabular-nums opacity-75">
                  {(displayedProgress * 100).toFixed(1)}%
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="hidden shrink-0 rounded-full px-2 text-xs text-current opacity-80 hover:bg-current/10 hover:text-current min-[260px]:inline-flex"
              onClick={() => onSection(false)}
            >
              {t('reader.footer.prevChapter')}
            </Button>
            {!mobile ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="hidden shrink-0 rounded-full text-current opacity-75 hover:bg-current/10 hover:text-current min-[420px]:inline-flex"
                aria-label={t('reader.footer.prevPage')}
                title={t('reader.footer.prevPage')}
                onClick={() => onTurn(false)}
              >
                <ChevronLeft />
              </Button>
            ) : null}
            <Slider
              className={cn(
                'mx-1 flex-1',
                mobile
                  ? 'data-horizontal:py-3.5'
                  : microHeight
                    ? 'data-horizontal:py-1.5'
                    : 'data-horizontal:py-2.5',
              )}
              min={0}
              max={PROGRESS_SLIDER_MAX}
              thumbLabel={t('reader.footer.readingProgress')}
              value={[sliderValue]}
              onPointerDown={() => scrubRef.current?.onPointerDown()}
              onValueChange={([value]) => scrubRef.current?.onValueChange(value)}
              onPointerUp={() => scrubRef.current?.onPointerUp()}
              onValueCommit={([value]) => scrubRef.current?.onValueCommit(value)}
              onPointerCancel={() => scrubRef.current?.onPointerCancel()}
              onLostPointerCapture={() => scrubRef.current?.onLostPointerCapture()}
            />
            {!mobile ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="hidden shrink-0 rounded-full text-current opacity-75 hover:bg-current/10 hover:text-current min-[420px]:inline-flex"
                aria-label={t('reader.footer.nextPage')}
                title={t('reader.footer.nextPage')}
                onClick={() => onTurn(true)}
              >
                <ChevronRight />
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="hidden shrink-0 rounded-full px-2 text-xs text-current opacity-80 hover:bg-current/10 hover:text-current min-[260px]:inline-flex"
              onClick={() => onSection(true)}
            >
              {t('reader.footer.nextChapter')}
            </Button>
          </div>
        </div>
      )}
      <Separator className="bg-current/10" />
      <div className="grid grid-cols-4 gap-1 px-1.5 py-1 sm:px-2">
        <Button
          type="button"
          variant="ghost"
          aria-label={t('reader.sidebar.tabToc')}
          aria-haspopup="dialog"
          className={tabClass(false)}
          onClick={() => onOpenTab('toc')}
        >
          <List className={microHeight ? 'size-4' : 'size-[18px]'} />
          <span className={microHeight ? 'max-[260px]:hidden' : undefined}>{t('reader.sidebar.tabToc')}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          aria-label={t('reader.footer.brightness')}
          aria-pressed={footerTab === 'brightness'}
          className={tabClass(footerTab === 'brightness')}
          onClick={() => onOpenTab('brightness')}
        >
          <SunMedium className={microHeight ? 'size-4' : 'size-[18px]'} />
          <span className={microHeight ? 'max-[260px]:hidden' : undefined}>{t('reader.footer.brightness')}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={einkMode}
          aria-label={dark ? t('reader.footer.switchToDayMode') : t('reader.footer.switchToNightMode')}
          aria-pressed={dark}
          className={tabClass(false)}
          onClick={onToggleDark}
        >
          {dark ? <Sun className={microHeight ? 'size-4' : 'size-[18px]'} /> : <Moon className={microHeight ? 'size-4' : 'size-[18px]'} />}
          <span className={microHeight ? 'max-[260px]:hidden' : undefined}>{dark ? t('reader.footer.dayMode') : t('reader.footer.nightMode')}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          aria-label={t('reader.footer.settings')}
          aria-pressed={footerTab === 'font'}
          className={tabClass(footerTab === 'font')}
          onClick={() => onOpenTab('font')}
        >
          {fixedLayout ? <ZoomIn className={microHeight ? 'size-4' : 'size-[18px]'} /> : <SettingsIcon className={microHeight ? 'size-4' : 'size-[18px]'} />}
          <span className={microHeight ? 'max-[260px]:hidden' : undefined}>{t('reader.footer.settings')}</span>
        </Button>
      </div>
    </footer>
  )
}, (prev, next) => {
  // While the footer is hidden during active reading, skip high-frequency page-turn re-renders.
  if (!prev.visible && !next.visible
    && prev.mobile === next.mobile
    && prev.microHeight === next.microHeight
    && prev.fixedLayout === next.fixedLayout
    && prev.isPdf === next.isPdf
    && prev.pdfCanReflow === next.pdfCanReflow
    && prev.pdfMode === next.pdfMode
    && prev.footerTab === next.footerTab
    && prev.settings === next.settings) {
    return true
  }
  return false
})

function LocationJumpForm({
  locationCurrent,
  locationTotal,
  onGoToLocation,
}: {
  locationCurrent: number | null
  locationTotal: number
  onGoToLocation: (page: number) => void
}) {
  const [draft, setDraft] = useState(locationCurrent ? String(locationCurrent) : '')
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (!editing) setDraft(locationCurrent ? String(locationCurrent) : '')
  }, [editing, locationCurrent])

  return (
    <form
      className="flex items-center justify-center gap-2 text-sm"
      onSubmit={(event) => {
        event.preventDefault()
        const page = Number(draft)
        if (Number.isInteger(page)) onGoToLocation(page)
      }}
    >
      <Input
        className="h-8 w-20 text-center"
        inputMode="numeric"
        aria-label={t('reader.footer.jumpToLocationAria')}
        value={draft}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(event) => setDraft(event.target.value)}
      />
      <span className="text-muted-foreground">/ {locationTotal}</span>
    </form>
  )
}
