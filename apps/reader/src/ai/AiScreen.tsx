import { useChat } from '@ai-sdk/react'
import { listen } from '@tauri-apps/api/event'
import {
  getToolName,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type DynamicToolUIPart,
  type ToolUIPart,
} from 'ai'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Bot, ChevronDown, RotateCcw, Sparkles, Square } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import { isMobile, type Settings } from '../api'
import { fetchSettings, readCachedSettings } from '../lib/settingsCache'
import { readCachedAiMessages, writeCachedAiMessages } from '../lib/runtimeCache'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { createLeeefTransport, type LeeefUIMessage } from './agent'
import { hasAiCredentials } from './provider'
import { TOOL_LABELS } from './tools'
import { t as translate, useI18n } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'

const SUGGESTED_PROMPTS = [
  {
    get title() {
      return translate('ai.suggested.inventoryTitle')
    },
    get prompt() {
      return translate('ai.suggested.inventoryPrompt')
    },
  },
  {
    get title() {
      return translate('ai.suggested.progressTitle')
    },
    get prompt() {
      return translate('ai.suggested.progressPrompt')
    },
  },
  {
    get title() {
      return translate('ai.suggested.excerptsTitle')
    },
    get prompt() {
      return translate('ai.suggested.excerptsPrompt')
    },
  },
]

type AiScreenProps = {
  onNavigateToSettings?: () => void
  inSheet?: boolean
}

export type AiAssistantSheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onNavigateToSettings?: () => void
}

function useCompactSheetViewport(): boolean {
  const [compact, setCompact] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 767px)').matches
      : isMobile(),
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(max-width: 767px)')
    const onChange = (event: MediaQueryListEvent) => setCompact(event.matches)
    setCompact(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  return compact
}

export function AiAssistantSheet({
  open,
  onOpenChange,
  onNavigateToSettings,
}: AiAssistantSheetProps) {
  const compact = useCompactSheetViewport()

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={compact ? 'bottom' : 'right'}
        className={cn(
          'gap-0 p-0',
          compact
            ? 'reader-nav-sheet reader-nav-sheet-mobile rounded-t-2xl'
            : 'data-[side=right]:w-full data-[side=right]:sm:max-w-lg',
        )}
      >
        <AiScreen
          inSheet
          onNavigateToSettings={() => {
            onOpenChange(false)
            onNavigateToSettings?.()
          }}
        />
      </SheetContent>
    </Sheet>
  )
}

export function AiScreen({ onNavigateToSettings, inSheet = false }: AiScreenProps) {
  const { t } = useI18n()
  const [settings, setSettings] = useState<Settings | null>(() => readCachedSettings())

  useEffect(() => {
    let active = true
    void fetchSettings()
      .then((next) => {
        if (active) setSettings(next)
      })
      .catch(() => undefined)
    let stop: (() => void) | undefined
    void listen('settings-synced', () => {
      void fetchSettings({ force: true })
        .then((next) => {
          if (active) setSettings(next)
        })
        .catch(() => undefined)
    }).then((unlisten) => {
      if (active) stop = unlisten
      else unlisten()
    })
    return () => {
      active = false
      stop?.()
    }
  }, [])

  if (settings == null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {inSheet ? (
          <SheetHeader className="border-b border-border/50 px-5 pt-4 pb-3 pr-12">
            <SheetTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              {t('ai.header.title')}
            </SheetTitle>
            <SheetDescription className="sr-only">{t('ai.sheet.chatDesc')}</SheetDescription>
          </SheetHeader>
        ) : null}
        <main
          aria-busy="true"
          aria-label={t('ai.loading.aria')}
          className={cn(
            'mx-auto w-full max-w-3xl space-y-5',
            inSheet ? 'px-5 py-5' : 'px-5 pt-5 pb-24 md:px-8 md:pb-6',
          )}
        >
          <Skeleton className="h-8 w-28 rounded-lg bg-muted/70" />
          <Skeleton className="h-32 w-full rounded-2xl bg-muted/50" />
          <Skeleton className="h-24 w-4/5 rounded-2xl bg-muted/40" />
        </main>
      </div>
    )
  }

  if (!hasAiCredentials(settings)) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {inSheet ? (
          <SheetHeader className="border-b border-border/50 px-5 pt-4 pb-3 pr-12">
            <SheetTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              {t('ai.header.title')}
            </SheetTitle>
            <SheetDescription className="sr-only">{t('ai.sheet.configureDesc')}</SheetDescription>
          </SheetHeader>
        ) : null}
        <main className="mx-auto flex flex-1 max-w-md flex-col items-center justify-center px-5 py-12 text-center">
          <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-muted/70 text-muted-foreground shadow-inner">
            <Bot className="size-8 stroke-[1.4]" />
          </div>
          <h2 className="font-heading mb-2 text-xl font-semibold tracking-tight">
            {t('ai.unconfigured.title')}
          </h2>
          <p className="mb-6 text-xs leading-relaxed text-muted-foreground">
            {isMobile() ? t('ai.unconfigured.descMobile') : t('ai.unconfigured.descDesktop')}
          </p>
          {onNavigateToSettings ? (
            <Button className="rounded-full px-5" onClick={onNavigateToSettings}>
              {t('ai.unconfigured.goToSettings')}
            </Button>
          ) : null}
        </main>
      </div>
    )
  }

  return <AiChat settings={settings} inSheet={inSheet} />
}

