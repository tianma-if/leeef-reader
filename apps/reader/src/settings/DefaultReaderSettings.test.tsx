import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DefaultReaderStatus } from '../api'
import { setUiLocalePreference, t } from '../i18n'
import { DefaultReaderSettingsCard } from './DefaultReaderSettings'

function makeStatus(overrides?: Partial<DefaultReaderStatus>): DefaultReaderStatus {
  return {
    supported: true,
    platform: 'macos',
    allDefault: false,
    defaultCount: 2,
    totalCount: 4,
    formats: [
      { format: 'EPUB', extensions: ['epub'], isDefault: true },
      { format: 'MOBI', extensions: ['mobi'], isDefault: true },
      { format: 'AZW3', extensions: ['azw3', 'azw'], isDefault: false },
      { format: 'FB2', extensions: ['fb2'], isDefault: false },
    ],
    openWithOnlyFormats: ['PDF', 'TXT'],
    canOpenSystemSettings: false,
    needsSystemSettingsConfirmation: false,
    ...overrides,
  }
}

afterEach(() => {
  setUiLocalePreference('system')
})

describe('DefaultReaderSettingsCard', () => {
  it('renders partial association counts, format badges, and Open-With-only indicator', () => {
    setUiLocalePreference('zh-CN')
    const html = renderToStaticMarkup(
      createElement(DefaultReaderSettingsCard, {
        status: makeStatus(),
        busy: false,
        onSetDefault: vi.fn(),
        onOpenSystemSettings: vi.fn(),
      }),
    )

    expect(html).toContain(t('settings.defaultReader.groupTitle', undefined, 'zh-CN'))
    expect(html).toContain(
      t('settings.defaultReader.badgePartial', { matched: 2, total: 4 }, 'zh-CN'),
    )
    expect(html).toContain(t('settings.defaultReader.setButton', undefined, 'zh-CN'))
    expect(html).toContain('EPUB')
    expect(html).toContain('MOBI')
    expect(html).toContain('AZW3')
    expect(html).toContain('FB2')
    expect(html).toContain('PDF / TXT')
    expect(html).toContain(t('settings.defaultReader.openWithOnlyTag', undefined, 'zh-CN'))
    expect(html).not.toContain(
      t('settings.defaultReader.openSystemSettings', undefined, 'zh-CN'),
    )
  })

  it('shows Windows system default apps button when unsettled and switches to reapply when all default', () => {
    setUiLocalePreference('en')
    const unsettledWindows = renderToStaticMarkup(
      createElement(DefaultReaderSettingsCard, {
        status: makeStatus({ platform: 'windows', canOpenSystemSettings: true }),
        busy: false,
        onSetDefault: vi.fn(),
        onOpenSystemSettings: vi.fn(),
      }),
    )
    expect(unsettledWindows).toContain(
      t('settings.defaultReader.openSystemSettings', undefined, 'en'),
    )

    const allDefault = renderToStaticMarkup(
      createElement(DefaultReaderSettingsCard, {
        status: makeStatus({
          allDefault: true,
          defaultCount: 4,
          canOpenSystemSettings: true,
          formats: [
            { format: 'EPUB', extensions: ['epub'], isDefault: true },
            { format: 'MOBI', extensions: ['mobi'], isDefault: true },
            { format: 'AZW3', extensions: ['azw3', 'azw'], isDefault: true },
            { format: 'FB2', extensions: ['fb2'], isDefault: true },
          ],
        }),
        busy: false,
        onSetDefault: vi.fn(),
        onOpenSystemSettings: vi.fn(),
      }),
    )
    expect(allDefault).toContain(t('settings.defaultReader.badgeAllDefault', undefined, 'en'))
    expect(allDefault).toContain(t('settings.defaultReader.reapplyButton', undefined, 'en'))
    expect(allDefault).not.toContain(
      t('settings.defaultReader.openSystemSettings', undefined, 'en'),
    )
  })
})
