import type { PointerEvent as ReactPointerEvent } from 'react'
import {
  Check,
  ChevronRight,
  Folder,
  FolderInput,
  FolderOpen,
  MoreVertical,
  Pencil,
  Square,
  SquareCheck,
  Trash2,
} from 'lucide-react'
import type { Shelf } from '../api'
import { useI18n } from '../i18n'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CoverImage } from './CoverImage'
import type { FolderSummary } from './libraryFolders'

export type ShelfFolderActions = {
  folder: FolderSummary
  desktop: boolean
  selecting?: boolean
  selected?: boolean
  isDragging?: boolean
  isDropTarget?: boolean
  onOpen: (shelf: Shelf) => void
  onSelect?: (shelf: Shelf) => void
  onPointerDown?: (shelf: Shelf, event: ReactPointerEvent<HTMLElement>) => void
  onRename: (shelf: Shelf) => void
  onMove?: (shelf: Shelf) => void
  onDelete: (shelf: Shelf, bookCount: number, childFolderCount: number) => void
}

type FolderMenuPrimitives = {
  Group: typeof ContextMenuGroup | typeof DropdownMenuGroup
  Label: typeof ContextMenuLabel | typeof DropdownMenuLabel
  Item: typeof ContextMenuItem | typeof DropdownMenuItem
  Separator: typeof ContextMenuSeparator | typeof DropdownMenuSeparator
}

const CONTEXT_PRIMITIVES: FolderMenuPrimitives = {
  Group: ContextMenuGroup,
  Label: ContextMenuLabel,
  Item: ContextMenuItem,
  Separator: ContextMenuSeparator,
}

const DROPDOWN_PRIMITIVES: FolderMenuPrimitives = {
  Group: DropdownMenuGroup,
  Label: DropdownMenuLabel,
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
}

function ShelfMenuItems({
  primitives: M,
  folder,
  selecting = false,
  selected = false,
  onOpen,
  onSelect,
  onRename,
  onMove,
  onDelete,
}: Omit<ShelfFolderActions, 'desktop' | 'isDragging' | 'isDropTarget' | 'onPointerDown'> & {
  primitives: FolderMenuPrimitives
}) {
  const { t } = useI18n()
  return (
    <>
      <M.Label className="max-w-52 truncate px-2 py-1.5 text-xs font-medium text-muted-foreground">
        {folder.shelf.name}
      </M.Label>
      <M.Separator />
      <M.Group>
        <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onOpen(folder.shelf)}>
          <FolderOpen className="size-4 text-muted-foreground" />
          <span>{t('library.folderMenu.open')}</span>
        </M.Item>
        {onSelect ? (
          <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onSelect(folder.shelf)}>
            {selecting && selected ? (
              <Square className="size-4 text-muted-foreground" />
            ) : (
              <SquareCheck className="size-4 text-muted-foreground" />
            )}
            <span>
              {selecting && selected ? t('library.menu.deselect') : t('library.menu.select')}
            </span>
          </M.Item>
        ) : null}
        <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onRename(folder.shelf)}>
          <Pencil className="size-4 text-muted-foreground" />
          <span>{t('library.folderMenu.rename')}</span>
        </M.Item>
        {onMove ? (
          <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onMove(folder.shelf)}>
            <FolderInput className="size-4 text-muted-foreground" />
            <span>{t('library.folderMenu.moveTo')}</span>
          </M.Item>
        ) : null}
      </M.Group>
      <M.Separator />
      <M.Group>
        <M.Item
          variant="destructive"
          className="gap-2 px-2 py-1.5"
          onSelect={() => onDelete(folder.shelf, folder.directBooks.length, folder.childFolderCount)}
        >
          <Trash2 className="size-4" />
          <span>{t('library.folderMenu.dissolve')}</span>
        </M.Item>
      </M.Group>
    </>
  )
}

