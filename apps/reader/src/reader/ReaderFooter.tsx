import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  List,
  NotebookPen,
  Palette,
  Redo2,
  SlidersHorizontal,
  Type,
  Undo2,
  ZoomIn,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import type { Settings } from '../api'
import {
  DARK_THEME_NAMES,
  DEFAULT_FONT_SIZE,
  DEFAULT_LINE_HEIGHT,
  FONT_WEIGHT_OPTIONS,
  LIGHT_THEME_NAMES,
  THEMES,
  resolveFontWeight,
  resolvePageMargin,
  resolveParagraphSpacing,
  resolveThemeName,
  type ThemeName,
} from './bookStyles'
import { FontPicker } from './FontPicker'
import type { FooterTab } from './useReaderChrome'

type Props = {
  mobile: boolean
  fixedLayout?: boolean
  visible: boolean
  footerTab: FooterTab
  settings: Settings
  progress: number
  chapter: string
  canGoBack: boolean
  canGoForward: boolean
  locationCurrent: number | null
  locationTotal: number | null
  onOpenTab: (tab: FooterTab) => void
  onPatch: (partial: Partial<Settings>) => void
  onGoToFraction: (value: number) => void
  onGoToLocation: (page: number) => void
  onHistory: (forward: boolean) => void
  onSection: (forward: boolean) => void
  onTurn: (forward: boolean) => void
  onKeepVisible: () => void
  onRequestHide: () => void
}

const THEME_GROUPS: ReadonlyArray<{ label: string; names: readonly ThemeName[] }> = [
  { label: '浅色', names: LIGHT_THEME_NAMES },
  { label: '深色', names: DARK_THEME_NAMES },
]

