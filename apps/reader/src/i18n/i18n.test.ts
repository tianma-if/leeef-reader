import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CATALOGS,
  LOCALE_ENDONYMS,
  SUPPORTED_LOCALES,
  UI_LOCALE_STORAGE_KEY,
  getLocale,
  getUiLocalePreference,
  reloadUiLocalePreferenceFromStorage,
  resolveSystemLocale,
  setTestSystemLanguages,
  setUiLocalePreference,
  t,
} from './index'
import { isPeerUploadPendingMessage, translateBackendMessage } from './backendMessages'
import { zhCN, type MessageKey } from './locales/zh-CN'

const FLEXIBLE_MONTH_KEYS = new Set<MessageKey>([
  'stats.date.yearMonth',
  'stats.date.monthDay',
  'stats.date.yearMonthDay',
  'stats.date.monthDayWeekday',
  'stats.date.fullDateWeekday',
  'stats.trend.monthDailySubtitle',
])

function extractPlaceholders(template: string): Set<string> {
  const tokens = new Set<string>()
  for (const match of template.matchAll(/\{(\w+)\}/g)) {
    tokens.add(match[1])
  }
  return tokens
}

afterEach(() => {
  setTestSystemLanguages(null)
  setUiLocalePreference('system')
  vi.unstubAllGlobals()
})

describe('i18n catalogs', () => {
  const canonicalKeys = Object.keys(zhCN).sort() as MessageKey[]

  it('defines endonyms for all 8 supported locales', () => {
    expect(SUPPORTED_LOCALES).toEqual([
      'zh-CN',
      'zh-TW',
      'en',
      'ja',
      'de',
      'es',
      'fr',
      'pt-BR',
    ])
    for (const locale of SUPPORTED_LOCALES) {
      expect(LOCALE_ENDONYMS[locale]?.trim().length).toBeGreaterThan(0)
    }
  })

  for (const locale of SUPPORTED_LOCALES) {
    it(`maintains 100% key and placeholder parity for ${locale}`, () => {
      const catalog = CATALOGS[locale]
      expect(Object.keys(catalog).sort()).toEqual(canonicalKeys)

      for (const key of canonicalKeys) {
        const value = catalog[key]
        expect(typeof value, `${locale}:${key}`).toBe('string')
        if (zhCN[key].length > 0) {
          expect(value.length, `${locale}:${key} must not be empty`).toBeGreaterThan(0)
        }

        const expectedTokens = extractPlaceholders(zhCN[key])
        const actualTokens = extractPlaceholders(value)

        if (FLEXIBLE_MONTH_KEYS.has(key)) {
          const allowed = new Set([...expectedTokens, 'monthName'])
          for (const token of actualTokens) {
            expect(
              allowed.has(token),
              `${locale}:${key} uses unknown placeholder {${token}}`,
            ).toBe(true)
          }
          if (expectedTokens.has('month')) {
            expect(
              actualTokens.has('month') || actualTokens.has('monthName'),
              `${locale}:${key} should include {month} or {monthName}`,
            ).toBe(true)
          }
          for (const token of expectedTokens) {
            if (token === 'month') continue
            expect(
              actualTokens.has(token),
              `${locale}:${key} missing placeholder {${token}}`,
            ).toBe(true)
          }
        } else {
          expect(
            [...actualTokens].sort(),
            `${locale}:${key} placeholder mismatch`,
          ).toEqual([...expectedTokens].sort())
        }
      }
    })
  }
})

