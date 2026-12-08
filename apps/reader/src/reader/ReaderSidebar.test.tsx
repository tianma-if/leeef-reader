import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ReaderSidebarBody, activateTocItem, defaultExpandedTocItems } from './ReaderSidebar'

function renderSidebarBody(
  mobile: boolean,
  overrides?: Partial<Parameters<typeof ReaderSidebarBody>[0]>,
) {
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
      ...overrides,
    }),
  )
}

describe('ReaderSidebar TOC parent directory behavior', () => {
  it('toggles expansion instead of navigating when a TOC item has subitems', () => {
    const child: TocItem = { id: 21, label: '第一章 荒山异人', href: 'book2-ch1.xhtml' }
    const parentWithHref: TocItem = {
      id: 2,
      label: '月异星邪',
      href: 'book2-cover.xhtml',
      subitems: [child],
    }
    const leaf: TocItem = { id: 1, label: '封面', href: 'cover.xhtml' }
    const emptySubitemsLeaf: TocItem = { id: 3, label: '主目录', href: 'toc.xhtml', subitems: [] }

    const onToggle = vi.fn()
    const onGo = vi.fn()

    activateTocItem(parentWithHref, onToggle, onGo)
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(onToggle).toHaveBeenCalledWith(parentWithHref)
    expect(onGo).not.toHaveBeenCalled()

    onToggle.mockClear()
    activateTocItem(leaf, onToggle, onGo)
    expect(onToggle).not.toHaveBeenCalled()
    expect(onGo).toHaveBeenCalledWith('cover.xhtml')

    onGo.mockClear()
    activateTocItem(emptySubitemsLeaf, onToggle, onGo)
    expect(onToggle).not.toHaveBeenCalled()
    expect(onGo).toHaveBeenCalledWith('toc.xhtml')
  })

  it('renders parent TOC rows as a single unified expandable button', () => {
    const child: TocItem = { id: 21, label: '第一章 荒山异人', href: 'book2-ch1.xhtml' }
    const parent: TocItem = {
      id: 2,
      label: '月异星邪',
      href: 'book2-cover.xhtml',
      subitems: [child],
    }
    const leaf: TocItem = { id: 1, label: '封面', href: 'cover.xhtml' }

    const collapsedHtml = renderSidebarBody(false, {
      title: '古龙全集',
      toc: [leaf, parent],
    })
    expect(collapsedHtml).toMatch(/<button[^>]*aria-expanded="false"[^>]*>[\s\S]*?月异星邪[\s\S]*?<\/button>/)
    expect(collapsedHtml).not.toContain('第一章 荒山异人')
    expect(collapsedHtml).not.toContain('展开月异星邪')

    const expandedHtml = renderSidebarBody(false, {
      title: '古龙全集',
      toc: [leaf, parent],
      currentToc: child,
    })
    expect(expandedHtml).toMatch(/<button[^>]*aria-expanded="true"[^>]*>[\s\S]*?月异星邪[\s\S]*?<\/button>/)
    expect(expandedHtml).toContain('第一章 荒山异人')
  })

  it('expands ancestors and active parent TOC items by default', () => {
    const ch1: TocItem = { id: 21, label: '第一章', href: 'b2-c1.xhtml' }
    const vol1: TocItem = { id: 1, label: '苍穹神剑', href: 'b1.xhtml', subitems: [{ id: 11, label: '第一章', href: 'b1-c1.xhtml' }] }
    const vol2: TocItem = { id: 2, label: '月异星邪', href: 'b2.xhtml', subitems: [ch1] }

    expect(defaultExpandedTocItems([vol1, vol2], ch1)).toEqual(new Set([vol2]))
    expect(defaultExpandedTocItems([vol1, vol2], vol2)).toEqual(new Set([vol2]))
    expect(defaultExpandedTocItems([vol1], undefined)).toEqual(new Set([vol1]))
  })
})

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

describe('ReaderSidebar excerpts list', () => {
  it('renders excerpt cards without an inner left accent bar', () => {
    const html = renderSidebarBody(true, {
      tab: 'excerpts',
      excerpts: [
        {
          id: 'ex-1',
          bookId: 'book-1',
          locator: 'epubcfi(/6/4!/4/2)',
          quote: '转身逃走，这五个人全是鬼。',
          note: '第一处伏笔',
          color: '#c4a35a',
          createdAt: '2026-12-08T00:00:00Z',
        },
      ],
    })

    expect(html).toContain('转身逃走，这五个人全是鬼。')
    expect(html).toContain('第一处伏笔')
    expect(html).not.toContain('border-s-2')
    expect(html).not.toContain('border-inline-start-color')
  })
})