function ThemeSwatches({
  theme,
  onSelect,
}: {
  theme: ThemeName
  onSelect: (name: ThemeName) => void
}) {
  return (
    <div className="grid gap-2.5" role="radiogroup" aria-label="阅读底色">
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
                  className={cn(
                    'flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border p-1.5 text-xs transition-colors',
                    active
                      ? 'border-primary ring-1 ring-primary'
                      : 'border-border/80 hover:border-foreground/40',
                  )}
                  onClick={() => onSelect(name)}
                >
                  <span
                    className={cn(
                      'grid h-7 w-full place-items-center rounded-sm border font-serif text-sm font-medium',
                      swatch.dark ? 'border-white/15' : 'border-black/10',
                    )}
                    style={{ backgroundColor: swatch.bg, color: swatch.fg }}
                  >
                    字
                  </span>
                  <span>{swatch.name}</span>
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function PdfZoomControls({
  zoom,
  onChange,
}: {
  zoom: 'fit-page' | 'fit-width' | number
  onChange: (zoom: 'fit-page' | 'fit-width' | number) => void
}) {
  const mode = typeof zoom === 'number' ? 'custom' : zoom
  const scalePercent = Math.round((typeof zoom === 'number' ? zoom : 1) * 100)
  return (
    <div className="grid gap-3">
      <div className="grid gap-2">
        <span className="text-xs font-medium text-muted-foreground">页面适配</span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={mode}
          onValueChange={(value) => {
            if (value === 'fit-page' || value === 'fit-width') onChange(value)
            else if (value === 'custom') onChange(typeof zoom === 'number' ? zoom : 1)
          }}
        >
          <ToggleGroupItem value="fit-page">适配页面</ToggleGroupItem>
          <ToggleGroupItem value="fit-width">适配宽度</ToggleGroupItem>
          <ToggleGroupItem value="custom">自定义</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <label className="grid gap-2 text-sm">
        <span className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">缩放比例</span>
          <span className="font-mono opacity-75">
            {typeof zoom === 'number' ? `${scalePercent}%` : mode === 'fit-width' ? '适配宽度' : '适配页面'}
          </span>
        </span>
        <Slider
          min={50}
          max={250}
          step={10}
          value={[scalePercent]}
          onValueChange={([value]) => onChange(Number((value / 100).toFixed(2)))}
        />
      </label>
    </div>
  )
}

export function ReaderFooter({
  mobile,
  fixedLayout = false,
  visible,
  footerTab,
  settings,
  progress,
  chapter,
  canGoBack,
  canGoForward,
  locationCurrent,
  locationTotal,
  onOpenTab,
  onPatch,
  onGoToFraction,
  onGoToLocation,
  onHistory,
  onSection,
  onTurn,
  onKeepVisible,
  onRequestHide,
}: Props) {
  const theme = resolveThemeName(settings.theme)
  const fontSize = settings.fontSize ?? DEFAULT_FONT_SIZE
  const fontWeight = resolveFontWeight(settings.fontWeight)
  const lineHeight = settings.lineHeight ?? DEFAULT_LINE_HEIGHT
  const paragraphSpacing = resolveParagraphSpacing(settings.paragraphSpacing)
  const pageMargin = resolvePageMargin(settings.pageMargin)
  const flow = settings.flow ?? 'paginated'
  const columns = settings.columns ?? 1
  const pageTurn = settings.pageTurn ?? 'push'
  const pdfZoom = settings.pdfZoom ?? 'fit-page'

  const desktopIconBtn = 'rounded-full text-current hover:bg-current/10 hover:text-current'

  return (
    <footer
      className={cn(
        'reader-footer reader-chrome-surface absolute z-12 transition-[opacity,transform] duration-200 ease-out',
        mobile
          ? 'inset-x-0 bottom-0 rounded-t-2xl border-t pb-[max(env(safe-area-inset-bottom,0px),0px)] shadow-[0_-8px_30px_-12px_rgba(20,16,10,0.18)]'
          : 'bottom-4 left-1/2 w-[min(42rem,calc(100%-2.5rem))] -translate-x-1/2 rounded-full border shadow-[0_14px_38px_-12px_rgba(20,16,10,0.28)]',
        !visible && 'is-hidden pointer-events-none translate-y-2 opacity-0',
      )}
      onMouseEnter={!mobile ? onKeepVisible : undefined}
      onMouseLeave={!mobile ? onRequestHide : undefined}
    >
      {mobile ? (
        <>
          {footerTab === 'theme' ? (
            <div className="max-h-[46vh] overflow-auto px-4 pt-3 pb-1">
              <ThemeSwatches theme={theme} onSelect={(name) => onPatch({ theme: name })} />
            </div>
          ) : null}
          {footerTab === 'font' ? (
            <div className="grid max-h-[46vh] gap-3 overflow-auto px-4 pt-3 pb-1">
              {fixedLayout ? (
                <PdfZoomControls zoom={pdfZoom} onChange={(next) => onPatch({ pdfZoom: next })} />
              ) : (
                <>
                  <FontPicker
                    value={settings.fontFamily}
                    fontWeight={fontWeight}
                    onChange={(fontFamily) => onPatch({ fontFamily })}
                  />
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span>字重</span>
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
                  <label className="grid gap-2 text-sm">
                    <span className="flex items-center justify-between text-xs">
                      <span>字号</span>
                      <span className="font-mono opacity-75">{fontSize} px</span>
                    </span>
                    <Slider
                      min={14}
                      max={28}
                      value={[fontSize]}
                      onValueChange={([value]) => onPatch({ fontSize: value })}
                    />
                  </label>
                  <label className="grid gap-2 text-sm">
                    <span className="flex items-center justify-between text-xs">
                      <span>行距</span>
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
                      <span>段距</span>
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
                      <span>页边距</span>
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
                  <div className="flex flex-wrap items-center gap-2">
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      size="sm"
                      value={flow}
                      onValueChange={(value) => {
                        if (value === 'paginated' || value === 'scrolled') onPatch({ flow: value })
                      }}
                    >
                      <ToggleGroupItem value="paginated">分页</ToggleGroupItem>
                      <ToggleGroupItem value="scrolled">滚动</ToggleGroupItem>
                    </ToggleGroup>
                    {flow === 'paginated' ? (
                      <ToggleGroup
                        type="single"
                        variant="outline"
                        size="sm"
                        value={pageTurn}
                        onValueChange={(value) => {
                          if (value === 'push' || value === 'slide') onPatch({ pageTurn: value })
                        }}
                      >
                        <ToggleGroupItem value="push">推移</ToggleGroupItem>
                        <ToggleGroupItem value="slide">滑动</ToggleGroupItem>
                      </ToggleGroup>
                    ) : null}
                  </div>
                </>
              )}
            </div>
          ) : null}
          {footerTab === 'progress' ? (
            <div className="grid max-h-[46vh] gap-3 overflow-auto px-4 pt-3 pb-1">
              <p className="truncate text-sm opacity-75">{chapter}</p>
              <Slider
                min={0}
                max={1000}
                value={[Math.round(progress * 1000)]}
                onValueChange={([value]) => onGoToFraction(value / 1000)}
              />
              <ReadingNavigation
                canGoBack={canGoBack}
                canGoForward={canGoForward}
                locationCurrent={locationCurrent}
                locationTotal={locationTotal}
                onGoToLocation={onGoToLocation}
                onHistory={onHistory}
                onSection={onSection}
                onTurn={onTurn}
              />
            </div>
          ) : null}
          <div className="flex items-center justify-around gap-1 px-2 py-1.5">
            <Button
              type="button"
              variant="ghost"
              aria-label="目录"
              aria-haspopup="dialog"
              className="size-11 text-current hover:bg-current/10 hover:text-current"
              onClick={() => onOpenTab('toc')}
            >
              <List />
            </Button>
            <Button
              type="button"
              variant="ghost"
              aria-label="书摘"
              aria-haspopup="dialog"
              className="size-11 text-current hover:bg-current/10 hover:text-current"
              onClick={() => onOpenTab('excerpts')}
            >
              <NotebookPen />
            </Button>
            <Button
              type="button"
              variant="ghost"
              aria-label="主题"
              aria-pressed={footerTab === 'theme'}
              className={cn(
                'size-11 text-current hover:bg-current/10 hover:text-current',
                footerTab === 'theme' && 'bg-current/12',
              )}
              onClick={() => onOpenTab('theme')}
            >
              <Palette />
            </Button>
            <Button
              type="button"
              variant="ghost"
              aria-label="进度"
              aria-pressed={footerTab === 'progress'}
              className={cn(
                'size-11 text-current hover:bg-current/10 hover:text-current',
                footerTab === 'progress' && 'bg-current/12',
              )}
              onClick={() => onOpenTab('progress')}
            >
              <SlidersHorizontal />
            </Button>
            <Button
              type="button"
              variant="ghost"
              aria-label={fixedLayout ? '缩放与视图' : '字体排版'}
              aria-pressed={footerTab === 'font'}
              className={cn(
                'size-11 text-current hover:bg-current/10 hover:text-current',
                footerTab === 'font' && 'bg-current/12',
              )}
              onClick={() => onOpenTab('font')}
            >
              {fixedLayout ? <ZoomIn /> : <Type />}
            </Button>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-1 px-2.5 py-1.5">
          <Button type="button" variant="ghost" size="icon-sm" className={desktopIconBtn} aria-label="上一章" onClick={() => onSection(false)}>
            <ChevronsLeft />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" className={desktopIconBtn} aria-label="上一页" onClick={() => onTurn(false)}>
            <ChevronLeft />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" className={desktopIconBtn} aria-label="返回上一位置" disabled={!canGoBack} onClick={() => onHistory(false)}>
            <Undo2 />
          </Button>
          <Slider
            className="mx-1 flex-1"
            min={0}
            max={1000}
            value={[Math.round(progress * 1000)]}
            onValueChange={([value]) => onGoToFraction(value / 1000)}
          />
          {locationTotal ? (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn(desktopIconBtn, 'h-7 px-2 font-mono text-xs tabular-nums')}
                  title="点击输入页码跳转"
                >
                  {(progress * 100).toFixed(1)}%
                </Button>
              </PopoverTrigger>
              <PopoverContent side="top" align="center" className="w-52 p-3">
                <LocationJumpForm
                  locationCurrent={locationCurrent}
                  locationTotal={locationTotal}
                  onGoToLocation={onGoToLocation}
                />
              </PopoverContent>
            </Popover>
          ) : (
            <span className="w-14 text-right font-mono text-xs tabular-nums opacity-75">
              {(progress * 100).toFixed(1)}%
            </span>
          )}
          <Button type="button" variant="ghost" size="icon-sm" className={desktopIconBtn} aria-label="前进到下一位置" disabled={!canGoForward} onClick={() => onHistory(true)}>
            <Redo2 />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" className={desktopIconBtn} aria-label="下一页" onClick={() => onTurn(true)}>
            <ChevronRight />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" className={desktopIconBtn} aria-label="下一章" onClick={() => onSection(true)}>
            <ChevronsRight />
          </Button>
          <Popover
            open={footerTab === 'font'}
            onOpenChange={(open) => {
              if (open && footerTab !== 'font') onOpenTab('font')
              else if (!open && footerTab === 'font') onOpenTab('font')
            }}
          >
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className={cn(desktopIconBtn, footerTab === 'font' && 'bg-current/12')}
                aria-label={fixedLayout ? '外观与缩放' : '外观与排版'}
                title={fixedLayout ? '外观与缩放' : '外观与排版'}
              >
                {fixedLayout ? <ZoomIn /> : <Type />}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="end"
              sideOffset={10}
              className="grid max-h-[75vh] w-80 gap-4 overflow-y-auto p-4"
              onMouseEnter={onKeepVisible}
            >
              <div className="grid gap-2">
                <span className="text-xs font-medium text-muted-foreground">阅读底色</span>
                <ThemeSwatches theme={theme} onSelect={(name) => onPatch({ theme: name })} />
              </div>
              {fixedLayout ? (
                <PdfZoomControls zoom={pdfZoom} onChange={(next) => onPatch({ pdfZoom: next })} />
              ) : (
                <>
                  <div className="grid gap-2">
                    <span className="text-xs font-medium text-muted-foreground">阅读字体</span>
                    <FontPicker
                      value={settings.fontFamily}
                      fontWeight={fontWeight}
                      onChange={(fontFamily) => onPatch({ fontFamily })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">字重</span>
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
                  <label className="grid gap-2 text-sm">
                    <span className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">字号</span>
                      <span className="font-mono">{fontSize} px</span>
                    </span>
                    <Slider
                      min={14}
                      max={28}
                      value={[fontSize]}
                      onValueChange={([value]) => onPatch({ fontSize: value })}
                    />
                  </label>
                  <label className="grid gap-2 text-sm">
                    <span className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">行距</span>
                      <span className="font-mono">{lineHeight.toFixed(2)}</span>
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
                      <span className="text-muted-foreground">段距</span>
                      <span className="font-mono">{paragraphSpacing.toFixed(1)} em</span>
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
                      <span className="text-muted-foreground">页边距</span>
                      <span className="font-mono">{pageMargin}%</span>
                    </span>
                    <Slider
                      min={3}
                      max={12}
                      step={1}
                      value={[pageMargin]}
                      onValueChange={([value]) => onPatch({ pageMargin: value })}
                    />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      size="sm"
                      value={flow}
                      onValueChange={(value) => {
                        if (value === 'paginated' || value === 'scrolled') onPatch({ flow: value })
                      }}
                    >
                      <ToggleGroupItem value="paginated">分页</ToggleGroupItem>
                      <ToggleGroupItem value="scrolled">滚动</ToggleGroupItem>
                    </ToggleGroup>
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      size="sm"
                      value={String(columns)}
                      onValueChange={(value) => {
                        if (value === '1' || value === '2') onPatch({ columns: Number(value) as 1 | 2 })
                      }}
                    >
                      <ToggleGroupItem value="1">单栏</ToggleGroupItem>
                      <ToggleGroupItem value="2">双栏</ToggleGroupItem>
                    </ToggleGroup>
                  </div>
                </>
              )}
            </PopoverContent>
          </Popover>
        </div>
      )}
    </footer>
  )
}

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
        aria-label="跳转到位置"
        value={draft}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(event) => setDraft(event.target.value)}
      />
      <span className="text-muted-foreground">/ {locationTotal}</span>
    </form>
  )
}

