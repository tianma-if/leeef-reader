import type {
  CatalogAcquisition,
  CatalogEntry,
  NetworkLibraryConfig,
  NetworkLibraryKind,
} from '../api'

export function generateNetworkLibraryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `netlib-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function createDefaultNetworkLibrary(
  kind: NetworkLibraryKind,
  existing: readonly NetworkLibraryConfig[],
): NetworkLibraryConfig {
  const baseName = kind === 'opds' ? 'OPDS' : 'WebDAV'
  const sameCount = existing.filter((item) => item.kind === kind).length
  const name = sameCount === 0 ? baseName : `${baseName} ${sameCount + 1}`
  return {
    id: generateNetworkLibraryId(),
    name,
    kind,
    url: '',
    authType: kind === 'webdav' ? 'basic' : 'none',
    username: '',
    password: '',
    token: '',
    headerName: '',
    headerValue: '',
    allowInsecureTls: false,
  }
}

export function isNetworkLibraryConfigured(config: NetworkLibraryConfig): boolean {
  if (!config.url.trim()) return false
  switch (config.authType) {
    case 'none':
      return true
    case 'basic':
      return Boolean(config.username?.trim())
    case 'bearer':
      return Boolean(config.token?.trim())
    case 'header':
      return Boolean(config.headerName?.trim() && config.headerValue?.trim())
  }
}

export function isLocalOnlyUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim())
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0'
  } catch {
    return false
  }
}

export function sanitizeSourceHost(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim())
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''
    return `${parsed.host}${path}`
  } catch {
    return rawUrl.trim()
  }
}

export function formatBytes(bytes?: number | null): string | null {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return null
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`
  const gb = mb / 1024
  return `${gb.toFixed(2)} GB`
}

export function resolvePreferredAcquisition(entry: CatalogEntry): CatalogAcquisition | null {
  return entry.acquisitions.find((item) => item.supported) ?? null
}

export function filterCatalogEntries(
  entries: readonly CatalogEntry[],
  keyword: string,
): CatalogEntry[] {
  const needle = keyword.trim().toLowerCase()
  if (!needle) return [...entries]
  return entries.filter((entry) => {
    if (entry.title.toLowerCase().includes(needle)) return true
    if (entry.subtitle?.toLowerCase().includes(needle)) return true
    if (entry.authors.some((author) => author.toLowerCase().includes(needle))) return true
    if (entry.summary?.toLowerCase().includes(needle)) return true
    if (entry.subjects.some((subject) => subject.toLowerCase().includes(needle))) return true
    return false
  })
}

export function normalizeSourceDraft(draft: NetworkLibraryConfig): NetworkLibraryConfig {
  const trimmedUrl = draft.url.trim()
  const fallbackName =
    draft.name.trim() || sanitizeSourceHost(trimmedUrl) || (draft.kind === 'opds' ? 'OPDS' : 'WebDAV')
  const normalized: NetworkLibraryConfig = {
    id: draft.id || generateNetworkLibraryId(),
    name: fallbackName,
    kind: draft.kind,
    url: trimmedUrl,
    authType: draft.authType,
    allowInsecureTls: Boolean(draft.allowInsecureTls),
  }
  if (draft.authType === 'basic') {
    normalized.username = draft.username?.trim() ?? ''
    normalized.password = draft.password ?? ''
  } else if (draft.authType === 'bearer') {
    normalized.token = draft.token?.trim() ?? ''
  } else if (draft.authType === 'header') {
    normalized.headerName = draft.headerName?.trim() ?? ''
    normalized.headerValue = draft.headerValue?.trim() ?? ''
  }
  return normalized
}
