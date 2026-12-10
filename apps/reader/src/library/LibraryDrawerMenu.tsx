import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  BarChart3,
  Check,
  ChevronRight,
  Cloud,
  CloudOff,
  ExternalLink,
  HardDrive,
  Info,
  Languages,
  Maximize2,
  Menu,
  Monitor,
  Moon,
  Pin,
  RefreshCw,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Sun,
} from 'lucide-react'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import { api, isMobile, type SettingsSyncStatus } from '../api'
import {
  LOCALE_ENDONYMS,
  SUPPORTED_LOCALES,
  isUiLocalePreference,
  useI18n,
} from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'
import { syncReadingThemeWithAppMode } from '../lib/appTheme'
import { openGitHubFeedback } from '../lib/githubFeedback'
import {
  fetchSyncStatus,
  readCachedSyncStatus,
  writeCachedSyncStatus,
} from '../lib/runtimeCache'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { SettingsSection } from '../settings/SettingsScreen'
import { GitHubMark } from '../settings/FeedbackLink'

export const OPEN_LAST_BOOK_STORAGE_KEY = 'leeef_open_last_book'
export const LAST_OPENED_BOOK_STORAGE_KEY = 'leeef_last_opened_book_id'

export type LibraryNavTarget = 'notes' | 'stats' | 'ai' | 'settings'

type Props = {
  onNavigate?: (tab: LibraryNavTarget, settingsSection?: SettingsSection) => void
}

