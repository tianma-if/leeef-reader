import { useState, type ReactNode } from 'react'
import {
  BookCheck,
  BookOpen,
  ChevronRight,
  CloudDownload,
  Download,
  FileDown,
  Folder,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  Info,
  MoreVertical,
  RotateCcw,
  Square,
  SquareCheck,
  StickyNote,
  Trash2,
} from 'lucide-react'
import type { Book, Shelf } from '../api'
import { t, useI18n } from '../i18n'
import type { ExcerptExportFormat } from '../notes/exportExcerpts'
import { buildShelfTreeOptions } from './libraryFolders'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export function isBookFinished(progress: number): boolean {
  return progress >= 0.999
}

export function hasBookProgress(progress: number): boolean {
  return progress >= 0.01
}

export function revealFileLabel(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
): string {
  if (/Mac|Macintosh/i.test(userAgent)) return t('library.reveal.finder')
  if (/Windows/i.test(userAgent)) return t('library.reveal.explorer')
  return t('library.reveal.fileManager')
}

export type BookMenuActions = {
  book: Book
  shelves: Shelf[]
  currentShelfId: string | null
  desktop: boolean
  selecting: boolean
  selected: boolean
  onOpen: (book: Book) => void
  onSelect: (book: Book) => void
  onMoveToShelf: (book: Book, shelfId: string | null) => void
  onCreateShelfForBook: (book: Book) => void
  onMarkStatus: (book: Book, status: 'done' | 'unread') => void
  onOpenNotes: (book: Book) => void
  onExportNotes: (book: Book, format: ExcerptExportFormat) => void
  onExportBookFile?: (book: Book) => void
  onRevealFile: (book: Book) => void
  onEditDetails: (book: Book) => void
  onDelete: (book: Book) => void
}

type MenuPrimitives = {
  Group: typeof ContextMenuGroup | typeof DropdownMenuGroup
  Label: typeof ContextMenuLabel | typeof DropdownMenuLabel
  Item: typeof ContextMenuItem | typeof DropdownMenuItem
  CheckboxItem: typeof ContextMenuCheckboxItem | typeof DropdownMenuCheckboxItem
  Separator: typeof ContextMenuSeparator | typeof DropdownMenuSeparator
  Sub: typeof ContextMenuSub | typeof DropdownMenuSub
  SubTrigger: typeof ContextMenuSubTrigger | typeof DropdownMenuSubTrigger
  SubContent: typeof ContextMenuSubContent | typeof DropdownMenuSubContent
}

const CONTEXT_PRIMITIVES: MenuPrimitives = {
  Group: ContextMenuGroup,
  Label: ContextMenuLabel,
  Item: ContextMenuItem,
  CheckboxItem: ContextMenuCheckboxItem,
  Separator: ContextMenuSeparator,
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent,
}

const DROPDOWN_PRIMITIVES: MenuPrimitives = {
  Group: DropdownMenuGroup,
  Label: DropdownMenuLabel,
  Item: DropdownMenuItem,
  CheckboxItem: DropdownMenuCheckboxItem,
  Separator: DropdownMenuSeparator,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
}

