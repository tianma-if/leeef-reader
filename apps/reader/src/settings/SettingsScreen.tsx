import { useEffect, useRef, useState } from 'react'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import {
  Check,
  Cloud,
  HardDrive,
  Info,
  Monitor,
  MonitorSmartphone,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Sun,
  Undo2,
} from 'lucide-react'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import { api, isMobile, type EdgeEverNotebook, type Settings, type SettingsSyncStatus } from '../api'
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
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { FontPicker } from '../reader/FontPicker'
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
  themeOf,
  type ThemeName,
} from '../reader/bookStyles'
import { resolveFont } from '../reader/fonts'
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
  title: string
  description: string
  icon: typeof Palette
}[] = [
  {
    id: 'reading',
    label: '阅读与外观',
    title: '阅读与外观',
    description: '调整应用主题、默认阅读排版与语音朗读偏好，修改即刻生效。',
    icon: Palette,
  },
  {
    id: 'sync',
    label: '多端同步',
    title: '多端同步',
    description: '配置云端存储后端、同步策略与可信设备配对。',
    icon: Cloud,
  },
  {
    id: 'backup',
    label: '数据与备份',
    title: '数据与备份',
    description: '离线导出加密书库快照，或从历史版本中恢复误删内容。',
    icon: HardDrive,
  },
  {
    id: 'integrations',
    label: 'AI 与集成',
    title: 'AI 与集成',
    description: '配置 AI 阅读助手模型、EdgeEver 书摘同步与本机 MCP 服务。',
    icon: Sparkles,
  },
  {
    id: 'about',
    label: '关于',
    title: '关于 Leeef Reader',
    description: '查看应用版本、检查更新以及复制运行环境诊断信息。',
    icon: Info,
  },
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

function ReadingPreview({
  value,
  onReset,
}: {
  value: Settings
  onReset: () => void
}) {
  const themeKey = resolveThemeName(value.theme)
  const palette = themeOf(value)
  const font = resolveFont(value.fontFamily)
  const fontSize = value.fontSize ?? DEFAULT_FONT_SIZE
  const fontWeight = resolveFontWeight(value.fontWeight)
  const lineHeight = value.lineHeight ?? DEFAULT_LINE_HEIGHT
  const paragraphSpacing = resolveParagraphSpacing(value.paragraphSpacing)
  const pageMargin = resolvePageMargin(value.pageMargin)
  const isTraditional = value.chinese === 'traditional'
  const customized =
    themeKey !== 'paper' ||
    (value.fontFamily ?? DEFAULT_FONT_FAMILY) !== DEFAULT_FONT_FAMILY ||
    fontSize !== DEFAULT_FONT_SIZE ||
    fontWeight !== DEFAULT_FONT_WEIGHT ||
    Math.abs(lineHeight - DEFAULT_LINE_HEIGHT) > 1e-6 ||
    Math.abs(paragraphSpacing - DEFAULT_PARAGRAPH_SPACING) > 1e-6 ||
    pageMargin !== DEFAULT_PAGE_MARGIN

  const sampleParagraphs = isTraditional
    ? [
        '讀書之法，在循序而漸進，熟讀而精思。字求其訓，句索其旨，未得乎前，則不敢求其後。',
        '心既在此，則眼口必專，久而自然與紙墨相安。',
      ]
    : [
        '读书之法，在循序而渐进，熟读而精思。字求其训，句索其旨，未得乎前，则不敢求其后。',
        '心既在此，则眼口必专，久而自然与纸墨相安。',
      ]

  return (
    <div
      className="overflow-hidden rounded-xl border border-border/80 shadow-2xs transition-colors"
      style={{ backgroundColor: palette.bg, color: palette.fg }}
    >
      <div
        className="flex items-center justify-between gap-2 border-b px-4 py-2 text-[11px]"
        style={{ borderColor: `color-mix(in srgb, ${palette.fg} 12%, transparent)` }}
      >
        <span className="truncate opacity-65">
          阅读预览 · {palette.name} · {font.label} · {fontSize}px / {lineHeight.toFixed(2)}
        </span>
        {customized && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] opacity-70 transition-opacity hover:opacity-100"
          >
            <RotateCcw className="size-3" />
            恢复默认
          </button>
        )}
      </div>
      <div className="py-4" style={{ paddingInline: `${pageMargin}%` }}>
        {sampleParagraphs.map((paragraph, index) => (
          <p
            key={index}
            className="transition-[font-size,line-height,margin-bottom] duration-150"
            style={{
              fontFamily: font.family ? `"${font.family}", ${font.stack}` : font.stack,
              fontSize: `${fontSize}px`,
              fontWeight,
              lineHeight,
              marginBottom: index === sampleParagraphs.length - 1 ? 0 : `${paragraphSpacing}em`,
            }}
          >
            {paragraph}
          </p>
        ))}
      </div>
    </div>
  )
}