export function LibraryDrawerMenu({ onNavigate }: Props) {
  const desktop = !isMobile()
  const { locale, preference, setPreference, t } = useI18n()
  const { theme = 'system', systemTheme, setTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const [expandedSection, setExpandedSection] = useState<
    'theme' | 'language' | 'advanced' | null
  >(null)
  const [syncStatus, setSyncStatus] = useState<SettingsSyncStatus | null>(() =>
    readCachedSyncStatus(),
  )
  const [syncing, setSyncing] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [alwaysOnTop, setAlwaysOnTop] = useState(false)
  const [openLastBook, setOpenLastBook] = useState<boolean>(() => {
    try {
      return localStorage.getItem(OPEN_LAST_BOOK_STORAGE_KEY) === 'true'
    } catch {
      return false
    }
  })

  useEffect(() => {
    if (!open) return
    let disposed = false

    void fetchSyncStatus({ force: true })
      .then((status) => {
        if (!disposed) setSyncStatus(status)
      })
      .catch(() => undefined)

    if (desktop) {
      const win = getCurrentWindow()
      void Promise.all([win.isFullscreen(), win.isAlwaysOnTop()])
        .then(([isFs, isTop]) => {
          if (disposed) return
          setFullscreen(isFs)
          setAlwaysOnTop(isTop)
        })
        .catch(() => undefined)
    }

    return () => {
      disposed = true
    }
  }, [open, desktop])

  const handleToggleOpenLastBook = (checked: boolean) => {
    setOpenLastBook(checked)
    try {
      localStorage.setItem(OPEN_LAST_BOOK_STORAGE_KEY, checked ? 'true' : 'false')
    } catch {
      // Ignore storage errors in restricted environments.
    }
  }

  const handleToggleFullscreen = async (checked: boolean) => {
    try {
      await getCurrentWindow().setFullscreen(checked)
      setFullscreen(checked)
    } catch (error) {
      toast.error(t('drawer.fullscreenFailed', { error: String(error) }))
    }
  }

  const handleToggleAlwaysOnTop = async (checked: boolean) => {
    try {
      await getCurrentWindow().setAlwaysOnTop(checked)
      setAlwaysOnTop(checked)
    } catch (error) {
      toast.error(t('drawer.alwaysOnTopFailed', { error: String(error) }))
    }
  }

  const handleSyncNow = async () => {
    if (!syncStatus?.configured) {
      onNavigate?.('settings', 'sync')
      return
    }
    if (syncing) return
    setSyncing(true)
    try {
      const next = await api.settingsSyncNow()
      writeCachedSyncStatus(next)
      setSyncStatus(next)
      toast.success(t('drawer.syncCompleted'))
    } catch (error) {
      toast.error(t('drawer.syncFailed', { error: String(error) }))
    } finally {
      setSyncing(false)
    }
  }

  const rawDeviceName = syncStatus?.currentDevice?.name
  const deviceLabel = rawDeviceName
    ? translateBackendMessage(rawDeviceName)
    : t('drawer.thisDevice')
  const syncConnected = Boolean(syncStatus?.configured)
  const syncSummary = syncConnected
    ? syncStatus?.running || syncing
      ? t('drawer.syncing')
      : syncStatus?.lastError
        ? t('drawer.syncError')
        : t('drawer.syncConfigured')
    : t('drawer.syncNotConfigured')

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor
  const themeLabel =
    theme === 'light'
      ? t('drawer.theme.light')
      : theme === 'dark'
        ? t('drawer.theme.dark')
        : t('drawer.theme.system')
  const languageLabel =
    preference === 'system'
      ? `${t('common.language')} (${LOCALE_ENDONYMS[locale]})`
      : LOCALE_ENDONYMS[preference]

  const renderLanguageItems = () => (
    <DropdownMenuRadioGroup
      value={preference}
      onValueChange={(next) => {
        if (isUiLocalePreference(next)) setPreference(next)
      }}
    >
      <DropdownMenuRadioItem value="system" className="gap-2 py-1.5">
        {t('common.followSystem')}
      </DropdownMenuRadioItem>
      {SUPPORTED_LOCALES.map((code) => (
        <DropdownMenuRadioItem key={code} value={code} className="gap-2 py-1.5">
          {LOCALE_ENDONYMS[code]}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) setExpandedSection(null)
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon-lg"
          className="rounded-xl border-border bg-card text-foreground shadow-xs hover:bg-accent data-[state=open]:bg-accent dark:border-border dark:bg-card/85 dark:hover:bg-accent"
          aria-label={t('drawer.openMenu')}
          title={t('drawer.menuTitle')}
        >
          <Menu className="size-5" strokeWidth={2.1} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="w-60 min-w-60 max-w-[calc(100vw-2rem)] p-1.5"
      >
        <DropdownMenuGroup>
          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-2"
            onSelect={() => onNavigate?.('settings', 'sync')}
          >
            <span
              className={`grid size-6 shrink-0 place-items-center rounded-full ${
                syncConnected
                  ? 'bg-primary/15 text-primary'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              {syncConnected ? <Cloud className="size-3.5" /> : <CloudOff className="size-3.5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium leading-tight">
                {deviceLabel}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {syncSummary}
              </span>
            </span>
            <ChevronRight className="size-3.5 text-muted-foreground" />
          </DropdownMenuItem>

          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            disabled={syncing}
            onSelect={() => {
              void handleSyncNow()
            }}
          >
            <RefreshCw className={`size-4 text-muted-foreground ${syncing ? 'animate-spin' : ''}`} />
            <span>
              {syncConnected
                ? syncing
                  ? t('drawer.syncing')
                  : t('drawer.syncNow')
                : t('drawer.configureSync')}
            </span>
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            onSelect={() => onNavigate?.('notes')}
          >
            <StickyNote className="size-4 text-muted-foreground" />
            <span className="flex-1">{t('drawer.notes')}</span>
            <ChevronRight className="size-3.5 text-muted-foreground" />
          </DropdownMenuItem>
          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            onSelect={() => onNavigate?.('stats')}
          >
            <BarChart3 className="size-4 text-muted-foreground" />
            <span className="flex-1">{t('drawer.stats')}</span>
            <ChevronRight className="size-3.5 text-muted-foreground" />
          </DropdownMenuItem>
          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            onSelect={() => onNavigate?.('ai')}
          >
            <Sparkles className="size-4 text-muted-foreground" />
            <span className="flex-1">{t('drawer.aiAssistant')}</span>
            <ChevronRight className="size-3.5 text-muted-foreground" />
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          <DropdownMenuCheckboxItem
            className="px-2.5 py-1.5"
            checked={openLastBook}
            onCheckedChange={(checked) => handleToggleOpenLastBook(Boolean(checked))}
          >
            {t('drawer.openLastBookOnLaunch')}
          </DropdownMenuCheckboxItem>

          {desktop ? (
            <>
              <DropdownMenuCheckboxItem
                className="px-2.5 py-1.5"
                checked={fullscreen}
                onCheckedChange={(checked) => void handleToggleFullscreen(Boolean(checked))}
              >
                <Maximize2 className="size-4 text-muted-foreground" />
                {t('drawer.fullscreen')}
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                className="px-2.5 py-1.5"
                checked={alwaysOnTop}
                onCheckedChange={(checked) => void handleToggleAlwaysOnTop(Boolean(checked))}
              >
                <Pin className="size-4 text-muted-foreground" />
                {t('drawer.alwaysOnTop')}
              </DropdownMenuCheckboxItem>
            </>
          ) : null}
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          {desktop ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2.5 px-2.5 py-1.5">
                <ThemeIcon className="size-4 text-muted-foreground" />
                <span>{themeLabel}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-40 p-1">
                <DropdownMenuRadioGroup
                  value={theme}
                  onValueChange={(nextMode) => {
                    setTheme(nextMode)
                    void syncReadingThemeWithAppMode(nextMode, systemTheme).catch(() => undefined)
                  }}
                >
                  <DropdownMenuRadioItem value="system" className="gap-2 py-1.5">
                    <Monitor className="size-3.5 text-muted-foreground" />
                    {t('drawer.theme.followSystem')}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="light" className="gap-2 py-1.5">
                    <Sun className="size-3.5 text-muted-foreground" />
                    {t('drawer.theme.light')}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark" className="gap-2 py-1.5">
                    <Moon className="size-3.5 text-muted-foreground" />
                    {t('drawer.theme.dark')}
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : (
            <>
              <DropdownMenuItem
                className="gap-2.5 px-2.5 py-1.5"
                onSelect={(event) => {
                  event.preventDefault()
                  setExpandedSection((prev) => (prev === 'theme' ? null : 'theme'))
                }}
              >
                <ThemeIcon className="size-4 text-muted-foreground" />
                <span>{themeLabel}</span>
                <ChevronRight
                  className={`ml-auto size-4 text-muted-foreground transition-transform duration-150 ${
                    expandedSection === 'theme' ? 'rotate-90' : ''
                  }`}
                />
              </DropdownMenuItem>
              {expandedSection === 'theme' ? (
                <div className="my-0.5 ml-3.5 border-l border-border/70 pl-1.5">
                  <DropdownMenuRadioGroup
                    value={theme}
                    onValueChange={(nextMode) => {
                      setTheme(nextMode)
                      void syncReadingThemeWithAppMode(nextMode, systemTheme).catch(() => undefined)
                    }}
                  >
                    <DropdownMenuRadioItem value="system" className="gap-2 py-1.5">
                      <Monitor className="size-3.5 text-muted-foreground" />
                      {t('drawer.theme.followSystem')}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="light" className="gap-2 py-1.5">
                      <Sun className="size-3.5 text-muted-foreground" />
                      {t('drawer.theme.light')}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="dark" className="gap-2 py-1.5">
                      <Moon className="size-3.5 text-muted-foreground" />
                      {t('drawer.theme.dark')}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </div>
              ) : null}
            </>
          )}

          {desktop ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2.5 px-2.5 py-1.5">
                <Languages className="size-4 text-muted-foreground" />
                <span className="truncate">{languageLabel}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 w-48 overflow-y-auto p-1">
                {renderLanguageItems()}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : (
            <>
              <DropdownMenuItem
                className="gap-2.5 px-2.5 py-1.5"
                onSelect={(event) => {
                  event.preventDefault()
                  setExpandedSection((prev) => (prev === 'language' ? null : 'language'))
                }}
              >
                <Languages className="size-4 text-muted-foreground" />
                <span className="truncate">{languageLabel}</span>
                <ChevronRight
                  className={`ml-auto size-4 text-muted-foreground transition-transform duration-150 ${
                    expandedSection === 'language' ? 'rotate-90' : ''
                  }`}
                />
              </DropdownMenuItem>
              {expandedSection === 'language' ? (
                <div className="my-0.5 ml-3.5 max-h-56 overflow-y-auto border-l border-border/70 pl-1.5">
                  {renderLanguageItems()}
                </div>
              ) : null}
            </>
          )}

          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            onSelect={() => onNavigate?.('settings', 'reading')}
          >
            <SettingsIcon className="size-4 text-muted-foreground" />
            <span>{t('drawer.readingPreferences')}</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          {desktop ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2.5 px-2.5 py-1.5">
                <SlidersHorizontal className="size-4 text-muted-foreground" />
                <span>{t('drawer.advancedSettings')}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-44 p-1">
                <DropdownMenuItem
                  className="gap-2 py-1.5"
                  onSelect={() => onNavigate?.('settings', 'sync')}
                >
                  <Cloud className="size-3.5 text-muted-foreground" />
                  {t('drawer.multiDeviceSync')}
                  {syncConnected ? <Check className="ml-auto size-3.5 text-primary" /> : null}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="gap-2 py-1.5"
                  onSelect={() => onNavigate?.('settings', 'backup')}
                >
                  <HardDrive className="size-3.5 text-muted-foreground" />
                  {t('drawer.dataAndBackup')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="gap-2 py-1.5"
                  onSelect={() => onNavigate?.('settings', 'integrations')}
                >
                  <Sparkles className="size-3.5 text-muted-foreground" />
                  {t('drawer.aiAndIntegrations')}
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : (
            <>
              <DropdownMenuItem
                className="gap-2.5 px-2.5 py-1.5"
                onSelect={(event) => {
                  event.preventDefault()
                  setExpandedSection((prev) => (prev === 'advanced' ? null : 'advanced'))
                }}
              >
                <SlidersHorizontal className="size-4 text-muted-foreground" />
                <span>{t('drawer.advancedSettings')}</span>
                <ChevronRight
                  className={`ml-auto size-4 text-muted-foreground transition-transform duration-150 ${
                    expandedSection === 'advanced' ? 'rotate-90' : ''
                  }`}
                />
              </DropdownMenuItem>
              {expandedSection === 'advanced' ? (
                <div className="my-0.5 ml-3.5 border-l border-border/70 pl-1.5">
                  <DropdownMenuItem
                    className="gap-2 py-1.5"
                    onSelect={() => onNavigate?.('settings', 'sync')}
                  >
                    <Cloud className="size-3.5 text-muted-foreground" />
                    {t('drawer.multiDeviceSync')}
                    {syncConnected ? <Check className="ml-auto size-3.5 text-primary" /> : null}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="gap-2 py-1.5"
                    onSelect={() => onNavigate?.('settings', 'backup')}
                  >
                    <HardDrive className="size-3.5 text-muted-foreground" />
                    {t('drawer.dataAndBackup')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="gap-2 py-1.5"
                    onSelect={() => onNavigate?.('settings', 'integrations')}
                  >
                    <Sparkles className="size-3.5 text-muted-foreground" />
                    {t('drawer.aiAndIntegrations')}
                  </DropdownMenuItem>
                </div>
              ) : null}
            </>
          )}
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            onSelect={() => {
              void openGitHubFeedback()
            }}
          >
            <GitHubMark className="size-4 text-muted-foreground" />
            <span className="flex-1">{t('feedback.title')}</span>
            <ExternalLink className="size-3.5 text-muted-foreground" />
          </DropdownMenuItem>
          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            onSelect={() => onNavigate?.('settings', 'about')}
          >
            <Info className="size-4 text-muted-foreground" />
            <span>{t('drawer.aboutApp')}</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
