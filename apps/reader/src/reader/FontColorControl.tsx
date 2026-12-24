import { Check, Palette } from 'lucide-react'
import { cn } from '@/lib/utils'
import { t } from '../i18n'
import {
  DARK_FONT_COLOR_PRESETS,
  LIGHT_FONT_COLOR_PRESETS,
  THEMES,
  isLightHexColor,
  normalizeCustomFontColor,
  type ThemeName,
} from './bookStyles'

type Props = {
  theme: ThemeName
  customColor: string | null
  onChange: (nextColor: string) => void
  surface?: 'reader' | 'settings'
  disabled?: boolean
}

export function FontColorControl({
  theme,
  customColor,
  onChange,
  surface = 'reader',
  disabled = false,
}: Props) {
  const swatch = THEMES[theme]
  const presets = swatch.dark ? DARK_FONT_COLOR_PRESETS : LIGHT_FONT_COLOR_PRESETS
  const normalizedCustom = normalizeCustomFontColor(customColor)
  const isPresetMatch =
    normalizedCustom !== null && (presets as readonly string[]).includes(normalizedCustom)
  const isArbitraryCustom = normalizedCustom !== null && !isPresetMatch

  const presetButtonClass =
    surface === 'reader'
      ? normalizedCustom === null
        ? 'border-current/45 bg-current/14 text-current'
        : 'border-transparent bg-current/7 text-current hover:bg-current/12'
      : normalizedCustom === null
        ? 'border-primary/45 bg-primary/10 text-foreground'
        : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground'

  return (
    <div
      className={cn('flex flex-wrap items-center gap-1.5', disabled && 'pointer-events-none opacity-45')}
      role="radiogroup"
      aria-disabled={disabled || undefined}
      aria-label={t('reader.footer.fontColorAria')}
    >
      <button
        type="button"
        role="radio"
        aria-checked={normalizedCustom === null}
        disabled={disabled}
        className={cn(
          'flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors',
          presetButtonClass,
        )}
        onClick={() => onChange('')}
      >
        <span
          aria-hidden="true"
          className={cn(
            'size-2.5 shrink-0 rounded-full border',
            isLightHexColor(swatch.fg) ? 'border-black/20' : 'border-white/25',
          )}
          style={{ backgroundColor: swatch.fg }}
        />
        <span>{t('reader.footer.fontColorPreset')}</span>
      </button>

      {presets.map((color) => {
        const active = normalizedCustom === color
        const lightDot = isLightHexColor(color)
        return (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            aria-label={color.toUpperCase()}
            title={color.toUpperCase()}
            style={{ backgroundColor: color }}
            className={cn(
              'flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-all',
              active
                ? surface === 'reader'
                  ? 'border-current ring-2 ring-current/35'
                  : 'border-primary ring-2 ring-primary/30'
                : lightDot
                  ? 'border-black/20 hover:scale-105'
                  : 'border-white/25 hover:scale-105',
            )}
            onClick={() => onChange(color)}
          >
            {active ? (
              <Check
                className={cn('size-3.5 shrink-0', lightDot ? 'text-neutral-900' : 'text-white')}
                aria-hidden="true"
              />
            ) : null}
          </button>
        )
      })}

      <label
        title={t('reader.footer.fontColorCustom')}
        style={isArbitraryCustom ? { backgroundColor: normalizedCustom } : undefined}
        className={cn(
          'relative flex size-7 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border transition-all hover:scale-105',
          isArbitraryCustom
            ? surface === 'reader'
              ? 'border-current ring-2 ring-current/35'
              : 'border-primary ring-2 ring-primary/30'
            : surface === 'reader'
              ? 'border-current/25 bg-current/8 text-current hover:bg-current/14'
              : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
        )}
      >
        <Palette
          className={cn(
            'pointer-events-none size-3.5 shrink-0',
            isArbitraryCustom
              ? isLightHexColor(normalizedCustom)
                ? 'text-neutral-900'
                : 'text-white'
              : undefined,
          )}
          aria-hidden="true"
        />
        <input
          type="color"
          disabled={disabled}
          aria-label={t('reader.footer.fontColorCustom')}
          value={normalizedCustom ?? swatch.fg}
          onChange={(event) => {
            const next = normalizeCustomFontColor(event.target.value)
            if (next) onChange(next)
          }}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  )
}
