import { describe, expect, it } from 'vitest'
import type { CatalogEntry, NetworkLibraryConfig } from '../api'
import { translateBackendMessage } from '../i18n/backendMessages'
import {
  createDefaultNetworkLibrary,
  filterCatalogEntries,
  formatBytes,
  isLocalOnlyUrl,
  isNetworkLibraryConfigured,
  normalizeSourceDraft,
  resolvePreferredAcquisition,
  sanitizeSourceHost,
} from './networkLibraryModel'

describe('networkLibraryModel', () => {
  it('creates numbered default sources for OPDS and WebDAV', () => {
    const firstOpds = createDefaultNetworkLibrary('opds', [])
    expect(firstOpds.name).toBe('OPDS')
    expect(firstOpds.authType).toBe('none')

    const secondOpds = createDefaultNetworkLibrary('opds', [firstOpds])
    expect(secondOpds.name).toBe('OPDS 2')

    const firstDav = createDefaultNetworkLibrary('webdav', [firstOpds])
    expect(firstDav.name).toBe('WebDAV')
    expect(firstDav.authType).toBe('basic')
  })

  it('validates required configuration fields by auth type', () => {
    const base: NetworkLibraryConfig = {
      id: '1',
      name: 'Library',
      kind: 'opds',
      url: 'https://books.example.com/opds',
      authType: 'none',
    }
    expect(isNetworkLibraryConfigured(base)).toBe(true)
    expect(isNetworkLibraryConfigured({ ...base, url: '   ' })).toBe(false)
    expect(isNetworkLibraryConfigured({ ...base, authType: 'basic', username: '' })).toBe(false)
    expect(isNetworkLibraryConfigured({ ...base, authType: 'basic', username: 'alice' })).toBe(true)
    expect(isNetworkLibraryConfigured({ ...base, authType: 'bearer', token: '' })).toBe(false)
    expect(isNetworkLibraryConfigured({ ...base, authType: 'bearer', token: 'tok' })).toBe(true)
    expect(
      isNetworkLibraryConfigured({ ...base, authType: 'header', headerName: 'X-Key', headerValue: '' }),
    ).toBe(false)
    expect(
      isNetworkLibraryConfigured({
        ...base,
        authType: 'header',
        headerName: 'X-Key',
        headerValue: 'secret',
      }),
    ).toBe(true)
  })

  it('detects localhost-only URLs and sanitizes host display without credentials', () => {
    expect(isLocalOnlyUrl('http://127.0.0.1:8083/opds')).toBe(true)
    expect(isLocalOnlyUrl('http://localhost:8080/dav')).toBe(true)
    expect(isLocalOnlyUrl('http://[::1]:8080/opds')).toBe(true)
    expect(isLocalOnlyUrl('http://192.168.1.10:8083/opds')).toBe(false)
    expect(isLocalOnlyUrl('https://books.example.com/opds')).toBe(false)

    expect(sanitizeSourceHost('https://user:pass@books.example.com:8443/opds/all')).toBe(
      'books.example.com:8443/opds/all',
    )
    expect(sanitizeSourceHost('https://books.example.com/')).toBe('books.example.com')
  })

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(null)).toBeNull()
    expect(formatBytes(0)).toBeNull()
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB')
  })

  it('selects preferred supported acquisition and filters entries across metadata', () => {
    const entries: CatalogEntry[] = [
      {
        id: '1',
        kind: 'book',
        title: 'Walden',
        authors: ['Henry David Thoreau'],
        summary: 'Life in the woods',
        subjects: ['Philosophy'],
        acquisitions: [
          {
            href: 'https://example.com/walden.cbz',
            mediaType: 'application/vnd.comicbook+zip',
            formatLabel: 'CBZ',
            supported: false,
          },
          {
            href: 'https://example.com/walden.epub',
            mediaType: 'application/epub+zip',
            formatLabel: 'EPUB',
            supported: true,
          },
        ],
      },
      {
        id: '2',
        kind: 'book',
        title: '三体',
        authors: ['刘慈欣'],
        summary: '科幻经典',
        subjects: ['Sci-Fi'],
        acquisitions: [
          {
            href: 'https://example.com/santi.cbz',
            mediaType: 'application/vnd.comicbook+zip',
            formatLabel: 'CBZ',
            supported: false,
          },
        ],
      },
    ]

    expect(resolvePreferredAcquisition(entries[0])?.formatLabel).toBe('EPUB')
    expect(resolvePreferredAcquisition(entries[1])).toBeNull()

    expect(filterCatalogEntries(entries, 'thoreau').map((e) => e.id)).toEqual(['1'])
    expect(filterCatalogEntries(entries, '科幻').map((e) => e.id)).toEqual(['2'])
    expect(filterCatalogEntries(entries, '').length).toBe(2)
  })

  it('normalizes source draft and strips unused auth credentials', () => {
    const normalized = normalizeSourceDraft({
      id: 'id-1',
      name: '  ',
      kind: 'opds',
      url: '  https://books.example.com/opds  ',
      authType: 'bearer',
      username: 'should-drop',
      password: 'should-drop',
      token: '  my-token  ',
      headerName: 'X-Old',
      headerValue: 'old',
    })
    expect(normalized.name).toBe('books.example.com/opds')
    expect(normalized.url).toBe('https://books.example.com/opds')
    expect(normalized.token).toBe('my-token')
    expect(normalized.username).toBeUndefined()
    expect(normalized.password).toBeUndefined()
    expect(normalized.headerName).toBeUndefined()
  })

  it('translates network library backend errors and test results across locales', () => {
    expect(
      translateBackendMessage('连接成功（OPDS 1.2），读取到 12 条记录', 'en'),
    ).toBe('Connected (OPDS 1.2), found 12 entries')
    expect(
      translateBackendMessage('网络书库认证失败（HTTP 401），请检查账号或令牌', 'en'),
    ).toBe('Authentication failed (HTTP 401); check your username, password, or token')
    expect(
      translateBackendMessage('目标服务器不支持 WebDAV 目录浏览（PROPFIND）', 'ja'),
    ).toBe('対象サーバーは WebDAV ディレクトリ閲覧（PROPFIND）に対応していません')
  })
})
