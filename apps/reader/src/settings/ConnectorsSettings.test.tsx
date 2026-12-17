import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { setUiLocalePreference, t } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'
import {
  ConnectorsSettings,
  createDefaultConnector,
  isConnectorConfigured,
  isPortableConnector,
} from './ConnectorsSettings'
import { type NoteConnectorConfig } from '../api'

afterEach(() => {
  setUiLocalePreference('system')
})

describe('ConnectorsSettings', () => {
  it('supports creating multiple numbered instances and classifies cloud vs local correctly', () => {
    const firstObs = createDefaultConnector('obsidian', [])
    const secondObs = createDefaultConnector('obsidian', [firstObs])
    const notion = createDefaultConnector('notion', [firstObs, secondObs])
    const edgeEver = createDefaultConnector('edgeever', [firstObs, secondObs, notion])

    expect(firstObs.name).toBe('Obsidian')
    expect(secondObs.name).toBe('Obsidian 2')
    expect(firstObs.id).not.toBe(secondObs.id)

    expect(isPortableConnector(firstObs)).toBe(false)
    expect(isPortableConnector(notion)).toBe(true)
    expect(isPortableConnector(edgeEver)).toBe(true)

    expect(isConnectorConfigured(firstObs)).toBe(false)
    expect(
      isConnectorConfigured({
        ...firstObs,
        provider: 'obsidian',
        vaultPath: '/Users/demo/Vault',
      }),
    ).toBe(true)
    expect(isConnectorConfigured(notion)).toBe(false)
    expect(
      isConnectorConfigured({
        ...notion,
        provider: 'notion',
        token: 'ntn_123',
        targetId: '11111111-2222-3333-4444-555555555555',
      }),
    ).toBe(true)
  })

  it('renders empty onboarding and multi-instance connector list in zh-CN and en', () => {
    setUiLocalePreference('zh-CN')
    const emptyHtml = renderToStaticMarkup(
      createElement(ConnectorsSettings, {
        portableConnectors: [],
        localConnectors: [],
        onSaveConnectors: async () => undefined,
      }),
    )
    expect(emptyHtml).toContain(t('settings.connectors.groupTitle', undefined, 'zh-CN'))
    expect(emptyHtml).toContain('EdgeEver')
    expect(emptyHtml).toContain('Obsidian')
    expect(emptyHtml).toContain('Notion')

    const portable: NoteConnectorConfig[] = [
      {
        id: 'ee-1',
        provider: 'edgeever',
        name: '工作 EdgeEver',
        syncExcerpts: true,
        syncStats: true,
        endpoint: 'https://notes.example.com',
        token: 'tok',
        notebookId: 'nb-1',
        notebookName: '精读笔记',
      },
      {
        id: 'nt-1',
        provider: 'notion',
        name: 'Notion 书架',
        syncExcerpts: true,
        syncStats: false,
        token: 'ntn_abc',
        targetType: 'database',
        targetId: '11111111-2222-3333-4444-555555555555',
        targetName: '我的读书库',
      },
    ]
    const local: NoteConnectorConfig[] = [
      {
        id: 'obs-1',
        provider: 'obsidian',
        name: 'Mac Vault',
        syncExcerpts: true,
        syncStats: true,
        vaultPath: '/Users/alice/Knowledge',
        excerptsFolder: 'Books',
        statsFilePath: 'Books/阅读统计.md',
        filenameTemplate: 'title',
        includeFrontmatter: true,
      },
    ]

    setUiLocalePreference('en')
    const listHtml = renderToStaticMarkup(
      createElement(ConnectorsSettings, {
        portableConnectors: portable,
        localConnectors: local,
        onSaveConnectors: async () => undefined,
      }),
    )
    expect(listHtml).toContain('Note Connectors')
    expect(listHtml).toContain('工作 EdgeEver')
    expect(listHtml).toContain('Notion 书架')
    expect(listHtml).toContain('Mac Vault')
    expect(listHtml).toContain('Knowledge / Books')
    expect(listHtml).toContain('Sync All')
    expect(listHtml).toContain('edgeever.svg')
    expect(listHtml).toContain('obsidian.svg')
    expect(listHtml).toContain('notion.png')
  })

  it('translates Obsidian and Notion backend messages accurately', () => {
    setUiLocalePreference('en')
    expect(translateBackendMessage('连接成功，已检测到 Obsidian Vault 且目录可写')).toBe(
      'Connected: Obsidian vault detected and folder is writable',
    )
    expect(translateBackendMessage('连接成功（Leeef Bot），已验证目标「我的读书库」')).toBe(
      'Connected (Leeef Bot) and verified target "我的读书库"',
    )
    expect(translateBackendMessage('Notion 请求失败（401）：API token is invalid.')).toBe(
      'Notion request failed (401): API token is invalid.',
    )
  })
})
