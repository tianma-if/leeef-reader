import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { McpStatus } from '../api'
import { setUiLocalePreference, t } from '../i18n'
import { McpSettingsCard } from './McpSettings'

function makeStatus(overrides?: Partial<McpStatus>): McpStatus {
  return {
    running: true,
    endpoint: 'http://127.0.0.1:50467/mcp',
    token: 'leeef-test-token',
    databasePath: '/tmp/leeef.db',
    error: null,
    bindHost: '127.0.0.1',
    preferredPort: null,
    activePort: 50467,
    isWildcardBind: false,
    isRemoteBind: false,
    reachableEndpoints: ['http://127.0.0.1:50467/mcp'],
    availableBindHosts: [
      { address: '127.0.0.1', interfaceName: 'localhost', kind: 'loopback' },
      { address: '100.64.1.2', interfaceName: 'utun4', kind: 'tailscale' },
      { address: '0.0.0.0', interfaceName: 'all', kind: 'wildcard' },
    ],
    ...overrides,
  }
}

afterEach(() => {
  setUiLocalePreference('system')
})

describe('McpSettingsCard', () => {
  it('keeps local loopback view compact without remote warning', () => {
    setUiLocalePreference('en')
    const html = renderToStaticMarkup(
      createElement(McpSettingsCard, {
        status: makeStatus(),
        busy: false,
        loadFailed: false,
        onChangeService: vi.fn(),
        onUpdateNetworkConfig: vi.fn(),
        onRotateToken: vi.fn(),
      }),
    )

    expect(html).toContain('http://127.0.0.1:50467/mcp')
    expect(html).toContain(t('settings.mcp.copyConfig', undefined, 'en'))
    expect(html).not.toContain(t('settings.mcp.badgeRemoteBind', undefined, 'en'))
    expect(html).not.toContain(t('settings.mcp.remoteWarningTitle', undefined, 'en'))
  })

  it('shows remote security warning, reset action, and token rotation for Tailscale bind', () => {
    setUiLocalePreference('zh-CN')
    const html = renderToStaticMarkup(
      createElement(McpSettingsCard, {
        status: makeStatus({
          endpoint: 'http://100.64.1.2:8765/mcp',
          bindHost: '100.64.1.2',
          preferredPort: 8765,
          activePort: 8765,
          isRemoteBind: true,
          reachableEndpoints: ['http://100.64.1.2:8765/mcp'],
        }),
        busy: false,
        loadFailed: false,
        onChangeService: vi.fn(),
        onUpdateNetworkConfig: vi.fn(),
        onRotateToken: vi.fn(),
      }),
    )

    expect(html).toContain('http://100.64.1.2:8765/mcp')
    expect(html).toContain(t('settings.mcp.badgeRemoteBind', undefined, 'zh-CN'))
    expect(html).toContain(t('settings.mcp.remoteWarningTitle', undefined, 'zh-CN'))
    expect(html).toContain(t('settings.mcp.resetLocalBind', undefined, 'zh-CN'))
    expect(html).toContain(t('settings.mcp.rotateToken', undefined, 'zh-CN'))
  })

  it('guides user to reachable endpoints instead of 0.0.0.0 on wildcard bind', () => {
    setUiLocalePreference('en')
    const html = renderToStaticMarkup(
      createElement(McpSettingsCard, {
        status: makeStatus({
          endpoint: null,
          bindHost: '0.0.0.0',
          preferredPort: 8765,
          activePort: 8765,
          isWildcardBind: true,
          isRemoteBind: true,
          reachableEndpoints: ['http://100.64.1.2:8765/mcp', 'http://192.168.1.50:8765/mcp'],
        }),
        busy: false,
        loadFailed: false,
        onChangeService: vi.fn(),
        onUpdateNetworkConfig: vi.fn(),
        onRotateToken: vi.fn(),
      }),
    )

    expect(html).toContain(t('settings.mcp.reachableEndpointLabel', undefined, 'en'))
    expect(html).toContain('http://100.64.1.2:8765/mcp')
    expect(html).not.toContain('http://0.0.0.0:8765/mcp')
  })
})
