import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockApi, tauriRuntime } = vi.hoisted(() => ({
  tauriRuntime: { value: true },
  mockApi: {
    listCustomFonts: vi.fn(),
    importCustomFont: vi.fn(),
    readCustomFontBytes: vi.fn(),
    deleteCustomFont: vi.fn(),
  },
}))

vi.mock('../api', () => ({
  api: mockApi,
  isMobile: () => false,
  isTauriRuntime: () => tauriRuntime.value,
}))

import {
  MAX_CUSTOM_FONT_BYTES,
  deleteCustomFontById,
  ensureCustomFontsLoaded,
  importCustomFontFile,
  resetCustomFontsStateForTest,
  validateCustomFontFile,
} from './customFonts'
import { mountReadingFont } from './fontLoader'
import { getCustomFontEntries, resolveFont } from './fonts'

describe('customFonts', () => {
  beforeEach(() => {
    tauriRuntime.value = true
    resetCustomFontsStateForTest()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('validates extension and file size bounds', () => {
    expect(() => validateCustomFontFile({ name: 'bad.txt', size: 100 })).toThrow()
    expect(() => validateCustomFontFile({ name: 'empty.ttf', size: 0 })).toThrow()
    expect(() =>
      validateCustomFontFile({ name: 'huge.otf', size: MAX_CUSTOM_FONT_BYTES + 1 }),
    ).toThrow()
    expect(() => validateCustomFontFile({ name: 'valid.woff2', size: 1024 })).not.toThrow()
    expect(() => validateCustomFontFile({ name: 'NoExtension', size: 1024 })).not.toThrow()
  })

  it('imports, lists, mounts into iframe FontFace, and deletes custom fonts', async () => {
    const entry = {
      id: 'custom:0123456789abcdef01234567',
      name: '测试字体',
      format: 'ttf' as const,
      fileName: '0123456789abcdef01234567.ttf',
      byteSize: 32,
      createdAt: '1700000000',
    }
    mockApi.listCustomFonts.mockResolvedValueOnce([]).mockResolvedValueOnce([entry]).mockResolvedValueOnce([])
    mockApi.importCustomFont.mockResolvedValueOnce(entry)
    mockApi.readCustomFontBytes.mockResolvedValueOnce(new Uint8Array([0, 1, 0, 0, 5, 6]))
    mockApi.deleteCustomFont.mockResolvedValueOnce(true)

    expect(await ensureCustomFontsLoaded()).toEqual([])

    const file = new File([new Uint8Array([0, 1, 0, 0, 5, 6])], '测试字体.ttf')
    const imported = await importCustomFontFile(file)
    expect(imported.id).toBe(entry.id)
    expect(getCustomFontEntries()).toHaveLength(1)
    expect(resolveFont(entry.id).label).toBe('测试字体')

    const addedFaces: Array<{ family: string }> = []
    class FakeFontFace {
      family: string
      constructor(family: string, _source: ArrayBuffer) {
        this.family = family
      }
      async load() {
        return this
      }
    }
    const fakeDoc = {
      defaultView: { FontFace: FakeFontFace },
      fonts: {
        add: (face: { family: string }) => {
          addedFaces.push(face)
        },
        ready: Promise.resolve(),
      },
    } as unknown as Document

    await mountReadingFont(fakeDoc, entry.id, 500)
    expect(mockApi.readCustomFontBytes).toHaveBeenCalledWith(entry.id)
    expect(addedFaces).toHaveLength(1)
    expect(addedFaces[0].family).toBe('LeeefCustom_0123456789abcdef01234567')

    expect(await deleteCustomFontById(entry.id)).toBe(true)
    expect(getCustomFontEntries()).toEqual([])
    expect(resolveFont(entry.id).id).toBe('lxgw-wenkai')
  })
})
