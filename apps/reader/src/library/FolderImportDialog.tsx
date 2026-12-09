import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, FileText, Folder, FolderTree, Search, X } from 'lucide-react'
import type { PickedFolderFile } from '../api'
import { useI18n } from '../i18n'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import {
  buildImportTree,
  countSelectedSubfolders,
  filterImportTree,
  type ImportTreeNode,
} from './folderImportTree'

type Props = {
  open: boolean
  folderName: string
  files: PickedFolderFile[]
  parentShelfName?: string | null
  busy?: boolean
  onCancel: () => void
  onConfirm: (selectedFiles: PickedFolderFile[], preserveHierarchy: boolean) => void
}

function selectionState(
  indices: readonly number[],
  selected: ReadonlySet<number>,
): boolean | 'indeterminate' {
  if (indices.length === 0) return false
  let count = 0
  for (const index of indices) {
    if (selected.has(index)) count += 1
  }
  if (count === 0) return false
  if (count === indices.length) return true
  return 'indeterminate'
}

export function FolderImportDialog({
  open,
  folderName,
  files,
  parentShelfName,
  busy = false,
  onCancel,
  onConfirm,
}: Props) {
  const { locale, t } = useI18n()
  const [selected, setSelected] = useState<Set<number>>(
    () => new Set(files.map((_, index) => index)),
  )
  const [preserveHierarchy, setPreserveHierarchy] = useState(true)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    if (!open) return
    setSelected(new Set(files.map((_, index) => index)))
    setPreserveHierarchy(true)
    setQuery('')
    setCollapsed(new Set())
  }, [open, files, folderName])

  const tree = useMemo(() => buildImportTree(folderName, files), [folderName, files, locale])
  const filteredTree = useMemo(() => filterImportTree(tree, query), [tree, query])
  const hasSubfolders = useMemo(
    () => files.some((file) => (file.relativePath?.length ?? 0) > 0),
    [files],
  )
  const selectedSubfolderCount = useMemo(
    () => (preserveHierarchy ? countSelectedSubfolders(files, selected) : 0),
    [files, selected, preserveHierarchy],
  )

  const visibleIndices = filteredTree?.allFileIndices ?? []
  const allVisibleSelected =
    visibleIndices.length > 0 && visibleIndices.every((index) => selected.has(index))

  const toggleIndex = (index: number) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const toggleIndices = (indices: readonly number[], check: boolean) => {
    setSelected((current) => {
      const next = new Set(current)
      for (const index of indices) {
        if (check) next.add(index)
        else next.delete(index)
      }
      return next
    })
  }

  const toggleCollapse = (nodeId: string) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(nodeId)) next.delete(nodeId)
      else next.add(nodeId)
      return next
    })
  }

  const renderNode = (node: ImportTreeNode, showHeader: boolean) => {
    const isCollapsed = !query.trim() && collapsed.has(node.id)
    const state = selectionState(node.allFileIndices, selected)
    const selectedInNode = node.allFileIndices.reduce(
      (sum, index) => sum + (selected.has(index) ? 1 : 0),
      0,
    )
    const indentPx = showHeader ? Math.max(0, node.depth - 1) * 16 : 0
    const childIndentPx = showHeader ? node.depth * 16 : 0

    return (
      <div key={node.id} className="space-y-0.5">
        {showHeader ? (
          <div
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60"
            style={{ paddingLeft: `${indentPx + 8}px` }}
          >
            <button
              type="button"
              aria-label={
                isCollapsed
                  ? t('library.folderImport.expandAria', { name: node.name })
                  : t('library.folderImport.collapseAria', { name: node.name })
              }
              onClick={() => toggleCollapse(node.id)}
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {isCollapsed ? (
                <ChevronRight className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </button>
            <Checkbox
              checked={state}
              aria-label={t('library.folderImport.checkFolderAria', { name: node.name })}
              className="data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary/75 data-[state=indeterminate]:text-primary-foreground"
              onCheckedChange={(checked) => toggleIndices(node.allFileIndices, Boolean(checked))}
            />
            <button
              type="button"
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-sm font-medium"
              onClick={() => toggleIndices(node.allFileIndices, state !== true)}
            >
              <Folder className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{node.name}</span>
              <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
                {selectedInNode}/{node.totalFileCount}
              </span>
            </button>
          </div>
        ) : null}

        {!isCollapsed ? (
          <div className="space-y-0.5">
            {node.children.map((child) => renderNode(child, true))}
            {node.files.map(({ index, file, ext }) => {
              const checked = selected.has(index)
              return (
                <label
                  key={index}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-muted/50"
                  style={{ paddingLeft: `${childIndentPx + (showHeader ? 28 : 8)}px` }}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => toggleIndex(index)}
                  />
                  <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  {ext ? (
                    <Badge
                      variant="secondary"
                      className="shrink-0 px-1.5 py-0 text-[10px] font-normal"
                    >
                      {ext}
                    </Badge>
                  ) : null}
                </label>
              )
            })}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && !busy && onCancel()}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-3 overflow-hidden sm:max-w-lg">
        <DialogHeader className="min-w-0 shrink-0 pr-7">
          <DialogTitle className="flex min-w-0 items-center gap-2">
            <FolderTree className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{t('library.folderImport.title', { name: folderName })}</span>
          </DialogTitle>
          <DialogDescription>
            {parentShelfName
              ? t('library.folderImport.descIntoParent', { parent: parentShelfName })
              : t('library.folderImport.descRoot')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('library.folderImport.filterPlaceholder')}
              aria-label={t('library.folderImport.filterAria')}
              className="h-8 pr-7 pl-8 text-xs"
            />
            {query ? (
              <button
                type="button"
                aria-label={t('library.folderImport.clearFilterAria')}
                onClick={() => setQuery('')}
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            disabled={visibleIndices.length === 0}
            onClick={() => toggleIndices(visibleIndices, !allVisibleSelected)}
          >
            {allVisibleSelected
              ? t('library.folderImport.deselectAll')
              : query.trim()
                ? t('library.folderImport.selectMatches')
                : t('library.folderImport.selectAll')}
          </Button>
        </div>

        {hasSubfolders ? (
          <div className="flex shrink-0 items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/35 px-3 py-2">
            <div className="min-w-0">
              <Label htmlFor="preserve-hierarchy" className="text-xs font-medium">
                {t('library.folderImport.preserveHierarchy')}
              </Label>
              <p className="text-[11px] text-muted-foreground">
                {t('library.folderImport.preserveHierarchyHint')}
              </p>
            </div>
            <Switch
              id="preserve-hierarchy"
              checked={preserveHierarchy}
              onCheckedChange={setPreserveHierarchy}
            />
          </div>
        ) : null}

        <ScrollArea
          type="auto"
          className="min-h-0 max-h-[42vh] flex-1 rounded-xl border border-border/70 bg-card/50"
        >
          {filteredTree ? (
            <div className="p-1.5 pr-2.5">{renderNode(filteredTree, false)}</div>
          ) : (
            <p className="px-3 py-10 text-center text-xs text-muted-foreground">
              {t('library.folderImport.noMatches')}
            </p>
          )}
        </ScrollArea>

        <DialogFooter className="shrink-0 flex-row items-center justify-between gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground tabular-nums">
            {selectedSubfolderCount > 0
              ? t('library.folderImport.selectedSummaryWithSubfolders', {
                  selected: selected.size,
                  total: files.length,
                  subfolders: selectedSubfolderCount,
                })
              : t('library.folderImport.selectedSummary', {
                  selected: selected.size,
                  total: files.length,
                })}
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              disabled={busy || selected.size === 0}
              onClick={() => {
                const chosen = files.filter((_, index) => selected.has(index))
                onConfirm(chosen, preserveHierarchy)
              }}
            >
              {t('library.folderImport.confirmImport', { count: selected.size })}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
