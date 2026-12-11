import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openUrl } from '@tauri-apps/plugin-opener'
import { toast } from 'sonner'
import { isTauriRuntime } from '../api'
import { setUiLocalePreference, t } from '../i18n'
import {
  AUTHOR_X_HANDLE,
  AUTHOR_X_URL,
  AuthorXLink,
  openAuthorX,
} from './AuthorXLink'

vi.mock('@tauri-apps/plugin-opener', () => ({
  openUrl: vi.fn(),
}))

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
  },
}))

vi.mock('../api', () => ({
  isTauriRuntime: vi.fn(() => false),
}))

afterEach(() => {
  setUiLocalePreference('system')
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('AuthorXLink', () => {
  it('points to @tianma_if on X', () => {
    expect(AUTHOR_X_HANDLE).toBe('@tianma_if')
    expect(AUTHOR_X_URL).toBe('https://x.com/tianma_if')
  })

  it('renders localized title and description', () => {
    setUiLocalePreference('zh-CN')
    const html = renderToStaticMarkup(createElement(AuthorXLink))

    expect(html).toContain(t('authorX.title', undefined, 'zh-CN'))
    expect(html).toContain(t('authorX.description', undefined, 'zh-CN'))
  })

  it('opens author profile with Tauri opener when in Tauri runtime', async () => {
    vi.mocked(isTauriRuntime).mockReturnValue(true)
    vi.mocked(openUrl).mockResolvedValueOnce(undefined)

    await expect(openAuthorX()).resolves.toBe(true)
    expect(openUrl).toHaveBeenCalledWith(AUTHOR_X_URL)
  })

  it('falls back to window.open outside Tauri runtime', async () => {
    vi.mocked(isTauriRuntime).mockReturnValue(false)
    const openSpy = vi.fn()
    vi.stubGlobal('window', { open: openSpy })

    await expect(openAuthorX()).resolves.toBe(true)
    expect(openSpy).toHaveBeenCalledWith(AUTHOR_X_URL, '_blank', 'noopener,noreferrer')
  })

  it('shows localized error toast when opening fails', async () => {
    setUiLocalePreference('en')
    vi.mocked(isTauriRuntime).mockReturnValue(true)
    vi.mocked(openUrl).mockRejectedValueOnce(new Error('blocked'))

    await expect(openAuthorX()).resolves.toBe(false)
    expect(toast.error).toHaveBeenCalledWith(
      t('authorX.openFailed', { error: 'blocked' }, 'en'),
    )
  })
})