function AiChat({ settings, inSheet = false }: { settings: Settings; inSheet?: boolean }) {
  const { t, locale } = useI18n()
  const [input, setInput] = useState('')
  const [initialMessages] = useState(() => readCachedAiMessages())
  const bottomRef = useRef<HTMLDivElement>(null)
  const transport = useMemo(
    () => createLeeefTransport(settings),
    [settings.aiEndpoint, settings.aiKey, settings.aiModel, locale],
  )
  const { messages, setMessages, sendMessage, status, stop, error, addToolApprovalResponse } =
    useChat<LeeefUIMessage>({
      messages: initialMessages,
      transport,
      sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    })
  const busy = status === 'submitted' || status === 'streaming'

  useEffect(() => {
    writeCachedAiMessages(messages)
  }, [messages])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, status])

  const submit = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || busy) return
    setInput('')
    void sendMessage({ text: trimmed })
  }

  return (
    <main
      className={cn(
        'flex min-h-0 flex-1 flex-col',
        inSheet
          ? 'h-full'
          : 'mx-auto h-full w-full max-w-3xl px-5 pt-4 pb-24 md:px-8 md:pt-5 md:pb-5',
      )}
    >
      {inSheet ? (
        <SheetHeader className="flex-row items-center justify-between gap-2 border-b border-border/50 px-5 pt-4 pb-3 pr-12">
          <div className="flex min-w-0 items-center gap-2">
            <SheetTitle className="flex shrink-0 items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              {t('ai.header.title')}
            </SheetTitle>
            {settings.aiModel ? (
              <Badge
                variant="outline"
                className="max-w-36 truncate rounded-full border-border/60 bg-card/80 px-2 font-mono text-[10.5px] font-normal text-muted-foreground"
                title={settings.aiModel}
              >
                {settings.aiModel}
              </Badge>
            ) : null}
          </div>
          <SheetDescription className="sr-only">{t('ai.sheet.chatDesc')}</SheetDescription>
          {messages.length > 0 ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="shrink-0 rounded-full text-xs text-muted-foreground hover:text-foreground"
              disabled={busy}
              onClick={() => {
                setMessages([])
                writeCachedAiMessages([])
              }}
              title={t('ai.chat.newChatTitle')}
            >
              <RotateCcw className="size-3" />
              {t('ai.chat.newChatButton')}
            </Button>
          ) : null}
        </SheetHeader>
      ) : (
        <header className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-full bg-primary/12 text-primary">
              <Sparkles className="size-4" />
            </span>
            <h1 className="font-heading text-2xl font-semibold tracking-tight md:text-[1.75rem]">
              {t('ai.header.title')}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {settings.aiModel ? (
              <Badge
                variant="outline"
                className="rounded-full border-border/60 bg-card/80 px-2.5 font-mono text-[11px] font-normal text-muted-foreground"
              >
                {settings.aiModel}
              </Badge>
            ) : null}
            {messages.length > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="rounded-full text-xs text-muted-foreground hover:text-foreground"
                disabled={busy}
                onClick={() => {
                  setMessages([])
                  writeCachedAiMessages([])
                }}
                title={t('ai.chat.newChatTitle')}
              >
                <RotateCcw className="size-3.5" />
                {t('ai.chat.newChatButton')}
              </Button>
            ) : null}
          </div>
        </header>
      )}

      <div
        className={cn(
          'min-h-0 flex-1 space-y-4 overflow-y-auto',
          inSheet ? 'px-4 py-4' : 'mb-3 pr-1',
        )}
      >
        {messages.length === 0 ? (
          <div
            className={cn(
              'flex min-h-full flex-col items-center justify-center',
              inSheet ? 'py-6' : 'py-10',
            )}
          >
            <div className="mb-6 space-y-1.5 text-center">
              <h2
                className={cn(
                  'font-heading font-semibold tracking-tight',
                  inSheet ? 'text-lg' : 'text-xl',
                )}
              >
                {t('ai.chat.emptyTitle')}
              </h2>
              <p className="text-xs text-muted-foreground">{t('ai.chat.emptyDesc')}</p>
            </div>
            <div
              className={cn(
                'grid w-full gap-2.5',
                inSheet ? 'max-w-md grid-cols-1' : 'max-w-xl sm:grid-cols-3',
              )}
            >
              {SUGGESTED_PROMPTS.map((item) => (
                <button
                  key={item.prompt}
                  type="button"
                  onClick={() => submit(item.prompt)}
                  className="group cursor-pointer rounded-2xl border border-border/55 bg-card/85 p-3.5 text-left shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-xs"
                >
                  <div className="text-xs font-medium text-primary">{item.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-foreground/80">
                    {item.prompt}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((message, msgIdx) => {
          const isUser = message.role === 'user'
          const isLastAssistant =
            !isUser && msgIdx === messages.length - 1 && busy

          return (
            <article
              key={message.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm shadow-xs ${
                  isUser
                    ? 'bg-primary text-primary-foreground rounded-br-xs'
                    : 'bg-card border border-border/80 text-card-foreground rounded-bl-xs space-y-2'
                }`}
              >
                {message.parts.map((part, index) => {
                  if (part.type === 'text') {
                    if (isUser) {
                      return (
                        <p key={index} className="whitespace-pre-wrap leading-relaxed">
                          {part.text}
                        </p>
                      )
                    }
                    return (
                      <div
                        key={index}
                        className="max-w-none break-words text-sm leading-relaxed space-y-2 [&_p]:my-1.5 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:text-xs [&_pre]:bg-muted [&_pre]:p-2.5 [&_pre]:rounded-lg [&_pre]:overflow-x-auto [&_blockquote]:border-l-2 [&_blockquote]:border-primary/60 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground"
                      >
                        <ReactMarkdown>{part.text}</ReactMarkdown>
                        {isLastAssistant && (
                          <span className="inline-block size-1.5 rounded-full bg-primary animate-ping ml-1" />
                        )}
                      </div>
                    )
                  }
                  if (part.type === 'reasoning') {
                    return (
                      <div
                        key={index}
                        className="bg-muted/50 rounded-md p-2 text-xs text-muted-foreground font-mono leading-relaxed"
                      >
                        <span className="font-semibold block mb-0.5">
                          {t('ai.chat.reasoningHeading')}
                        </span>
                        {part.text}
                      </div>
                    )
                  }
                  if (isToolUIPart(part)) {
                    return (
                      <ToolCallCard
                        key={part.toolCallId}
                        part={part}
                        onApprove={(id) => addToolApprovalResponse({ id, approved: true })}
                        onDeny={(id) => addToolApprovalResponse({ id, approved: false })}
                      />
                    )
                  }
                  return null
                })}
              </div>
            </article>
          )
        })}

        {error ? (
          <div className="rounded-lg bg-destructive/10 p-3 text-destructive text-xs">
            {error.message}
          </div>
        ) : null}

        <div ref={bottomRef} />
      </div>

      <div className={cn(inSheet && 'px-4 pt-2 pb-4')}>
      <form
        className="rounded-2xl border border-black/[0.07] bg-card/85 p-2 shadow-[0_8px_24px_-12px_rgba(20,24,36,0.14),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-md transition-all focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/15 dark:border-white/[0.1] dark:bg-card/80 dark:shadow-[0_10px_28px_-12px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)]"
        onSubmit={(event) => {
          event.preventDefault()
          submit(input)
        }}
      >
        <Textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              submit(input)
            }
          }}
          rows={1}
          placeholder={t('ai.chat.inputPlaceholder')}
          disabled={busy}
          className="min-h-10 max-h-36 resize-none border-0 bg-transparent px-2.5 py-2 text-sm shadow-none focus-visible:ring-0"
        />
        <div className="flex items-center justify-between gap-2 px-1.5 pt-1">
          <span className="text-[11px] text-muted-foreground/75">
            {t('ai.chat.shortcutHint')}
          </span>
          {busy ? (
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              className="shrink-0 rounded-full"
              onClick={() => stop()}
              title={t('ai.chat.stopGeneration')}
              aria-label={t('ai.chat.stopGeneration')}
            >
              <Square className="size-3.5 fill-current text-destructive" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-sm"
              className="shrink-0 rounded-full"
              disabled={!input.trim()}
              title={t('ai.chat.send')}
              aria-label={t('ai.chat.send')}
            >
              <ArrowUp className="size-4" />
            </Button>
          )}
        </div>
      </form>
      </div>
    </main>
  )
}

function ToolCallCard({
  part,
  onApprove,
  onDeny,
}: {
  part: ToolUIPart | DynamicToolUIPart
  onApprove: (id: string) => void
  onDeny: (id: string) => void
}) {
  const { t } = useI18n()
  const name = getToolName(part)
  const label = TOOL_LABELS[name] ?? name
  const waiting =
    part.state === 'approval-requested' && part.approval.isAutomatic !== true
  const running = part.state === 'input-streaming' || part.state === 'input-available'
  const [open, setOpen] = useState(waiting)
  const hasDetails = part.input != null || part.state === 'output-available'

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="space-y-2 rounded-xl border border-border/50 bg-muted/45 px-3 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`size-1.5 rounded-full ${
              running
                ? 'animate-pulse bg-highlight-gold'
                : part.state === 'output-error'
                  ? 'bg-destructive'
                  : 'bg-primary'
            }`}
          />
          <span className="font-medium text-foreground/90">{label}</span>
          <span className="text-[11px] text-muted-foreground">{toolStateLabel(part)}</span>
        </div>
        {hasDetails ? (
          <CollapsibleTrigger asChild>
            <Button type="button" size="xs" variant="ghost" className="h-6 px-1.5 text-[11px] text-muted-foreground">
              {open ? t('ai.toolCard.collapseDetails') : t('ai.toolCard.viewDetails')}
              <ChevronDown className={`size-3 transition-transform ${open ? 'rotate-180' : ''}`} />
            </Button>
          </CollapsibleTrigger>
        ) : null}
      </div>
      <CollapsibleContent className="space-y-1.5">
        {part.input != null ? (
          <pre className="max-h-40 overflow-auto rounded bg-background/60 p-1.5 font-mono text-[11px] whitespace-pre-wrap text-muted-foreground">
            {formatJson(part.input)}
          </pre>
        ) : null}
        {part.state === 'output-available' ? (
          <pre className="max-h-48 overflow-auto rounded bg-background/60 p-1.5 font-mono text-[11px] whitespace-pre-wrap">
            {formatJson(part.output)}
          </pre>
        ) : null}
      </CollapsibleContent>
      {part.state === 'output-error' ? (
        <p className="text-destructive text-xs">{translateBackendMessage(part.errorText)}</p>
      ) : null}
      {part.state === 'output-denied' ? (
        <p className="text-muted-foreground text-xs">
          {part.approval.reason
            ? t('ai.toolCard.deniedWithReason', { reason: part.approval.reason })
            : t('ai.toolCard.denied')}
        </p>
      ) : null}
      {waiting ? (
        <div className="flex gap-2 pt-1">
          <Button size="xs" onClick={() => onApprove(part.approval.id)}>
            {t('ai.toolCard.approve')}
          </Button>
          <Button size="xs" variant="outline" onClick={() => onDeny(part.approval.id)}>
            {t('ai.toolCard.deny')}
          </Button>
        </div>
      ) : null}
    </Collapsible>
  )
}

function toolStateLabel(part: ToolUIPart | DynamicToolUIPart): string {
  switch (part.state) {
    case 'input-streaming':
      return translate('ai.toolState.preparing')
    case 'input-available':
      return translate('ai.toolState.executing')
    case 'approval-requested':
      return part.approval.isAutomatic
        ? translate('ai.toolState.autoApproved')
        : translate('ai.toolState.waitingApproval')
    case 'approval-responded':
      return part.approval.approved
        ? translate('ai.toolState.approved')
        : translate('ai.toolState.denied')
    case 'output-available':
      return translate('ai.toolState.completed')
    case 'output-error':
      return translate('ai.toolState.failed')
    case 'output-denied':
      return translate('ai.toolState.denied')
  }
}

function formatJson(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}