describe('resolveSystemLocale', () => {
  it('maps Simplified and Traditional Chinese variants accurately', () => {
    expect(resolveSystemLocale(['zh-CN'])).toBe('zh-CN')
    expect(resolveSystemLocale(['zh-SG'])).toBe('zh-CN')
    expect(resolveSystemLocale(['zh-Hans-CN'])).toBe('zh-CN')
    expect(resolveSystemLocale(['zh-TW'])).toBe('zh-TW')
    expect(resolveSystemLocale(['zh-HK'])).toBe('zh-TW')
    expect(resolveSystemLocale(['zh-MO'])).toBe('zh-TW')
    expect(resolveSystemLocale(['zh-Hant-HK'])).toBe('zh-TW')
  })

  it('maps P0 and P1 target languages and falls back to English for unsupported OS locales', () => {
    expect(resolveSystemLocale(['en-US'])).toBe('en')
    expect(resolveSystemLocale(['ja-JP'])).toBe('ja')
    expect(resolveSystemLocale(['de-DE'])).toBe('de')
    expect(resolveSystemLocale(['es-MX'])).toBe('es')
    expect(resolveSystemLocale(['fr-CA'])).toBe('fr')
    expect(resolveSystemLocale(['pt-BR'])).toBe('pt-BR')
    expect(resolveSystemLocale(['pt-PT'])).toBe('pt-BR')
    expect(resolveSystemLocale(['it-IT', 'ko-KR'])).toBe('en')
    expect(resolveSystemLocale([])).toBe('en')
  })
})

describe('device-local UI locale preference', () => {
  it('persists explicit locale only to localStorage and syncs <html lang>', () => {
    const store = new Map<string, string>()
    const localStorageMock = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    }
    const documentMock = { documentElement: { lang: 'en' } }
    vi.stubGlobal('window', { localStorage: localStorageMock })
    vi.stubGlobal('document', documentMock)

    setUiLocalePreference('ja')
    expect(getUiLocalePreference()).toBe('ja')
    expect(getLocale()).toBe('ja')
    expect(store.get(UI_LOCALE_STORAGE_KEY)).toBe('ja')
    expect(documentMock.documentElement.lang).toBe('ja')

    setTestSystemLanguages(['fr-FR'])
    expect(getLocale()).toBe('ja')

    store.set(UI_LOCALE_STORAGE_KEY, 'pt-BR')
    reloadUiLocalePreferenceFromStorage()
    expect(getLocale()).toBe('pt-BR')
    expect(documentMock.documentElement.lang).toBe('pt-BR')

    setUiLocalePreference('system')
    expect(getUiLocalePreference()).toBe('system')
    expect(store.has(UI_LOCALE_STORAGE_KEY)).toBe(false)
    expect(getLocale()).toBe('fr')
    expect(documentMock.documentElement.lang).toBe('fr')
  })
})

describe('translateBackendMessage', () => {
  it('translates exact, parameterized, and VPN-appended backend errors across locales', () => {
    setUiLocalePreference('en')
    expect(translateBackendMessage('备份密码至少需要 12 个字符')).toBe(
      t('backend.backup.passwordTooShort', undefined, 'en'),
    )
    expect(translateBackendMessage('已存在相同文件：Walden.epub')).toContain('Walden.epub')
    expect(translateBackendMessage('已存在相同文件：Walden.epub')).not.toBe(
      '已存在相同文件：Walden.epub',
    )

    const peerPendingRaw = '《瓦尔登湖》的书籍文件仍在从其他设备上传，完成后将自动同步到本机'
    const peerPendingEn = translateBackendMessage(peerPendingRaw)
    expect(peerPendingEn).toContain('瓦尔登湖')
    expect(isPeerUploadPendingMessage(peerPendingRaw)).toBe(true)
    expect(isPeerUploadPendingMessage(peerPendingEn)).toBe(true)

    const vpnRaw =
      '无法连接配对设备。请确认两台设备可以在局域网互访，或导入配置文件。 请在 VPN 或代理应用中允许局域网连接，或暂停 VPN 后重试。'
    const vpnTranslated = translateBackendMessage(vpnRaw, 'de')
    expect(vpnTranslated).toContain(t('backend.pairing.connectFailedLan', undefined, 'de'))
    expect(vpnTranslated).toContain(t('backend.pairing.vpnHint', undefined, 'de'))

    expect(
      translateBackendMessage(
        '未找到已安装的 Leeef Reader 应用包，请先将应用安装到「应用程序」目录后再设为默认阅读器',
        'en',
      ),
    ).toBe(t('backend.fileAssoc.appBundleNotInstalled', undefined, 'en'))
    expect(
      translateBackendMessage('设置默认阅读器失败（LaunchServices 错误码 -10814）', 'ja'),
    ).toContain('-10814')
  })
})
