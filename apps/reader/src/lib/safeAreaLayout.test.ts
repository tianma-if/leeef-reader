/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const readText = (relativePath: string) =>
  readFileSync(new URL(relativePath, import.meta.url), 'utf8')

const indexCss = readText('../index.css')
const appCss = readText('../App.css')
const readerChromeSource = readText('../reader/ReaderChrome.tsx')
const readerFooterSource = readText('../reader/ReaderFooter.tsx')
const sonnerSource = readText('../components/ui/sonner.tsx')
const iosNativeBridgeSource = readText(
  '../../src-tauri/plugins/native-bridge/ios/Sources/NativeBridgePlugin.swift',
)

describe('iOS safe-area and viewport layout contract', () => {
  it('disables WKWebView automatic scrollView content inset adjustments on iOS', () => {
    expect(iosNativeBridgeSource).toContain('webview.scrollView.contentInsetAdjustmentBehavior = .never')
    expect(iosNativeBridgeSource).toContain('webview.scrollView.automaticallyAdjustsScrollIndicatorInsets = false')
  })

  it('sizes html to 100% and applies all four safe-area insets once at the root', () => {
    const htmlBlock = indexCss.match(/html\s*\{[\s\S]*?\}/)?.[0] ?? ''
    expect(htmlBlock).toContain('height: 100%;')
    expect(htmlBlock).not.toContain('height: 100dvh;')
    expect(htmlBlock).toContain('padding-top: max(env(safe-area-inset-top, 0px), var(--leeef-safe-top, 0px));')
    expect(htmlBlock).toContain('padding-bottom: max(env(safe-area-inset-bottom, 0px), var(--leeef-safe-bottom, 0px));')
    expect(htmlBlock).toContain('padding-left: env(safe-area-inset-left, 0px);')
    expect(htmlBlock).toContain('padding-right: env(safe-area-inset-right, 0px);')
  })

  it('does not double-apply safe-area insets inside in-flow reader chrome', () => {
    expect(readerChromeSource).not.toContain('safe-area-inset-')
    expect(readerFooterSource).not.toContain('safe-area-inset-')

    const searchNavRules = appCss.match(/\.reader-shell[^\{]*\.reader-search-nav\s*\{[\s\S]*?\}/g) ?? []
    expect(searchNavRules.length).toBeGreaterThanOrEqual(2)
    for (const rule of searchNavRules) {
      expect(rule).not.toContain('safe-area-inset-')
    }
  })

  it('preserves safe-area insets on viewport-fixed sheets and toasts', () => {
    expect(appCss).toMatch(/\.reader-nav-sheet\s*\{[\s\S]*env\(safe-area-inset-top/)
    expect(appCss).toMatch(/\.reader-note-sheet\s*\{[\s\S]*env\(safe-area-inset-bottom/)
    expect(sonnerSource).toContain('env(safe-area-inset-bottom, 0px)')
  })
})
