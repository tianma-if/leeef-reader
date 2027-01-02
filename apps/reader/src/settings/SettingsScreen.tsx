import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import {
  ALargeSmall,
  AlignVerticalSpaceAround,
  ArrowLeft,
  AudioLines,
  BookA,
  BookOpen,
  BookOpenText,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Columns2,
  Contrast,
  Database,
  FolderSync,
  Globe,
  HardDrive,
  History,
  Info,
  Languages,
  Loader2,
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
  Trash2,
  Type,
  Undo2,
  Upload,
  Volume2,
} from 'lucide-react'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import {
  api,
  isAndroid,
  isMacOS,
  isMobile,
  type NetworkLibraryConfig,
  type NoteConnectorConfig,
  type Settings,
  type SettingsSyncStatus,
} from '../api'
import { useAndroidBackHandler } from '../lib/androidBack'
import { hasAiCredentials } from '../ai/provider'
import {
  fetchSettings,
  readCachedReadingSettings,
  readCachedSettings,
  saveSettingsCached,
} from '../lib/settingsCache'
import {
  fetchSyncStatus,
  readCachedSyncStatus,
  writeCachedSyncStatus,
} from '../lib/runtimeCache'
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
  customFontColorForTheme,
  fontColorSettingKey,
  normalizeCustomFontColor,
  resolveFontWeight,
  resolvePageMargin,
  resolveParagraphSpacing,
  resolveThemeName,
  type ThemeName,
} from '../reader/bookStyles'
import { FontColorControl } from '../reader/FontColorControl'
import { formatFontByteSize, useCustomFontActions } from '../reader/customFonts'
import { mountReadingFont } from '../reader/fontLoader'
import { READING_FONTS, resolveFont } from '../reader/fonts'
import { listSystemTtsVoices } from '../reader/ttsEngine'
import {
  availableDictionaryModes,
  detectDictionaryPlatform,
  resolveDictionaryMode,
  type ExternalDictionaryMode,
} from '../reader/externalDictionary'
import {
  readPreferredTtsVoice,
  TTS_RATE_DEFAULT,
  TTS_RATE_MAX,
  TTS_RATE_MIN,
  TTS_RATE_STEP,
  writePreferredTtsVoice,
  type TtsVoice,
} from '../reader/ttsPreferences'
import {
  appThemeForReadingTheme,
  applyEinkMode,
  readingThemeForAppMode,
  rememberReadingTheme,
  resolveAppThemeMode,
} from '../lib/appTheme'
import { LibraryBackup } from './LibraryBackup'
import { LibraryExport } from './LibraryExport'
import { LibraryHistory } from './LibraryHistory'
import { DefaultReaderSettings } from './DefaultReaderSettings'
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
import { ConnectorsSettings } from './ConnectorsSettings'
import { ConnectorsStatusCard } from './ConnectorsStatusCard'
import {
  NetworkLibrarySettings,
  NetworkLibraryStatusCard,
} from './NetworkLibrarySettings'
import { DevicePairing } from './DevicePairing'
import { PairedDevicesList } from './PairedDevicesList'
import { AboutCard } from './AboutCard'
import {
  LOCALE_ENDONYMS,
  SUPPORTED_LOCALES,
  isUiLocalePreference,
  t as translate,
  useI18n,
} from '../i18n'

export type SettingsSection = 'reading' | 'sync' | 'backup' | 'integrations' | 'about'

const SECTIONS: {
  id: SettingsSection
  label: string
  icon: typeof Palette
}[] = [
  {
    id: 'reading',
    get label() {
      return translate('settings.section.reading')
    },
    icon: Palette,
  },
  {
    id: 'sync',
    get label() {
      return translate('settings.section.sync')
    },
    icon: Cloud,
  },
  {
    id: 'backup',
    get label() {
      return translate('settings.section.backup')
    },
    icon: HardDrive,
  },
  {
    id: 'integrations',
    get label() {
      return translate('settings.section.integrations')
    },
    icon: Sparkles,
  },
  {
    id: 'about',
    get label() {
      return translate('settings.section.about')
    },
    icon: Info,
  },
]

