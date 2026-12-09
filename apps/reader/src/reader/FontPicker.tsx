import { useEffect } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n'
import { READING_FONTS, resolveFont } from './fonts'
import { mountReadingFont } from './fontLoader'

type Props = {
  value?: string
  fontWeight?: number
  onChange: (fontFamily: string) => void
  className?: string
}

export function FontPicker({ value, fontWeight = 500, onChange, className }: Props) {
  useI18n()
  const current = resolveFont(value).id

  useEffect(() => {
    let cancelled = false
    const bundled = READING_FONTS.filter((font) => font.files.length)
    const rest = bundled.filter((font) => font.id !== current)
    const load = async () => {
      await mountReadingFont(document, current, fontWeight).catch(() => undefined)
      for (const font of rest) {
        if (cancelled) return
        await mountReadingFont(document, font.id, fontWeight).catch(() => undefined)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [current, fontWeight])

  return (
    <div className={cn('grid grid-cols-2 gap-2', className)}>
      {READING_FONTS.map((font) => {
        const selected = current === font.id
        return (
          <button
            key={font.id}
            type="button"
            aria-pressed={selected}
            className={cn(
              'relative rounded-lg border px-3 py-2 text-left transition-all',
              selected
                ? 'border-primary bg-primary/8 ring-1 ring-primary/25'
                : 'border-border/80 bg-background/60 hover:border-border hover:bg-muted/60',
            )}
            style={font.family ? { fontFamily: `"${font.family}", ${font.stack}` } : undefined}
            onClick={() => onChange(font.id)}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="truncate text-sm leading-tight font-medium text-foreground">
                {font.label}
              </span>
              {selected && (
                <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              )}
            </div>
            <span
              className="mt-1 block truncate text-xs text-muted-foreground"
              style={{ fontWeight }}
            >
              {font.sample}
            </span>
          </button>
        )
      })}
    </div>
  )
}
