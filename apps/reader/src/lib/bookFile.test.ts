import { describe, expect, it } from 'vitest'
import { prepareBookFile, prepareBookMetadata } from './bookFile'

describe('prepareBookFile', () => {
  it('assigns standard MIME types for EPUB, PDF, and FB2 imports', () => {
    const sample = new Uint8Array([1, 2, 3])
    expect(prepareBookFile({ name: 'book.epub' }, sample).mediaType).toBe('application/epub+zip')
    expect(prepareBookFile({ name: 'manual.pdf' }, sample).mediaType).toBe('application/pdf')
    expect(prepareBookFile({ name: 'novel.fb2' }, sample).mediaType).toBe(
      'application/x-fictionbook+xml',
    )
  })

  it('derives metadata without loading bytes for staged imports', () => {
    expect(prepareBookMetadata('苦痛和疾病的社会根源.pdf')).toEqual({
      name: '苦痛和疾病的社会根源.pdf',
      title: '苦痛和疾病的社会根源',
      mediaType: 'application/pdf',
    })
    expect(prepareBookMetadata('Walden.epub')).toEqual({
      name: 'Walden.epub',
      title: undefined,
      mediaType: 'application/epub+zip',
    })
  })
})