function FolderThumbnailGrid({
  folder,
  compact = false,
  desktop = false,
}: {
  folder: FolderSummary
  compact?: boolean
  desktop?: boolean
}) {
  const { t } = useI18n()
  if (folder.previewBooks.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground/65">
        <Folder className={compact ? 'size-5 stroke-[1.6]' : 'size-10 stroke-[1.35]'} />
        {!compact ? (
          <span className="text-xs font-medium">
            {folder.childFolderCount > 0
              ? t('library.folderCard.subfoldersCount', { count: folder.childFolderCount })
              : t('library.folderCard.empty')}
          </span>
        ) : null}
      </div>
    )
  }

  return (
    <div
      className={`grid h-full w-full grid-cols-2 grid-rows-2 ${
        compact ? 'gap-0.5 p-0.5' : desktop ? 'gap-2 p-2.5' : 'gap-1.5 p-2'
      }`}
    >
      {Array.from({ length: 4 }, (_, index) => {
        const preview = folder.previewBooks[index]
        return preview ? (
          <div
            key={preview.id}
            className={`overflow-hidden bg-muted shadow-2xs ring-1 ring-black/6 dark:ring-white/10 ${
              compact ? 'rounded-[2px]' : desktop ? 'rounded-[4px]' : 'rounded-[3px]'
            }`}
          >
            <CoverImage book={preview} compact />
          </div>
        ) : (
          <div
            key={index}
            aria-hidden="true"
            className={`bg-background/45 ring-1 ring-border/35 ${
              compact ? 'rounded-[2px]' : desktop ? 'rounded-[4px]' : 'rounded-[3px]'
            }`}
          />
        )
      })}
    </div>
  )
}