function BookMenuItems({
  primitives: M,
  book,
  shelves,
  currentShelfId,
  desktop,
  selecting,
  selected,
  onOpen,
  onSelect,
  onMoveToShelf,
  onCreateShelfForBook,
  onMarkStatus,
  onOpenNotes,
  onExportNotes,
  onExportBookFile,
  onRevealFile,
  onEditDetails,
  onDelete,
}: BookMenuActions & { primitives: MenuPrimitives }) {
  const { t } = useI18n()
  const finished = isBookFinished(book.progress)
  const hasProgress = hasBookProgress(book.progress)
  const revealLabel = revealFileLabel()
  const shelfOptions = buildShelfTreeOptions(shelves)
  const [expandedSection, setExpandedSection] = useState<'move' | 'export' | null>(null)

  const renderMoveOptions = () => (
    <>
      {shelfOptions.length > 0 ? (
        shelfOptions.map(({ shelf, depth }) => {
          const inShelf = currentShelfId === shelf.id
          return (
            <M.CheckboxItem
              key={shelf.id}
              className="py-1.5 pr-8 pl-2"
              style={depth > 0 ? { paddingLeft: `${depth * 14 + 8}px` } : undefined}
              checked={inShelf}
              onCheckedChange={(checked) => onMoveToShelf(book, checked ? shelf.id : null)}
            >
              <span className="truncate">{shelf.name}</span>
            </M.CheckboxItem>
          )
        })
      ) : (
        <M.Item disabled className="px-2 py-1.5 text-xs text-muted-foreground">
          {t('library.menu.noFolders')}
        </M.Item>
      )}
      {currentShelfId ? (
        <>
          <M.Separator />
          <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onMoveToShelf(book, null)}>
            <FolderOutput className="size-4 text-muted-foreground" />
            <span>{t('library.menu.removeFromFolder')}</span>
          </M.Item>
        </>
      ) : null}
      <M.Separator />
      <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onCreateShelfForBook(book)}>
        <FolderPlus className="size-4 text-muted-foreground" />
        <span>{t('library.menu.createFolderAndMove')}</span>
      </M.Item>
    </>
  )

  const renderExportOptions = () => (
    <>
      <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onExportNotes(book, 'markdown')}>
        <span>{t('library.menu.exportMarkdown')}</span>
      </M.Item>
      <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onExportNotes(book, 'txt')}>
        <span>{t('library.menu.exportTxt')}</span>
      </M.Item>
    </>
  )

  return (
    <>
      <M.Label className="max-w-52 truncate px-2 py-1.5 text-xs font-medium text-muted-foreground">
        {book.title}
      </M.Label>
      <M.Separator />

      <M.Group>
        <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onOpen(book)}>
          {book.isAvailableLocally ? (
            <BookOpen className="size-4 text-muted-foreground" />
          ) : (
            <CloudDownload className="size-4 text-muted-foreground" />
          )}
          <span>{book.isAvailableLocally ? t('library.menu.openBook') : t('library.menu.downloadAndRead')}</span>
        </M.Item>
        <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onSelect(book)}>
          {selecting && selected ? (
            <Square className="size-4 text-muted-foreground" />
          ) : (
            <SquareCheck className="size-4 text-muted-foreground" />
          )}
          <span>{selecting && selected ? t('library.menu.deselect') : t('library.menu.select')}</span>
        </M.Item>
      </M.Group>

      <M.Separator />

      <M.Group>
        {desktop ? (
          <M.Sub>
            <M.SubTrigger className="gap-2 px-2 py-1.5">
              <Folder className="size-4 text-muted-foreground" />
              <span>{t('library.menu.moveToFolder')}</span>
            </M.SubTrigger>
            <M.SubContent className="max-h-64 min-w-44 overflow-y-auto p-1">
              {renderMoveOptions()}
            </M.SubContent>
          </M.Sub>
        ) : (
          <>
            <M.Item
              className="gap-2 px-2 py-1.5"
              onSelect={(event) => {
                event.preventDefault()
                setExpandedSection((prev) => (prev === 'move' ? null : 'move'))
              }}
            >
              <Folder className="size-4 text-muted-foreground" />
              <span>{t('library.menu.moveToFolder')}</span>
              <ChevronRight
                className={`ml-auto size-4 text-muted-foreground transition-transform duration-150 ${
                  expandedSection === 'move' ? 'rotate-90' : ''
                }`}
              />
            </M.Item>
            {expandedSection === 'move' ? (
              <div className="my-0.5 ml-3.5 max-h-48 overflow-y-auto border-l border-border/70 pl-1.5">
                {renderMoveOptions()}
              </div>
            ) : null}
          </>
        )}

        {!finished ? (
          <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onMarkStatus(book, 'done')}>
            <BookCheck className="size-4 text-muted-foreground" />
            <span>{t('library.menu.markFinished')}</span>
          </M.Item>
        ) : null}
        {hasProgress ? (
          <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onMarkStatus(book, 'unread')}>
            <RotateCcw className="size-4 text-muted-foreground" />
            <span>{t('library.menu.markUnread')}</span>
          </M.Item>
        ) : null}
      </M.Group>

      <M.Separator />

      <M.Group>
        <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onOpenNotes(book)}>
          <StickyNote className="size-4 text-muted-foreground" />
          <span>{t('library.menu.viewBookNotes')}</span>
        </M.Item>

        {desktop ? (
          <M.Sub>
            <M.SubTrigger className="gap-2 px-2 py-1.5">
              <Download className="size-4 text-muted-foreground" />
              <span>{t('library.menu.exportBookNotes')}</span>
            </M.SubTrigger>
            <M.SubContent className="min-w-40 p-1">{renderExportOptions()}</M.SubContent>
          </M.Sub>
        ) : (
          <>
            <M.Item
              className="gap-2 px-2 py-1.5"
              onSelect={(event) => {
                event.preventDefault()
                setExpandedSection((prev) => (prev === 'export' ? null : 'export'))
              }}
            >
              <Download className="size-4 text-muted-foreground" />
              <span>{t('library.menu.exportBookNotes')}</span>
              <ChevronRight
                className={`ml-auto size-4 text-muted-foreground transition-transform duration-150 ${
                  expandedSection === 'export' ? 'rotate-90' : ''
                }`}
              />
            </M.Item>
            {expandedSection === 'export' ? (
              <div className="my-0.5 ml-3.5 border-l border-border/70 pl-1.5">
                {renderExportOptions()}
              </div>
            ) : null}
          </>
        )}

        {desktop && onExportBookFile ? (
          <M.Item
            className="gap-2 px-2 py-1.5"
            disabled={!book.isAvailableLocally}
            onSelect={() => onExportBookFile(book)}
          >
            <FileDown className="size-4 text-muted-foreground" />
            <span>{t('library.menu.exportBookFile')}</span>
          </M.Item>
        ) : null}

        {desktop ? (
          <M.Item
            className="gap-2 px-2 py-1.5"
            disabled={!book.isAvailableLocally}
            onSelect={() => onRevealFile(book)}
          >
            <FolderOpen className="size-4 text-muted-foreground" />
            <span>{revealLabel}</span>
          </M.Item>
        ) : null}
      </M.Group>

      <M.Separator />

      <M.Group>
        <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onEditDetails(book)}>
          <Info className="size-4 text-muted-foreground" />
          <span>{t('library.menu.bookDetails')}</span>
        </M.Item>
        <M.Item
          variant="destructive"
          className="gap-2 px-2 py-1.5"
          onSelect={() => onDelete(book)}
        >
          <Trash2 className="size-4" />
          <span>{t('library.menu.deleteBook')}</span>
        </M.Item>
      </M.Group>
    </>
  )
}

