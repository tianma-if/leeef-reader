import { useEffect, useState } from 'react'
import { BookOpen, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { type AppInfo } from '../api'
import { fetchAppInfo, readCachedAppInfo } from '../lib/runtimeCache'
import { UpdateStatus } from '../update/UpdateStatus'
import { SettingGroup } from './SettingControls'
import { useI18n } from '../i18n'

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
  const { t } = useI18n()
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
        { label: t('settings.about.fieldVersion'), value: info.version },
        {
          label: t('settings.about.fieldOs'),
          value: [platform?.name ?? info.platform, info.osVersion].filter(Boolean).join(' '),
        },
        { label: t('settings.about.fieldArch'), value: info.arch },
        {
          label: t('settings.about.fieldBuildType'),
          value: info.debug ? t('settings.about.buildDebug') : t('settings.about.buildRelease'),
        },
        { label: t('settings.about.fieldTauriVersion'), value: info.tauriVersion },
        {
          label: 'WebView',
          value:
            [platform?.webview, info.webviewVersion].filter(Boolean).join(' ') ||
            t('settings.about.webviewUnknown'),
        },
      ]
    : []

  const copyInfo = async () => {
    const details = fields.map(({ label, value }) =>
      t('settings.about.diagnosticLine', { label, value }),
    )
    if (await writeDiagnostics(['Leeef Reader', ...details].join('\n'))) {
      toast.success(t('settings.about.copiedToast'))
    } else {
      toast.error(t('settings.about.copyFailedToast'))
    }
  }

  return (
    <div className="grid gap-6" role="region" aria-labelledby="about-title">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border/80 bg-card p-4">
        <div className="flex items-center gap-3.5">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
            <BookOpen className="size-5 stroke-[1.75]" aria-hidden="true" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="about-title" className="text-sm font-medium tracking-tight text-foreground">
              Leeef Reader
            </h2>
            {info && (
              <Badge variant="secondary" className="font-mono text-[11px] font-normal">
                v{info.version}
              </Badge>
            )}
          </div>
        </div>
        {info && (
          <Button variant="outline" size="sm" onClick={() => void copyInfo()}>
            <Copy className="size-3.5" aria-hidden="true" />
            {t('settings.about.copyDiagnostics')}
          </Button>
        )}
      </section>

      <SettingGroup title={t('settings.about.appUpdatesGroup')}>
        <UpdateStatus />
      </SettingGroup>

      <SettingGroup title={t('settings.about.runtimeGroup')}>
        {info ? (
          <dl className="grid select-text grid-cols-2 gap-px bg-border/45 text-sm sm:grid-cols-3">
            {fields.map(({ label, value }) => (
              <div key={label} className="min-w-0 bg-card px-4 py-3">
                <dt className="text-[11px] text-muted-foreground">{label}</dt>
                <dd className="mt-1 wrap-break-word font-mono text-xs font-normal text-foreground">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p role="status" className="px-4 py-4 text-xs text-muted-foreground">
            {failed ? t('settings.about.readFailed') : t('settings.about.reading')}
          </p>
        )}
      </SettingGroup>
    </div>
  )
}
