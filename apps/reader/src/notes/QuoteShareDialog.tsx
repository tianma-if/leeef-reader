import { useState } from 'react'
import { Check, Copy, Download, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

export type QuoteCardData = {
  quote: string
  note?: string | null
  bookTitle: string
  author?: string | null
  chapter?: string | null
  color?: string
}

type CardThemeId = 'paper' | 'forest' | 'night'

const CARD_THEMES: Record<
  CardThemeId,
  {
    label: string
    bg: string
    fg: string
    muted: string
    border: string
    accent: string
    noteBg: string
  }
> = {
  paper: {
    label: '暖纸',
    bg: '#fbf7ef',
    fg: '#26231e',
    muted: '#7a7165',
    border: 'rgba(60, 48, 30, 0.12)',
    accent: '#c4a35a',
    noteBg: 'rgba(60, 48, 30, 0.045)',
  },
  forest: {
    label: '松烟',
    bg: '#24352b',
    fg: '#f5f1e8',
    muted: '#b9c4ba',
    border: 'rgba(245, 241, 232, 0.14)',
    accent: '#d4b36a',
    noteBg: 'rgba(255, 255, 255, 0.07)',
  },
  night: {
    label: '墨夜',
    bg: '#191918',
    fg: '#ede9df',
    muted: '#9b958a',
    border: 'rgba(255, 255, 255, 0.12)',
    accent: '#d4b36a',
    noteBg: 'rgba(255, 255, 255, 0.06)',
  },
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = []
  for (const paragraph of text.split(/\r?\n/)) {
    if (!paragraph.trim()) {
      lines.push('')
      continue
    }
    let current = ''
    for (const ch of Array.from(paragraph)) {
      const candidate = current + ch
      if (ctx.measureText(candidate).width > maxWidth && current) {
        lines.push(current)
        current = ch
      } else {
        current = candidate
      }
    }
    if (current) lines.push(current)
  }
  return lines
}

async function renderQuoteCardBlob(
  data: QuoteCardData,
  themeId: CardThemeId,
): Promise<Blob> {
  await document.fonts.ready.catch(() => undefined)
  const theme = CARD_THEMES[themeId]
  const width = 960
  const padX = 88
  const padTop = 92
  const padBottom = 80
  const contentWidth = width - padX * 2
  const serifStack = '"Noto Serif SC", "Songti SC", "STSong", Georgia, serif'
  const sansStack = '"Geist Variable", -apple-system, "PingFang SC", sans-serif'

  const measureCanvas = document.createElement('canvas')
  const mctx = measureCanvas.getContext('2d')
  if (!mctx) throw new Error('无法初始化画布')

  mctx.font = `500 34px ${serifStack}`
  const quoteLines = wrapText(mctx, data.quote.trim(), contentWidth - 28)
  const quoteLineHeight = 58
  const quoteHeight = quoteLines.length * quoteLineHeight

  const noteText = data.note?.trim() || ''
  mctx.font = `400 24px ${sansStack}`
  const noteLines = noteText ? wrapText(mctx, noteText, contentWidth - 48) : []
  const noteLineHeight = 38
  const noteBlockHeight = noteLines.length > 0 ? noteLines.length * noteLineHeight + 48 : 0

  const footerHeight = 96
  const height = Math.max(
    540,
    padTop + 44 + quoteHeight + (noteBlockHeight ? 36 + noteBlockHeight : 0) + 52 + footerHeight + padBottom,
  )

  const canvas = document.createElement('canvas')
  const dpr = 2
  canvas.width = width * dpr
  canvas.height = height * dpr
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建绘图上下文')
  ctx.scale(dpr, dpr)

  // Background
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, width, height)

  // Subtle inner editorial frame
  ctx.strokeStyle = theme.border
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(36, 36, width - 72, height - 72, 24)
  ctx.stroke()

  // Opening quote mark accent
  ctx.fillStyle = data.color || theme.accent
  ctx.font = `600 64px ${serifStack}`
  ctx.fillText('“', padX - 6, padTop + 18)

  // Quote accent bar & text
  let y = padTop + 56
  ctx.fillStyle = data.color || theme.accent
  ctx.beginPath()
  ctx.roundRect(padX, y - 24, 5, Math.max(40, quoteHeight - 12), 3)
  ctx.fill()

  ctx.fillStyle = theme.fg
  ctx.font = `500 34px ${serifStack}`
  for (const line of quoteLines) {
    ctx.fillText(line, padX + 28, y + 6)
    y += quoteLineHeight
  }

  // Personal note block
  if (noteLines.length > 0) {
    y += 28
    ctx.fillStyle = theme.noteBg
    ctx.beginPath()
    ctx.roundRect(padX, y, contentWidth, noteBlockHeight, 16)
    ctx.fill()

    ctx.fillStyle = theme.muted
    ctx.font = `400 24px ${sansStack}`
    let ny = y + 40
    for (const line of noteLines) {
      ctx.fillText(line, padX + 24, ny)
      ny += noteLineHeight
    }
    y += noteBlockHeight
  }

  // Footer divider & book attribution
  const footerTop = height - padBottom - footerHeight + 16
  ctx.strokeStyle = theme.border
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(padX, footerTop)
  ctx.lineTo(width - padX, footerTop)
  ctx.stroke()

  ctx.fillStyle = theme.fg
  ctx.font = `600 26px ${serifStack}`
  ctx.fillText(`《${data.bookTitle}》`, padX, footerTop + 44)

  const metaParts = [data.author, data.chapter].filter(Boolean)
  if (metaParts.length > 0) {
    ctx.fillStyle = theme.muted
    ctx.font = `400 20px ${sansStack}`
    ctx.fillText(metaParts.join(' · '), padX, footerTop + 76)
  }

  ctx.fillStyle = theme.muted
  ctx.font = `500 18px ${sansStack}`
  ctx.textAlign = 'right'
  ctx.fillText('Leeef Reader', width - padX, footerTop + 58)
  ctx.textAlign = 'left'

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('导出图片失败'))
    }, 'image/png')
  })
}

