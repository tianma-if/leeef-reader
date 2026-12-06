import { describe, expect, it } from 'vitest'
import type { PickedFolderFile } from '../api'
import { buildImportTree, countSelectedSubfolders, filterImportTree } from './folderImportTree'

describe('folderImportTree', () => {
  const sampleFiles: PickedFolderFile[] = [
    { name: '概论.epub', token: 't1' },
    { name: '三体.epub', relativePath: ['小说', '科幻'], token: 't2' },
    { name: '流浪地球.epub', relativePath: ['小说', '科幻'], token: 't3' },
    { name: '史记.pdf', relativePath: ['历史'], token: 't4' },
  ]

  it('builds a nested folder tree with accurate recursive counts and indices', () => {
    const tree = buildImportTree('A', sampleFiles)
    expect(tree.name).toBe('A')
    expect(tree.totalFileCount).toBe(4)
    expect(tree.files.map((f) => f.file.name)).toEqual(['概论.epub'])
    expect(tree.children.map((c) => c.name)).toEqual(['历史', '小说'])

    const novel = tree.children.find((c) => c.name === '小说')!
    expect(novel.totalFileCount).toBe(2)
    expect(novel.children.map((c) => c.name)).toEqual(['科幻'])
    expect(novel.children[0].files.map((f) => f.file.name)).toEqual(['流浪地球.epub', '三体.epub'])
    expect(novel.children[0].allFileIndices.sort()).toEqual([1, 2])
  })

  it('filters by book filename or subfolder name', () => {
    const tree = buildImportTree('A', sampleFiles)

    const byBook = filterImportTree(tree, '三体')
    expect(byBook?.totalFileCount).toBe(1)
    expect(byBook?.allFileIndices).toEqual([1])

    const byFolder = filterImportTree(tree, '科幻')
    expect(byFolder?.totalFileCount).toBe(2)
    expect(byFolder?.allFileIndices.sort()).toEqual([1, 2])

    expect(filterImportTree(tree, '不存在的书')).toBeNull()
  })

  it('counts unique ancestor subfolders for selected books', () => {
    expect(countSelectedSubfolders(sampleFiles, new Set([0]))).toBe(0)
    expect(countSelectedSubfolders(sampleFiles, new Set([1, 2]))).toBe(2) // 小说 + 小说/科幻
    expect(countSelectedSubfolders(sampleFiles, new Set([0, 1, 2, 3]))).toBe(3) // 历史 + 小说 + 小说/科幻
  })
})
