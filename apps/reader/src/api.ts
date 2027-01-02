import { Channel, convertFileSrc, invoke } from '@tauri-apps/api/core'
import { t } from './i18n'
import { translateBackendMessage } from './i18n/backendMessages'
import type { ThemeName } from './reader/bookStyles'
import type { ExternalDictionaryMode } from './reader/externalDictionary'

export type AppInfo = {
  version: string
  platform: string
  osVersion: string | null
  arch: string
  debug: boolean
  tauriVersion: string
  webviewVersion: string | null
}

export type McpBindHostOption = {
  address: string
  interfaceName: string
  kind: 'loopback' | 'tailscale' | 'lan' | 'other' | 'wildcard'
}

export type McpStatus = {
  running: boolean
  endpoint: string | null
  token: string | null
  databasePath: string
  error: string | null
  bindHost: string
  preferredPort: number | null
  activePort: number | null
  isWildcardBind: boolean
  isRemoteBind: boolean
  reachableEndpoints: string[]
  availableBindHosts: McpBindHostOption[]
}

export type Book = {
  id: string
  sha256: string
  title: string
  author?: string | null
  description?: string | null
  mediaType: string
  filePath?: string | null
  coverPath?: string | null
  rating?: number | null
  isAvailableLocally: boolean
  createdAt: string
  updatedAt: string
  progress: number
  locator?: string | null
  chapterTitle?: string | null
  tags: string[]
  shelfIds: string[]
}

export type CustomFont = {
  id: string
  name: string
  format: 'ttf' | 'otf' | 'woff2'
  fileName: string
  byteSize: number
  createdAt: string
}

export type ReadingDestination = { book: Book; previewLocator: string | null }

export type OpenOrImportOutcome = { book: Book; imported: boolean }

export type FormatAssociationStatus = {
  format: string
  extensions: string[]
  isDefault: boolean
}

export type DefaultReaderStatus = {
  supported: boolean
  platform: string
  allDefault: boolean
  defaultCount: number
  totalCount: number
  formats: FormatAssociationStatus[]
  openWithOnlyFormats: string[]
  canOpenSystemSettings: boolean
  needsSystemSettingsConfirmation: boolean
}

export type Excerpt = {
  id: string
  bookId: string
  locator: string
  quote: string
  note?: string | null
  color: string
  createdAt: string
  bookTitle?: string | null
  chapter?: ExcerptChapter | null
}

export type ExcerptChapter = { key: string; title: string; path?: string[] }

export type Bookmark = {
  id: string
  bookId: string
  locator: string
  title?: string | null
  note?: string | null
  createdAt: string
}

export type Tag = { id: string; name: string; color: number }
export type Shelf = { id: string; parentId?: string | null; name: string; sortOrder: number }
export type Session = {
  id: string
  bookId: string
  startedAt: string
  endedAt: string
  durationSeconds: number
}

export type Settings = {
  theme?: ThemeName
  einkMode?: boolean
  volumeKeyPageTurn?: boolean
  volumeKeyPageTurnReversed?: boolean
  externalDictionaryEnabled?: boolean
  externalDictionaryMode?: ExternalDictionaryMode
  externalDictionaryUrlTemplate?: string
  lightFontColor?: string
  darkFontColor?: string
  fontSize?: number
  fontWeight?: 400 | 500 | 600
  lineHeight?: number
  paragraphSpacing?: number
  pageMargin?: number
  fontFamily?: string
  flow?: 'paginated' | 'scrolled'
  /** Mobile paginated turn. `push` is the paginator strip; `slide` is the captured sheet. */
  pageTurn?: 'push' | 'slide'
  columns?: 1 | 2
  pdfZoom?: 'fit-page' | 'fit-width' | number
  pdfCropMargins?: boolean
  pdfReflow?: boolean
  ttsRate?: number
  aiEndpoint?: string
  aiKey?: string
  aiModel?: string
  syncBackend?: 's3' | 'webdav' | ''
  syncEndpoint?: string
  syncUsername?: string
  syncPassword?: string
  syncBucket?: string
  syncRegion?: string
  syncAccessKey?: string
  syncSecretKey?: string
  syncPrefix?: string
  syncLibrary?: boolean
  autoSync?: boolean
  chinese?: 'original' | 'simplified' | 'traditional'
  noteConnectors?: NoteConnectorConfig[]
  localNoteConnectors?: NoteConnectorConfig[]
  networkLibraries?: NetworkLibraryConfig[]
}

