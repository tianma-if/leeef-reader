import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ReaderSidebarBody } from './ReaderSidebar'

function renderSidebarBody(mobile: boolean) {
  return renderToStaticMarkup(
    createElement(ReaderSidebarBody, {
      open: true,
      tab: 'toc',
      onTabChange: vi.fn(),
      mobile,
      title: '玄浑道章',
      author: '误道者',
      toc: [{ id: 1, label: '第一章 大玄历二月初二', href: 'ch1.xhtml' }],
      locator: 'epubcfi(/6/2)',
      progress: 0,
      bookmarks: [],
      excerpts: [],
      canBookmark: true,
      onSearch: vi.fn(async () => []),
      onClearSearch: vi.fn(),
      onGo: vi.fn(),
      onAddBookmark: vi.fn(),
      onDeleteBookmark: vi.fn(),
      onClose: vi.fn(),
      onRestoreFocus: vi.fn(),
    }),
  )
}

describe('ReaderSidebar bottom navigation bar', () => {
  it('overrides shadcn horizontal h-8 lock and default active shadow/card fill on desktop', () => {
    const html = renderSidebarBody(false)
    const tabListMatch = html.match(/<div[^>]*data-slot="tabs-list"[^>]*>/)
    expect(tabListMatch).not.toBeNull()
    const tabListTag = tabListMatch![0]

    expect(tabListTag).toContain('group-data-horizontal/tabs:h-auto')
    expect(tabListTag).not.toContain('group-data-horizontal/tabs:h-8')
    expect(tabListTag).not.toContain('p-[3px]')
    expect(tabListTag).toContain('bg-muted/55')

    const triggerMatch = html.match(/<button[^>]*data-slot="tabs-trigger"[^>]*>/)
    expect(triggerMatch).not.toBeNull()
    const triggerTag = triggerMatch![0]

    expect(triggerTag).toContain('h-8.5')
    expect(triggerTag).toContain('rounded-lg')
    expect(triggerTag).toContain('data-active:bg-accent/65')
    expect(triggerTag).toContain('group-data-[variant=default]/tabs-list:data-active:shadow-none')
    expect(triggerTag).not.toContain('group-data-[variant=default]/tabs-list:data-active:shadow-sm')
    expect(triggerTag).not.toContain('data-active:bg-background')
    expect(triggerTag).not.toContain('dark:data-active:border-input')
  })

  it('uses compact vertical thumb-target buttons on mobile', () => {
    const html = renderSidebarBody(true)
    const triggerMatch = html.match(/<button[^>]*data-slot="tabs-trigger"[^>]*>/)
    expect(triggerMatch).not.toBeNull()
    const triggerTag = triggerMatch![0]

    expect(triggerTag).toContain('h-11')
    expect(triggerTag).toContain('flex-col')
    expect(triggerTag).toContain('text-[11px]')
  })
})
