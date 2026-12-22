import { useEffect } from 'react'
import { Check, Loader2, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n'
import { useCustomFontActions } from './customFonts'
import { mountReadingFont } from './fontLoader'
import { READING_FONTS, resolveFont } from './fonts'

type Props = {
  value?: string
  fontWeight?: number
  onChange: (fontFamily: string) => void
  className?: string
}

export function FontPicker({ value, fontWeight = 500, onChange, className }: Props) {
  const { t } = useI18n()
  const current = resolveFont(value).id
  const {
    readingFonts: customFonts,
    busy,
    accept,
    fileInputRef,
    openFilePicker,
    onFileInputChange,
    removeFont,
  } = useCustomFontActions({
    currentFontId: current,
    onSelectFont: onChange,
  })

  useEffect(() => {
    let cancelled = false
    const bundled = [...READING_FONTS, ...customFonts].filter((font) => font.files.length)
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
  }, [current, customFonts, fontWeight])

  return (
    <div className={cn('grid gap-3', className)}>
      <div className="grid grid-cols-2 gap-2">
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

      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs opacity-65">{t('settings.reading.customFontsGroup')}</span>
          <Input
            ref={fileInputRef}
            type="file"
            accept={accept}
            disabled={busy}
            className="hidden"
            aria-label={t('settings.reading.importFontButton')}
            onChange={onFileInputChange}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy}
            onClick={openFilePicker}
          >
            {busy ? <Loader2 className="size-3 animate-spin" /> : <Upload className="size-3" />}
            {busy ? t('settings.reading.importingFontButton') : t('settings.reading.importFontButton')}
          </Button>
        </div>

        {customFonts.length > 0 ? (
          <div className="grid grid-cols-2 gap-2">
            {customFonts.map((font) => {
              const selected = current === font.id
              return (
                <div key={font.id} className="relative">
                  <button
                    type="button"
                    aria-pressed={selected}
                    className={cn(
                      'w-full rounded-lg border px-3 py-2 pr-8 text-left transition-all',
                      selected
                        ? 'border-primary bg-primary/8 ring-1 ring-primary/25'
                        : 'border-border/80 bg-background/60 hover:border-border hover:bg-muted/60',
                    )}
                    style={{ fontFamily: `"${font.family}", ${font.stack}` }}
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={busy}
                    className="absolute top-1.5 right-1.5 text-muted-foreground hover:text-destructive"
                    aria-label={t('settings.reading.deleteCustomFontAria', { name: font.label })}
                    onClick={() => removeFont({ id: font.id, name: font.label })}
                  >
                    <Trash2 className="size-3" />
                  </Button>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-[11px] opacity-55">{t('settings.reading.customFontsEmptyHint')}</p>
        )}
      </div>
    </div>
  )
}
