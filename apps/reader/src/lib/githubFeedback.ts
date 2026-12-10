import { openUrl } from '@tauri-apps/plugin-opener'
import { toast } from 'sonner'
import { isTauriRuntime, type AppInfo } from '../api'
import { t as defaultTranslate } from '../i18n'
import { fetchAppInfo, readCachedAppInfo } from './runtimeCache'

export const GITHUB_NEW_ISSUE_URL = 'https://github.com/tianma-if/leeef-reader/issues/new'
// Leave room for GitHub to encode the URL again in a sign-in redirect.
export const MAX_GITHUB_ISSUE_URL_LENGTH = 4_000

export type GitHubFeedbackSystemInfoItem = {
  label: string
  value: string
}

export const PLATFORM_META: Record<string, { name: string; webview: string }> = {
  android: { name: 'Android', webview: 'Android System WebView' },
  ios: { name: 'iOS', webview: 'WebKit' },
  linux: { name: 'Linux', webview: 'WebKitGTK' },
  macos: { name: 'macOS', webview: 'WebKit' },
  windows: { name: 'Windows', webview: 'WebView2' },
}

export function formatAppInfoFields(
  info: AppInfo,
  translate: typeof defaultTranslate = defaultTranslate,
): GitHubFeedbackSystemInfoItem[] {
  const platform = PLATFORM_META[info.platform]
  return [
    { label: translate('settings.about.fieldVersion'), value: info.version },
    {
      label: translate('settings.about.fieldOs'),
      value: [platform?.name ?? info.platform, info.osVersion].filter(Boolean).join(' '),
    },
    { label: translate('settings.about.fieldArch'), value: info.arch },
    {
      label: translate('settings.about.fieldBuildType'),
      value: info.debug
        ? translate('settings.about.buildDebug')
        : translate('settings.about.buildRelease'),
    },
    { label: translate('settings.about.fieldTauriVersion'), value: info.tauriVersion },
    {
      label: 'WebView',
      value:
        [platform?.webview, info.webviewVersion].filter(Boolean).join(' ') ||
        translate('settings.about.webviewUnknown'),
    },
  ]
}

function formatSystemInfo(items: GitHubFeedbackSystemInfoItem[]): string {
  return items.map((item) => `- ${item.label}: ${item.value}`).join('\n')
}

export function buildGitHubFeedbackUrl({
  contentHeading,
  contentPrompt,
  privacyNotice,
  systemInfo,
  systemInfoHeading,
  systemInfoNotice,
  titlePrefix,
  client,
}: {
  contentHeading: string
  contentPrompt: string
  privacyNotice: string
  systemInfo: GitHubFeedbackSystemInfoItem[]
  systemInfoHeading: string
  systemInfoNotice: string
  titlePrefix: string
  client?: string
}): string {
  const systemInfoText = formatSystemInfo(systemInfo)
  const bodyLines = [
    `## ${contentHeading}`,
    '',
    `<!-- ${contentPrompt} -->`,
    '',
  ]
  if (systemInfoText) {
    bodyLines.push(`## ${systemInfoHeading}`, '', `<!-- ${systemInfoNotice} -->`, systemInfoText, '')
  }
  bodyLines.push(`> ${privacyNotice}`)

  const url = new URL(GITHUB_NEW_ISSUE_URL)
  url.searchParams.set('title', titlePrefix)
  url.searchParams.set('body', bodyLines.join('\n'))
  if (client) {
    url.searchParams.set('client', client)
  }
  if (systemInfoText) {
    url.searchParams.set('system-info', systemInfoText)
    if (url.href.length > MAX_GITHUB_ISSUE_URL_LENGTH) {
      url.searchParams.delete('system-info')
    }
  }
  return url.href
}

export function buildAppFeedbackUrl(
  info: AppInfo | null,
  translate: typeof defaultTranslate = defaultTranslate,
): string {
  const systemInfo = info ? formatAppInfoFields(info, translate) : []
  const client = info ? PLATFORM_META[info.platform]?.name : undefined
  return buildGitHubFeedbackUrl({
    contentHeading: translate('feedback.issueContentHeading'),
    contentPrompt: translate('feedback.issueContentPrompt'),
    privacyNotice: translate('feedback.privacyNotice'),
    systemInfo,
    systemInfoHeading: translate('feedback.systemInfoHeading'),
    systemInfoNotice: translate('feedback.systemInfoNotice'),
    titlePrefix: translate('feedback.issueTitlePrefix'),
    client,
  })
}

function feedbackErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  const text = String(error ?? '').trim()
  return text || 'Unknown error'
}

export async function openGitHubFeedback(info?: AppInfo | null): Promise<boolean> {
  const resolvedInfo =
    info ?? readCachedAppInfo() ?? (await fetchAppInfo().catch(() => null))
  const url = buildAppFeedbackUrl(resolvedInfo)

  try {
    if (isTauriRuntime()) {
      await openUrl(url)
    } else if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
    return true
  } catch (error) {
    toast.error(defaultTranslate('feedback.openFailed', { error: feedbackErrorMessage(error) }))
    return false
  }
}
