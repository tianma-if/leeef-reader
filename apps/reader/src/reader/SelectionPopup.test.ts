import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { t } from '../i18n'
import {
  computeSelectionPopupPosition,
  DEFAULT_HIGHLIGHT_COLOR,
  resolveSelectionPopupLayout,
  selectionAtRange,
  SelectionPopup,
} from './SelectionPopup'

describe('SelectionPopup positioning and range anchoring', () => {
  it('keeps the popup clear of Android status and 3-button navigation bars on full-page selections', () => {
    const pos = computeSelectionPopupPosition({
      x: 230,
      y: 88,
      bottom: 940,
      popupWidth: 344,
      popupHeight: 136,
      viewportWidth: 460,
      viewportHeight: 1024,
      safeTop: 44,
      safeBottom: 52,
      mobile: true,
    })
    // Bottom of popup (top + 136) must stay at least 8px above the 52px Android nav bar (1024 - 52 = 972).
    expect(pos.top + 136).toBeLessThanOrEqual(1024 - 52 - 8)
    expect(pos.top).toBeGreaterThanOrEqual(44 + 8)
    expect(pos.left).toBe(58)
  })

  it('places the popup above selection when safe top has room', () => {
    const pos = computeSelectionPopupPosition({
      x: 230,
      y: 420,
      bottom: 500,
      popupWidth: 320,
      popupHeight: 120,
      viewportWidth: 460,
      viewportHeight: 900,
      safeTop: 40,
      safeBottom: 48,
      mobile: true,
    })
    expect(pos.top).toBe(420 - 26 - 120)
  })

  it('ignores offscreen next-column rects when a selection spills across a column break', () => {
    const frame = {
      clientWidth: 1840,
      clientHeight: 880,
      getBoundingClientRect: () => ({
        left: -432,
        top: 50,
        width: 1840,
        height: 880,
      }),
    } as unknown as HTMLElement

    const visibleBottomLine = {
      left: 458,
      right: 864,
      top: 760,
      bottom: 810,
      width: 406,
      height: 50,
    }
    const offscreenNextColumnChar = {
      left: 892,
      right: 914,
      top: 0,
      bottom: 28,
      width: 22,
      height: 28,
    }
    const range = {
      getClientRects: () => [visibleBottomLine, offscreenNextColumnChar],
      getBoundingClientRect: () => ({
        left: 458,
        right: 914,
        top: 0,
        bottom: 810,
        width: 456,
        height: 810,
      }),
    } as unknown as Range

    const anchor = selectionAtRange(frame, range, 'epubcfi(/6/6!/4/20)', '自从建成后，就改', {
      left: 0,
      top: 44,
      right: 460,
      bottom: 972,
    })

    expect(anchor).toEqual({
      text: '自从建成后，就改',
      cfi: 'epubcfi(/6/6!/4/20)',
      x: (26 + 432) / 2,
      y: 810,
      bottom: 860,
    })
  })

  it('wraps 6- and 7-action popups into 4 columns on narrow screens and expands on wider screens', () => {
    expect(resolveSelectionPopupLayout(5)).toEqual({
      popupWidthClass: 'w-[min(19.5rem,calc(100vw-1rem))]',
      actionsGridClass: 'grid-cols-5',
    })
    expect(resolveSelectionPopupLayout(6)).toEqual({
      popupWidthClass:
        'w-[min(18rem,calc(100vw-1rem))] min-[440px]:w-[min(22rem,calc(100vw-1rem))]',
      actionsGridClass: 'grid-cols-4 min-[440px]:grid-cols-6',
    })
    expect(resolveSelectionPopupLayout(7)).toEqual({
      popupWidthClass:
        'w-[min(18rem,calc(100vw-1rem))] min-[440px]:w-[min(25rem,calc(100vw-1rem))]',
      actionsGridClass: 'grid-cols-4 min-[440px]:grid-cols-7',
    })
    expect(resolveSelectionPopupLayout(7, true).popupWidthClass).toBe(
      'w-[min(22rem,calc(100vw-1rem))]',
    )
  })

  it('renders the note action button for new selections and existing noted excerpts', () => {
    const baseProps = {
      selection: { text: '选中一段文字', cfi: 'epubcfi(/6/6!/4/20)', x: 200, y: 120, bottom: 140 },
      defaultColor: DEFAULT_HIGHLIGHT_COLOR,
      mobile: false,
      onCopy: vi.fn(),
      onColor: vi.fn(async () => true),
      onOpenNote: vi.fn(),
      onSaveNote: vi.fn(async () => true),
      onRemove: vi.fn(async () => {}),
      onDismiss: vi.fn(),
      onSearch: vi.fn(),
      onAiExplain: vi.fn(),
      onReadAloud: vi.fn(),
      onLookupDictionary: vi.fn(),
    }

    const freshHtml = renderToStaticMarkup(createElement(SelectionPopup, baseProps))
    expect(freshHtml).toContain(t('reader.selection.note'))
    expect(freshHtml).toContain(t('reader.selection.writeNoteTitle'))
    expect(freshHtml).toContain('grid-cols-4 min-[440px]:grid-cols-7')

    const notedHtml = renderToStaticMarkup(
      createElement(SelectionPopup, {
        ...baseProps,
        excerpt: {
          id: 'ex-1',
          bookId: 'book-1',
          locator: 'epubcfi(/6/6!/4/20)',
          quote: '选中一段文字',
          note: '一条书摘想法',
          color: DEFAULT_HIGHLIGHT_COLOR,
          createdAt: '2027-01-01T00:00:00Z',
        },
      }),
    )
    expect(notedHtml).toContain(t('common.edit'))
    expect(notedHtml).toContain(t('reader.selection.editNoteTitle'))
    expect(notedHtml).toContain('一条书摘想法')
  })
})
