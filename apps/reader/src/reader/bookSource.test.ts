import { strFromU8, unzipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { api, type Book } from '../api'
import { createNativeEpubLoader, loadBookSource } from './bookSource'

afterEach(() => vi.restoreAllMocks())

it('serves prefetched EPUB entries without IPC and fetches remaining entries on demand', async () => {
  const readEntry = vi
    .spyOn(api, 'readEpubEntry')
    .mockResolvedValue(new TextEncoder().encode('<p>Chapter 12</p>'))
  const loader = await createNativeEpubLoader('book-1', {
    sizes: {
      'META-INF/container.xml': 120,
      'OEBPS/text/chap11.xhtml': 20,
      'OEBPS/text/chap12.xhtml': 17,
    },
    prefetched: {
      'OEBPS/text/chap11.xhtml': '<p>Chapter 11</p>',
    },
  })

  expect(loader.getSize('OEBPS/text/chap11.xhtml')).toBe(20)
  expect(await loader.loadText('OEBPS/missing.xml')).toBeNull()
  expect(await loader.loadText('OEBPS/text/chap11.xhtml')).toBe('<p>Chapter 11</p>')
  expect(readEntry).not.toHaveBeenCalled()

  expect(await loader.loadText('OEBPS/text/chap12.xhtml')).toBe('<p>Chapter 12</p>')
  expect(readEntry).toHaveBeenCalledWith('book-1', 'OEBPS/text/chap12.xhtml')
})

it('opens a plain-text library book through the existing TXT-to-EPUB converter', async () => {
  const book = { id: 'text-book', title: 'Imported novel', mediaType: 'text/plain' } as Book
  const source = new TextEncoder().encode('Chapter 1\nImported from MCP')
  const bookBytes = vi.spyOn(api, 'bookBytes').mockResolvedValue(source)

  const file = await loadBookSource(book)

  expect(bookBytes).toHaveBeenCalledWith(book.id)
  expect(file.type).toBe('application/epub+zip')
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()))
  expect(strFromU8(entries['OEBPS/text/chap1.xhtml'])).toContain('Imported from MCP')
})

it('preserves the .pdf filename and media type when loading a PDF book', async () => {
  const book = { id: 'pdf-book', title: 'Design Systems', mediaType: 'application/pdf' } as Book
  const source = new TextEncoder().encode('%PDF-1.7\n')
  const bookBytes = vi.spyOn(api, 'bookBytes').mockResolvedValue(source)

  const file = await loadBookSource(book)

  expect(bookBytes).toHaveBeenCalledWith(book.id)
  expect(file.name).toBe('Design Systems.pdf')
  expect(file.type).toBe('application/pdf')
})
