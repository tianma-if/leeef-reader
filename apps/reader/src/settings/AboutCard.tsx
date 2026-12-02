import { useEffect, useState } from 'react'
import { BookOpen, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { type AppInfo } from '../api'
import { fetchAppInfo, readCachedAppInfo } from '../lib/runtimeCache'
import { UpdateStatus } from '../update/UpdateStatus'
import { SettingGroup } from './SettingControls'

const platforms: Record<string, { name: string; webview: string }> = {
  android: { name: 'Android', webview: 'Android System WebView' },
  ios: { name: 'iOS', webview: 'WebKit' },
  linux: { name: 'Linux', webview: 'WebKitGTK' },
  macos: { name: 'macOS', webview: 'WebKit' },
  windows: { name: 'Windows', webview: 'WebView2' },
}

async function writeDiagnostics(text: string) {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Some embedded WebViews block the Clipboard API on custom origins.
  }

  const focused = document.activeElement
  const input = document.createElement('textarea')
  input.value = text
  input.readOnly = true
  input.style.cssText = 'position:fixed;top:0;opacity:0;pointer-events:none'
  document.body.append(input)
  try {
    input.focus({ preventScroll: true })
    input.select()
    input.setSelectionRange(0, text.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    input.remove()
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
  }
}

export function AboutCard() {
  const [info, setInfo] = useState<AppInfo | null>(() => readCachedAppInfo())
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (info) return
    let disposed = false
    void fetchAppInfo()
      .then((result) => {
        if (!disposed) setInfo(result)
      })
      .catch(() => {
        if (!disposed) setFailed(true)
      })
    return () => {
      disposed = true
    }
  }, [info])

  const platform = info && platforms[info.platform]
  const fields = info
    ? [
        { label: '应用版本', value: info.version },
        { label: '操作系统', value: [platform?.name ?? info.platform, info.osVersion].filter(Boolean).join(' ') },
        { label: '应用架构', value: info.arch },
        { label: '构建类型', value: info.debug ? '调试构建' : '发布构建' },
        { label: 'Tauri 版本', value: info.tauriVersion },
        { label: 'WebView', value: [platform?.webview, info.webviewVersion].filter(Boolean).join(' ') || '未知' },
      ]
    : []

  const copyInfo = async () => {
    const details = fields.map(({ label, value }) => `${label}：${value}`)
    if (await writeDiagnostics(['Leeef Reader', ...details].join('\n'))) {
      toast.success('已复制应用信息')
    } else {
      toast.error('无法复制应用信息')
    }
  }

  return (
    <div className="space-y-6" role="region" aria-labelledby="about-title">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border/80 bg-card p-5 shadow-2xs">
        <div className="flex items-center gap-3.5">
          <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/20">
            <BookOpen className="size-6 stroke-[1.75]" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="about-title" className="font-heading text-lg font-semibold tracking-tight">
                Leeef Reader
              </h2>
              {info && (
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  v{info.version}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              本地优先的跨平台电子书阅读与知识沉淀工具
            </p>
          </div>
        </div>
        {info && (
          <Button variant="outline" size="sm" onClick={() => void copyInfo()}>
            <Copy className="size-3.5" aria-hidden="true" />
            复制诊断信息
          </Button>
        )}
      </section>

      <SettingGroup title="应用更新" description="检查并安装最新版本。">
        <UpdateStatus />
      </SettingGroup>

      <SettingGroup title="运行环境" description="反馈问题时可点击上方“复制诊断信息”附带以下参数。">
        {info ? (
          <dl className="grid select-text grid-cols-2 gap-px bg-border/60 text-sm sm:grid-cols-3">
            {fields.map(({ label, value }) => (
              <div key={label} className="min-w-0 bg-card px-4 py-3">
                <dt className="text-[11px] text-muted-foreground">{label}</dt>
                <dd className="mt-1 wrap-break-word font-mono text-xs font-medium text-foreground">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p role="status" className="px-4 py-4 text-xs text-muted-foreground">
            {failed ? '无法读取应用信息' : '正在读取应用信息…'}
          </p>
        )}
      </SettingGroup>
    </div>
  )
}