export function QuoteShareDialog({
  data,
  onClose,
}: {
  data: QuoteCardData | null
  onClose: () => void
}) {
  const [themeId, setThemeId] = useState<CardThemeId>('paper')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const theme = CARD_THEMES[themeId]

  const handleDownload = async () => {
    if (!data || busy) return
    setBusy(true)
    try {
      const blob = await renderQuoteCardBlob(data, themeId)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${data.bookTitle.replace(/[\\/:*?"<>|]/g, '_')}-书摘.png`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success('书摘卡片已保存')
    } catch (cause) {
      toast.error(`生成图片失败：${String(cause)}`)
    } finally {
      setBusy(false)
    }
  }

  const handleCopyImage = async () => {
    if (!data || busy) return
    setBusy(true)
    try {
      const blob = await renderQuoteCardBlob(data, themeId)
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        throw new Error('当前环境不支持直接复制图片，请点击保存 PNG')
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
      toast.success('已复制金句图片到剪贴板')
    } catch (cause) {
      toast.error(String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={Boolean(data)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading">
            <Share2 className="size-4 text-primary" />
            书摘金句卡
          </DialogTitle>
          <DialogDescription>选择纸面风格，保存或复制精美书摘图片。</DialogDescription>
        </DialogHeader>

        {data ? (
          <div className="space-y-4 py-1">
            {/* Theme Switcher */}
            <div className="flex items-center gap-2">
              {(Object.keys(CARD_THEMES) as CardThemeId[]).map((id) => {
                const swatch = CARD_THEMES[id]
                const active = themeId === id
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setThemeId(id)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-xs transition-all',
                      active
                        ? 'border-primary bg-primary/10 font-medium text-foreground'
                        : 'border-border/70 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span
                      className="size-3 rounded-full border border-black/15"
                      style={{ backgroundColor: swatch.bg }}
                    />
                    {swatch.label}
                  </button>
                )
              })}
            </div>

            {/* Live Editorial Card Preview */}
            <div
              className="max-h-[52vh] overflow-y-auto rounded-2xl p-6 shadow-md transition-colors duration-200"
              style={{
                backgroundColor: theme.bg,
                color: theme.fg,
                border: `1px solid ${theme.border}`,
              }}
            >
              <div
                className="rounded-xl p-5"
                style={{ border: `1px solid ${theme.border}` }}
              >
                <div
                  className="font-serif text-3xl leading-none select-none"
                  style={{ color: data.color || theme.accent }}
                >
                  “
                </div>
                <div className="mt-2 flex gap-3">
                  <span
                    className="my-1 w-[3px] shrink-0 rounded-full"
                    style={{ backgroundColor: data.color || theme.accent }}
                  />
                  <blockquote className="font-serif text-[15px] leading-[1.85] whitespace-pre-wrap break-words">
                    {data.quote}
                  </blockquote>
                </div>
                {data.note?.trim() ? (
                  <p
                    className="mt-3.5 rounded-lg px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words"
                    style={{ backgroundColor: theme.noteBg, color: theme.muted }}
                  >
                    {data.note.trim()}
                  </p>
                ) : null}
                <div
                  className="mt-5 flex items-end justify-between gap-3 pt-3.5"
                  style={{ borderTop: `1px solid ${theme.border}` }}
                >
                  <div className="min-w-0">
                    <div className="font-serif truncate text-sm font-semibold">
                      《{data.bookTitle}》
                    </div>
                    {data.author || data.chapter ? (
                      <div className="mt-0.5 truncate text-[11px]" style={{ color: theme.muted }}>
                        {[data.author, data.chapter].filter(Boolean).join(' · ')}
                      </div>
                    ) : null}
                  </div>
                  <span
                    className="shrink-0 text-[10px] tracking-wider uppercase"
                    style={{ color: theme.muted }}
                  >
                    Leeef Reader
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void handleCopyImage()}>
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? '已复制' : '复制图片'}
          </Button>
          <Button type="button" disabled={busy} onClick={() => void handleDownload()}>
            <Download className="size-3.5" />
            保存 PNG
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
