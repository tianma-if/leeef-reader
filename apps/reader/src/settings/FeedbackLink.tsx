import { useState } from 'react'
import { ExternalLink, LoaderCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { AppInfo } from '../api'
import { useI18n } from '../i18n'
import { openGitHubFeedback } from '../lib/githubFeedback'

export function GitHubMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.48 2 2 6.59 2 12.25c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49 0-.24-.01-1.04-.01-1.88-2.78.62-3.37-1.22-3.37-1.22-.46-1.19-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.86.09-.67.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.33 9.33 0 0 1 12 6.97c.85 0 1.7.12 2.5.35 1.9-1.33 2.74-1.05 2.74-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.38-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.18 10.18 0 0 0 22 12.25C22 6.59 17.52 2 12 2Z"
      />
    </svg>
  )
}

export type FeedbackLinkVariant = 'row' | 'mobile-menu' | 'sidebar'

export function FeedbackLink({
  info,
  variant = 'row',
  className,
}: {
  info?: AppInfo | null
  variant?: FeedbackLinkVariant
  className?: string
}) {
  const { t } = useI18n()
  const [opening, setOpening] = useState(false)

  const handleOpen = async () => {
    if (opening) return
    setOpening(true)
    try {
      await openGitHubFeedback(info)
    } finally {
      setOpening(false)
    }
  }

  const trailingIcon = opening ? (
    <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
  ) : (
    <ExternalLink
      className={cn(
        'shrink-0 text-muted-foreground/70',
        variant === 'sidebar' ? 'size-3.5' : 'size-4',
      )}
      aria-hidden="true"
    />
  )

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        disabled={opening}
        aria-busy={opening}
        onClick={() => void handleOpen()}
        className={cn(
          'flex w-full cursor-pointer items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-[13px] font-normal leading-5 text-muted-foreground transition-colors hover:bg-accent/55 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
          className,
        )}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          <GitHubMark className="size-4 text-muted-foreground/80" />
        </span>
        <span className="flex-1 truncate">{t('feedback.title')}</span>
        {trailingIcon}
      </button>
    )
  }

  if (variant === 'mobile-menu') {
    return (
      <button
        type="button"
        disabled={opening}
        aria-busy={opening}
        onClick={() => void handleOpen()}
        className={cn(
          'flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
          className,
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/80">
            <GitHubMark className="size-4" />
          </div>
          <span className="truncate text-[13px] font-normal leading-5 text-foreground">
            {t('feedback.title')}
          </span>
        </div>
        {trailingIcon}
      </button>
    )
  }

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
          <GitHubMark className="size-4" />
        </span>
        <span className="min-w-0">
          <span className="block text-[13px] font-normal leading-5 text-foreground">
            {t('feedback.title')}
          </span>
          <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
            {t('feedback.description')}
          </span>
        </span>
      </span>
      {trailingIcon}
    </button>
  )
}
