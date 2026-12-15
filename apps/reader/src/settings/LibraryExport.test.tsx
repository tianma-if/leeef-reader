import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { setUiLocalePreference, t } from '../i18n'
import { translateBackendMessage } from '../i18n/backendMessages'
import { LibraryExport } from './LibraryExport'

afterEach(() => {
  setUiLocalePreference('system')
})

describe('LibraryExport', () => {
  it('renders portable export switches and action copy in zh-CN and en', () => {
    setUiLocalePreference('zh-CN')
    const zhHtml = renderToStaticMarkup(createElement(LibraryExport))
    expect(zhHtml).toContain(t('settings.export.groupTitle', undefined, 'zh-CN'))
    expect(zhHtml).toContain(t('settings.export.preserveShelvesTitle', undefined, 'zh-CN'))
    expect(zhHtml).toContain(t('settings.export.includeMetadataTitle', undefined, 'zh-CN'))
    expect(zhHtml).toContain(t('settings.export.exportButton', undefined, 'zh-CN'))

    setUiLocalePreference('en')
    const enHtml = renderToStaticMarkup(createElement(LibraryExport))
    expect(enHtml).toContain('Portable Library Export')
    expect(enHtml).toContain('Preserve bookshelf folders')
    expect(enHtml).toContain('Include Markdown notes &amp; JSON index')
    expect(enHtml).toContain('Choose Folder &amp; Export')
  })

  it('translates portable export backend errors cleanly', () => {
    setUiLocalePreference('en')
    expect(translateBackendMessage('书库中暂无可导出的书籍')).toBe('No books available to export')
    expect(translateBackendMessage('导出目标目录不存在')).toBe(
      'Export destination folder does not exist',
    )
  })
})
