import { useChat } from '@ai-sdk/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Sparkles, Square } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import { toast } from 'sonner'
import { api, type Settings } from '../api'
import { hasAiCredentials } from '../ai/provider'
import { loadSelectionHistory, saveSelectionHistory, selectionHistoryKey } from '../ai/selectionHistory'
import { conversationNote, selectionTransport, type ReadingSource, type SelectionMessage } from '../ai/selectionAgent'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

type Props = {
  bookId: string
  source: ReadingSource
  settings: Settings
  mobile?: boolean
  onClose: () => void
  onGo: (locator: string) => void
  onSaved: () => Promise<void>
}

export function ReaderAiPanel(props: Props) {
  return (
    <Sheet open onOpenChange={(open) => { if (!open) props.onClose() }}>
      <SheetContent
        className={cn(
          props.mobile
            ? 'reader-nav-sheet reader-nav-sheet-mobile rounded-t-2xl'
            : 'data-[side=right]:w-full data-[side=right]:sm:max-w-lg',
        )}
        side={props.mobile ? 'bottom' : 'right'}
      >
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            阅读助手
          </SheetTitle>
          <SheetDescription>{props.source.bookTitle} · {props.source.chapter || '选中原文'}</SheetDescription>
        </SheetHeader>
        {hasAiCredentials(props.settings) ? <SelectionChat {...props} /> : (
          <p className="px-4 text-sm text-muted-foreground">请先在桌面设置中配置 AI，手机可以通过设备配对获取配置。关闭此面板可继续阅读。</p>
        )}
      </SheetContent>
    </Sheet>
  )
}

function SelectionChat({ bookId, source, settings, onGo, onSaved }: Props) {
  const [input, setInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedSignature, setSavedSignature] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const historyKey = selectionHistoryKey(bookId, source.locator)
  const [history] = useState(() => loadSelectionHistory(localStorage, historyKey))
  const transport = useMemo(() => selectionTransport(settings, source), [settings.aiEndpoint, settings.aiKey, settings.aiModel, source])
  const { messages, sendMessage, status, stop, error, regenerate } = useChat<SelectionMessage>({ transport, messages: history })
  const busy = status === 'submitted' || status === 'streaming'

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, status])

  useEffect(() => {
    if (busy) return
    try { saveSelectionHistory(localStorage, historyKey, messages) }
    catch { toast.error('本机对话存储已满，请将重要回答保存为笔记') }
  }, [busy, historyKey, messages])

  const hasAnswer = messages.some((message) => message.role === 'assistant' && message.parts.some((part) => part.type === 'text' && part.text.trim()))
  const signature = conversationNote(messages)
  const submit = (text: string) => {
    if (!text.trim() || busy) return
    setInput('')
    void sendMessage({ text: text.trim() })
  }
  const visitSource = () => onGo(source.locator)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
      <div className="rounded-lg border bg-muted/30 p-3 text-xs">
        <blockquote className="max-h-28 overflow-y-auto border-s-2 border-primary/60 ps-2.5 whitespace-pre-wrap font-serif leading-relaxed">
          {source.quote}
        </blockquote>
        <Button size="xs" variant="link" className="mt-1 h-auto p-0" onClick={visitSource}>回到原文</Button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        仅将选中原文与本次对话发送给已配置的 AI 服务。对话保存在本机，重新选中同一段落可继续；保存为笔记后可随书库同步。
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="rounded-full text-xs" disabled={busy} onClick={() => submit('请解释这段原文的含义，并引用原文。')}>解释</Button>
        <Button size="sm" variant="outline" className="rounded-full text-xs" disabled={busy} onClick={() => submit('请将这段原文翻译成中文；若原文已经是中文，则翻译成英文。请保留原意。')}>翻译</Button>
        <Button size="sm" variant="outline" className="rounded-full text-xs" disabled={busy} onClick={() => submit('请概括这段原文的要点，明确区分原文与推断。')}>概括</Button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" aria-label="阅读对话">
        {messages.map((message, msgIdx) => {
          const isUser = message.role === 'user'
          const isLastAssistant = !isUser && msgIdx === messages.length - 1 && busy
          return (
            <article key={message.id} className={cn('flex flex-col', isUser ? 'items-end' : 'items-start')}>
              <div
                className={cn(
                  'max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs',
                  isUser
                    ? 'rounded-br-xs bg-primary text-primary-foreground'
                    : 'rounded-bl-xs border border-border/80 bg-card text-card-foreground',
                )}
              >
                {message.parts.map((part, index) => part.type === 'text' ? (
                  isUser ? (
                    <p key={index} className="whitespace-pre-wrap leading-relaxed">{part.text}</p>
                  ) : (
                    <div
                      key={index}
                      className="break-words text-sm leading-relaxed space-y-1.5 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_p]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-primary/60 [&_blockquote]:pl-2.5 [&_blockquote]:text-muted-foreground"
                    >
                      <ReactMarkdown components={{
                        img: ({ alt }) => <span>{alt || '图片'}</span>,
                        a: ({ href, children }) => href === '#source'
                          ? <button type="button" className="text-primary underline cursor-pointer" onClick={visitSource}>{children}</button>
                          : <span>{children}</span>,
                      }}>
                        {part.text}
                      </ReactMarkdown>
                      {isLastAssistant ? (
                        <span className="ml-1 inline-block size-1.5 animate-ping rounded-full bg-primary" />
                      ) : null}
                    </div>
                  )
                ) : null)}
              </div>
            </article>
          )
        })}
        {error ? (
          <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-destructive/10 p-2.5 text-xs text-destructive">
            <span className="break-words">{error.message}</span>
            <Button size="xs" variant="outline" disabled={busy} onClick={() => void regenerate()}>重试</Button>
          </div>
        ) : null}
        <div ref={bottomRef} />
      </div>
      <form
        className="flex items-end gap-2 rounded-2xl border border-border/60 bg-card/90 p-1.5 shadow-2xs transition-all focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/15"
        onSubmit={(event) => {
          event.preventDefault()
          submit(input)
        }}
      >
        <Textarea
          aria-label="追问选中原文"
          rows={1}
          className="min-h-9 max-h-28 resize-none border-0 bg-transparent px-2.5 py-1.5 text-sm shadow-none focus-visible:ring-0"
          value={input}
          disabled={busy}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              submit(input)
            }
          }}
          placeholder="继续追问这段原文…"
        />
        {busy ? (
          <Button type="button" variant="outline" size="icon-sm" className="shrink-0 rounded-full" onClick={() => void stop()} aria-label="停止生成">
            <Square className="size-3.5 fill-current text-destructive" />
          </Button>
        ) : (
          <Button type="submit" size="icon-sm" className="shrink-0 rounded-full" disabled={!input.trim()} aria-label="发送">
            <ArrowUp className="size-4" />
          </Button>
        )}
      </form>
      <Button
        variant="outline"
        size="sm"
        disabled={busy || saving || !hasAnswer || savedSignature === signature}
        onClick={() => {
          setSaving(true)
          void api.createExcerpt({
            bookId, locator: source.locator, quote: source.quote, note: signature,
            color: '#488bc2', chapter: source.excerptChapter,
          })
            .then(async () => { setSavedSignature(signature); toast.success('对话已保存到书摘笔记'); await onSaved() })
            .catch((cause) => toast.error(String(cause))).finally(() => setSaving(false))
        }}
      >
        {saving ? '保存中…' : savedSignature === signature ? '已保存为笔记' : '将对话保存为笔记'}
      </Button>
    </div>
  )
}
