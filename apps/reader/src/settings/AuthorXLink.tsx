import { useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { ExternalLink, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { isTauriRuntime } from '../api'
import { t as defaultTranslate, useI18n } from '../i18n'

export const AUTHOR_X_HANDLE = '@tianma_if'
export const AUTHOR_X_URL = 'https://x.com/tianma_if'

export function XMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

function authorXErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  const text = String(error ?? '').trim()
  return text || 'Unknown error'
}

export async function openAuthorX(): Promise<boolean> {
  try {
    if (isTauriRuntime()) {
      await openUrl(AUTHOR_X_URL)
    } else if (typeof window !== 'undefined') {
      window.open(AUTHOR_X_URL, '_blank', 'noopener,noreferrer')
    }
    return true
  } catch (error) {
    toast.error(
      defaultTranslate('authorX.openFailed', { error: authorXErrorMessage(error) }),
    )
    return false
  }
}

export function AuthorXLink({ className }: { className?: string }) {
  const { t } = useI18n()
  const [opening, setOpening] = useState(false)

  const handleOpen = async () => {
    if (opening) return
    setOpening(true)
    try {
      await openAuthorX()
    } finally {
      setOpening(false)
    }
  }

  const trailingIcon = opening ? (
    <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
  ) : (
    <ExternalLink className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
  )

  return (
    <button
      type="button"
      disabled={opening}
      aria-busy={opening}
      onClick={() => void handleOpen()}
      className={cn(
        'flex min-h-15 w-full cursor-pointer items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
        className,
      )}
    >
      <span className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-muted-foreground"
        >
          <XMark className="size-3.5" />
        </span>
        <span className="min-w-0">
          <span className="block text-[13px] font-normal leading-5 text-foreground">
            {t('authorX.title')}
          </span>
          <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
            {t('authorX.description')}
          </span>
        </span>
      </span>
      {trailingIcon}
    </button>
  )
}