export type NetworkLibraryKind = 'opds' | 'webdav'
export type NetworkLibraryAuthType = 'none' | 'basic' | 'bearer' | 'header'

export type NetworkLibraryConfig = {
  id: string
  name: string
  kind: NetworkLibraryKind
  url: string
  authType: NetworkLibraryAuthType
  username?: string
  password?: string
  token?: string
  headerName?: string
  headerValue?: string
  allowInsecureTls?: boolean
}

export type CatalogEntryKind = 'navigation' | 'book'

export type CatalogSearchInfo = {
  templateUrl: string
  title?: string | null
}

export type CatalogFacetLink = {
  title: string
  href: string
  active: boolean
  count?: number | null
}

export type CatalogFacetGroup = {
  title: string
  links: CatalogFacetLink[]
}

export type CatalogAcquisition = {
  href: string
  mediaType: string
  formatLabel: string
  title?: string | null
  sizeBytes?: number | null
  supported: boolean
}

export type CatalogEntry = {
  id: string
  kind: CatalogEntryKind
  title: string
  subtitle?: string | null
  authors: string[]
  summary?: string | null
  updated?: string | null
  language?: string | null
  publisher?: string | null
  subjects: string[]
  navigationUrl?: string | null
  coverUrl?: string | null
  thumbnailUrl?: string | null
  acquisitions: CatalogAcquisition[]
  sizeBytes?: number | null
  localBookId?: string | null
}

export type CatalogPage = {
  sourceId: string
  kind: NetworkLibraryKind
  title: string
  currentUrl: string
  protocolVersion?: string | null
  search?: CatalogSearchInfo | null
  nextUrl?: string | null
  prevUrl?: string | null
  facets: CatalogFacetGroup[]
  entries: CatalogEntry[]
}

export type NetworkLibraryTestResult = {
  ok: boolean
  protocolVersion?: string | null
  title?: string | null
  entryCount: number
  message: string
}

export type DownloadNetworkBookRequest = {
  sourceId: string
  remoteKey: string
  url: string
  title: string
  author?: string | null
  description?: string | null
  mediaType?: string | null
  coverUrl?: string | null
  targetShelfId?: string | null
}

export type NetworkBookDownloadOutcome = {
  book: Book
  imported: boolean
}

export type NetworkBookDownloadProgress = {
  sourceId: string
  remoteKey: string
  receivedBytes: number
  totalBytes?: number | null
}

export type ConnectorProvider = 'edgeever' | 'obsidian' | 'notion'

export type ObsidianFilenameTemplate = 'title' | 'title-author'

export type NotionTargetType = 'database' | 'page'

export type EdgeEverConnectorConfig = {
  id: string
  provider: 'edgeever'
  name: string
  syncExcerpts: boolean
  syncStats: boolean
  endpoint: string
  token: string
  notebookId: string
  notebookName?: string
}

export type ObsidianConnectorConfig = {
  id: string
  provider: 'obsidian'
  name: string
  syncExcerpts: boolean
  syncStats: boolean
  vaultPath: string
  excerptsFolder: string
  statsFilePath: string
  filenameTemplate: ObsidianFilenameTemplate
  includeFrontmatter: boolean
}

export type NotionConnectorConfig = {
  id: string
  provider: 'notion'
  name: string
  syncExcerpts: boolean
  syncStats: boolean
  token: string
  targetType: NotionTargetType
  targetId: string
  targetName?: string
  statsParentPageId?: string
}

