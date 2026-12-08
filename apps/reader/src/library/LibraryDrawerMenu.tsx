import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  BarChart3,
  Check,
  ChevronRight,
  Cloud,
  CloudOff,
  HardDrive,
  Info,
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
import { syncReadingThemeWithAppMode } from '../lib/appTheme'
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

export const OPEN_LAST_BOOK_STORAGE_KEY = 'leeef_open_last_book'
export const LAST_OPENED_BOOK_STORAGE_KEY = 'leeef_last_opened_book_id'

export type LibraryNavTarget = 'notes' | 'stats' | 'ai' | 'settings'

type Props = {
  onNavigate?: (tab: LibraryNavTarget, settingsSection?: SettingsSection) => void
}

const THEME_LABELS: Record<string, string> = {
  system: '自动主题',
  light: '浅色主题',
  dark: '深色主题',
}

export function LibraryDrawerMenu({ onNavigate }: Props) {
  const desktop = !isMobile()
  const { theme = 'system', systemTheme, setTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const [expandedSection, setExpandedSection] = useState<'theme' | 'advanced' | null>(null)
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
      toast.error(`切换全屏失败：${String(error)}`)
    }
  }

  const handleToggleAlwaysOnTop = async (checked: boolean) => {
    try {
      await getCurrentWindow().setAlwaysOnTop(checked)
      setAlwaysOnTop(checked)
    } catch (error) {
      toast.error(`切换窗口置顶失败：${String(error)}`)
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
      toast.success('多端同步已完成')
    } catch (error) {
      toast.error(`同步失败：${String(error)}`)
    } finally {
      setSyncing(false)
    }
  }

  const deviceLabel = syncStatus?.currentDevice?.name || '本机设备'
  const syncConnected = Boolean(syncStatus?.configured)
  const syncSummary = syncConnected
    ? syncStatus?.running || syncing
      ? '正在同步…'
      : syncStatus?.lastError
        ? '同步异常'
        : '已配置同步'
    : '未配置同步'

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor
  const themeLabel = THEME_LABELS[theme] ?? '自动主题'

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
          variant="ghost"
          size="icon-sm"
          aria-label="打开菜单"
          title="菜单"
        >
          <Menu className="size-4" />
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
            <span>{syncConnected ? (syncing ? '正在同步…' : '立即同步') : '配置多端同步'}</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            onSelect={() => onNavigate?.('notes')}
          >
            <StickyNote className="size-4 text-muted-foreground" />
            <span className="flex-1">书摘</span>
            <ChevronRight className="size-3.5 text-muted-foreground" />
          </DropdownMenuItem>
          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            onSelect={() => onNavigate?.('stats')}
          >
            <BarChart3 className="size-4 text-muted-foreground" />
            <span className="flex-1">阅读统计</span>
            <ChevronRight className="size-3.5 text-muted-foreground" />
          </DropdownMenuItem>
          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            onSelect={() => onNavigate?.('ai')}
          >
            <Sparkles className="size-4 text-muted-foreground" />
            <span className="flex-1">AI 助手</span>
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
            启动时打开上次阅读的书籍
          </DropdownMenuCheckboxItem>

          {desktop ? (
            <>
              <DropdownMenuCheckboxItem
                className="px-2.5 py-1.5"
                checked={fullscreen}
                onCheckedChange={(checked) => void handleToggleFullscreen(Boolean(checked))}
              >
                <Maximize2 className="size-4 text-muted-foreground" />
                全屏显示
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                className="px-2.5 py-1.5"
                checked={alwaysOnTop}
                onCheckedChange={(checked) => void handleToggleAlwaysOnTop(Boolean(checked))}
              >
                <Pin className="size-4 text-muted-foreground" />
                窗口置顶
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
              <DropdownMenuSubContent className="w-36 p-1">
                <DropdownMenuRadioGroup
                  value={theme}
                  onValueChange={(nextMode) => {
                    setTheme(nextMode)
                    void syncReadingThemeWithAppMode(nextMode, systemTheme).catch(() => undefined)
                  }}
                >
                  <DropdownMenuRadioItem value="system" className="gap-2 py-1.5">
                    <Monitor className="size-3.5 text-muted-foreground" />
                    跟随系统
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="light" className="gap-2 py-1.5">
                    <Sun className="size-3.5 text-muted-foreground" />
                    浅色主题
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark" className="gap-2 py-1.5">
                    <Moon className="size-3.5 text-muted-foreground" />
                    深色主题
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
                      跟随系统
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="light" className="gap-2 py-1.5">
                      <Sun className="size-3.5 text-muted-foreground" />
                      浅色主题
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="dark" className="gap-2 py-1.5">
                      <Moon className="size-3.5 text-muted-foreground" />
                      深色主题
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </div>
              ) : null}
            </>
          )}

          <DropdownMenuItem
            className="gap-2.5 px-2.5 py-1.5"
            onSelect={() => onNavigate?.('settings', 'reading')}
          >
            <SettingsIcon className="size-4 text-muted-foreground" />
            <span>阅读偏好设置</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          {desktop ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2.5 px-2.5 py-1.5">
                <SlidersHorizontal className="size-4 text-muted-foreground" />
                <span>高级设置</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-40 p-1">
                <DropdownMenuItem
                  className="gap-2 py-1.5"
                  onSelect={() => onNavigate?.('settings', 'sync')}
                >
                  <Cloud className="size-3.5 text-muted-foreground" />
                  多端同步
                  {syncConnected ? <Check className="ml-auto size-3.5 text-primary" /> : null}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="gap-2 py-1.5"
                  onSelect={() => onNavigate?.('settings', 'backup')}
                >
                  <HardDrive className="size-3.5 text-muted-foreground" />
                  数据与备份
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="gap-2 py-1.5"
                  onSelect={() => onNavigate?.('settings', 'integrations')}
                >
                  <Sparkles className="size-3.5 text-muted-foreground" />
                  AI 与集成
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
                <span>高级设置</span>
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
                    多端同步
                    {syncConnected ? <Check className="ml-auto size-3.5 text-primary" /> : null}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="gap-2 py-1.5"
                    onSelect={() => onNavigate?.('settings', 'backup')}
                  >
                    <HardDrive className="size-3.5 text-muted-foreground" />
                    数据与备份
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="gap-2 py-1.5"
                    onSelect={() => onNavigate?.('settings', 'integrations')}
                  >
                    <Sparkles className="size-3.5 text-muted-foreground" />
                    AI 与集成
                  </DropdownMenuItem>
                </div>
              ) : null}
            </>
          )}
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          className="gap-2.5 px-2.5 py-1.5"
          onSelect={() => onNavigate?.('settings', 'about')}
        >
          <Info className="size-4 text-muted-foreground" />
          <span>关于 Leeef Reader</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
