import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

function readAppVersion(): string {
  const candidates = [
    resolve(process.cwd(), '../reader/package.json'),
    resolve(process.cwd(), 'apps/reader/package.json'),
  ]
  for (const file of candidates) {
    if (existsSync(file)) {
      try {
        const parsed = JSON.parse(readFileSync(file, 'utf8')) as { version?: string }
        if (parsed.version) return parsed.version
      } catch {
        // Fallback below
      }
    }
  }
  return '2.38.0'
}

export const APP_VERSION = readAppVersion()

export const LINKS = {
  github: 'https://github.com/tianma-if/leeef-reader',
  releasesLatest: 'https://github.com/tianma-if/leeef-reader/releases/latest',
  releases: 'https://github.com/tianma-if/leeef-reader/releases',
  issues: 'https://github.com/tianma-if/leeef-reader/issues',
  license: 'https://github.com/tianma-if/leeef-reader/blob/main/LICENSE',
  googlePlay: 'https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader',
  appStore: 'https://apps.apple.com/app/id6805425493',
  edgeever: 'https://github.com/tianma-if/edgeever',
  edgeeverSite: 'https://edgeever.org',
  linuxDo: 'https://linux.do/',
  foliateJs: 'https://github.com/johnfactotum/foliate-js',
  tauri: 'https://tauri.app/',
  shadcn: 'https://ui.shadcn.com/',
  readest: 'https://github.com/readest/readest',
  trustedSyncDoc: 'https://github.com/tianma-if/leeef-reader/blob/main/docs/trusted-device-sync.md',
  edgeeverSyncDoc: 'https://github.com/tianma-if/leeef-reader/blob/main/docs/edgeever-excerpt-sync.md',
  noteConnectorsDoc: 'https://github.com/tianma-if/leeef-reader/blob/main/docs/note-connectors.md',
  email: 'mailto:1245207870@qq.com',
  emailText: '1245207870@qq.com',
  wechatId: 'm1245207870',
} as const

export const MCP_CONFIG_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      'leeef-reader': {
        type: 'http',
        url: 'http://127.0.0.1:43123/mcp',
        headers: {
          Authorization: 'Bearer <local-token>',
        },
      },
    },
  },
  null,
  2,
)

export const SUPPORTED_FORMATS = ['EPUB', 'PDF', 'TXT', 'MOBI', 'AZW3', 'FB2'] as const

export const UI_LANGUAGES = [
  'English',
  '简体中文',
  '繁體中文',
  '日本語',
  'Deutsch',
  'Español',
  'Français',
  'Português (BR)',
] as const
