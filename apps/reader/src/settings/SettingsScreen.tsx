import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import {
  ALargeSmall,
  AlignVerticalSpaceAround,
  ArrowLeft,
  BookMarked,
  BookOpen,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Columns2,
  Database,
  FolderSync,
  HardDrive,
  History,
  Info,
  Languages,
  Monitor,
  MonitorSmartphone,
  Moon,
  MoveHorizontal,
  Palette,
  Pilcrow,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Sun,
  SunMoon,
  Type,
  Undo2,
  Volume2,
} from 'lucide-react'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import { api, isMacOS, isMobile, type EdgeEverNotebook, type Settings, type SettingsSyncStatus } from '../api'
import { useAndroidBackHandler } from '../lib/androidBack'
import { hasAiCredentials } from '../ai/provider'
import {
  fetchSettings,
  readCachedReadingSettings,
  readCachedSettings,
  saveSettingsCached,
} from '../lib/settingsCache'
import {
  fetchEdgeEverNotebooks,
  fetchSyncStatus,
  readCachedEdgeEverNotebooks,
  readCachedSyncStatus,
  writeCachedSyncStatus,
} from '../lib/runtimeCache'
import { prepareEdgeEverExcerptChapters } from '../reader/excerptChapters'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import {
  DARK_THEME_NAMES,
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  DEFAULT_FONT_WEIGHT,
  DEFAULT_LINE_HEIGHT,
  DEFAULT_PAGE_MARGIN,
  DEFAULT_PARAGRAPH_SPACING,
  FONT_WEIGHT_OPTIONS,
  LIGHT_THEME_NAMES,
  THEMES,
  resolveFontWeight,
  resolvePageMargin,
  resolveParagraphSpacing,
  resolveThemeName,
  type ThemeName,
} from '../reader/bookStyles'
import { mountReadingFont } from '../reader/fontLoader'
import { READING_FONTS, resolveFont } from '../reader/fonts'
import {
  appThemeForReadingTheme,
  readingThemeForAppMode,
  rememberReadingTheme,
  resolveAppThemeMode,
} from '../lib/appTheme'
import { LibraryBackup } from './LibraryBackup'
import { LibraryHistory } from './LibraryHistory'
import { McpSettings } from './McpSettings'
import { SyncCenter } from './SyncCenter'
import {
  PasswordInput,
  SettingGroup,
  SettingRow,
  SettingSegmented,
  SettingSliderRow,
  SettingSwitchRow,
} from './SettingControls'
import { EdgeEverStatusCard } from './EdgeEverStatusCard'
import { DevicePairing } from './DevicePairing'
import { PairedDevicesList } from './PairedDevicesList'
import { AboutCard } from './AboutCard'

export type SettingsSection = 'reading' | 'sync' | 'backup' | 'integrations' | 'about'

const SECTIONS: {
  id: SettingsSection
  label: string
  icon: typeof Palette
}[] = [
  { id: 'reading', label: '阅读与外观', icon: Palette },
  { id: 'sync', label: '多端同步', icon: Cloud },
  { id: 'backup', label: '数据与备份', icon: HardDrive },
  { id: 'integrations', label: 'AI 与集成', icon: Sparkles },
  { id: 'about', label: '关于', icon: Info },
]

const INSTANT_KEYS: readonly (keyof Settings)[] = [
  'theme',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'lineHeight',
  'paragraphSpacing',
  'pageMargin',
  'flow',
  'columns',
  'chinese',
  'ttsRate',
]

const DESKTOP_MEDIA_QUERY = '(min-width: 768px)'

const subscribeDesktopViewport = (callback: () => void) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => undefined
  }
  const media = window.matchMedia(DESKTOP_MEDIA_QUERY)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

const getDesktopViewportSnapshot = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(DESKTOP_MEDIA_QUERY).matches
    : true

const BUNDLED_READING_FONTS = READING_FONTS.filter((font) => font.group === 'reading')
const SYSTEM_READING_FONTS = READING_FONTS.filter((font) => font.group === 'system')
const PUBLISHER_READING_FONTS = READING_FONTS.filter((font) => font.group === 'publisher')

const FIELD_INPUT_CLASSNAME = 'h-9 bg-card text-[13px] dark:bg-input/30'
const SELECT_TRIGGER_CLASSNAME =
  'w-full bg-card text-[13px] data-[size=default]:h-9 dark:bg-input/30'

function ThemeSwatchDot({ themeKey }: { themeKey: ThemeName }) {
  const swatch = THEMES[themeKey]
  return (
    <span
      aria-hidden="true"
      className={cn(
        'size-3.5 shrink-0 rounded-full border',
        swatch.dark ? 'border-white/25' : 'border-black/15',
      )}
      style={{ backgroundColor: swatch.bg }}
    />
  )
}