export type NoteConnectorConfig =
  | EdgeEverConnectorConfig
  | ObsidianConnectorConfig
  | NotionConnectorConfig

export type ProviderCapabilities = {
  provider: ConnectorProvider
  supportsExcerpts: boolean
  supportsStats: boolean
  supportsTargetDiscovery: boolean
  portable: boolean
  desktopOnly: boolean
}

export type ConnectorTarget = {
  id: string
  name: string
  kind?: string
  description?: string
}

export type ConnectorSyncAttempt = {
  finishedAt: number
  succeeded: boolean
  error?: string
}

export type ConnectorStatus = {
  id: string
  provider: ConnectorProvider
  name: string
  portable: boolean
  desktopOnly: boolean
  enabled: boolean
  excerptsEnabled: boolean
  statsEnabled: boolean
  configured: boolean
  targetSummary: string | null
  pendingBooks: number
  errorCount: number
  lastAttempt: ConnectorSyncAttempt | null
}

export type ConnectorSyncResult = {
  configured: boolean
  synced: number
  skipped: number
  failed: number
  errors: string[]
}

export type PairedDevice = {
  id: string
  name: string | null
  platform?: string | null
  osVersion?: string | null
  model?: string | null
  lastSeenAt?: number | null
}

export type SettingsSyncStatus = {
  paired: boolean
  currentDevice?: PairedDevice | null
  pairedDevices: PairedDevice[]
  configured: boolean
  autoSync: boolean
  running: boolean
  lastSuccessAt?: number
  lastError?: string
  appliedValues: number
  lastAttemptAt?: number
  libraryEnabled: boolean
  pendingRecords?: number
  progress: {
    phase: string
    completed: number
    total: number
    currentItem?: string
    currentBookHash?: string
  }
}

export type LibraryRevision = { modifiedAt: number; deviceId: string }
export type LibraryHistoryRecord = LibraryRevision & {
  table: 'excerpts' | 'reading_progresses'
  key: string
  deleted: boolean
  data: { quote?: string; note?: string | null; locator?: string; progress?: number; chapter_title?: string | null; is_deleted?: number }
}
export type LibraryHistoryEntry = {
  id: number
  bookTitle: string
  restorable: boolean
  record: LibraryHistoryRecord
  current: LibraryHistoryRecord | null
}

export type BackupPreview = { books: number; excerpts: number; bookmarks: number; bytes: number; matchingBooks: number }
export type BookFileExportResult = { saved: boolean; outputPath: string | null }
export type PortableExportOptions = {
  bookIds?: string[]
  shelfIds?: string[]
  preserveShelves?: boolean
  includeMetadata?: boolean
  revealAfter?: boolean
}
export type PortableExportResult = {
  cancelled: boolean
  exportedBooks: number
  skippedUnavailable: number
  exportedNotes: number
  outputDir: string | null
}

export type PickedFolderFile = {
  name: string
  relativePath?: string[]
  data?: string
  token?: string
}

export type PickedBookFolder = {
  folderName: string | null
  files: PickedFolderFile[]
}

export type DroppedImportGroup = {
  folderName: string | null
  files: PickedFolderFile[]
}

export type PairingOffer = {
  sessionId: string
  code: string
  expiresAt: number
  qr: { width: number; modules: string } | null
}

export type PairingPeer = {
  name: string
  sessionId: string
  hostPublicKey: string
  addresses: string[]
  port: number
  expiresAt: number
}

export type PairingHostStatus = {
  active: boolean
  completed: boolean
  pending: { id: string; deviceName: string; verification: string } | null
}

const asBytes = (raw: ArrayBuffer | Uint8Array | number[]): Uint8Array<ArrayBuffer> =>
  raw instanceof ArrayBuffer ? new Uint8Array(raw) : new Uint8Array(raw)

const toB64 = (bytes: Uint8Array) => {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)))
  }
  return btoa(binary)
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args)
  } catch (cause) {
    const raw = cause instanceof Error ? cause.message : String(cause)
    throw translateBackendMessage(raw)
  }
}

