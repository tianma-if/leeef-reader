import { useId, useState, type ReactNode } from 'react'
import { Eye, EyeOff, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n'

export function SettingGroup({
  title,
  description,
  action,
  children,
  className,
}: {
  title?: string
  description?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('grid gap-2', className)}>
      {(title || description || action) && (
        <div className="flex flex-wrap items-end justify-between gap-2 px-1">
          <div className="min-w-0">
            {title && (
              <h3 className="text-xs font-normal leading-5 text-muted-foreground">{title}</h3>
            )}
            {description && (
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground/80">
                {description}
              </p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className="divide-y divide-border/45 overflow-hidden rounded-xl border border-border/80 bg-card">
        {children}
      </div>
    </section>
  )
}

export function SettingRow({
  title,
  description,
  icon,
  htmlFor,
  children,
  vertical = false,
  className,
}: {
  title: string
  description?: string
  icon?: ReactNode
  htmlFor?: string
  children: ReactNode
  vertical?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'px-4 py-3',
        vertical
          ? 'space-y-3'
          : 'flex min-h-15 flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4',
        className,
      )}
    >
      <div className={cn('flex min-w-0 gap-3', description ? 'items-start' : 'items-center')}>
        {icon && (
          <span
            aria-hidden="true"
            className={cn(
              'flex size-4 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4',
              description && 'mt-0.5',
            )}
          >
            {icon}
          </span>
        )}
        <div className="min-w-0">
          {htmlFor ? (
            <Label htmlFor={htmlFor} className="text-[13px] font-normal leading-5 text-foreground">
              {title}
            </Label>
          ) : (
            <div className="text-[13px] font-normal leading-5 text-foreground">{title}</div>
          )}
          {description && (
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
          )}
        </div>
      </div>
      <div className={cn(vertical ? 'w-full' : 'w-full shrink-0 sm:w-auto')}>{children}</div>
    </div>
  )
}

export function SettingSwitchRow({
  title,
  description,
  icon,
  checked,
  disabled,
  onChange,
}: {
  title: string
  description?: string
  icon?: ReactNode
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <div className="flex min-h-15 items-center justify-between gap-4 px-4 py-3">
      <label
        htmlFor={id}
        className={cn(
          'flex min-w-0 flex-1 cursor-pointer gap-3',
          description ? 'items-start' : 'items-center',
        )}
      >
        {icon && (
          <span
            aria-hidden="true"
            className={cn(
              'flex size-4 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4',
              description && 'mt-0.5',
            )}
          >
            {icon}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-normal leading-5 text-foreground">{title}</span>
          {description && (
            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
              {description}
            </span>
          )}
        </span>
      </label>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  )
}

type SegmentedOption<Value extends string | number> = {
  value: Value
  label: string
  icon?: ReactNode
}

export function SettingSegmented<Value extends string | number>({
  options,
  value,
  onChange,
  disabled,
  ariaLabel,
  className,
}: {
  options: readonly SegmentedOption<Value>[]
  value: Value
  onChange: (value: Value) => void
  disabled?: boolean
  ariaLabel?: string
  className?: string
}) {
  const activeIndex = options.findIndex((opt) => opt.value === value)
  const encoded = activeIndex >= 0 ? String(activeIndex) : ''
  return (
    <ToggleGroup
      type="single"
      size="sm"
      spacing={1}
      disabled={disabled}
      aria-label={ariaLabel}
      value={encoded}
      onValueChange={(next) => {
        if (!next) return
        const matched = options[Number(next)]
        if (matched) onChange(matched.value)
      }}
      className={cn(
        'inline-flex w-full gap-0.5 rounded-lg bg-muted/80 p-0.5 sm:w-auto',
        className,
      )}
    >
      {options.map((option, index) => (
        <ToggleGroupItem
          key={String(index)}
          value={String(index)}
          className={cn(
            'h-8 flex-1 rounded-md px-2.5 text-xs font-normal text-muted-foreground transition-all',
            'hover:bg-transparent hover:text-foreground',
            'aria-pressed:bg-card data-[state=on]:bg-card data-[state=on]:font-normal data-[state=on]:text-foreground data-[state=on]:shadow-2xs',
            'dark:aria-pressed:bg-background dark:data-[state=on]:bg-background',
          )}
        >
          {option.icon}
          <span>{option.label}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

export function SettingSliderRow({
  title,
  description,
  icon,
  value,
  valueLabel,
  min,
  max,
  step = 1,
  defaultValue,
  onChange,
}: {
  title: string
  description?: string
  icon?: ReactNode
  value: number
  valueLabel: string
  min: number
  max: number
  step?: number
  defaultValue?: number
  onChange: (value: number) => void
}) {
  const { t } = useI18n()
  const isModified = defaultValue !== undefined && Math.abs(value - defaultValue) > 1e-6
  return (
    <div className="flex min-h-15 flex-col justify-center gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className={cn('flex min-w-0 gap-3', description ? 'items-start' : 'items-center')}>
        {icon && (
          <span
            aria-hidden="true"
            className={cn(
              'flex size-4 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4',
              description && 'mt-0.5',
            )}
          >
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <div className="text-[13px] font-normal leading-5 text-foreground">{title}</div>
          {description && (
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
          )}
        </div>
      </div>
      <div className="flex w-full shrink-0 items-center gap-2.5 sm:w-72">
        <Slider
          thumbLabel={title}
          min={min}
          max={max}
          step={step}
          value={[value]}
          onValueChange={([next]) => onChange(next)}
          className="flex-1"
        />
        {isModified && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0 text-muted-foreground hover:text-foreground"
            aria-label={t('settings.controls.resetValueAria', { title })}
            title={t('settings.controls.resetTitle')}
            onClick={() => onChange(defaultValue)}
          >
            <RotateCcw className="size-3" />
          </Button>
        )}
        <span className="w-12 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
          {valueLabel}
        </span>
      </div>
    </div>
  )
}

export function PasswordInput({
  value,
  onChange,
  placeholder,
  id,
  disabled,
  autoComplete,
  className,
}: {
  value: string
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void
  placeholder?: string
  id?: string
  disabled?: boolean
  autoComplete?: string
  className?: string
}) {
  const { t } = useI18n()
  const [show, setShow] = useState(false)
  return (
    <div className="relative flex items-center">
      <Input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete={autoComplete}
        className={cn('h-9 bg-card pr-9 dark:bg-input/30', className)}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        disabled={disabled}
        className="absolute right-1 text-muted-foreground hover:bg-transparent hover:text-foreground"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? t('settings.controls.hidePassword') : t('settings.controls.showPassword')}
        title={show ? t('settings.controls.hidePassword') : t('settings.controls.showPassword')}
      >
        {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
      </Button>
    </div>
  )
}

type Choice<Value> = {
  value: Value
  label: string
  description?: string
}

export function SettingChoices<Value extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled,
  layout = 'segments',
}: {
  label: string
  options: readonly Choice<Value>[]
  value: Value
  onChange: (value: Value) => void
  disabled?: boolean
  layout?: 'segments' | 'list'
}) {
  const name = useId()
  if (layout === 'segments') {
    return (
      <div className="space-y-2">
        <div className="text-xs font-normal text-muted-foreground">{label}</div>
        <SettingSegmented
          ariaLabel={label}
          options={options}
          value={value}
          onChange={onChange}
          disabled={disabled}
          className="w-full sm:w-full"
        />
      </div>
    )
  }

  return (
    <fieldset disabled={disabled} className="min-w-0 disabled:opacity-60">
      <legend className="mb-2 text-[13px] font-normal text-foreground">{label}</legend>
      <div className="grid gap-2">
        {options.map((option) => (
          <label key={String(option.value)} className="relative min-w-0">
            <input
              className="peer sr-only"
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span
              className={cn(
                'flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-border/80 bg-card px-3 py-2 text-[13px] text-muted-foreground transition-colors',
                'hover:bg-muted/50 peer-checked:border-primary peer-checked:bg-primary/5 peer-checked:text-foreground',
                'peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background peer-disabled:cursor-default',
              )}
            >
              <span
                aria-hidden="true"
                className="grid size-4 shrink-0 place-items-center rounded-full border border-current"
              >
                {value === option.value && <span className="size-2 rounded-full bg-primary" />}
              </span>
              <span className="min-w-0 break-words">
                <span className="block">{option.label}</span>
                {option.description && (
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                    {option.description}
                  </span>
                )}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