export function SettingsScreen({
  initialSection,
  onBack,
}: {
  initialSection?: SettingsSection
  onBack?: () => void
} = {}) {
  const desktop = !isMobile()
  const macDesktop = isMacOS()
  const desktopViewport = useSyncExternalStore(
    subscribeDesktopViewport,
    getDesktopViewportSnapshot,
    () => true,
  )
  const { theme: appTheme, systemTheme, setTheme: setAppTheme } = useTheme()
  const [section, setSection] = useState<SettingsSection>(initialSection ?? 'reading')
  const [mobileSection, setMobileSection] = useState<SettingsSection | null>(
    initialSection ?? null,
  )
  const [initialFullSettings] = useState(() => readCachedSettings())
  const [value, setValue] = useState<Settings>(
    () => initialFullSettings ?? readCachedReadingSettings(),
  )
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [syncStatus, setSyncStatusState] = useState<SettingsSyncStatus | null>(() =>
    readCachedSyncStatus(),
  )
  const [edgeEverBusy, setEdgeEverBusy] = useState(false)
  const [edgeEverNotebooks, setEdgeEverNotebooks] = useState<EdgeEverNotebook[]>(
    () => readCachedEdgeEverNotebooks() ?? [],
  )
  const autoSaveTimer = useRef<number | undefined>(undefined)
  const persistedRef = useRef<Settings>(initialFullSettings ?? {})
  const settingsLoadedRef = useRef(initialFullSettings !== null)

  const setSyncStatus = (status: SettingsSyncStatus) => {
    writeCachedSyncStatus(status)
    setSyncStatusState(status)
  }

  useEffect(() => {
    if (initialSection) {
      setSection(initialSection)
      setMobileSection(initialSection)
    } else {
      setMobileSection(null)
    }
  }, [initialSection])

  const activeSection = desktopViewport ? section : mobileSection
  const resolvedFont = resolveFont(value.fontFamily)
  const resolvedWeight = resolveFontWeight(value.fontWeight)

  useEffect(() => {
    if (activeSection !== 'reading') return
    let cancelled = false
    const load = async () => {
      await mountReadingFont(document, resolvedFont.id, resolvedWeight).catch(() => undefined)
      for (const font of BUNDLED_READING_FONTS) {
        if (cancelled || font.id === resolvedFont.id) continue
        await mountReadingFont(document, font.id, resolvedWeight).catch(() => undefined)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [activeSection, resolvedFont.id, resolvedWeight])

  useEffect(() => {
    let disposed = false
    void fetchSettings()
      .then((settings) => {
        if (disposed) return
        settingsLoadedRef.current = true
        persistedRef.current = settings
        setValue(settings)
        if (desktop && settings.edgeEverEnabled) {
          void fetchEdgeEverNotebooks()
            .then((notebooks) => {
              if (!disposed) setEdgeEverNotebooks(notebooks)
            })
            .catch(() => undefined)
        }
      })
      .catch(() => undefined)
    let statusEvents = 0
    let unlistenStatus: UnlistenFn | undefined
    let unlistenSettings: UnlistenFn | undefined
    void listen<SettingsSyncStatus>('settings-sync-status', (event) => {
      statusEvents++
      writeCachedSyncStatus(event.payload)
      if (!disposed) setSyncStatusState(event.payload)
    })
      .then((stop) => {
        if (disposed) {
          stop()
          return
        }
        unlistenStatus = stop
        const observed = statusEvents
        void fetchSyncStatus({ force: true })
          .then((status) => {
            if (!disposed && observed === statusEvents) setSyncStatusState(status)
          })
          .catch((cause) => toast.error(`无法读取同步状态：${String(cause)}`))
      })
      .catch((cause) => toast.error(`无法订阅同步状态：${String(cause)}`))
    void listen('settings-synced', () => {
      void fetchSettings({ force: true })
        .then((settings) => {
          if (disposed) return
          settingsLoadedRef.current = true
          persistedRef.current = settings
          setValue(settings)
          setDirty(false)
        })
        .catch(() => undefined)
    }).then((stop) => {
      if (disposed) stop()
      else unlistenSettings = stop
    })
    return () => {
      disposed = true
      window.clearTimeout(autoSaveTimer.current)
      unlistenStatus?.()
      unlistenSettings?.()
    }
  }, [desktop])

  const patch = (next: Partial<Settings>) => {
    setDirty(true)
    setValue((current) => ({ ...current, ...next }))
  }

  /** 阅读外观与朗读类偏好自动防抖保存，仅更新已持久化的瞬时偏好字段，避免误保存草稿凭据 */
  const patchInstant = (next: Partial<Settings>) => {
    persistedRef.current = { ...persistedRef.current, ...next }
    setValue((current) => ({ ...current, ...next }))
    window.clearTimeout(autoSaveTimer.current)
    autoSaveTimer.current = window.setTimeout(() => {
      const save = async () => {
        const base = settingsLoadedRef.current ? persistedRef.current : await fetchSettings()
        settingsLoadedRef.current = true
        const snapshot = { ...base, ...persistedRef.current }
        persistedRef.current = snapshot
        await saveSettingsCached(snapshot)
      }
      void save().catch((cause) => toast.error(String(cause)))
    }, 350)
  }

  const handleSave = () => {
    window.clearTimeout(autoSaveTimer.current)
    setSaving(true)
    const nextValue = value
    void saveSettingsCached(nextValue)
      .then(async () => {
        settingsLoadedRef.current = true
        persistedRef.current = nextValue
        setDirty(false)
        const status = await fetchSyncStatus({ force: true })
        setSyncStatusState(status)
        toast.success(status.autoSync && status.paired ? '设置已保存，正在同步' : '设置已保存')
      })
      .catch((cause) => toast.error(String(cause)))
      .finally(() => setSaving(false))
  }

  const handleDiscard = () => {
    setValue((current) => {
      const restored: Settings = { ...persistedRef.current }
      for (const key of INSTANT_KEYS) {
        if (key in current) {
          ;(restored as Record<string, unknown>)[key] = current[key]
        }
      }
      return restored
    })
    setDirty(false)
  }

  const currentReadingTheme = resolveThemeName(value.theme)
  const readingCustomized =
    currentReadingTheme !== 'paper' ||
    (value.fontFamily ?? DEFAULT_FONT_FAMILY) !== DEFAULT_FONT_FAMILY ||
    (value.fontSize ?? DEFAULT_FONT_SIZE) !== DEFAULT_FONT_SIZE ||
    resolvedWeight !== DEFAULT_FONT_WEIGHT ||
    Math.abs((value.lineHeight ?? DEFAULT_LINE_HEIGHT) - DEFAULT_LINE_HEIGHT) > 1e-6 ||
    Math.abs(resolveParagraphSpacing(value.paragraphSpacing) - DEFAULT_PARAGRAPH_SPACING) > 1e-6 ||
    resolvePageMargin(value.pageMargin) !== DEFAULT_PAGE_MARGIN
  const aiConfigured = hasAiCredentials(value)
  const edgeEverConfigured = Boolean(
    value.edgeEverEnabled && value.edgeEverEndpoint?.trim() && value.edgeEverToken?.trim(),
  )

  const syncDot = syncStatus?.lastError
    ? 'bg-destructive'
    : syncStatus?.running
      ? 'bg-primary animate-pulse'
      : syncStatus?.paired && syncStatus.configured
        ? 'bg-emerald-500'
        : null

  const renderSectionContent = (target: SettingsSection) => {
    switch (target) {
      case 'reading':
        return (
          <div className="grid gap-6">
            <SettingGroup
              title="外观"
              action={
                readingCustomized ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-6 px-1.5 text-xs font-normal text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      rememberReadingTheme('paper')
                      setAppTheme('light')
                      patchInstant({
                        theme: 'paper',
                        fontFamily: DEFAULT_FONT_FAMILY,
                        fontSize: DEFAULT_FONT_SIZE,
                        fontWeight: DEFAULT_FONT_WEIGHT,
                        lineHeight: DEFAULT_LINE_HEIGHT,
                        paragraphSpacing: DEFAULT_PARAGRAPH_SPACING,
                        pageMargin: DEFAULT_PAGE_MARGIN,
                      })
                    }}
                  >
                    <RotateCcw className="size-3" />
                    恢复默认
                  </Button>
                ) : undefined
              }
            >
              <SettingRow title="外观模式" icon={<SunMoon />}>
                <SettingSegmented
                  ariaLabel="应用外观"
                  className="sm:w-72"
                  value={appTheme ?? 'system'}
                  onChange={(nextMode) => {
                    setAppTheme(nextMode)
                    if (value.theme) rememberReadingTheme(value.theme)
                    const resolved = resolveAppThemeMode(nextMode, systemTheme)
                    const nextReadingTheme = readingThemeForAppMode(resolved, value.theme)
                    if (value.theme !== nextReadingTheme) {
                      patchInstant({ theme: nextReadingTheme })
                    }
                  }}
                  options={[
                    { value: 'system', label: '自动', icon: <Monitor className="size-3.5" /> },
                    { value: 'light', label: '浅色', icon: <Sun className="size-3.5" /> },
                    { value: 'dark', label: '深色', icon: <Moon className="size-3.5" /> },
                  ]}
                />
              </SettingRow>

              <SettingRow title="阅读底色" icon={<Palette />}>
                <div className="w-full sm:w-72">
                  <Select
                    value={currentReadingTheme}
                    onValueChange={(nextKey) => {
                      const key = nextKey as ThemeName
                      rememberReadingTheme(key)
                      setAppTheme(appThemeForReadingTheme(key))
                      patchInstant({ theme: key })
                    }}
                  >
                    <SelectTrigger aria-label="阅读底色" className={SELECT_TRIGGER_CLASSNAME}>
                      <SelectValue>
                        <span className="flex items-center gap-2">
                          <ThemeSwatchDot themeKey={currentReadingTheme} />
                          <span>{THEMES[currentReadingTheme].name}</span>
                        </span>
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectGroup>
                        <SelectLabel>浅色纸张</SelectLabel>
                        {LIGHT_THEME_NAMES.map((key) => (
                          <SelectItem key={key} value={key} className="text-[13px]">
                            <span className="flex items-center gap-2">
                              <ThemeSwatchDot themeKey={key} />
                              <span>{THEMES[key].name}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel>深色夜间</SelectLabel>
                        {DARK_THEME_NAMES.map((key) => (
                          <SelectItem key={key} value={key} className="text-[13px]">
                            <span className="flex items-center gap-2">
                              <ThemeSwatchDot themeKey={key} />
                              <span>{THEMES[key].name}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
              </SettingRow>
            </SettingGroup>

            <SettingGroup title="阅读排版">
              <SettingRow title="阅读字体" icon={<BookOpenText />}>
                <div className="w-full sm:w-72">
                  <Select
                    value={resolvedFont.id}
                    onValueChange={(fontFamily) => patchInstant({ fontFamily })}
                  >
                    <SelectTrigger aria-label="阅读字体" className={SELECT_TRIGGER_CLASSNAME}>
                      <SelectValue>{resolvedFont.label}</SelectValue>
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectGroup>
                        <SelectLabel>内置阅读字体</SelectLabel>
                        {BUNDLED_READING_FONTS.map((font) => (
                          <SelectItem
                            key={font.id}
                            value={font.id}
                            className="text-[13px]"
                            style={{
                              fontFamily: font.family ? `"${font.family}", ${font.stack}` : font.stack,
                            }}
                          >
                            {font.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel>系统字体</SelectLabel>
                        {SYSTEM_READING_FONTS.map((font) => (
                          <SelectItem
                            key={font.id}
                            value={font.id}
                            className="text-[13px]"
                            style={{ fontFamily: font.stack }}
                          >
                            {font.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel>书籍原始</SelectLabel>
                        {PUBLISHER_READING_FONTS.map((font) => (
                          <SelectItem key={font.id} value={font.id} className="text-[13px]">
                            {font.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
              </SettingRow>

              <SettingRow title="字重" icon={<ALargeSmall />}>
                <SettingSegmented
                  ariaLabel="字重"
                  className="sm:w-72"
                  value={resolvedWeight}
                  onChange={(fontWeight) => patchInstant({ fontWeight })}
                  options={FONT_WEIGHT_OPTIONS}
                />
              </SettingRow>

              <SettingSliderRow
                title="字号"
                icon={<Type />}
                value={value.fontSize ?? DEFAULT_FONT_SIZE}
                valueLabel={`${value.fontSize ?? DEFAULT_FONT_SIZE} px`}
                min={14}
                max={28}
                defaultValue={DEFAULT_FONT_SIZE}
                onChange={(fontSize) => patchInstant({ fontSize })}
              />

              <SettingSliderRow
                title="行距"
                icon={<AlignVerticalSpaceAround />}
                value={value.lineHeight ?? DEFAULT_LINE_HEIGHT}
                valueLabel={(value.lineHeight ?? DEFAULT_LINE_HEIGHT).toFixed(2)}
                min={1.3}
                max={2.2}
                step={0.05}
                defaultValue={DEFAULT_LINE_HEIGHT}
                onChange={(lineHeight) => patchInstant({ lineHeight })}
              />

              <SettingSliderRow
                title="段距"
                icon={<Pilcrow />}
                value={resolveParagraphSpacing(value.paragraphSpacing)}
                valueLabel={`${resolveParagraphSpacing(value.paragraphSpacing).toFixed(1)} em`}
                min={0}
                max={2}
                step={0.1}
                defaultValue={DEFAULT_PARAGRAPH_SPACING}
                onChange={(paragraphSpacing) => patchInstant({ paragraphSpacing })}
              />

              <SettingSliderRow
                title="页边距"
                icon={<MoveHorizontal />}
                value={resolvePageMargin(value.pageMargin)}
                valueLabel={`${resolvePageMargin(value.pageMargin)}%`}
                min={3}
                max={12}
                step={1}
                defaultValue={DEFAULT_PAGE_MARGIN}
                onChange={(pageMargin) => patchInstant({ pageMargin })}
              />
            </SettingGroup>

            <SettingGroup title="浏览与文字">
              <SettingRow title="翻页模式" icon={<BookOpen />}>
                <SettingSegmented
                  ariaLabel="排版模式"
                  className="sm:w-72"
                  value={value.flow ?? 'paginated'}
                  onChange={(flow) => patchInstant({ flow })}
                  options={[
                    { value: 'paginated', label: '左右分页' },
                    { value: 'scrolled', label: '上下滚动' },
                  ] as const}
                />
              </SettingRow>

              {desktop && (
                <SettingRow title="显示分栏" icon={<Columns2 />}>
                  <SettingSegmented
                    ariaLabel="显示分栏"
                    className="sm:w-72"
                    value={value.columns ?? 1}
                    onChange={(columns) => patchInstant({ columns })}
                    options={[
                      { value: 1, label: '单栏' },
                      { value: 2, label: '双栏' },
                    ] as const}
                  />
                </SettingRow>
              )}

              <SettingRow title="中文转换" icon={<Languages />}>
                <SettingSegmented
                  ariaLabel="中文转换"
                  className="sm:w-72"
                  value={value.chinese ?? 'original'}
                  onChange={(chinese) => patchInstant({ chinese })}
                  options={[
                    { value: 'original', label: '原文' },
                    { value: 'simplified', label: '简体' },
                    { value: 'traditional', label: '繁体' },
                  ] as const}
                />
              </SettingRow>
            </SettingGroup>

            <SettingGroup title="语音朗读">
              <SettingSliderRow
                title="朗读语速"
                icon={<Volume2 />}
                value={value.ttsRate ?? 1}
                valueLabel={`${(value.ttsRate ?? 1).toFixed(1)}x`}
                min={0.6}
                max={1.6}
                step={0.1}
                defaultValue={1}
                onChange={(ttsRate) => patchInstant({ ttsRate })}
              />
            </SettingGroup>
          </div>
        )

      case 'sync':
        return (
          <div className="grid gap-6">
            <SyncCenter status={syncStatus} onStatus={setSyncStatus} />

            <SettingGroup title="同步选项">
              <SettingRow title="同步范围" icon={<FolderSync />}>
                <SettingSegmented
                  ariaLabel="同步范围"
                  className="sm:w-64"
                  value={value.syncLibrary ? 'library' : 'settings'}
                  onChange={(choice) => patch({ syncLibrary: choice === 'library' })}
                  options={[
                    { value: 'settings', label: '仅配置' },
                    { value: 'library', label: '配置与书库' },
                  ] as const}
                />
              </SettingRow>
              <SettingSwitchRow
                title="本机自动同步"
                icon={<RefreshCw />}
                checked={value.autoSync !== false}
                onChange={(autoSync) => patch({ autoSync })}
              />
            </SettingGroup>

            {desktop ? (
              <SettingGroup title="云端存储">
                <SettingRow title="存储协议" icon={<Database />}>
                  <SettingSegmented
                    ariaLabel="存储协议"
                    className="sm:w-64"
                    value={value.syncBackend ?? ''}
                    onChange={(syncBackend) => patch({ syncBackend })}
                    options={[
                      { value: '', label: '未配置' },
                      { value: 's3', label: 'S3 兼容' },
                      { value: 'webdav', label: 'WebDAV' },
                    ] as const}
                  />
                </SettingRow>

                {value.syncBackend && (
                  <div className="space-y-3.5 px-4 py-4">
                    <div className="grid gap-1.5">
                      <Label htmlFor="sync-endpoint" className="text-xs font-normal text-muted-foreground">
                        服务端地址 (Endpoint)
                      </Label>
                      <Input
                        id="sync-endpoint"
                        type="url"
                        className={FIELD_INPUT_CLASSNAME}
                        value={value.syncEndpoint ?? ''}
                        onChange={(event) => patch({ syncEndpoint: event.target.value })}
                        placeholder={
                          value.syncBackend === 's3'
                            ? 'https://s3.example.com'
                            : 'https://dav.example.com/leeef'
                        }
                      />
                    </div>

                    {value.syncBackend === 'webdav' && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="grid gap-1.5">
                          <Label htmlFor="sync-webdav-user" className="text-xs font-normal text-muted-foreground">
                            用户名
                          </Label>
                          <Input
                            id="sync-webdav-user"
                            className={FIELD_INPUT_CLASSNAME}
                            value={value.syncUsername ?? ''}
                            onChange={(event) => patch({ syncUsername: event.target.value })}
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor="sync-webdav-pass" className="text-xs font-normal text-muted-foreground">
                            密码
                          </Label>
                          <PasswordInput
                            id="sync-webdav-pass"
                            value={value.syncPassword ?? ''}
                            onChange={(event) => patch({ syncPassword: event.target.value })}
                          />
                        </div>
                      </div>
                    )}

                    {value.syncBackend === 's3' && (
                      <>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="grid gap-1.5">
                            <Label htmlFor="sync-s3-bucket" className="text-xs font-normal text-muted-foreground">
                              存储桶 (Bucket)
                            </Label>
                            <Input
                              id="sync-s3-bucket"
                              className={FIELD_INPUT_CLASSNAME}
                              value={value.syncBucket ?? ''}
                              onChange={(event) => patch({ syncBucket: event.target.value })}
                            />
                          </div>
                          <div className="grid gap-1.5">
                            <Label htmlFor="sync-s3-region" className="text-xs font-normal text-muted-foreground">
                              区域 (Region)
                            </Label>
                            <Input
                              id="sync-s3-region"
                              className={FIELD_INPUT_CLASSNAME}
                              value={value.syncRegion ?? 'us-east-1'}
                              onChange={(event) => patch({ syncRegion: event.target.value })}
                            />
                          </div>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="grid gap-1.5">
                            <Label htmlFor="sync-s3-ak" className="text-xs font-normal text-muted-foreground">
                              Access Key
                            </Label>
                            <Input
                              id="sync-s3-ak"
                              className={FIELD_INPUT_CLASSNAME}
                              value={value.syncAccessKey ?? ''}
                              onChange={(event) => patch({ syncAccessKey: event.target.value })}
                            />
                          </div>
                          <div className="grid gap-1.5">
                            <Label htmlFor="sync-s3-sk" className="text-xs font-normal text-muted-foreground">
                              Secret Key
                            </Label>
                            <PasswordInput
                              id="sync-s3-sk"
                              value={value.syncSecretKey ?? ''}
                              onChange={(event) => patch({ syncSecretKey: event.target.value })}
                            />
                          </div>
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor="sync-s3-prefix" className="text-xs font-normal text-muted-foreground">
                            对象前缀 (Prefix)
                          </Label>
                          <Input
                            id="sync-s3-prefix"
                            className={FIELD_INPUT_CLASSNAME}
                            value={value.syncPrefix ?? 'leeef'}
                            onChange={(event) => patch({ syncPrefix: event.target.value })}
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}
              </SettingGroup>
            ) : (
              <div className="flex items-start gap-3 rounded-xl border border-border/80 bg-card px-4 py-3.5 text-xs leading-relaxed text-muted-foreground">
                <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <p>云端存储凭据在桌面端统一配置，手机端通过下方设备配对或恢复包安全接收。</p>
              </div>
            )}

            <SettingGroup
              title="已配对设备"
              action={
                <DevicePairing
                  status={syncStatus}
                  onStatus={setSyncStatus}
                  onImported={() =>
                    void api
                      .getSettings()
                      .then((settings) => {
                        persistedRef.current = settings
                        setValue(settings)
                        setDirty(false)
                      })
                      .catch(() => undefined)
                  }
                />
              }
            >
              <PairedDevicesList status={syncStatus} onStatus={setSyncStatus} />
            </SettingGroup>
          </div>
        )

      case 'backup':
        return (
          <div className="grid gap-6">
            <LibraryBackup />

            <SettingGroup title="历史版本">
              <SettingRow title="浏览本地历史版本" icon={<History />}>
                <LibraryHistory
                  onRestored={() => {
                    void fetchSyncStatus({ force: true })
                      .then(setSyncStatusState)
                      .catch(() => undefined)
                  }}
                />
              </SettingRow>
            </SettingGroup>
          </div>
        )

      case 'integrations':
        return (
          <div className="grid gap-6">
            {desktop && <McpSettings />}

            {desktop ? (
              <SettingGroup
                title="AI 助手模型"
                action={
                  <Badge
                    variant={aiConfigured ? 'default' : 'secondary'}
                    className="text-[11px] font-normal"
                  >
                    {aiConfigured ? '已配置' : '未配置'}
                  </Badge>
                }
              >
                <div className="space-y-3.5 px-4 py-4">
                  <div className="grid gap-1.5">
                    <Label htmlFor="ai-endpoint" className="text-xs font-normal text-muted-foreground">
                      Endpoint 地址
                    </Label>
                    <Input
                      id="ai-endpoint"
                      type="url"
                      className={FIELD_INPUT_CLASSNAME}
                      value={value.aiEndpoint ?? ''}
                      onChange={(event) => patch({ aiEndpoint: event.target.value })}
                      placeholder="https://api.openai.com/v1"
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label htmlFor="ai-key" className="text-xs font-normal text-muted-foreground">
                        API Key
                      </Label>
                      <PasswordInput
                        id="ai-key"
                        value={value.aiKey ?? ''}
                        onChange={(event) => patch({ aiKey: event.target.value })}
                        placeholder="sk-..."
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="ai-model" className="text-xs font-normal text-muted-foreground">
                        模型名称
                      </Label>
                      <Input
                        id="ai-model"
                        className={FIELD_INPUT_CLASSNAME}
                        value={value.aiModel ?? ''}
                        onChange={(event) => patch({ aiModel: event.target.value })}
                        placeholder="gpt-4o-mini 或 deepseek-chat"
                      />
                    </div>
                  </div>
                </div>
              </SettingGroup>
            ) : (
              <SettingGroup
                title="AI 助手模型"
                action={
                  <Badge
                    variant={aiConfigured ? 'default' : 'secondary'}
                    className="text-[11px] font-normal"
                  >
                    {aiConfigured ? '已同步' : '未配置'}
                  </Badge>
                }
              >
                <div className="flex items-start gap-3 px-4 py-3.5 text-xs leading-relaxed text-muted-foreground">
                  <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <p>
                    AI 与云存储凭据在桌面端统一配置，手机端通过设备配对自动同步。
                    {value.aiModel ? ` 当前模型：${value.aiModel}` : ''}
                  </p>
                </div>
              </SettingGroup>
            )}

            {desktop ? (
              <SettingGroup
                title="EdgeEver 笔记同步"
                action={
                  <Badge
                    variant={edgeEverConfigured ? 'default' : 'secondary'}
                    className="text-[11px] font-normal"
                  >
                    {value.edgeEverEnabled ? (edgeEverConfigured ? '已开启' : '待完善') : '未开启'}
                  </Badge>
                }
              >
                <SettingSwitchRow
                  title="自动同步书摘到 EdgeEver"
                  icon={<BookMarked />}
                  checked={value.edgeEverEnabled === true}
                  onChange={(edgeEverEnabled) => patch({ edgeEverEnabled })}
                />
                <div className="space-y-3.5 px-4 py-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label htmlFor="edgeever-endpoint" className="text-xs font-normal text-muted-foreground">
                        实例地址
                      </Label>
                      <Input
                        id="edgeever-endpoint"
                        type="url"
                        className={FIELD_INPUT_CLASSNAME}
                        value={value.edgeEverEndpoint ?? ''}
                        onChange={(event) =>
                          patch({
                            edgeEverEndpoint: event.target.value,
                            edgeEverNotebookLabel: undefined,
                          })
                        }
                        placeholder="https://notes.example.com"
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="edgeever-token" className="text-xs font-normal text-muted-foreground">
                        API Token
                      </Label>
                      <PasswordInput
                        id="edgeever-token"
                        value={value.edgeEverToken ?? ''}
                        onChange={(event) => patch({ edgeEverToken: event.target.value })}
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Token 需要 <code className="font-mono">read:notebooks</code>、
                    <code className="font-mono">read:memos</code> 和{' '}
                    <code className="font-mono">write:memos</code> 权限。
                  </p>
                  <div className="grid gap-1.5">
                    <Label htmlFor="edgeever-notebook" className="text-xs font-normal text-muted-foreground">
                      目标笔记本
                    </Label>
                    <Select
                      value={value.edgeEverNotebookId?.trim() || 'inbox-default'}
                      onValueChange={(id) =>
                        patch({
                          edgeEverNotebookId: id === 'inbox-default' ? '' : id,
                          edgeEverNotebookLabel: edgeEverNotebooks.find(
                            (notebook) => notebook.id === id,
                          ),
                        })
                      }
                    >
                      <SelectTrigger id="edgeever-notebook" className={SELECT_TRIGGER_CLASSNAME}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        <SelectItem value="inbox-default" className="text-[13px]">
                          等待分类（默认）
                        </SelectItem>
                        {edgeEverNotebooks.map((nb) => (
                          <SelectItem key={nb.id} value={nb.id} className="text-[13px]">
                            {nb.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 bg-muted/30 px-4 py-3">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={edgeEverBusy}
                    onClick={() => {
                      setEdgeEverBusy(true)
                      void fetchEdgeEverNotebooks({ draft: value })
                        .then(setEdgeEverNotebooks)
                        .then(() => api.edgeEverTest(value))
                        .then((result) => toast.success(result.message))
                        .catch((cause) => toast.error(String(cause)))
                        .finally(() => setEdgeEverBusy(false))
                    }}
                  >
                    测试连接并加载笔记本
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={
                      edgeEverBusy ||
                      !value.edgeEverEnabled ||
                      !value.edgeEverEndpoint?.trim() ||
                      !value.edgeEverToken?.trim()
                    }
                    onClick={() => {
                      setEdgeEverBusy(true)
                      const nextValue = value
                      void prepareEdgeEverExcerptChapters()
                        .then(() => saveSettingsCached(nextValue))
                        .then(() => {
                          settingsLoadedRef.current = true
                          persistedRef.current = nextValue
                          setDirty(false)
                          return api.edgeEverSyncAll()
                        })
                        .then((result) => {
                          if (result.errors.length) toast.error(result.errors.join('\n'))
                          else
                            toast.success(
                              `已同步 ${result.synced} 本，跳过 ${result.skipped} 本`,
                            )
                        })
                        .catch((cause) => toast.error(String(cause)))
                        .finally(() => setEdgeEverBusy(false))
                    }}
                  >
                    <RefreshCw className={cn('size-3.5', edgeEverBusy && 'animate-spin')} />
                    立即同步全部书摘
                  </Button>
                </div>
              </SettingGroup>
            ) : (
              <EdgeEverStatusCard />
            )}
          </div>
        )

      case 'about':
        return <AboutCard />
    }
  }

  const canHandleBack = Boolean(onBack) || (!desktopViewport && mobileSection !== null)
  const handleBack = () => {
    if (!desktopViewport && mobileSection !== null) {
      setMobileSection(null)
    } else {
      onBack?.()
    }
  }

  useAndroidBackHandler(canHandleBack, handleBack)

  useEffect(() => {
    if (!canHandleBack) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]',
        )
      ) {
        return
      }
      event.preventDefault()
      handleBack()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [canHandleBack, desktopViewport, mobileSection, onBack])

  const unsavedBar = dirty ? (
    <div className="pointer-events-none sticky bottom-4 z-20 pt-2">
      <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/75 bg-card/82 px-4 py-2.5 shadow-[0_12px_30px_-10px_rgba(20,24,36,0.18),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/12 dark:bg-card/78 dark:shadow-[0_14px_36px_-10px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.1)]">
        <div className="flex items-center gap-2 text-xs text-foreground">
          <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
          <span>有未保存的配置更改</span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={handleDiscard}
          >
            <Undo2 className="size-3.5" />
            放弃
          </Button>
          <Button type="button" size="sm" disabled={saving} onClick={handleSave}>
            <Save className="size-3.5" />
            {saving ? '保存中…' : '保存配置'}
          </Button>
        </div>
      </div>
    </div>
  ) : null

  if (desktopViewport) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col bg-background">
        <div
          data-tauri-drag-region={macDesktop ? '' : undefined}
          className="shrink-0 border-b border-black/[0.06] bg-background/72 shadow-[0_1px_12px_-4px_rgba(20,24,36,0.06),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/[0.08] dark:bg-background/68 dark:shadow-[0_1px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]"
        >
          <div
            data-tauri-drag-region={macDesktop ? '' : undefined}
            className={cn(
              'mx-auto flex min-h-[58px] w-full max-w-4xl items-center gap-1 px-6 py-2.5',
              macDesktop && 'pl-[5rem] lg:pl-6',
            )}
          >
            {onBack ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
                  onClick={onBack}
                  aria-label="返回书架"
                >
                  <ArrowLeft className="size-4" />
                  <span>书架</span>
                </Button>
                <span className="shrink-0 text-muted-foreground/50">/</span>
              </>
            ) : null}
            <h1
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className="font-heading truncate text-lg font-semibold tracking-tight md:text-xl"
            >
              设置
            </h1>
          </div>
        </div>

        <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 gap-6 px-6 py-6">
          <aside aria-label="设置分类" className="flex w-48 shrink-0 flex-col gap-1">
            {SECTIONS.map((item) => {
              const Icon = item.icon
              const active = section === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setSection(item.id)}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-[13px] leading-5 transition-colors',
                    active
                      ? 'bg-accent font-normal text-foreground'
                      : 'font-normal text-muted-foreground hover:bg-accent/55 hover:text-foreground',
                  )}
                >
                  <span className="relative flex size-4 shrink-0 items-center justify-center">
                    <Icon
                      className={cn(
                        'size-4 transition-colors',
                        active ? 'text-foreground' : 'text-muted-foreground/80',
                      )}
                    />
                    {item.id === 'sync' && syncDot && (
                      <span
                        className={cn(
                          'absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2 ring-background',
                          syncDot,
                        )}
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <span className="flex-1 truncate">{item.label}</span>
                </button>
              )
            })}
          </aside>

          <main className="relative min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-gutter:stable]">
            <div className="pb-20">{renderSectionContent(section)}</div>
            {unsavedBar}
          </main>
        </div>
      </div>
    )
  }

  const activeMobileMeta =
    mobileSection !== null ? SECTIONS.find((item) => item.id === mobileSection) ?? null : null
  const MobileHeaderIcon = activeMobileMeta?.icon ?? SlidersHorizontal

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <main className="relative min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        <header
          data-tauri-drag-region={macDesktop ? '' : undefined}
          className={cn(
            'sticky top-0 z-20 flex min-h-[54px] items-center gap-1 border-b border-black/[0.06] bg-background/72 px-4 shadow-[0_1px_12px_-4px_rgba(20,24,36,0.06),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl backdrop-saturate-150 dark:border-white/[0.08] dark:bg-background/68 dark:shadow-[0_1px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]',
            macDesktop && 'pl-[5rem]',
          )}
        >
          {activeMobileMeta ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="返回设置"
                onClick={() => setMobileSection(null)}
                className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
              >
                <ChevronLeft className="size-4" />
                <span>设置</span>
              </Button>
              <span className="shrink-0 text-muted-foreground/50">/</span>
            </>
          ) : onBack ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="返回书架"
                onClick={onBack}
                className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="size-4" />
                <span>书架</span>
              </Button>
              <span className="shrink-0 text-muted-foreground/50">/</span>
            </>
          ) : null}
          <h1 className="flex min-w-0 items-center gap-2 text-base font-semibold tracking-tight text-foreground">
            {!activeMobileMeta && !onBack ? (
              <MobileHeaderIcon className="size-4 shrink-0 text-foreground" />
            ) : null}
            <span className="font-heading truncate">{activeMobileMeta ? activeMobileMeta.label : '设置'}</span>
          </h1>
        </header>

        <div className="px-4 pt-4 pb-10">
          {mobileSection === null ? (
            <nav
              aria-label="设置分类"
              className="divide-y divide-border/45 overflow-hidden rounded-2xl border border-border/75 bg-card/90 shadow-2xs"
            >
              {SECTIONS.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id)
                      setMobileSection(item.id)
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors hover:bg-muted/40"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/80">
                        <Icon className="size-4" />
                        {item.id === 'sync' && syncDot && (
                          <span
                            className={cn(
                              'absolute top-1 right-1 size-1.5 rounded-full ring-2 ring-card',
                              syncDot,
                            )}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <span className="truncate text-[13px] font-normal leading-5 text-foreground">
                        {item.label}
                      </span>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" />
                  </button>
                )
              })}
            </nav>
          ) : (
            <>
              <div className="pb-14">{renderSectionContent(mobileSection)}</div>
              {unsavedBar}
            </>
          )}
        </div>
      </main>
    </div>
  )
}