function ReadingNavigation({
  canGoBack,
  canGoForward,
  locationCurrent,
  locationTotal,
  onGoToLocation,
  onHistory,
  onSection,
  onTurn,
}: {
  canGoBack: boolean
  canGoForward: boolean
  locationCurrent: number | null
  locationTotal: number | null
  onGoToLocation: (page: number) => void
  onHistory: (forward: boolean) => void
  onSection: (forward: boolean) => void
  onTurn: (forward: boolean) => void
}) {
  const iconBtn = 'text-current hover:bg-current/10 hover:text-current'
  return (
    <div className="grid gap-3">
      {locationTotal ? (
        <LocationJumpForm
          locationCurrent={locationCurrent}
          locationTotal={locationTotal}
          onGoToLocation={onGoToLocation}
        />
      ) : null}
      <div className="flex items-center justify-between gap-1">
        <Button type="button" variant="ghost" size="icon" className={iconBtn} aria-label="上一章" onClick={() => onSection(false)}>
          <ChevronsLeft />
        </Button>
        <Button type="button" variant="ghost" size="icon" className={iconBtn} aria-label="上一页" onClick={() => onTurn(false)}>
          <ChevronLeft />
        </Button>
        <Button type="button" variant="ghost" size="icon" className={iconBtn} aria-label="返回上一位置" disabled={!canGoBack} onClick={() => onHistory(false)}>
          <Undo2 />
        </Button>
        <Button type="button" variant="ghost" size="icon" className={iconBtn} aria-label="前进到下一位置" disabled={!canGoForward} onClick={() => onHistory(true)}>
          <Redo2 />
        </Button>
        <Button type="button" variant="ghost" size="icon" className={iconBtn} aria-label="下一页" onClick={() => onTurn(true)}>
          <ChevronRight />
        </Button>
        <Button type="button" variant="ghost" size="icon" className={iconBtn} aria-label="下一章" onClick={() => onSection(true)}>
          <ChevronsRight />
        </Button>
      </div>
    </div>
  )
}
