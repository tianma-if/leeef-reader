import type { PickedFolderFile } from '../api'
import { compareLocaleStrings, t } from '../i18n'

export type ImportTreeFile = {
  index: number
  file: PickedFolderFile
  ext: string
}

export type ImportTreeNode = {
  id: string
  name: string
  path: string[]
  depth: number
  children: ImportTreeNode[]
  files: ImportTreeFile[]
  totalFileCount: number
  allFileIndices: number[]
}

function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return ''
  return name.slice(dot + 1).toUpperCase()
}

export function buildImportTree(rootName: string, files: readonly PickedFolderFile[]): ImportTreeNode {
  const root: ImportTreeNode = {
    id: '__root__',
    name: rootName.trim() || t('library.folderFallback'),
    path: [],
    depth: 0,
    children: [],
    files: [],
    totalFileCount: 0,
    allFileIndices: [],
  }

  const childMapByNode = new Map<ImportTreeNode, Map<string, ImportTreeNode>>()
  childMapByNode.set(root, new Map())

  files.forEach((file, index) => {
    const segments = (file.relativePath ?? []).map((segment) => segment.trim()).filter(Boolean)
    let cursor = root
    const pathSoFar: string[] = []
    for (const segment of segments) {
      pathSoFar.push(segment)
      let childrenMap = childMapByNode.get(cursor)
      if (!childrenMap) {
        childrenMap = new Map()
        childMapByNode.set(cursor, childrenMap)
      }
      let next = childrenMap.get(segment)
      if (!next) {
        next = {
          id: pathSoFar.join('/'),
          name: segment,
          path: [...pathSoFar],
          depth: pathSoFar.length,
          children: [],
          files: [],
          totalFileCount: 0,
          allFileIndices: [],
        }
        childrenMap.set(segment, next)
        cursor.children.push(next)
      }
      cursor = next
    }
    cursor.files.push({ index, file, ext: fileExtension(file.name) })
  })

  const finalize = (node: ImportTreeNode): number[] => {
    node.children.sort((a, b) => compareLocaleStrings(a.name, b.name))
    node.files.sort((a, b) => compareLocaleStrings(a.file.name, b.file.name))
    const indices: number[] = node.files.map((item) => item.index)
    for (const child of node.children) {
      indices.push(...finalize(child))
    }
    node.allFileIndices = indices
    node.totalFileCount = indices.length
    return indices
  }

  finalize(root)
  return root
}

export function filterImportTree(node: ImportTreeNode, rawQuery: string): ImportTreeNode | null {
  const query = rawQuery.trim().toLowerCase()
  if (!query) return node

  const folderMatches = node.depth > 0 && node.name.toLowerCase().includes(query)
  if (folderMatches) return node

  const matchingFiles = node.files.filter((item) => item.file.name.toLowerCase().includes(query))
  const matchingChildren = node.children
    .map((child) => filterImportTree(child, query))
    .filter((child): child is ImportTreeNode => child !== null)

  if (matchingFiles.length === 0 && matchingChildren.length === 0) {
    return null
  }

  const allFileIndices = [
    ...matchingFiles.map((item) => item.index),
    ...matchingChildren.flatMap((child) => child.allFileIndices),
  ]

  return {
    ...node,
    files: matchingFiles,
    children: matchingChildren,
    allFileIndices,
    totalFileCount: allFileIndices.length,
  }
}

export function countSelectedSubfolders(
  files: readonly PickedFolderFile[],
  selectedIndices: ReadonlySet<number>,
): number {
  const uniquePaths = new Set<string>()
  for (const index of selectedIndices) {
    const file = files[index]
    if (!file?.relativePath?.length) continue
    const prefix: string[] = []
    for (const raw of file.relativePath) {
      const segment = raw.trim()
      if (!segment) continue
      prefix.push(segment)
      uniquePaths.add(prefix.join('/'))
    }
  }
  return uniquePaths.size
}
