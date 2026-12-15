import { describe, expect, it } from 'vitest'
import { prepareBookFile } from './bookFile'

describe('prepareBookFile', () => {
  it('assigns standard MIME types for EPUB, PDF, and FB2 imports', () => {
    const sample = new Uint8Array([1, 2, 3])
    expect(prepareBookFile({ name: 'book.epub' }, sample).mediaType).toBe('application/epub+zip')
    expect(prepareBookFile({ name: 'manual.pdf' }, sample).mediaType).toBe('application/pdf')
    expect(prepareBookFile({ name: 'novel.fb2' }, sample).mediaType).toBe(
      'application/x-fictionbook+xml',
    )
  })
})