const INSTANT_KEYS: readonly (keyof Settings)[] = [
  'theme',
  'einkMode',
  'volumeKeyPageTurn',
  'volumeKeyPageTurnReversed',
  'externalDictionaryEnabled',
  'externalDictionaryMode',
  'externalDictionaryUrlTemplate',
  'lightFontColor',
  'darkFontColor',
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
  onOpenNetworkLibrary,
}: {
  initialSection?: SettingsSection
  onBack?: () => void
  onOpenNetworkLibrary?: () => void
} = {}) {
  const { t, locale, preference, setPreference } = useI18n()
  const desktop = !isMobile()
  const android = isAndroid()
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
  const [ttsVoices, setTtsVoices] = useState<TtsVoice[]>([])
  const [ttsVoiceId, setTtsVoiceId] = useState<string>(() => readPreferredTtsVoice() ?? '__auto__')
  const autoSaveTimer = useRef<number | undefined>(undefined)
  const persistedRef = useRef<Settings>(initialFullSettings ?? {})
  const settingsLoadedRef = useRef(initialFullSettings !== null)

  const setSyncStatus = useCallback((status: SettingsSyncStatus) => {
    writeCachedSyncStatus(status)
    setSyncStatusState(status)
  }, [])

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
  const {
    entries: customFontEntries,
    readingFonts: customReadingFonts,
    busy: customFontBusy,
    accept: customFontAccept,
    fileInputRef: customFontInputRef,
    openFilePicker: openCustomFontPicker,
    onFileInputChange: onCustomFontFileChange,
    removeFont: removeCustomFont,
  } = useCustomFontActions({
    currentFontId: resolvedFont.id,
    onSelectFont: (fontFamily) => patchInstant({ fontFamily }),
  })

  useEffect(() => {
    if (activeSection !== 'reading') return
    let cancelled = false
    const load = async () => {
      await mountReadingFont(document, resolvedFont.id, resolvedWeight).catch(() => undefined)
      for (const font of [...BUNDLED_READING_FONTS, ...customReadingFonts]) {
        if (cancelled || font.id === resolvedFont.id) continue
        await mountReadingFont(document, font.id, resolvedWeight).catch(() => undefined)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [activeSection, customReadingFonts, resolvedFont.id, resolvedWeight])

  useEffect(() => {
    if (activeSection !== 'reading') return
    let cancelled = false
    void listSystemTtsVoices()
      .then((list) => {
        if (!cancelled) setTtsVoices(list)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [activeSection])

  useEffect(() => {
    let disposed = false
    void fetchSettings()
      .then((settings) => {
        if (disposed) return
        settingsLoadedRef.current = true
        persistedRef.current = settings
        setValue(settings)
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
          .catch((cause) =>
            toast.error(translate('settings.toast.readSyncStatusFailed', { error: String(cause) })),
          )
      })
      .catch((cause) =>
        toast.error(
          translate('settings.toast.subscribeSyncStatusFailed', { error: String(cause) }),
        ),
      )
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

  // Auto-save reading appearance & TTS instant preferences with debounce so draft credentials are not accidentally saved.
  const patchInstant = (next: Partial<Settings>) => {
    if ('einkMode' in next) {
      applyEinkMode(Boolean(next.einkMode))
    }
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

  const handleSaveConnectors = useCallback(
    async (nextPortable: NoteConnectorConfig[], nextLocal: NoteConnectorConfig[]) => {
      const base = settingsLoadedRef.current ? persistedRef.current : await fetchSettings()
      settingsLoadedRef.current = true
      const nextPersisted: Settings = {
        ...base,
        noteConnectors: nextPortable,
        localNoteConnectors: nextLocal,
      }
      await saveSettingsCached(nextPersisted)
      persistedRef.current = nextPersisted
      setValue((current) => ({
        ...current,
        noteConnectors: nextPortable,
        localNoteConnectors: nextLocal,
      }))
    },
    [],
  )

  const handleSaveNetworkLibraries = useCallback(
    async (nextSources: NetworkLibraryConfig[]) => {
      const base = settingsLoadedRef.current ? persistedRef.current : await fetchSettings()
      settingsLoadedRef.current = true
      const nextPersisted: Settings = {
        ...base,
        networkLibraries: nextSources,
      }
      await saveSettingsCached(nextPersisted)
      persistedRef.current = nextPersisted
      setValue((current) => ({
        ...current,
        networkLibraries: nextSources,
      }))
    },
    [],
  )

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
        toast.success(
          status.autoSync && status.paired
            ? t('settings.toast.savedAndSyncing')
            : t('settings.toast.saved'),
        )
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

  const einkMode = Boolean(value.einkMode)
  const currentReadingTheme = resolveThemeName(value.theme)
  const currentThemeDark = THEMES[currentReadingTheme].dark
  const currentCustomFontColor = customFontColorForTheme(value, currentThemeDark)
  const readingCustomized =
    einkMode ||
    currentReadingTheme !== 'paper' ||
    Boolean(normalizeCustomFontColor(value.lightFontColor)) ||
    Boolean(normalizeCustomFontColor(value.darkFontColor)) ||
    (value.fontFamily ?? DEFAULT_FONT_FAMILY) !== DEFAULT_FONT_FAMILY ||
    (value.fontSize ?? DEFAULT_FONT_SIZE) !== DEFAULT_FONT_SIZE ||
    resolvedWeight !== DEFAULT_FONT_WEIGHT ||
    Math.abs((value.lineHeight ?? DEFAULT_LINE_HEIGHT) - DEFAULT_LINE_HEIGHT) > 1e-6 ||
    Math.abs(resolveParagraphSpacing(value.paragraphSpacing) - DEFAULT_PARAGRAPH_SPACING) > 1e-6 ||
    resolvePageMargin(value.pageMargin) !== DEFAULT_PAGE_MARGIN
  const aiConfigured = hasAiCredentials(value)
  const syncStorageConfigured = Boolean(syncStatus?.configured || value.syncBackend)
  const syncProtocolLabel =
    value.syncBackend === 's3'
      ? t('settings.sync.protocolS3')
      : value.syncBackend === 'webdav'
        ? 'WebDAV'
        : null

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
              title={t('settings.reading.appearanceGroup')}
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
                        einkMode: false,
                        lightFontColor: '',
                        darkFontColor: '',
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
                    {t('settings.reading.resetDefault')}
                  </Button>
                ) : undefined
              }
            >
              <SettingRow
                title={t('common.language')}
                description={t('settings.reading.uiLanguageHint')}
                icon={<Globe />}
              >
                <div className="w-full sm:w-72">
                  <Select
                    value={preference}
                    onValueChange={(next) => {
                      if (isUiLocalePreference(next)) setPreference(next)
                    }}
                  >
                    <SelectTrigger
                      aria-label={t('common.language')}
                      className={SELECT_TRIGGER_CLASSNAME}
                    >
                      <SelectValue>
                        {preference === 'system'
                          ? t('common.followSystemWithResolved', {
                              language: LOCALE_ENDONYMS[locale],
                            })
                          : LOCALE_ENDONYMS[preference]}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectItem value="system" className="text-[13px]">
                        {t('common.followSystemWithResolved', {
                          language: LOCALE_ENDONYMS[locale],
                        })}
                      </SelectItem>
                      {SUPPORTED_LOCALES.map((code) => (
                        <SelectItem key={code} value={code} className="text-[13px]">
                          {LOCALE_ENDONYMS[code]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </SettingRow>

              <SettingRow
                title={t('settings.reading.appearanceMode')}
                description={t('settings.reading.themeLocalHint')}
                icon={<SunMoon />}
              >
                <SettingSegmented
                  ariaLabel={t('settings.reading.appAppearanceAria')}
                  className="sm:w-72"
                  disabled={einkMode}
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
                    {
                      value: 'system',
                      label: t('settings.reading.modeAuto'),
                      icon: <Monitor className="size-3.5" />,
                    },
                    {
                      value: 'light',
                      label: t('settings.reading.modeLight'),
                      icon: <Sun className="size-3.5" />,
                    },
                    {
                      value: 'dark',
                      label: t('settings.reading.modeDark'),
                      icon: <Moon className="size-3.5" />,
                    },
                  ]}
                />
              </SettingRow>

              <SettingRow
                title={t('settings.reading.readingBackdrop')}
                description={t('settings.reading.themeLocalHint')}
                icon={<Palette />}
              >
                <div className="w-full sm:w-72">
                  <Select
                    value={currentReadingTheme}
                    disabled={einkMode}
                    onValueChange={(nextKey) => {
                      const key = nextKey as ThemeName
                      rememberReadingTheme(key)
                      setAppTheme(appThemeForReadingTheme(key))
                      patchInstant({ theme: key })
                    }}
                  >
                    <SelectTrigger
                      aria-label={t('settings.reading.readingBackdrop')}
                      className={SELECT_TRIGGER_CLASSNAME}
                    >
                      <SelectValue>
                        <span className="flex items-center gap-2">
                          <ThemeSwatchDot themeKey={currentReadingTheme} />
                          <span>{THEMES[currentReadingTheme].name}</span>
                        </span>
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectGroup>
                        <SelectLabel>{t('settings.reading.lightPaperGroup')}</SelectLabel>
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
                        <SelectLabel>{t('settings.reading.darkNightGroup')}</SelectLabel>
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

              <SettingRow
                title={t('settings.reading.fontColor')}
                description={t('settings.reading.fontColorHint')}
                icon={<Type />}
              >
                <div className="w-full sm:w-auto">
                  <FontColorControl
                    theme={currentReadingTheme}
                    customColor={currentCustomFontColor}
                    disabled={einkMode}
                    surface="settings"
                    onChange={(nextColor) =>
                      patchInstant({ [fontColorSettingKey(currentThemeDark)]: nextColor })
                    }
                  />
                </div>
              </SettingRow>

              <SettingSwitchRow
                title={t('settings.reading.einkMode')}
                description={t('settings.reading.einkModeDesc')}
                icon={<Contrast />}
                checked={einkMode}
                onChange={(nextEink) => patchInstant({ einkMode: nextEink })}
              />
            </SettingGroup>

            {desktop && <DefaultReaderSettings />}

            <SettingGroup title={t('settings.reading.typographyGroup')}>
              <SettingRow title={t('settings.reading.readingFont')} icon={<BookOpenText />}>
                <div className="w-full sm:w-72">
                  <Select
                    value={resolvedFont.id}
                    onValueChange={(fontFamily) => patchInstant({ fontFamily })}
                  >
                    <SelectTrigger
                      aria-label={t('settings.reading.readingFont')}
                      className={SELECT_TRIGGER_CLASSNAME}
                    >
                      <SelectValue>{resolvedFont.label}</SelectValue>
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectGroup>
                        <SelectLabel>{t('settings.reading.bundledFontsGroup')}</SelectLabel>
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
                        <SelectLabel>{t('settings.reading.systemFontsGroup')}</SelectLabel>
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
                        <SelectLabel>{t('settings.reading.publisherFontGroup')}</SelectLabel>
                        {PUBLISHER_READING_FONTS.map((font) => (
                          <SelectItem key={font.id} value={font.id} className="text-[13px]">
                            {font.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      {customReadingFonts.length > 0 && (
                        <SelectGroup>
                          <SelectLabel>{t('settings.reading.customFontsGroup')}</SelectLabel>
                          {customReadingFonts.map((font) => (
                            <SelectItem
                              key={font.id}
                              value={font.id}
                              className="text-[13px]"
                              style={{ fontFamily: `"${font.family}", ${font.stack}` }}
                            >
                              {font.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </SettingRow>

              <SettingRow
                title={t('settings.reading.customFontsGroup')}
                description={t('settings.reading.customFontsDesc')}
                icon={<Upload />}
                vertical={customFontEntries.length > 0}
              >
                <Input
                  ref={customFontInputRef}
                  type="file"
                  accept={customFontAccept}
                  disabled={customFontBusy}
                  className="hidden"
                  aria-label={t('settings.reading.importFontButton')}
                  onChange={onCustomFontFileChange}
                />
                <div className={cn('grid gap-2.5', customFontEntries.length === 0 && 'sm:flex sm:justify-end')}>
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={customFontBusy}
                      onClick={openCustomFontPicker}
                    >
                      {customFontBusy ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Upload className="size-3.5" />
                      )}
                      {customFontBusy
                        ? t('settings.reading.importingFontButton')
                        : t('settings.reading.importFontButton')}
                    </Button>
                  </div>

                  {customFontEntries.length > 0 && (
                    <div className="grid gap-1.5">
                      {customFontEntries.map((entry, idx) => {
                        const readingFont = customReadingFonts[idx]
                        const selected = resolvedFont.id === entry.id
                        return (
                          <div
                            key={entry.id}
                            className={cn(
                              'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors',
                              selected
                                ? 'border-primary/45 bg-primary/6'
                                : 'border-border/70 bg-muted/20',
                            )}
                          >
                            <button
                              type="button"
                              className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              onClick={() => patchInstant({ fontFamily: entry.id })}
                            >
                              <span
                                className="truncate text-[13px] font-medium text-foreground"
                                style={
                                  readingFont
                                    ? { fontFamily: `"${readingFont.family}", ${readingFont.stack}` }
                                    : undefined
                                }
                              >
                                {entry.name}
                              </span>
                              <Badge variant="outline" className="shrink-0 font-mono text-[10px] uppercase">
                                {entry.format}
                              </Badge>
                              <span className="shrink-0 text-[11px] text-muted-foreground">
                                {formatFontByteSize(entry.byteSize)}
                              </span>
                              {selected && (
                                <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                              )}
                            </button>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              disabled={customFontBusy}
                              className="shrink-0 text-muted-foreground hover:text-destructive"
                              aria-label={t('settings.reading.deleteCustomFontAria', { name: entry.name })}
                              onClick={() => removeCustomFont(entry)}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </SettingRow>

              <SettingRow title={t('settings.reading.fontWeight')} icon={<ALargeSmall />}>
                <SettingSegmented
                  ariaLabel={t('settings.reading.fontWeight')}
                  className="sm:w-72"
                  value={resolvedWeight}
                  onChange={(fontWeight) => patchInstant({ fontWeight })}
                  options={FONT_WEIGHT_OPTIONS}
                />
              </SettingRow>

              <SettingSliderRow
                title={t('settings.reading.fontSize')}
                icon={<Type />}
                value={value.fontSize ?? DEFAULT_FONT_SIZE}
                valueLabel={`${value.fontSize ?? DEFAULT_FONT_SIZE} px`}
                min={14}
                max={28}
                defaultValue={DEFAULT_FONT_SIZE}
                onChange={(fontSize) => patchInstant({ fontSize })}
              />

              <SettingSliderRow
                title={t('settings.reading.lineHeight')}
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
                title={t('settings.reading.paragraphSpacing')}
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
                title={t('settings.reading.pageMargin')}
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

            <SettingGroup title={t('settings.reading.browsingAndTextGroup')}>
              <SettingRow title={t('settings.reading.pageTurnMode')} icon={<BookOpen />}>
                <SettingSegmented
                  ariaLabel={t('settings.reading.layoutModeAria')}
                  className="sm:w-72"
                  value={value.flow ?? 'paginated'}
                  onChange={(flow) => patchInstant({ flow })}
                  options={[
                    { value: 'paginated', label: t('settings.reading.flowPaginated') },
                    { value: 'scrolled', label: t('settings.reading.flowScrolled') },
                  ] as const}
                />
              </SettingRow>

              {desktop && (
                <SettingRow title={t('settings.reading.columns')} icon={<Columns2 />}>
                  <SettingSegmented
                    ariaLabel={t('settings.reading.columns')}
                    className="sm:w-72"
                    value={value.columns ?? 1}
                    onChange={(columns) => patchInstant({ columns })}
                    options={[
                      { value: 1, label: t('settings.reading.singleColumn') },
                      { value: 2, label: t('settings.reading.twoColumns') },
                    ] as const}
                  />
                </SettingRow>
              )}

              <SettingRow title={t('settings.reading.chineseConversion')} icon={<Languages />}>
                <SettingSegmented
                  ariaLabel={t('settings.reading.chineseConversion')}
                  className="sm:w-72"
                  value={value.chinese ?? 'original'}
                  onChange={(chinese) => patchInstant({ chinese })}
                  options={[
                    { value: 'original', label: t('settings.reading.chineseOriginal') },
                    { value: 'simplified', label: t('settings.reading.chineseSimplified') },
                    { value: 'traditional', label: t('settings.reading.chineseTraditional') },
                  ] as const}
                />
              </SettingRow>

              {android && (
                <>
                  <SettingSwitchRow
                    title={t('settings.reading.volumeKeyPageTurn')}
                    description={t('settings.reading.volumeKeyPageTurnDesc')}
                    icon={<Volume2 />}
                    checked={Boolean(value.volumeKeyPageTurn)}
                    onChange={(volumeKeyPageTurn) => patchInstant({ volumeKeyPageTurn })}
                  />
                  {value.volumeKeyPageTurn && (
                    <SettingSwitchRow
                      title={t('settings.reading.volumeKeyPageTurnReversed')}
                      description={t('settings.reading.volumeKeyPageTurnReversedDesc')}
                      icon={<RefreshCw />}
                      checked={Boolean(value.volumeKeyPageTurnReversed)}
                      onChange={(volumeKeyPageTurnReversed) =>
                        patchInstant({ volumeKeyPageTurnReversed })
                      }
                    />
                  )}
                </>
              )}
            </SettingGroup>

            <SettingGroup title={t('settings.reading.ttsGroup')}>
              <SettingSliderRow
                title={t('settings.reading.ttsRate')}
                icon={<Volume2 />}
                value={value.ttsRate ?? TTS_RATE_DEFAULT}
                valueLabel={`${(value.ttsRate ?? TTS_RATE_DEFAULT).toFixed(1)}x`}
                min={TTS_RATE_MIN}
                max={TTS_RATE_MAX}
                step={TTS_RATE_STEP}
                defaultValue={TTS_RATE_DEFAULT}
                onChange={(ttsRate) => patchInstant({ ttsRate })}
              />
              {ttsVoices.length > 0 ? (
                <SettingRow
                  title={t('settings.reading.ttsVoice')}
                  description={t('settings.reading.ttsVoiceDesc')}
                  icon={<AudioLines />}
                >
                  <Select
                    value={
                      ttsVoiceId !== '__auto__' && ttsVoices.some((v) => v.id === ttsVoiceId)
                        ? ttsVoiceId
                        : '__auto__'
                    }
                    onValueChange={(next) => {
                      setTtsVoiceId(next)
                      writePreferredTtsVoice(next === '__auto__' ? null : next)
                    }}
                  >
                    <SelectTrigger className="w-full sm:w-64" aria-label={t('settings.reading.ttsVoice')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__auto__">{t('settings.reading.ttsVoiceAuto')}</SelectItem>
                      {ttsVoices.map((voice) => (
                        <SelectItem key={voice.id} value={voice.id}>
                          {voice.name} ({voice.lang})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </SettingRow>
              ) : null}
            </SettingGroup>

            <SettingGroup title={t('settings.reading.dictionaryGroup')}>
              <SettingSwitchRow
                title={t('settings.reading.externalDictionaryEnabled')}
                description={t('settings.reading.externalDictionaryEnabledDesc')}
                icon={<BookA />}
                checked={Boolean(value.externalDictionaryEnabled)}
                onChange={(externalDictionaryEnabled) =>
                  patchInstant({ externalDictionaryEnabled })
                }
              />
              {value.externalDictionaryEnabled && (() => {
                const dictPlatform = detectDictionaryPlatform()
                const dictModes = availableDictionaryModes(dictPlatform)
                const resolvedDictMode = resolveDictionaryMode(
                  value.externalDictionaryMode,
                  dictPlatform,
                )
                const showTemplateInput =
                  resolvedDictMode === 'url' || resolvedDictMode === 'auto'
                const modeLabel = (mode: ExternalDictionaryMode) => {
                  switch (mode) {
                    case 'auto':
                      return t('settings.reading.externalDictionaryModeAuto')
                    case 'colordict':
                      return t('settings.reading.externalDictionaryModeColorDict')
                    case 'process_text':
                      return t('settings.reading.externalDictionaryModeProcessText')
                    case 'system':
                      return t('settings.reading.externalDictionaryModeSystem')
                    case 'url':
                      return t('settings.reading.externalDictionaryModeUrl')
                  }
                }
                return (
                  <>
                    {dictModes.length > 1 ? (
                      <SettingRow
                        title={t('settings.reading.externalDictionaryMode')}
                        description={t('settings.reading.externalDictionaryModeDesc')}
                        icon={<Globe />}
                      >
                        <Select
                          value={resolvedDictMode}
                          onValueChange={(next) =>
                            patchInstant({
                              externalDictionaryMode: next as ExternalDictionaryMode,
                            })
                          }
                        >
                          <SelectTrigger
                            className="w-full sm:w-64"
                            aria-label={t('settings.reading.externalDictionaryMode')}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {dictModes.map((mode) => (
                              <SelectItem key={mode} value={mode}>
                                {modeLabel(mode)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </SettingRow>
                    ) : null}
                    {showTemplateInput ? (
                      <SettingRow
                        title={t('settings.reading.externalDictionaryUrlTemplate')}
                        description={
                          resolvedDictMode === 'auto'
                            ? t('settings.reading.externalDictionaryUrlTemplateOptionalDesc')
                            : t('settings.reading.externalDictionaryUrlTemplateDesc')
                        }
                        icon={<Globe />}
                        vertical
                      >
                        <Input
                          className={FIELD_INPUT_CLASSNAME}
                          value={value.externalDictionaryUrlTemplate ?? ''}
                          aria-label={t('settings.reading.externalDictionaryUrlTemplate')}
                          placeholder="eudic://dict/{word}"
                          onChange={(event) =>
                            patchInstant({
                              externalDictionaryUrlTemplate: event.target.value,
                            })
                          }
                        />
                      </SettingRow>
                    ) : null}
                  </>
                )
              })()}
            </SettingGroup>
          </div>
        )

      case 'sync':
        return (
          <div className="grid gap-6">
            <SyncCenter status={syncStatus} onStatus={setSyncStatus} />

            <SettingGroup title={t('settings.sync.optionsGroup')}>
              <SettingRow title={t('settings.sync.scopeTitle')} icon={<FolderSync />}>
                <SettingSegmented
                  ariaLabel={t('settings.sync.scopeTitle')}
                  className="sm:w-64"
                  value={value.syncLibrary ? 'library' : 'settings'}
                  onChange={(choice) => patch({ syncLibrary: choice === 'library' })}
                  options={[
                    { value: 'settings', label: t('settings.sync.scopeSettingsOnly') },
                    { value: 'library', label: t('settings.sync.scopeSettingsAndLibrary') },
                  ] as const}
                />
              </SettingRow>
              <SettingSwitchRow
                title={t('settings.sync.autoSyncOnDevice')}
                icon={<RefreshCw />}
                checked={value.autoSync !== false}
                onChange={(autoSync) => patch({ autoSync })}
              />
            </SettingGroup>

            {desktop ? (
              <SettingGroup title={t('settings.sync.cloudStorageGroup')}>
                <SettingRow title={t('settings.sync.storageProtocol')} icon={<Database />}>
                  <SettingSegmented
                    ariaLabel={t('settings.sync.storageProtocol')}
                    className="sm:w-64"
                    value={value.syncBackend ?? ''}
                    onChange={(syncBackend) => patch({ syncBackend })}
                    options={[
                      { value: '', label: t('settings.sync.protocolUnconfigured') },
                      { value: 's3', label: t('settings.sync.protocolS3') },
                      { value: 'webdav', label: 'WebDAV' },
                    ] as const}
                  />
                </SettingRow>

                {value.syncBackend && (
                  <div className="space-y-3.5 px-4 py-4">
                    <div className="grid gap-1.5">
                      <Label htmlFor="sync-endpoint" className="text-xs font-normal text-muted-foreground">
                        {t('settings.sync.endpointLabel')}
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
                            {t('settings.sync.usernameLabel')}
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
                            {t('settings.sync.passwordLabel')}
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
                              {t('settings.sync.bucketLabel')}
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
                              {t('settings.sync.regionLabel')}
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
                            {t('settings.sync.prefixLabel')}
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
              <SettingGroup
                title={t('settings.sync.cloudStorageGroup')}
                action={
                  <Badge
                    variant={syncStorageConfigured ? 'default' : 'secondary'}
                    className="text-[11px] font-normal"
                  >
                    {syncStorageConfigured
                      ? syncProtocolLabel ?? t('settings.integrations.synced')
                      : t('settings.sync.protocolUnconfigured')}
                  </Badge>
                }
              >
                <div className="flex items-start gap-3 px-4 py-3.5 text-xs leading-relaxed text-muted-foreground">
                  <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <p>
                    {syncStorageConfigured
                      ? t('settings.sync.mobileConfiguredHint')
                      : t('settings.sync.mobileManagedHint')}
                  </p>
                </div>
              </SettingGroup>
            )}

            <SettingGroup
              title={t('settings.sync.pairedDevicesGroup')}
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
            {desktop && <LibraryExport />}

            <LibraryBackup />

            <SettingGroup title={t('settings.backup.historyGroup')}>
              <SettingRow title={t('settings.backup.browseLocalHistory')} icon={<History />}>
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
                title={t('settings.integrations.aiGroup')}
                action={
                  <Badge
                    variant={aiConfigured ? 'default' : 'secondary'}
                    className="text-[11px] font-normal"
                  >
                    {aiConfigured
                      ? t('settings.integrations.configured')
                      : t('settings.integrations.unconfigured')}
                  </Badge>
                }
              >
                <div className="space-y-3.5 px-4 py-4">
                  <div className="grid gap-1.5">
                    <Label htmlFor="ai-endpoint" className="text-xs font-normal text-muted-foreground">
                      {t('settings.integrations.aiEndpointLabel')}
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
                        {t('settings.integrations.aiModelLabel')}
                      </Label>
                      <Input
                        id="ai-model"
                        className={FIELD_INPUT_CLASSNAME}
                        value={value.aiModel ?? ''}
                        onChange={(event) => patch({ aiModel: event.target.value })}
                        placeholder={t('settings.integrations.aiModelPlaceholder')}
                      />
                    </div>
                  </div>
                </div>
              </SettingGroup>
            ) : (
              <SettingGroup
                title={t('settings.integrations.aiGroup')}
                action={
                  <Badge
                    variant={aiConfigured ? 'default' : 'secondary'}
                    className="text-[11px] font-normal"
                  >
                    {aiConfigured
                      ? t('settings.integrations.synced')
                      : t('settings.integrations.unconfigured')}
                  </Badge>
                }
              >
                <div className="flex items-start gap-3 px-4 py-3.5 text-xs leading-relaxed text-muted-foreground">
                  <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <p>
                    {t('settings.integrations.mobileAiManagedHint')}
                    {value.aiModel
                      ? t('settings.integrations.currentModelSuffix', { model: value.aiModel })
                      : ''}
                  </p>
                </div>
              </SettingGroup>
            )}

            {desktop ? (
              <NetworkLibrarySettings
                sources={value.networkLibraries ?? []}
                onSaveSources={handleSaveNetworkLibraries}
                onOpenNetworkLibrary={onOpenNetworkLibrary}
              />
            ) : (
              <NetworkLibraryStatusCard
                sources={value.networkLibraries ?? []}
                onOpenNetworkLibrary={onOpenNetworkLibrary}
              />
            )}

            {desktop ? (
              <ConnectorsSettings
                portableConnectors={value.noteConnectors ?? []}
                localConnectors={value.localNoteConnectors ?? []}
                onSaveConnectors={handleSaveConnectors}
              />
            ) : (
              <ConnectorsStatusCard />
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
          <span>{t('settings.unsaved.notice')}</span>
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
            {t('settings.unsaved.discard')}
          </Button>
          <Button type="button" size="sm" disabled={saving} onClick={handleSave}>
            <Save className="size-3.5" />
            {saving ? t('common.saving') : t('settings.unsaved.saveConfig')}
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
                  aria-label={t('notes.header.backToLibraryAria')}
                >
                  <ArrowLeft className="size-4" />
                  <span>{t('library.header.title')}</span>
                </Button>
                <span className="shrink-0 text-muted-foreground/50">/</span>
              </>
            ) : null}
            <h1
              data-tauri-drag-region={macDesktop ? '' : undefined}
              className="font-heading truncate text-lg font-semibold tracking-tight md:text-xl"
            >
              {t('settings.header.title')}
            </h1>
          </div>
        </div>

        <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 gap-6 px-6 py-6">
          <aside
            aria-label={t('settings.header.categoriesAria')}
            className="flex w-48 shrink-0 flex-col gap-1"
          >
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
                aria-label={t('settings.header.backToSettingsAria')}
                onClick={() => setMobileSection(null)}
                className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
              >
                <ChevronLeft className="size-4" />
                <span>{t('settings.header.title')}</span>
              </Button>
              <span className="shrink-0 text-muted-foreground/50">/</span>
            </>
          ) : onBack ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t('notes.header.backToLibraryAria')}
                onClick={onBack}
                className="-ml-2 h-8 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="size-4" />
                <span>{t('library.header.title')}</span>
              </Button>
              <span className="shrink-0 text-muted-foreground/50">/</span>
            </>
          ) : null}
          <h1 className="flex min-w-0 items-center gap-2 text-base font-semibold tracking-tight text-foreground">
            {!activeMobileMeta && !onBack ? (
              <MobileHeaderIcon className="size-4 shrink-0 text-foreground" />
            ) : null}
            <span className="font-heading truncate">
              {activeMobileMeta ? activeMobileMeta.label : t('settings.header.title')}
            </span>
          </h1>
        </header>

        <div className="px-4 pt-4 pb-10">
          {mobileSection === null ? (
            <div className="grid gap-3">
              <nav
                aria-label={t('settings.header.categoriesAria')}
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
            </div>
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
