import { memo } from 'react'
import { Button } from '@/components/ui/button'
import { useI18n } from '../i18n'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

type Picture = { src: string; alt: string }

type Props = {
  footnote: string | null
  picture: Picture | null
  table: HTMLTableElement | null
  externalHref: string | null
  onCloseFootnote: () => void
  onClosePicture: () => void
  onCloseTable: () => void
  onCloseExternal: () => void
  onOpenExternal: () => void
}

export const ReadingOverlays = memo(function ReadingOverlays({
  footnote,
  picture,
  table,
  externalHref,
  onCloseFootnote,
  onClosePicture,
  onCloseTable,
  onCloseExternal,
  onOpenExternal,
}: Props) {
  const { t } = useI18n()
  return (
    <>
      <Dialog open={footnote !== null} onOpenChange={(open) => !open && onCloseFootnote()}>
        <DialogContent className="max-h-[70vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>{t('reader.overlay.footnote')}</DialogTitle>
            <DialogDescription className="text-foreground text-base leading-relaxed whitespace-pre-wrap">{footnote}</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
      <Dialog open={picture !== null} onOpenChange={(open) => !open && onClosePicture()}>
        <DialogContent className="max-w-[min(92vw,48rem)]">
          <DialogHeader>
            <DialogTitle>{t('reader.overlay.illustration')}</DialogTitle>
          </DialogHeader>
          {picture ? <img className="mx-auto max-h-[70vh] max-w-full object-contain" src={picture.src} alt={picture.alt || t('reader.overlay.illustration')} /> : null}
        </DialogContent>
      </Dialog>
      <Dialog open={table !== null} onOpenChange={(open) => !open && onCloseTable()}>
        <DialogContent className="max-h-[80vh] max-w-[min(92vw,56rem)] overflow-auto">
          <DialogHeader>
            <DialogTitle>{t('reader.overlay.table')}</DialogTitle>
          </DialogHeader>
          <div
            className="reader-table-view"
            ref={(host) => {
              if (host && table) host.replaceChildren(table)
            }}
          />
        </DialogContent>
      </Dialog>
      <Dialog open={externalHref !== null} onOpenChange={(open) => !open && onCloseExternal()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('reader.overlay.openExternalLink')}</DialogTitle>
            <DialogDescription className="break-all">{externalHref}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCloseExternal}>{t('common.cancel')}</Button>
            <Button type="button" onClick={onOpenExternal}>{t('reader.overlay.open')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}, (prev, next) =>
  prev.footnote === next.footnote
  && prev.picture === next.picture
  && prev.table === next.table
  && prev.externalHref === next.externalHref)
