import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

type Props = {
  mobile: boolean
  label: string
  prevLabel: string
  nextLabel: string
  closeLabel: string
  canPrev: boolean
  canNext: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  children: ReactNode
}

export function ReaderFloatingNav({
  mobile,
  label,
  prevLabel,
  nextLabel,
  closeLabel,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onClose,
  children,
}: Props) {
  const stepButtonClass = cn(
    'rounded-full px-0 text-current hover:bg-current/10 hover:text-current active:bg-current/15 disabled:opacity-35',
    mobile ? 'h-10 w-12' : 'h-9 w-10',
  )
  const stepIconClass = mobile ? 'size-5' : 'size-[18px]'
  const dividerClass = cn(
    'my-auto bg-current/15 data-vertical:self-center',
    mobile ? 'h-5' : 'h-4',
  )

  return (
    <div
      className={cn(
        'reader-search-nav absolute left-1/2 z-11 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center',
        mobile ? 'gap-3' : 'gap-2.5',
      )}
      role="navigation"
      aria-label={label}
    >
      <div className="reader-chrome-surface flex items-center gap-0.5 rounded-full border p-1 shadow-[0_14px_34px_-10px_rgba(20,16,10,0.26),inset_0_1px_0_rgba(255,255,255,0.24)]">
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className={stepButtonClass}
          aria-label={prevLabel}
          title={prevLabel}
          disabled={!canPrev}
          onClick={onPrev}
        >
          <ChevronLeft className={stepIconClass} />
        </Button>
        <Separator orientation="vertical" className={dividerClass} />
        {children}
        <Separator orientation="vertical" className={dividerClass} />
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className={stepButtonClass}
          aria-label={nextLabel}
          title={nextLabel}
          disabled={!canNext}
          onClick={onNext}
        >
          <ChevronRight className={stepIconClass} />
        </Button>
      </div>
      <div className="reader-chrome-surface flex items-center rounded-full border p-1 shadow-[0_14px_34px_-10px_rgba(20,16,10,0.26),inset_0_1px_0_rgba(255,255,255,0.24)]">
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className={cn(
            'rounded-full text-current hover:bg-current/10 hover:text-current active:bg-current/15',
            mobile && 'size-10',
          )}
          aria-label={closeLabel}
          title={closeLabel}
          onClick={onClose}
        >
          <X className="size-4 opacity-75" />
        </Button>
      </div>
    </div>
  )
}
