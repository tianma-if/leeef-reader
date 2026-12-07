declare module '*vendor/foliate-js/pdf-reflow.js' {
  export interface PdfReflowChunk {
    index: number
    startPage: number
    endPage: number
    pageCount: number
  }

  export interface PdfReflowLine {
    text: string
    x: number
    y: number
    width: number
    height: number
    fontSize: number
    [key: string]: unknown
  }

  export interface PdfReflowRawPage {
    pageIndex: number
    width: number
    height: number
    lines: PdfReflowLine[]
    fallbackImageUrl?: string
  }

  export interface PdfReflowBlock {
    type: string
    segments: { text: string; [key: string]: unknown }[]
    [key: string]: unknown
  }

  export function getSamplePageNumbers(numPages: number): number[]
  export function hasReflowableText(pdf: {
    numPages?: number
    getPage: (pageNum: number) => Promise<{
      getTextContent: () => Promise<{ items?: { str?: string }[] }>
    }>
  }): Promise<boolean>
  export function buildReflowChunks(
    numPages: number,
    chapterStartPages?: number[],
    pagesPerChunk?: number,
  ): PdfReflowChunk[]
  export function findChunkForPage(
    chunks: PdfReflowChunk[],
    pageIndex: number,
  ): PdfReflowChunk | null
  export function parsePdfReflowCfiRange(
    cfi: string,
  ): { startPage: number; endPage: number } | null
  export function parseOriginalPdfPageFromCfi(cfi: string): number | null
  export function extractPageLines(
    items: readonly Record<string, unknown>[],
    viewport: { width: number; height: number; transform: number[] },
  ): PdfReflowLine[]
  export function buildChunkBlocks(rawPages: PdfReflowRawPage[]): PdfReflowBlock[]
  export function renderChunkHtml(
    rawPages: PdfReflowRawPage[],
    options?: { lang?: string },
  ): string
}