export function ShelfFolderGridCard({
  folder,
  desktop,
  selecting = false,
  selected = false,
  isDragging = false,
  isDropTarget = false,
  onOpen,
  onSelect,
  onPointerDown,
  onRename,
  onMove,
  onDelete,
}: ShelfFolderActions) {
  const { t } = useI18n()
  const count = folder.books.length
  const subCount = folder.childFolderCount
  const summaryLabel =
    subCount > 0 && count > 0
      ? t('library.folderCard.subfoldersAndBooksShort', { subCount, count })
      : subCount > 0
        ? t('library.folderCard.subfoldersCount', { count: subCount })
        : t('library.folderCard.booksShort', { count })
  const card = (
    <li
      className={`group relative [contain:layout_style] ${isDragging ? 'transition-transform duration-150' : ''} ${
        isDropTarget ? 'z-20 scale-[1.04]' : ''
      }`}
      title={`${folder.shelf.name} (${summaryLabel})`}
    >
      <div
        data-drop-shelf-id={folder.shelf.id}
        data-drop-label={folder.shelf.name}
        onPointerDown={onPointerDown ? (event) => onPointerDown(folder.shelf, event) : undefined}
        onContextMenu={!desktop ? (event) => event.preventDefault() : undefined}
        className={`relative select-none overflow-hidden rounded-[8px] bg-muted/60 shadow-[0_4px_12px_-4px_rgba(30,24,16,0.14),0_1px_3px_rgba(30,24,16,0.06)] transition-[transform,box-shadow] duration-200 ease-out group-data-[scrolling=true]/library:transition-none dark:bg-muted/40 dark:shadow-[0_6px_16px_-6px_rgba(0,0,0,0.4)] ${
          isDropTarget || (selecting && selected)
            ? 'ring-[2.5px] ring-primary ring-offset-2 ring-offset-background'
            : 'ring-1 ring-border/75 group-data-[scrolling=false]/library:group-hover:-translate-y-0.5 group-data-[scrolling=false]/library:group-hover:shadow-[0_10px_22px_-8px_rgba(30,24,16,0.22),0_2px_6px_-2px_rgba(30,24,16,0.1)] group-data-[scrolling=false]/library:group-hover:ring-2 group-data-[scrolling=false]/library:group-hover:ring-primary/35 dark:group-data-[scrolling=false]/library:group-hover:ring-primary/45'
        }`}
      >
        <button
          type="button"
          className="block w-full cursor-pointer text-left group-data-[scrolling=true]/library:cursor-default"
          aria-label={
            selecting
              ? selected
                ? t('library.folderCard.ariaDeselect', { name: folder.shelf.name })
                : t('library.folderCard.ariaSelect', { name: folder.shelf.name })
              : t('library.folderCard.openAria', { name: folder.shelf.name, summary: summaryLabel })
          }
          aria-pressed={selecting ? selected : undefined}
          onClick={() => {
            if (selecting && onSelect) onSelect(folder.shelf)
            else onOpen(folder.shelf)
          }}
        >
          <div className="aspect-[2/3]">
            <FolderThumbnailGrid folder={folder} desktop={desktop} />
          </div>
          {isDropTarget ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-primary/15 backdrop-blur-[1px]"
            >
              <span className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground shadow-md">
                <FolderOpen className="size-5" />
              </span>
              <span className="rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-medium text-foreground shadow-xs">
                {t('library.folderCard.dropToMove')}
              </span>
            </div>
          ) : null}
          {selecting && selected ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 bg-primary/15 transition-colors"
            />
          ) : null}
          {selecting ? (
            <span
              aria-hidden="true"
              className={`absolute top-2 right-2 z-20 grid size-6 place-items-center rounded-full border-2 transition-all duration-150 ${
                selected
                  ? 'scale-105 border-white bg-primary text-primary-foreground shadow-[0_2px_8px_rgba(0,0,0,0.35)] dark:border-background'
                  : 'border-foreground/45 bg-white/90 shadow-[0_1px_4px_rgba(0,0,0,0.28)] dark:border-white/75 dark:bg-neutral-900/75'
              }`}
            >
              {selected ? <Check className="size-3.5 stroke-[3]" /> : null}
            </span>
          ) : null}
        </button>

        {!selecting ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-no-drag="true"
                className={`absolute top-1.5 right-1.5 z-20 cursor-pointer rounded-md bg-black/55 p-1 text-white transition-opacity duration-150 group-data-[scrolling=true]/library:cursor-default group-data-[scrolling=true]/library:transition-none hover:bg-black/75 data-[state=open]:opacity-100 ${
                  desktop
                    ? 'opacity-0 group-data-[scrolling=false]/library:group-hover:opacity-100 focus-visible:opacity-100'
                    : 'opacity-85'
                }`}
                aria-label={t('library.folderMenu.moreActionsFor', { name: folder.shelf.name })}
                title={t('library.folderMenu.actionsTitle')}
                onClick={(event) => event.stopPropagation()}
              >
                <MoreVertical className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              sideOffset={6}
              className="w-48 p-1.5"
              onClick={(event) => event.stopPropagation()}
            >
              <ShelfMenuItems
                primitives={DROPDOWN_PRIMITIVES}
                folder={folder}
                selecting={selecting}
                selected={selected}
                onOpen={onOpen}
                onSelect={onSelect}
                onRename={onRename}
                onMove={onMove}
                onDelete={onDelete}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      <div className="mt-2 px-0.5">
        <div
          className={`flex items-center gap-1 font-medium leading-snug text-foreground/90 ${
            desktop ? 'text-[13px]' : 'text-xs'
          }`}
        >
          <Folder className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{folder.shelf.name}</span>
        </div>
        <p className="mt-0.5 truncate text-[11px] leading-none text-muted-foreground tabular-nums">
          {summaryLabel}
        </p>
      </div>
    </li>
  )

  return (
    <ContextMenu>
      <ContextMenuTrigger disabled={!desktop} asChild>
        {card}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48 p-1.5" onClick={(event) => event.stopPropagation()}>
        <ShelfMenuItems
          primitives={CONTEXT_PRIMITIVES}
          folder={folder}
          selecting={selecting}
          selected={selected}
          onOpen={onOpen}
          onSelect={onSelect}
          onRename={onRename}
          onMove={onMove}
          onDelete={onDelete}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function ShelfFolderListRow({
  folder,
  desktop,
  selecting = false,
  selected = false,
  isDropTarget = false,
  onOpen,
  onSelect,
  onPointerDown,
  onRename,
  onMove,
  onDelete,
}: ShelfFolderActions) {
  const { t } = useI18n()
  const count = folder.books.length
  const subCount = folder.childFolderCount
  const listSummary =
    subCount > 0 && count > 0
      ? t('library.folderCard.subfoldersAndBooksLong', { subCount, count })
      : subCount > 0
        ? t('library.folderCard.subfoldersCount', { count: subCount })
        : count > 0
          ? t('library.folderCard.booksLong', { count })
          : t('library.folderCard.empty')
  const row = (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selecting ? selected : undefined}
      data-drop-shelf-id={folder.shelf.id}
      data-drop-label={folder.shelf.name}
      onPointerDown={onPointerDown ? (event) => onPointerDown(folder.shelf, event) : undefined}
      onContextMenu={!desktop ? (event) => event.preventDefault() : undefined}
      className={`flex select-none cursor-pointer items-center justify-between gap-3 px-4 py-3.5 transition-colors group-data-[scrolling=true]/library:cursor-default group-data-[scrolling=true]/library:transition-none lg:rounded-2xl lg:border lg:border-border/60 lg:shadow-2xs ${
        isDropTarget
          ? 'bg-primary/12 ring-2 ring-inset ring-primary/70'
          : selecting && selected
            ? 'bg-primary/10 group-data-[scrolling=false]/library:hover:bg-primary/15'
            : 'lg:bg-card/85 group-data-[scrolling=false]/library:hover:bg-muted/40'
      }`}
      onClick={() => {
        if (selecting && onSelect) onSelect(folder.shelf)
        else onOpen(folder.shelf)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          if (selecting && onSelect) onSelect(folder.shelf)
          else onOpen(folder.shelf)
        }
      }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        {selecting ? (
          <span
            aria-hidden="true"
            className={`grid size-5.5 shrink-0 place-items-center rounded-full border-2 transition-all duration-150 ${
              selected
                ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                : 'border-muted-foreground/45 bg-background'
            }`}
          >
            {selected ? <Check className="size-3.5 stroke-[3]" /> : null}
          </span>
        ) : null}
        <div className="h-14 w-10 shrink-0 overflow-hidden rounded-[5px] bg-muted/65 ring-1 ring-border/75">
          <FolderThumbnailGrid folder={folder} compact />
        </div>
        <div className="min-w-0 flex-1">
          <strong className="font-sans flex items-center gap-1.5 truncate text-[15px] font-semibold leading-snug">
            <Folder className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{folder.shelf.name}</span>
          </strong>
          <p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
            {listSummary}
          </p>
        </div>
      </div>

      {!selecting ? (
        <div className="flex shrink-0 items-center gap-1">
          <ChevronRight className="size-4 text-muted-foreground/70" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                data-no-drag="true"
                variant="ghost"
                size="icon-xs"
                className="group-data-[scrolling=true]/library:cursor-default group-data-[scrolling=true]/library:transition-none group-data-[scrolling=true]/library:hover:bg-transparent dark:group-data-[scrolling=true]/library:hover:bg-transparent"
                aria-label={t('library.folderMenu.moreActionsFor', { name: folder.shelf.name })}
                title={t('library.folderMenu.actionsTitle')}
                onClick={(event) => event.stopPropagation()}
              >
                <MoreVertical className="size-4 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              sideOffset={6}
              className="w-48 p-1.5"
              onClick={(event) => event.stopPropagation()}
            >
              <ShelfMenuItems
                primitives={DROPDOWN_PRIMITIVES}
                folder={folder}
                selecting={selecting}
                selected={selected}
                onOpen={onOpen}
                onSelect={onSelect}
                onRename={onRename}
                onMove={onMove}
                onDelete={onDelete}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}
    </div>
  )

  return (
    <ContextMenu>
      <ContextMenuTrigger disabled={!desktop} asChild>
        {row}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48 p-1.5" onClick={(event) => event.stopPropagation()}>
        <ShelfMenuItems
          primitives={CONTEXT_PRIMITIVES}
          folder={folder}
          selecting={selecting}
          selected={selected}
          onOpen={onOpen}
          onSelect={onSelect}
          onRename={onRename}
          onMove={onMove}
          onDelete={onDelete}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}
