import { memo, useMemo, useState } from 'react'
import {
  AudioLines,
  Check,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Timer,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n'
import {
  baseLangOf,
  formatSleepTimerRemaining,
  TTS_RATE_MAX,
  TTS_RATE_MIN,
  TTS_RATE_STEP,
  type SleepTimerMode,
  type TtsVoice,
} from './ttsPreferences'
import type { TtsStatus } from './useReaderTts'

const SPEED_PRESETS = [0.8, 1.0, 1.2, 1.5, 1.8, 2.0] as const

type Props = {
  mobile: boolean
  status: TtsStatus
  rate: number
  voices: readonly TtsVoice[]
  voiceId: string | null
  detectedLang: string
  sleepTimer: SleepTimerMode
  sleepRemainingSeconds: number | null
  onToggle: () => void
  onPrev: () => void
  onNext: () => void
  onStop: () => void
  onRateChange: (rate: number) => void
  onSelectVoice: (voiceId: string) => void
  onSleepTimerChange: (mode: SleepTimerMode) => void
}

export const ReaderTtsBar = memo(function ReaderTtsBar({
  mobile,
  status,
  rate,
  voices,
  voiceId,
  detectedLang,
  sleepTimer,
  sleepRemainingSeconds,
  onToggle,
  onPrev,
  onNext,
  onStop,
  onRateChange,
  onSelectVoice,
  onSleepTimerChange,
}: Props) {
  const { t } = useI18n()
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [timerOpen, setTimerOpen] = useState(false)

  const playing = status === 'playing'
  const targetBaseLang = baseLangOf(detectedLang)

  const sortedVoices = useMemo(() => {
    return [...voices].sort((a, b) => {
      const aMatch = baseLangOf(a.lang) === targetBaseLang ? 0 : 1
      const bMatch = baseLangOf(b.lang) === targetBaseLang ? 0 : 1
      if (aMatch !== bMatch) return aMatch - bMatch
      if (a.local !== b.local) return a.local ? -1 : 1
      return a.name.localeCompare(b.name)
    })
  }, [targetBaseLang, voices])

  const iconBtnClass = cn(
    'rounded-full text-current hover:bg-current/10 hover:text-current active:bg-current/15',
    mobile ? 'size-10' : 'size-9',
  )
  const dividerClass = cn(
    'my-auto bg-current/15 data-vertical:self-center',
    mobile ? 'h-5' : 'h-4',
  )

  const sleepOptions: ReadonlyArray<{ mode: SleepTimerMode; label: string }> = [
    { mode: 'off', label: t('reader.tts.sleepOff') },
    { mode: '15', label: t('reader.tts.sleepMinutes', { minutes: 15 }) },
    { mode: '30', label: t('reader.tts.sleepMinutes', { minutes: 30 }) },
    { mode: '60', label: t('reader.tts.sleepMinutes', { minutes: 60 }) },
    { mode: 'chapter', label: t('reader.tts.sleepEndOfChapter') },
  ]

  return (
    <div
      className="reader-search-nav absolute left-1/2 z-12 flex max-w-[calc(100%-1.25rem)] -translate-x-1/2 items-center"
      role="region"
      aria-label={t('reader.tts.controlsAria')}
    >
      <div className="reader-chrome-surface flex items-center gap-0.5 rounded-full border p-1 shadow-[0_12px_30px_-10px_rgba(20,16,10,0.28)]">
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className={iconBtnClass}
          aria-label={t('reader.tts.prevSentence')}
          title={t('reader.tts.prevSentence')}
          onClick={onPrev}
        >
          <SkipBack className="size-4" />
        </Button>

        <Button
          type="button"
          variant="default"
          size="icon-lg"
          className={cn('rounded-full shadow-xs', mobile ? 'size-10' : 'size-9')}
          aria-label={playing ? t('reader.tts.pause') : t('reader.tts.play')}
          title={playing ? t('reader.tts.pause') : t('reader.tts.play')}
          onClick={onToggle}
        >
          {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-[0.5px]" />}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className={iconBtnClass}
          aria-label={t('reader.tts.nextSentence')}
          title={t('reader.tts.nextSentence')}
          onClick={onNext}
        >
          <SkipForward className="size-4" />
        </Button>

        <Separator orientation="vertical" className={dividerClass} />

        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                'rounded-full font-mono text-xs font-medium tabular-nums text-current hover:bg-current/10 hover:text-current',
                mobile ? 'h-10 px-2.5' : 'h-9 px-2.5',
              )}
              aria-label={t('reader.tts.speed')}
              title={t('reader.tts.speed')}
            >
              {rate.toFixed(1)}x
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" align="center" sideOffset={10} className="w-64 p-3">
            <div className="grid gap-3">
              <div className="flex items-center justify-between text-xs font-medium">
                <span>{t('reader.tts.speed')}</span>
                <span className="font-mono tabular-nums text-muted-foreground">{rate.toFixed(1)}x</span>
              </div>
              <Slider
                min={TTS_RATE_MIN}
                max={TTS_RATE_MAX}
                step={TTS_RATE_STEP}
                value={[rate]}
                thumbLabel={t('reader.tts.speed')}
                onValueChange={([value]) => onRateChange(value)}
              />
              <div className="grid grid-cols-3 gap-1">
                {SPEED_PRESETS.map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="xs"
                    variant={Math.abs(rate - preset) < 0.05 ? 'default' : 'outline'}
                    className="font-mono tabular-nums"
                    onClick={() => onRateChange(preset)}
                  >
                    {preset.toFixed(1)}x
                  </Button>
                ))}
              </div>
            </div>
          </PopoverContent>
        </Popover>

        {sortedVoices.length > 0 ? (
          <Popover open={voiceOpen} onOpenChange={setVoiceOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-lg"
                className={iconBtnClass}
                aria-label={t('reader.tts.voice')}
                title={t('reader.tts.voice')}
              >
                <AudioLines className="size-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent side="top" align="center" sideOffset={10} className="w-72 p-2">
              <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                {t('reader.tts.voice')}
              </p>
              <ScrollArea className="h-60">
                <div className="grid gap-0.5 pr-2">
                  {sortedVoices.map((voice) => {
                    const selected = voice.id === voiceId
                    return (
                      <Button
                        key={voice.id}
                        type="button"
                        variant="ghost"
                        size="sm"
                        className={cn(
                          'h-auto justify-between gap-2 rounded-lg px-2 py-1.5 text-left font-normal',
                          selected && 'bg-accent text-accent-foreground',
                        )}
                        onClick={() => {
                          onSelectVoice(voice.id)
                          setVoiceOpen(false)
                        }}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium">{voice.name}</span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {voice.lang}
                            {voice.quality === 'premium' || voice.quality === 'enhanced'
                              ? ` · ${t('reader.tts.voiceEnhanced')}`
                              : ''}
                          </span>
                        </span>
                        {selected ? <Check className="size-3.5 shrink-0 text-primary" /> : null}
                      </Button>
                    )
                  })}
                </div>
              </ScrollArea>
            </PopoverContent>
          </Popover>
        ) : null}

        <Popover open={timerOpen} onOpenChange={setTimerOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size={sleepTimer !== 'off' ? 'sm' : 'icon-lg'}
              className={cn(
                'rounded-full text-current hover:bg-current/10 hover:text-current active:bg-current/15',
                sleepTimer !== 'off'
                  ? mobile
                    ? 'h-10 gap-1 px-2.5 text-primary'
                    : 'h-9 gap-1 px-2.5 text-primary'
                  : mobile
                    ? 'size-10'
                    : 'size-9',
              )}
              aria-label={t('reader.tts.sleepTimer')}
              title={t('reader.tts.sleepTimer')}
            >
              <Timer className="size-4 shrink-0" />
              {sleepTimer !== 'off' ? (
                <span className="font-mono text-[11px] font-medium tabular-nums">
                  {sleepTimer === 'chapter'
                    ? t('reader.tts.sleepChapterShort')
                    : sleepRemainingSeconds !== null
                      ? formatSleepTimerRemaining(sleepRemainingSeconds)
                      : `${sleepTimer}m`}
                </span>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" sideOffset={10} className="w-48 p-1.5">
            <p className="px-2 py-1 text-xs font-medium text-muted-foreground">
              {t('reader.tts.sleepTimer')}
            </p>
            <div className="grid gap-0.5">
              {sleepOptions.map((option) => {
                const selected = sleepTimer === option.mode
                return (
                  <Button
                    key={option.mode}
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={cn(
                      'justify-between rounded-lg px-2 text-xs font-normal',
                      selected && 'bg-accent font-medium text-accent-foreground',
                    )}
                    onClick={() => {
                      onSleepTimerChange(option.mode)
                      setTimerOpen(false)
                    }}
                  >
                    <span>{option.label}</span>
                    {selected ? <Check className="size-3.5 text-primary" /> : null}
                  </Button>
                )
              })}
            </div>
          </PopoverContent>
        </Popover>

        <Separator orientation="vertical" className={dividerClass} />

        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className={iconBtnClass}
          aria-label={t('reader.tts.stop')}
          title={t('reader.tts.stop')}
          onClick={onStop}
        >
          <X className="size-4 opacity-80" />
        </Button>
      </div>
    </div>
  )
})