export function SettingsScreen({
  initialSection = 'reading',
}: {
  initialSection?: SettingsSection
} = {}) {
  const desktop = !isMobile()
  const { theme: appTheme, systemTheme, setTheme: setAppTheme } = useTheme()
  const [section, setSection] = useState<SettingsSection>(initialSection)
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
    setSection(initialSection)
  }, [initialSection])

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

  const currentMeta = SECTIONS.find((item) => item.id === section) ?? SECTIONS[0]
  const currentDescription =
    !desktop && currentMeta.id === 'integrations'
      ? '查看从桌面端同步的 AI 助手模型与 EdgeEver 书摘同步状态。'
      : currentMeta.description
  const aiConfigured = hasAiCredentials(value)
  const edgeEverConfigured = Boolean(
    value.edgeEverEnabled && value.edgeEverEndpoint?.trim() && value.edgeEverToken?.trim(),
  )

  const syncDot = syncStatus?.lastError
    ? 'bg-destructive'
    : syncStatus?.running
      ? 'bg-primary animate-pulse'
      : syncStatus?.paired && syncStatus.configured
        ? 'bg-primary'
        : null

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      {/* Desktop Left Settings Navigation */}
      <aside
        aria-label="设置分类"
        className="hidden w-56 shrink-0 flex-col border-r border-border/55 bg-sidebar/45 px-3 py-5 md:flex"
      >
        <div className="px-2.5 pb-4">
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-foreground">设置</h1>
        </div>
        <nav className="space-y-0.5">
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
                  'flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors',
                  active
                    ? 'bg-accent font-medium text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={cn(
                      'size-4 shrink-0',
                      active ? 'text-primary' : 'text-muted-foreground',
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'sync' && syncDot && (
                  <span className={cn('size-2 shrink-0 rounded-full', syncDot)} aria-hidden="true" />
                )}
              </button>
            )
          })}
        </nav>
      </aside>

      {/* Mobile Top Settings Navigation */}
      <header className="shrink-0 border-b border-border/70 bg-background/95 backdrop-blur-md md:hidden">
        <div className="px-4 pt-3.5 pb-2">
          <h1 className="font-heading text-xl font-semibold tracking-tight">设置</h1>
        </div>
        <nav aria-label="设置分类" className="flex gap-1 overflow-x-auto px-3 pb-2.5">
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
                  'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'bg-muted/60 text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-3.5" />
                <span>{item.label}</span>
                {item.id === 'sync' && syncDot && !active && (
                  <span className={cn('size-1.5 rounded-full', syncDot)} aria-hidden="true" />
                )}
              </button>
            )
          })}
        </nav>
      </header>

      {/* Right Content Pane */}
      <main className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl space-y-6 px-4 py-5 pb-28 md:px-8 md:py-7 md:pb-28">
          <div className="border-b border-border/60 pb-4">
            <h2 className="font-heading text-xl font-semibold tracking-tight text-foreground">
              {currentMeta.title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {currentDescription}
            </p>
          </div>

          {section === 'reading' && (
            <div className="space-y-6">
              <ReadingPreview
                value={value}
                onReset={() => {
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
              />

              <SettingGroup title="应用界面">
                <SettingRow
                  title="外观模式"
                  description="切换整个应用的日间与夜间外观，并同步阅读底色。"
                >
                  <SettingSegmented
                    ariaLabel="应用外观"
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
              </SettingGroup>

              <SettingGroup title="阅读样式">
                <SettingRow title="阅读底色" description="选择阅读正文的纸张质感与对比度，切换浅色/深色主题时同步应用外观。" vertical>
                  <div className="space-y-3">
                    {(
                      [
                        { label: '浅色', keys: LIGHT_THEME_NAMES },
                        { label: '深色', keys: DARK_THEME_NAMES },
                      ] as const
                    ).map((group) => (
                      <div key={group.label} className="space-y-1.5">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          {group.label}
                        </div>
                        <div className="grid grid-cols-3 gap-2.5">
                          {group.keys.map((key: ThemeName) => {
                            const swatch = THEMES[key]
                            const selected = resolveThemeName(value.theme) === key
                            return (
                              <button
                                key={key}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => {
                                  rememberReadingTheme(key)
                                  setAppTheme(appThemeForReadingTheme(key))
                                  patchInstant({ theme: key })
                                }}
                                className={cn(
                                  'group relative flex cursor-pointer flex-col overflow-hidden rounded-lg border text-left transition-all',
                                  selected
                                    ? 'border-primary ring-2 ring-primary/25'
                                    : 'border-border/80 hover:border-foreground/30',
                                )}
                              >
                                <div
                                  className="flex h-14 flex-col justify-between p-2.5"
                                  style={{ backgroundColor: swatch.bg, color: swatch.fg }}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="font-serif text-sm font-medium">Aa 字</span>
                                    {selected && (
                                      <span className="grid size-4 place-items-center rounded-full bg-primary text-primary-foreground">
                                        <Check className="size-2.5 stroke-[2.5]" />
                                      </span>
                                    )}
                                  </div>
                                  <div className="space-y-1 opacity-35">
                                    <div className="h-1 w-4/5 rounded-full bg-current" />
                                    <div className="h-1 w-3/5 rounded-full bg-current" />
                                  </div>
                                </div>
                                <div className="border-t border-border/60 bg-card px-2.5 py-1.5 text-center text-xs font-medium text-foreground">
                                  {swatch.name}
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </SettingRow>

                <SettingRow title="阅读字体" description="内置中英文字体或保留书籍原始字体。" vertical>
                  <FontPicker
                    value={value.fontFamily}
                    fontWeight={resolveFontWeight(value.fontWeight)}
                    onChange={(fontFamily) => patchInstant({ fontFamily })}
                    className="sm:grid-cols-3"
                  />
                </SettingRow>

                <SettingRow title="字重" description="调节正文笔画粗细，适中字重在手机屏幕上更清晰扎实。">
                  <SettingSegmented
                    ariaLabel="字重"
                    value={resolveFontWeight(value.fontWeight)}
                    onChange={(fontWeight) => patchInstant({ fontWeight })}
                    options={FONT_WEIGHT_OPTIONS}
                  />
                </SettingRow>

                <SettingSliderRow
                  title="字号"
                  value={value.fontSize ?? DEFAULT_FONT_SIZE}
                  valueLabel={`${value.fontSize ?? DEFAULT_FONT_SIZE} px`}
                  min={14}
                  max={28}
                  defaultValue={DEFAULT_FONT_SIZE}
                  onChange={(fontSize) => patchInstant({ fontSize })}
                />

                <SettingSliderRow
                  title="行距"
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
                  value={resolvePageMargin(value.pageMargin)}
                  valueLabel={`${resolvePageMargin(value.pageMargin)}%`}
                  min={3}
                  max={12}
                  step={1}
                  defaultValue={DEFAULT_PAGE_MARGIN}
                  onChange={(pageMargin) => patchInstant({ pageMargin })}
                />
              </SettingGroup>

              <SettingGroup title="排版与文字">
                <SettingRow title="翻页模式" description="选择左右翻页或连续上下滚动阅读。">
                  <SettingSegmented
                    ariaLabel="排版模式"
                    value={value.flow ?? 'paginated'}
                    onChange={(flow) => patchInstant({ flow })}
                    options={[
                      { value: 'paginated', label: '左右分页' },
                      { value: 'scrolled', label: '上下滚动' },
                    ] as const}
                  />
                </SettingRow>

                {desktop && (
                  <SettingRow title="显示分栏" description="宽屏桌面阅读时可切换双栏对照。">
                    <SettingSegmented
                      ariaLabel="显示分栏"
                      value={value.columns ?? 1}
                      onChange={(columns) => patchInstant({ columns })}
                      options={[
                        { value: 1, label: '单栏' },
                        { value: 2, label: '双栏' },
                      ] as const}
                    />
                  </SettingRow>
                )}

                <SettingRow title="中文转换" description="阅读时自动转换中文简繁体显示。">
                  <SettingSegmented
                    ariaLabel="中文转换"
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

              <SettingGroup title="语音朗读 (TTS)">
                <SettingSliderRow
                  title="朗读语速"
                  description="调节正文朗读的播放倍率。"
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
          )}

          {section === 'sync' && (
            <div className="space-y-6">
              <SyncCenter status={syncStatus} onStatus={setSyncStatus} />

              <SettingGroup
                title="同步选项"
                description="所有书籍与阅读数据在上传前均于本机端到端加密。更改后点击底部“保存配置”生效。"
              >
                <SettingRow
                  title="同步范围"
                  description="开启书库同步后，将同步书籍、封面、进度、书摘、书签、分类与阅读时长。"
                >
                  <SettingSegmented
                    ariaLabel="同步范围"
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
                  description="应用运行时每 30 秒检查更新；离线修改保留在本地，联网后自动重试。"
                  checked={value.autoSync !== false}
                  onChange={(autoSync) => patch({ autoSync })}
                />
              </SettingGroup>

              {desktop ? (
                <SettingGroup
                  title="云端存储后端"
                  description="使用自有的 S3 兼容对象存储或 WebDAV 空间作为多端同步介质。"
                >
                  <SettingRow title="存储协议" description="选择同步数据的远程存储服务。">
                    <SettingSegmented
                      ariaLabel="存储协议"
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
                        <Label htmlFor="sync-endpoint" className="text-xs">
                          服务端地址 (Endpoint)
                        </Label>
                        <Input
                          id="sync-endpoint"
                          type="url"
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
                            <Label htmlFor="sync-webdav-user" className="text-xs">用户名</Label>
                            <Input
                              id="sync-webdav-user"
                              value={value.syncUsername ?? ''}
                              onChange={(event) => patch({ syncUsername: event.target.value })}
                            />
                          </div>
                          <div className="grid gap-1.5">
                            <Label htmlFor="sync-webdav-pass" className="text-xs">密码</Label>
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
                              <Label htmlFor="sync-s3-bucket" className="text-xs">存储桶 (Bucket)</Label>
                              <Input
                                id="sync-s3-bucket"
                                value={value.syncBucket ?? ''}
                                onChange={(event) => patch({ syncBucket: event.target.value })}
                              />
                            </div>
                            <div className="grid gap-1.5">
                              <Label htmlFor="sync-s3-region" className="text-xs">区域 (Region)</Label>
                              <Input
                                id="sync-s3-region"
                                value={value.syncRegion ?? 'us-east-1'}
                                onChange={(event) => patch({ syncRegion: event.target.value })}
                              />
                            </div>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="grid gap-1.5">
                              <Label htmlFor="sync-s3-ak" className="text-xs">Access Key</Label>
                              <Input
                                id="sync-s3-ak"
                                value={value.syncAccessKey ?? ''}
                                onChange={(event) => patch({ syncAccessKey: event.target.value })}
                              />
                            </div>
                            <div className="grid gap-1.5">
                              <Label htmlFor="sync-s3-sk" className="text-xs">Secret Key</Label>
                              <PasswordInput
                                id="sync-s3-sk"
                                value={value.syncSecretKey ?? ''}
                                onChange={(event) => patch({ syncSecretKey: event.target.value })}
                              />
                            </div>
                          </div>
                          <div className="grid gap-1.5">
                            <Label htmlFor="sync-s3-prefix" className="text-xs">对象前缀 (Prefix)</Label>
                            <Input
                              id="sync-s3-prefix"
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
                <div className="flex items-start gap-3 rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-3.5 text-xs leading-relaxed text-muted-foreground">
                  <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-primary" />
                  <p>
                    云端存储凭据在桌面端统一配置，手机端通过下方设备配对或恢复包安全接收。
                  </p>
                </div>
              )}

              <SettingGroup
                title="已配对设备"
                description="通过局域网直连、扫码或加密恢复包将多台设备加入同一同步空间。"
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
          )}

          {section === 'backup' && (
            <div className="space-y-6">
              <LibraryBackup />

              <SettingGroup
                title="历史版本与误删恢复"
                description="本机会保留书摘与阅读位置的修改记录，包括同步冲突与删除前的版本。"
              >
                <SettingRow
                  title="浏览本地历史版本"
                  description="对比并恢复历史书摘或阅读进度；恢复结果会作为新版本参与同步。"
                >
                  <LibraryHistory
                    onRestored={() => {
                      void fetchSyncStatus({ force: true }).then(setSyncStatusState).catch(() => undefined)
                    }}
                  />
                </SettingRow>
              </SettingGroup>
            </div>
          )}

          {section === 'integrations' && (
            <div className="space-y-6">
              {desktop ? (
                <SettingGroup
                  title="AI 助手模型"
                  description="支持任意 OpenAI 兼容 API（如 OpenAI、DeepSeek、OpenRouter、xAI 等），手机端通过设备配对自动同步。"
                  action={
                    <Badge variant={aiConfigured ? 'default' : 'secondary'} className="text-[11px] font-normal">
                      {aiConfigured ? '已配置' : '未配置'}
                    </Badge>
                  }
                >
                  <div className="space-y-3.5 px-4 py-4">
                    <div className="grid gap-1.5">
                      <Label htmlFor="ai-endpoint" className="text-xs">Endpoint 地址</Label>
                      <Input
                        id="ai-endpoint"
                        type="url"
                        value={value.aiEndpoint ?? ''}
                        onChange={(event) => patch({ aiEndpoint: event.target.value })}
                        placeholder="https://api.openai.com/v1"
                      />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="grid gap-1.5">
                        <Label htmlFor="ai-key" className="text-xs">API Key</Label>
                        <PasswordInput
                          id="ai-key"
                          value={value.aiKey ?? ''}
                          onChange={(event) => patch({ aiKey: event.target.value })}
                          placeholder="sk-..."
                        />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="ai-model" className="text-xs">模型名称</Label>
                        <Input
                          id="ai-model"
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
                    <Badge variant={aiConfigured ? 'default' : 'secondary'} className="text-[11px] font-normal">
                      {aiConfigured ? '已同步' : '未配置'}
                    </Badge>
                  }
                >
                  <div className="flex items-start gap-3 px-4 py-3.5 text-xs leading-relaxed text-muted-foreground">
                    <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-primary" />
                    <p>
                      AI 与云存储敏感凭据在桌面端统一配置，手机端通过设备配对自动同步。
                      {value.aiModel ? ` 当前模型：${value.aiModel}` : ''}
                    </p>
                  </div>
                </SettingGroup>
              )}

              {desktop ? (
                <SettingGroup
                  title="EdgeEver 笔记同步"
                  description="每本书对应一篇笔记；同步仅更新书摘区，保留笔记标题、标签与正文其他内容。"
                  action={
                    <Badge variant={edgeEverConfigured ? 'default' : 'secondary'} className="text-[11px] font-normal">
                      {value.edgeEverEnabled ? (edgeEverConfigured ? '已开启' : '待完善') : '未开启'}
                    </Badge>
                  }
                >
                  <SettingSwitchRow
                    title="自动同步书摘到 EdgeEver"
                    description="首次开启并保存配置后，已有书摘会自动同步到目标笔记本。"
                    checked={value.edgeEverEnabled === true}
                    onChange={(edgeEverEnabled) => patch({ edgeEverEnabled })}
                  />
                  <div className="space-y-3.5 px-4 py-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="grid gap-1.5">
                        <Label htmlFor="edgeever-endpoint" className="text-xs">实例地址</Label>
                        <Input
                          id="edgeever-endpoint"
                          type="url"
                          value={value.edgeEverEndpoint ?? ''}
                          onChange={(event) =>
                            patch({ edgeEverEndpoint: event.target.value, edgeEverNotebookLabel: undefined })
                          }
                          placeholder="https://notes.example.com"
                        />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="edgeever-token" className="text-xs">API Token</Label>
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
                      <Label htmlFor="edgeever-notebook" className="text-xs">目标笔记本</Label>
                      <Select
                        value={value.edgeEverNotebookId?.trim() || 'inbox-default'}
                        onValueChange={(id) =>
                          patch({
                            edgeEverNotebookId: id === 'inbox-default' ? '' : id,
                            edgeEverNotebookLabel: edgeEverNotebooks.find((notebook) => notebook.id === id),
                          })
                        }
                      >
                        <SelectTrigger id="edgeever-notebook" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="inbox-default">等待分类（默认）</SelectItem>
                          {edgeEverNotebooks.map((nb) => (
                            <SelectItem key={nb.id} value={nb.id}>
                              {nb.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 bg-muted/20 px-4 py-3">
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
                            else toast.success(`已同步 ${result.synced} 本，跳过 ${result.skipped} 本`)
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

              {desktop && <McpSettings />}
            </div>
          )}

          {section === 'about' && <AboutCard />}
        </div>

        {/* Contextual Unsaved Changes Bar */}
        {dirty && (
          <div className="pointer-events-none sticky bottom-4 z-20 px-4 md:px-8">
            <div className="pointer-events-auto mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-2.5 shadow-lg backdrop-blur-md">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground sm:text-sm">
                <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                <span>有未保存的服务与同步配置更改</span>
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
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={handleSave}
                >
                  <Save className="size-3.5" />
                  {saving ? '保存中…' : '保存配置'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
