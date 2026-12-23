export {}

declare global {
  interface FoliateRendererElement extends HTMLElement {
    atStart: boolean
    atEnd: boolean
    readonly index?: number
    readonly page?: number
    readonly pages?: number
    readonly scale?: number
    setStyles?: (css: string | [string, string]) => void
    render?: () => void
    getContents?: () => {
      doc?: Document
      index?: number
      overlayer?: {
        hitTest: (event: MouseEvent) => [] | [string, Range]
        add?: (
          key: string,
          range: Range,
          draw: (rects: DOMRectList | DOMRect[], options?: Record<string, unknown>) => SVGElement,
          options?: Record<string, unknown>,
        ) => void
        remove?: (key: string) => void
      }
    }[]
    scrollToAnchor?: (anchor: Range | Element, select?: boolean) => void | Promise<void>
    next?: (distance?: number) => void | Promise<void>
    prev?: (distance?: number) => void | Promise<void>
    nextSection?: () => void | Promise<void>
    prevSection?: () => void | Promise<void>
    startSwipe?: (forward: boolean, width: number) => boolean
    moveSwipe?: (progress: number) => void
    cancelSwipe?: () => Promise<void> | void
    commitSwipe?: () => Promise<boolean> | boolean
  }

  interface FoliateBook {
    metadata?: { title?: unknown; author?: unknown; language?: unknown }
    toc?: TocItem[]
    sections?: readonly unknown[]
    pdfMode?: 'reflow' | 'original'
    pdfCanReflow?: boolean
    pdfNumPages?: number
    resolvePdfPage?: (pageIndex: number) => unknown
    destroy?: () => void | Promise<void>
  }

  interface FoliateViewElement extends HTMLElement {
    open: (book: File | string | FoliateBook) => Promise<void>
    close: () => void
    init: (options: {
      lastLocation?: string | null
      showTextStart?: boolean
    }) => Promise<void>
    next: () => Promise<void> | void
    prev: () => Promise<void> | void
    goTo: (locator: string | { fraction: number }) => Promise<unknown>
    goToFraction: (frac: number) => Promise<void>
    addAnnotation: (
      annotation: { value: string; color?: string },
      remove?: boolean,
    ) => Promise<unknown>
    deleteAnnotation: (annotation: { value: string }) => Promise<unknown>
    getCFI: (index: number, range?: Range | null) => string
    resolveCFI?: (cfi: string) => { index: number; anchor?: (doc: Document) => Range | Element | null } | null
    getProgressOf: (index: number, range: Range) => { tocItem?: TocItem | null }
    getTOCItemOf: (locator: string) => Promise<TocItem | null | undefined>
    deselect: () => void
    book?: FoliateBook
    lastLocation?: {
      cfi?: string
      fraction?: number
      tocItem?: TocItem
      location?: { current: number; next: number; total: number }
      range?: Range
    }
    history: {
      back: () => void
      forward: () => void
      readonly canGoBack: boolean
      readonly canGoForward: boolean
      addEventListener: (type: 'index-change', listener: () => void) => void
      removeEventListener: (type: 'index-change', listener: () => void) => void
    }
    renderer: FoliateRendererElement
    readonly isFixedLayout?: boolean
    search: (opts: { query: string }) => AsyncIterable<FoliateSearchResult>
    clearSearch: () => void
  }

  type TocItem = { id?: number; label?: unknown; href?: string; subitems?: TocItem[] }
  type FoliateSearchExcerpt = { pre: string; match: string; post: string }
  type FoliateSearchMatch = { cfi: string; excerpt: FoliateSearchExcerpt }
  type FoliateSearchResult = FoliateSearchMatch
    | { label: string; subitems: FoliateSearchMatch[] }
    | { progress: number }
    | 'done'

  interface HTMLElementTagNameMap {
    'foliate-view': FoliateViewElement
  }
}