export function BookContextMenu({
  children,
  ...actions
}: BookMenuActions & { children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger disabled={!actions.desktop} asChild>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-56 p-1.5"
        onClick={(event) => event.stopPropagation()}
      >
        <BookMenuItems primitives={CONTEXT_PRIMITIVES} {...actions} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function BookDropdownMenu({
  variant,
  ...actions
}: BookMenuActions & { variant: 'cover' | 'list' }) {
  const { t } = useI18n()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === 'cover' ? (
          <button
            type="button"
            data-no-drag="true"
            className={`absolute top-1.5 right-1.5 z-20 cursor-pointer rounded-md bg-black/55 p-1 text-white transition-opacity duration-150 group-data-[scrolling=true]/library:cursor-default group-data-[scrolling=true]/library:transition-none hover:bg-black/75 data-[state=open]:opacity-100 ${
              actions.desktop
                ? 'opacity-0 group-data-[scrolling=false]/library:group-hover:opacity-100 focus-visible:opacity-100'
                : 'opacity-85'
            }`}
            aria-label={t('library.menu.moreActionsForBook', { title: actions.book.title })}
            title={t('library.menu.moreActions')}
            onClick={(event) => event.stopPropagation()}
          >
            <MoreVertical className="size-3.5" />
          </button>
        ) : (
          <Button
            type="button"
            data-no-drag="true"
            variant="ghost"
            size="icon-xs"
            className="group-data-[scrolling=true]/library:cursor-default group-data-[scrolling=true]/library:transition-none group-data-[scrolling=true]/library:hover:bg-transparent dark:group-data-[scrolling=true]/library:hover:bg-transparent"
            aria-label={t('library.menu.moreActionsForBook', { title: actions.book.title })}
            title={t('library.menu.moreActions')}
            onClick={(event) => event.stopPropagation()}
          >
            <MoreVertical className="size-4 text-muted-foreground" />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="w-56 min-w-56 p-1.5"
        onClick={(event) => event.stopPropagation()}
      >
        <BookMenuItems primitives={DROPDOWN_PRIMITIVES} {...actions} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
