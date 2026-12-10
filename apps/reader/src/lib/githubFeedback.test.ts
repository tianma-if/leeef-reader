import { afterEach, describe, expect, it } from 'vitest'
import type { AppInfo } from '../api'
import { setUiLocalePreference, t } from '../i18n'
import {
  GITHUB_NEW_ISSUE_URL,
  MAX_GITHUB_ISSUE_URL_LENGTH,
  buildAppFeedbackUrl,
  buildGitHubFeedbackUrl,
  formatAppInfoFields,
} from './githubFeedback'

const sampleInfo: AppInfo = {
  version: '2.32.0',
  platform: 'macos',
  osVersion: '15.4',
  arch: 'aarch64',
  debug: false,
  tauriVersion: '2.5.0',
  webviewVersion: '619.1',
}

afterEach(() => {
  setUiLocalePreference('system')
})

describe('githubFeedback', () => {
  it('prefills localized feedback copy and system information', () => {
    const url = new URL(
      buildGitHubFeedbackUrl({
        contentHeading: '反馈内容',
        contentPrompt: '请描述遇到的问题',
        privacyNotice: 'GitHub Issue 公开可见',
        systemInfo: [
          { label: '应用版本', value: '2.32.0' },
          { label: '操作系统', value: 'macOS 15.4' },
        ],
        systemInfoHeading: '系统信息',
        systemInfoNotice: '自动生成',
        titlePrefix: '[反馈] ',
        client: 'macOS',
      }),
    )

    expect(`${url.origin}${url.pathname}`).toBe(GITHUB_NEW_ISSUE_URL)
    expect(url.searchParams.get('title')).toBe('[反馈] ')
    expect(url.searchParams.get('client')).toBe('macOS')
    expect(url.searchParams.get('body')).toContain('## 反馈内容')
    expect(url.searchParams.get('body')).toContain('<!-- 请描述遇到的问题 -->')
    expect(url.searchParams.get('body')).toContain('## 系统信息')
    expect(url.searchParams.get('body')).toContain('- 应用版本: 2.32.0')
    expect(url.searchParams.get('body')).toContain('- 操作系统: macOS 15.4')
    expect(url.searchParams.get('body')).toContain('> GitHub Issue 公开可见')
    expect(url.searchParams.get('system-info')).toBe('- 应用版本: 2.32.0\n- 操作系统: macOS 15.4')
    expect(url.searchParams.get('template')).toBeNull()
  })

  it('drops duplicate system-info param when URL exceeds length budget', () => {
    const url = new URL(
      buildGitHubFeedbackUrl({
        contentHeading: 'Feedback',
        contentPrompt: 'Describe the issue',
        privacyNotice: 'Issues are public.',
        systemInfo: [{ label: 'Details', value: 'x'.repeat(2_200) }],
        systemInfoHeading: 'System information',
        systemInfoNotice: 'Generated automatically',
        titlePrefix: '[Feedback] ',
      }),
    )

    expect(url.href.length).toBeLessThanOrEqual(MAX_GITHUB_ISSUE_URL_LENGTH)
    expect(url.searchParams.get('body')).toContain('- Details: ')
    expect(url.searchParams.get('system-info')).toBeNull()
  })

  it('builds localized app feedback URL from AppInfo', () => {
    setUiLocalePreference('zh-CN')
    const url = new URL(buildAppFeedbackUrl(sampleInfo, t))
    const fields = formatAppInfoFields(sampleInfo, t)

    expect(fields).toEqual([
      { label: '应用版本', value: '2.32.0' },
      { label: '操作系统', value: 'macOS 15.4' },
      { label: '应用架构', value: 'aarch64' },
      { label: '构建类型', value: '发布构建' },
      { label: 'Tauri 版本', value: '2.5.0' },
      { label: 'WebView', value: 'WebKit 619.1' },
    ])
    expect(url.searchParams.get('title')).toBe('[反馈] ')
    expect(url.searchParams.get('client')).toBe('macOS')
    expect(url.searchParams.get('body')).toContain('- 应用版本: 2.32.0')
    expect(url.searchParams.get('body')).toContain('- 操作系统: macOS 15.4')
    expect(url.searchParams.get('body')).toContain('- WebView: WebKit 619.1')
  })

  it('omits empty system info section when AppInfo is unavailable', () => {
    setUiLocalePreference('en')
    const url = new URL(buildAppFeedbackUrl(null, t))

    expect(url.searchParams.get('title')).toBe('[Feedback] ')
    expect(url.searchParams.get('client')).toBeNull()
    expect(url.searchParams.get('system-info')).toBeNull()
    expect(url.searchParams.get('body')).toContain('## Feedback')
    expect(url.searchParams.get('body')).not.toContain('## System information')
  })
})
