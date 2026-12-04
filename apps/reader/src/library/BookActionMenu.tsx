import type { ReactNode } from 'react'
import {
  BookCheck,
  BookOpen,
  Download,
  Folder,
  FolderOpen,
  FolderPlus,
  Info,
  MoreVertical,
  Plus,
  RotateCcw,
  Square,
  SquareCheck,
  StickyNote,
  Tag as TagIcon,
  Trash2,
} from 'lucide-react'
import type { Book, Shelf, Tag } from '../api'
import type { ExcerptExportFormat } from '../notes/exportExcerpts'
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
  if (/Mac|Macintosh/i.test(userAgent)) return '在访达中显示'
  if (/Windows/i.test(userAgent)) return '在资源管理器中显示'
  return '打开文件所在位置'
}

export type BookMenuActions = {
  book: Book
  shelves: Shelf[]
  tags: Tag[]
  desktop: boolean
  selecting: boolean
  selected: boolean
  onOpen: (book: Book) => void
  onSelect: (book: Book) => void
  onToggleShelf: (book: Book, shelfId: string, add: boolean) => void
  onCreateShelfForBook: (book: Book) => void
  onToggleTag: (book: Book, tagId: string, on: boolean) => void
  onCreateTagForBook: (book: Book) => void
  onMarkStatus: (book: Book, status: 'done' | 'unread') => void
  onOpenNotes: (book: Book) => void
  onExportNotes: (book: Book, format: ExcerptExportFormat) => void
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
  tags,
  desktop,
  selecting,
  selected,
  onOpen,
  onSelect,
  onToggleShelf,
  onCreateShelfForBook,
  onToggleTag,
  onCreateTagForBook,
  onMarkStatus,
  onOpenNotes,
  onExportNotes,
  onRevealFile,
  onEditDetails,
  onDelete,
}: BookMenuActions & { primitives: MenuPrimitives }) {
  const finished = isBookFinished(book.progress)
  const hasProgress = hasBookProgress(book.progress)
  const revealLabel = revealFileLabel()

  return (
    <>
      <M.Label className="max-w-52 truncate px-2 py-1.5 text-xs font-medium text-muted-foreground">
        {book.title}
      </M.Label>
      <M.Separator />

      <M.Group>
        <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onOpen(book)}>
          <BookOpen className="size-4 text-muted-foreground" />
          <span>打开阅读</span>
        </M.Item>
        <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onSelect(book)}>
          {selecting && selected ? (
            <Square className="size-4 text-muted-foreground" />
          ) : (
            <SquareCheck className="size-4 text-muted-foreground" />
          )}
          <span>{selecting && selected ? '取消选择' : '选择'}</span>
        </M.Item>
      </M.Group>

      <M.Separator />

      <M.Group>
        <M.Sub>
          <M.SubTrigger className="gap-2 px-2 py-1.5">
            <Folder className="size-4 text-muted-foreground" />
            <span>目录</span>
          </M.SubTrigger>
          <M.SubContent className="max-h-64 min-w-44 overflow-y-auto p-1">
            {shelves.length > 0 ? (
              shelves.map((shelf) => {
                const inShelf = book.shelfIds.includes(shelf.id)
                return (
                  <M.CheckboxItem
                    key={shelf.id}
                    className="py-1.5 pr-8 pl-2"
                    checked={inShelf}
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(checked) => onToggleShelf(book, shelf.id, Boolean(checked))}
                  >
                    <span className="truncate">{shelf.name}</span>
                  </M.CheckboxItem>
                )
              })
            ) : (
              <M.Item disabled className="px-2 py-1.5 text-xs text-muted-foreground">
                暂无目录
              </M.Item>
            )}
            <M.Separator />
            <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onCreateShelfForBook(book)}>
              <FolderPlus className="size-4 text-muted-foreground" />
              <span>新建目录…</span>
            </M.Item>
          </M.SubContent>
        </M.Sub>

        <M.Sub>
          <M.SubTrigger className="gap-2 px-2 py-1.5">
            <TagIcon className="size-4 text-muted-foreground" />
            <span>标签</span>
          </M.SubTrigger>
          <M.SubContent className="max-h-64 min-w-44 overflow-y-auto p-1">
            {tags.length > 0 ? (
              tags.map((item) => {
                const tagged = book.tags.includes(item.name)
                return (
                  <M.CheckboxItem
                    key={item.id}
                    className="py-1.5 pr-8 pl-2"
                    checked={tagged}
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(checked) => onToggleTag(book, item.id, Boolean(checked))}
                  >
                    <span className="truncate">{item.name}</span>
                  </M.CheckboxItem>
                )
              })
            ) : (
              <M.Item disabled className="px-2 py-1.5 text-xs text-muted-foreground">
                暂无标签
              </M.Item>
            )}
            <M.Separator />
            <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onCreateTagForBook(book)}>
              <Plus className="size-4 text-muted-foreground" />
              <span>新建标签…</span>
            </M.Item>
          </M.SubContent>
        </M.Sub>

        {!finished ? (
          <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onMarkStatus(book, 'done')}>
            <BookCheck className="size-4 text-muted-foreground" />
            <span>标记为已读</span>
          </M.Item>
        ) : null}
        {hasProgress ? (
          <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onMarkStatus(book, 'unread')}>
            <RotateCcw className="size-4 text-muted-foreground" />
            <span>标记为未读</span>
          </M.Item>
        ) : null}
      </M.Group>

      <M.Separator />

      <M.Group>
        <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onOpenNotes(book)}>
          <StickyNote className="size-4 text-muted-foreground" />
          <span>查看本书书摘</span>
        </M.Item>

        <M.Sub>
          <M.SubTrigger className="gap-2 px-2 py-1.5">
            <Download className="size-4 text-muted-foreground" />
            <span>导出本书书摘</span>
          </M.SubTrigger>
          <M.SubContent className="min-w-40 p-1">
            <M.Item
              className="gap-2 px-2 py-1.5"
              onSelect={() => onExportNotes(book, 'markdown')}
            >
              <span>导出 Markdown</span>
            </M.Item>
            <M.Item className="gap-2 px-2 py-1.5" onSelect={() => onExportNotes(book, 'txt')}>
              <span>导出 TXT</span>
            </M.Item>
          </M.SubContent>
        </M.Sub>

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
          <span>书籍详情…</span>
        </M.Item>
        <M.Item
          variant="destructive"
          className="gap-2 px-2 py-1.5"
          onSelect={() => onDelete(book)}
        >
          <Trash2 className="size-4" />
          <span>删除书籍…</span>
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
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === 'cover' ? (
          <button
            type="button"
            className={`absolute top-1.5 right-1.5 z-20 cursor-pointer rounded-md bg-black/55 p-1 text-white transition-opacity duration-150 group-data-[scrolling=true]/library:transition-none hover:bg-black/75 data-[state=open]:opacity-100 ${
              actions.desktop
                ? 'opacity-0 group-data-[scrolling=false]/library:group-hover:opacity-100 focus-visible:opacity-100'
                : 'opacity-85'
            }`}
            aria-label={`《${actions.book.title}》更多操作`}
            title="更多操作"
            onClick={(event) => event.stopPropagation()}
          >
            <MoreVertical className="size-3.5" />
          </button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`《${actions.book.title}》更多操作`}
            title="更多操作"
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
