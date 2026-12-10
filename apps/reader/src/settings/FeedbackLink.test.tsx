import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { setUiLocalePreference, t } from '../i18n'
import { FeedbackLink } from './FeedbackLink'

afterEach(() => {
  setUiLocalePreference('system')
})

describe('FeedbackLink', () => {
  it('renders localized title and description in row variant', () => {
    setUiLocalePreference('zh-CN')
    const html = renderToStaticMarkup(createElement(FeedbackLink))

    expect(html).toContain(t('feedback.title', undefined, 'zh-CN'))
    expect(html).toContain(t('feedback.description', undefined, 'zh-CN'))
  })

  it('renders compact title in sidebar and mobile-menu variants', () => {
    setUiLocalePreference('en')
    const sidebarHtml = renderToStaticMarkup(createElement(FeedbackLink, { variant: 'sidebar' }))
    const mobileHtml = renderToStaticMarkup(createElement(FeedbackLink, { variant: 'mobile-menu' }))

    expect(sidebarHtml).toContain(t('feedback.title', undefined, 'en'))
    expect(sidebarHtml).not.toContain(t('feedback.description', undefined, 'en'))
    expect(mobileHtml).toContain(t('feedback.title', undefined, 'en'))
    expect(mobileHtml).not.toContain(t('feedback.description', undefined, 'en'))
  })
})