export const api = {
  takeOpenedFiles: () => call<PickedFolderFile[]>('take_opened_files'),
  takeReadingLink: () => call<ReadingDestination | null>('take_reading_link'),
  listBooks: () => call<Book[]>('list_books'),
  importBook: (input: {
    name: string
    data: Uint8Array
    title?: string
    author?: string
    mediaType: string
    cover?: Uint8Array
  }) =>
    call<Book>('import_book', {
      payload: {
        name: input.name,
        data: toB64(input.data),
        title: input.title ?? null,
        author: input.author ?? null,
        mediaType: input.mediaType,
        cover: input.cover ? toB64(input.cover) : null,
      },
    }),
  importStagedBook: (input: {
    token: string
    name: string
    title?: string
    author?: string
    mediaType: string
  }) =>
    call<Book>('import_staged_book', {
      payload: {
        token: input.token,
        name: input.name,
        title: input.title ?? null,
        author: input.author ?? null,
        mediaType: input.mediaType,
      },
    }),
  openOrImportBook: (input: {
    name: string
    data: Uint8Array
    sourceData?: Uint8Array
    title?: string
    author?: string
    mediaType: string
    cover?: Uint8Array
  }) =>
    call<OpenOrImportOutcome>('open_or_import_book', {
      payload: {
        name: input.name,
        data: toB64(input.data),
        sourceData: input.sourceData ? toB64(input.sourceData) : null,
        title: input.title ?? null,
        author: input.author ?? null,
        mediaType: input.mediaType,
        cover: input.cover ? toB64(input.cover) : null,
      },
    }),
  openOrImportStagedBook: (input: {
    token: string
    name: string
    title?: string
    author?: string
    mediaType: string
  }) =>
    call<OpenOrImportOutcome>('open_or_import_staged_book', {
      payload: {
        token: input.token,
        name: input.name,
        title: input.title ?? null,
        author: input.author ?? null,
        mediaType: input.mediaType,
      },
    }),
  deleteBook: (id: string) => call('delete_book', { id }),
  updateBook: (id: string, title?: string, author?: string, rating?: number) =>
    call('update_book', { id, title: title ?? null, author: author ?? null, rating: rating ?? null }),
  bookBytes: async (id: string) =>
    asBytes(await call<ArrayBuffer | number[]>('book_bytes', { id })),
  openEpub: async (id: string, locator?: string | null) => {
    const raw = await call<ArrayBuffer | number[]>('open_epub', {
      id,
      locator: locator ?? null,
    })
    return JSON.parse(new TextDecoder().decode(asBytes(raw))) as {
      sizes: Record<string, number>
      prefetched: Record<string, string>
    }
  },
  readEpubEntry: async (id: string, name: string) =>
    asBytes(await call<ArrayBuffer | number[]>('read_epub_entry', { id, name })),
  closeEpub: (id: string) => call<void>('close_epub', { id }),
  openPdf: (id: string) => call<{ size: number }>('open_pdf', { id }),
  readPdfRange: async (id: string, begin: number, end: number) =>
    asBytes(await call<ArrayBuffer | number[]>('read_pdf_range', { id, begin, end })),
  closePdf: (id: string) => call<void>('close_pdf', { id }),
  bookCover: async (id: string) =>
    asBytes(await call<ArrayBuffer | number[]>('book_cover', { id })),
  revealBook: (id: string) => call<void>('reveal_book', { id }),
  exportBookFile: (id: string) =>
    call<BookFileExportResult>('export_book_file', {
      id,
      dialogTitle: t('nativeDialog.exportBookFileTitle'),
      filterLabel: t('nativeDialog.ebooksFilter'),
    }),
  exportPortableLibrary: (options: PortableExportOptions = {}) =>
    call<PortableExportResult>('export_portable_library', {
      options,
      dialogTitle: t('nativeDialog.exportPortableLibraryTitle'),
    }),
  bookFileUrl: (filePath: string) => convertFileSrc(filePath),
  saveProgress: (
    bookId: string,
    locator: string,
    progress: number,
    chapterTitle?: string,
  ) => call('save_progress', { bookId, locator, progress, chapterTitle: chapterTitle ?? null }),
  listExcerpts: (bookId?: string) =>
    call<Excerpt[]>('list_excerpts', { bookId: bookId ?? null }),
  createExcerpt: (input: {
    bookId: string
    locator: string
    quote: string
    note?: string
    color: string
    chapter?: ExcerptChapter
  }) =>
    call<string>('create_excerpt', {
      bookId: input.bookId,
      locator: input.locator,
      quote: input.quote,
      note: input.note ?? null,
      color: input.color,
      chapter: input.chapter ?? null,
    }),
  cacheExcerptChapters: (
    bookId: string,
    chapters: [string, ExcerptChapter][],
    options?: { scheduleSync?: boolean },
  ) =>
    call<void>('cache_excerpt_chapters', {
      bookId,
      chapters,
      scheduleSync: options?.scheduleSync ?? null,
    }),
  updateExcerpt: (input: {
    id: string
    quote: string
    note?: string
    color: string
  }) => call('update_excerpt', {
    id: input.id,
    quote: input.quote,
    note: input.note ?? null,
    color: input.color,
  }),
  deleteExcerpt: (id: string) => call('delete_excerpt', { id }),
  listBookmarks: (bookId: string) => call<Bookmark[]>('list_bookmarks', { bookId }),
  addBookmark: (bookId: string, locator: string, title?: string) =>
    call('add_bookmark', { bookId, locator, title: title ?? null }),
  deleteBookmark: (id: string) => call('delete_bookmark', { id }),
  listShelves: () => call<Shelf[]>('list_shelves'),
  createShelf: (name: string, parentId?: string) =>
    call<string>('create_shelf', { name, parentId: parentId ?? null }),
  renameShelf: (id: string, name: string) => call<void>('rename_shelf', { id, name }),
  moveShelf: (id: string, parentId: string | null) =>
    call<void>('move_shelf', { id, parentId }),
  deleteShelf: (id: string) => call<void>('delete_shelf', { id }),
  moveBookToShelf: (bookId: string, shelfId: string | null) =>
    call<void>('move_book_to_shelf', { bookId, shelfId }),
  addBookToShelf: (shelfId: string, bookId: string) =>
    call('add_book_to_shelf', { shelfId, bookId }),
  removeBookFromShelf: (shelfId: string, bookId: string) =>
    call('remove_book_from_shelf', { shelfId, bookId }),
  listTags: () => call<Tag[]>('list_tags'),
  createTag: (name: string, color: number) => call('create_tag', { name, color }),
  setBookTag: (bookId: string, tagId: string, on: boolean) =>
    call('set_book_tag', { bookId, tagId, on }),
  recordSession: (bookId: string, seconds: number) =>
    call('record_session', { bookId, seconds }),
  listSessions: () => call<Session[]>('list_sessions'),
  getAppInfo: () => call<AppInfo>('get_app_info'),
  getSettings: () => call<Settings>('get_settings'),
  saveSettings: (value: Settings) => call('save_settings', { value }),
  listCustomFonts: () => call<CustomFont[]>('list_custom_fonts'),
  importCustomFont: (input: { fileName: string; data: Uint8Array; name?: string }) =>
    call<CustomFont>('import_custom_font', {
      payload: {
        fileName: input.fileName,
        data: toB64(input.data),
        name: input.name ?? null,
      },
    }),
  readCustomFontBytes: async (id: string) =>
    asBytes(await call<ArrayBuffer | number[]>('read_custom_font_bytes', { id })),
  deleteCustomFont: (id: string) => call<boolean>('delete_custom_font', { id }),
  connectorProviders: () => call<ProviderCapabilities[]>('connector_providers'),
  connectorStatus: () => call<ConnectorStatus[]>('connector_status'),
  connectorTest: async (draft: NoteConnectorConfig) => {
    const res = await call<{ ok: boolean; message: string }>('connector_test', { draft })
    return { ...res, message: translateBackendMessage(res.message) }
  },
  connectorDiscoverTargets: (draft: NoteConnectorConfig) =>
    call<ConnectorTarget[]>('connector_discover_targets', { draft }),
  connectorSyncAll: async (connectorId?: string) => {
    const res = await call<ConnectorSyncResult>('connector_sync_all', { connectorId })
    return { ...res, errors: res.errors.map((item) => translateBackendMessage(item)) }
  },
  connectorPickDirectory: (dialogTitle?: string) =>
    call<string | null>('connector_pick_directory', { dialogTitle }),
  mcpStart: () => call<McpStatus>('mcp_start'),
  mcpStop: () => call<McpStatus>('mcp_stop'),
  mcpStatus: () => call<McpStatus>('mcp_status'),
  mcpUpdateConfig: (bindHost: string, preferredPort: number | null) =>
    call<McpStatus>('mcp_update_config', { bindHost, preferredPort }),
  mcpRotateToken: () => call<McpStatus>('mcp_rotate_token'),
  networkLibraryTest: async (draft: NetworkLibraryConfig) => {
    const res = await call<NetworkLibraryTestResult>('network_library_test', { draft })
    return { ...res, message: translateBackendMessage(res.message) }
  },
  networkLibraryBrowse: (sourceId: string, url?: string | null, query?: string | null) =>
    call<CatalogPage>('network_library_browse', {
      sourceId,
      url: url ?? null,
      query: query ?? null,
    }),
  networkLibraryCover: async (sourceId: string, url: string) =>
    asBytes(await call<ArrayBuffer | number[]>('network_library_cover', { sourceId, url })),
  networkLibraryDownloadBook: (request: DownloadNetworkBookRequest) =>
    call<NetworkBookDownloadOutcome>('network_library_download_book', { request }),
  defaultReaderStatus: () => call<DefaultReaderStatus>('default_reader_status'),
  setDefaultReader: () => call<DefaultReaderStatus>('set_default_reader'),
  openSystemDefaultApps: () => call<void>('open_system_default_apps'),
  pairingStart: () => call<PairingOffer>('pairing_start'),
  pairingJoin: (code: string, replaceExisting = false) =>
    call<SettingsSyncStatus>('pairing_join', { code, replaceExisting }),
  pairingNearby: () => call<PairingPeer[]>('pairing_nearby'),
  pairingJoinPeer: (peer: PairingPeer, replaceExisting: boolean, onVerification: (code: string) => void) => {
    const verification = new Channel<string>(onVerification)
    return call<SettingsSyncStatus>('pairing_join_peer', { peer, replaceExisting, verification })
  },
  pairingScanQr: (replaceExisting: boolean) =>
    call<SettingsSyncStatus | null>('pairing_scan_qr', { replaceExisting }),
  pairingStatus: (sessionId: string) => call<PairingHostStatus>('pairing_status', { sessionId }),
  pairingDecide: (sessionId: string, approvalId: string, approve: boolean) =>
    call<void>('pairing_decide', { sessionId, approvalId, approve }),
  pairingStop: (sessionId: string) => call<void>('pairing_stop', { sessionId }),
  pairingCancelJoin: () => call<void>('pairing_cancel_join'),
  libraryHistory: (beforeId: number | null = null, kind: 'excerpts' | 'reading_progresses' | null = null) => call<LibraryHistoryEntry[]>('library_history', { beforeId, kind }),
  libraryHistoryRestore: (id: number, expected: LibraryRevision | null) => call<void>('library_history_restore', { id, expected }),
  settingsSyncStatus: () => call<SettingsSyncStatus>('settings_sync_status'),
  setDeviceName: (name: string | null) => call<SettingsSyncStatus>('set_device_name', { name }),
  settingsSyncNow: () => call<SettingsSyncStatus>('settings_sync_now'),
  syncDownloadBook: (id: string) => call<Book>('sync_download_book', { id }),
  settingsRecoveryExport: (password: string) =>
    call<string>('settings_recovery_export', { password }),
  settingsRecoveryImport: (packageText: string, password: string, replaceExisting: boolean) =>
    call<SettingsSyncStatus>('settings_recovery_import', {
      package: packageText,
      password,
      replaceExisting,
    }),
  libraryBackupExport: (password: string) => call<string>('library_backup_export', { password }),
  libraryBackupExportToFile: async (password: string, filename: string) => ({
    saved: await call<boolean>('library_backup_export_to_file', {
      password,
      filename,
      title: t('nativeDialog.saveBackupTitle'),
      filterLabel: t('nativeDialog.backupFileFilter'),
    }),
  }),
  libraryBackupPreview: (packageText: string, password: string) =>
    call<BackupPreview>('library_backup_preview', { package: packageText, password }),
  libraryBackupPreviewStaged: (token: string, password: string) =>
    call<BackupPreview>('library_backup_preview_staged', { token, password }),
  libraryBackupRestore: (packageText: string, password: string, preferBackup: boolean) =>
    call<number>('library_backup_restore', { package: packageText, password, preferBackup }),
  libraryBackupRestoreStaged: (token: string, password: string, preferBackup: boolean) =>
    call<number>('library_backup_restore_staged', { token, password, preferBackup }),
  pickBackupFile: async () => {
    const result = await call<{ file: { name: string; token?: string | null } | null }>(
      'plugin:native-bridge|pick_backup_file',
      {
        payload: {
          title: t('nativeDialog.pickBackupTitle'),
          filterLabel: t('nativeDialog.backupFileFilter'),
        },
      },
    )
    return result.file?.token ? { name: result.file.name, token: result.file.token } : null
  },
  pickBooks: () =>
    call<PickedFolderFile[]>('plugin:native-bridge|pick_books', {
      payload: {
        title: t('nativeDialog.pickBooksTitle'),
        filterLabel: t('nativeDialog.ebooksFilter'),
      },
    }),
  pickBookFolder: () =>
    call<PickedBookFolder>('plugin:native-bridge|pick_book_folder', {
      payload: {
        title: t('nativeDialog.pickBookFolderTitle'),
      },
    }),
  readStagedImportFile: async (token: string) =>
    asBytes(
      await call<ArrayBuffer | number[]>('plugin:native-bridge|read_staged_import_file', {
        token,
      }),
    ),
  saveTextFile: (filename: string, content: string) =>
    call<{ saved: boolean }>('plugin:native-bridge|save_text_file', {
      payload: {
        filename,
        content,
        title: t('nativeDialog.saveExportTitle'),
        filterLabel: t('nativeDialog.textFileFilter'),
      },
    }),
  setSystemBars: (background: string, dark: boolean) =>
    call<void>('plugin:native-bridge|set_system_bars', {
      payload: { background, dark },
    }),
  getScreenBrightness: () =>
    call<{ brightness: number; supported: boolean }>('plugin:native-bridge|get_screen_brightness'),
  setScreenBrightness: (brightness: number | null) =>
    call<void>('plugin:native-bridge|set_screen_brightness', {
      payload: { brightness },
    }),
  lookupExternalDictionary: (input: {
    word: string
    mode?: ExternalDictionaryMode
    urlTemplate?: string
  }) =>
    call<{ launched: boolean; provider?: string | null }>(
      'plugin:native-bridge|lookup_external_dictionary',
      {
        payload: {
          word: input.word,
          mode: input.mode ?? null,
          urlTemplate: input.urlTemplate ?? null,
        },
      },
    ),
}

export const isAndroid = () => /Android/i.test(navigator.userAgent)
export const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
export const isMacOS = () => !isMobile() && /Mac|Macintosh/i.test(navigator.userAgent)
export const isTauriRuntime = () =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
