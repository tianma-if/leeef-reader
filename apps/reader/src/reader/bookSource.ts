import { api, type Book } from '../api'
import { t } from '../i18n'
import { txtToEpub } from '../lib/txtToEpub'

let foliateLoaded: Promise<void> | undefined

type EpubLoader = {
  loadText: (name: string) => Promise<string | null>
  loadBlob: (name: string, type?: string) => Promise<Blob | null>
  getSize: (name: string) => number
}

type EpubModule = {
  EPUB: new (loader: EpubLoader) => { init: () => Promise<FoliateBook> }
}

type PdfModule = {
  makePDF: (file: File, options?: { reflow?: boolean }) => Promise<FoliateBook>
}

const EPUB_MODULE_URL = '/vendor/foliate-js/epub.js'
const PDF_MODULE_URL = '/vendor/foliate-js/pdf.js'
let epubModuleLoaded: Promise<EpubModule> | undefined
let pdfModuleLoaded: Promise<PdfModule> | undefined

const resolveVendorModuleUrl = (path: string) =>
  typeof window !== 'undefined' && window.location?.href
    ? new URL(path, window.location.href).href
    : path

const loadEpubModule = () =>
  (epubModuleLoaded ??= import(/* @vite-ignore */ resolveVendorModuleUrl(EPUB_MODULE_URL)) as Promise<EpubModule>)

const loadPdfModule = () =>
  (pdfModuleLoaded ??= import(/* @vite-ignore */ resolveVendorModuleUrl(PDF_MODULE_URL)) as Promise<PdfModule>)

export async function openPdfFile(file: File, options?: { reflow?: boolean }): Promise<FoliateBook> {
  const pdfMod = await loadPdfModule()
  return pdfMod.makePDF(file, options)
}

export function loadFoliate() {
  if (customElements.get('foliate-view')) return Promise.resolve()
  foliateLoaded ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.type = 'module'
    script.src = '/vendor/foliate-js/view.js'
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      foliateLoaded = undefined
      reject(new Error(t('reader.error.loadEngineFailed')))
    }
    document.head.append(script)
  })
  return foliateLoaded
}

export async function createNativeEpubLoader(
  bookId: string,
  bootstrap: { sizes: Record<string, number>; prefetched: Record<string, string> },
): Promise<EpubLoader> {
  const { sizes } = bootstrap
  const prefetched = new Map(Object.entries(bootstrap.prefetched))
  const decoder = new TextDecoder()
  return {
    loadText: async (name: string) => {
      if (!(name in sizes)) return null
      const hit = prefetched.get(name)
      if (hit !== undefined) return hit
      const bytes = await api.readEpubEntry(bookId, name)
      return decoder.decode(bytes)
    },
    loadBlob: async (name: string, type?: string) => {
      if (!(name in sizes)) return null
      const hit = prefetched.get(name)
      if (hit !== undefined) return new Blob([hit], { type })
      const bytes = await api.readEpubEntry(bookId, name)
      return new Blob([bytes], { type })
    },
    getSize: (name: string) => sizes[name] ?? 0,
  }
}

export async function openBookSource(book: Book, locator?: string | null): Promise<File | FoliateBook> {
  const type = book.mediaType || 'application/epub+zip'
  if (type === 'application/epub+zip' && typeof DOMParser !== 'undefined') {
    try {
      const [bootstrap, epubMod] = await Promise.all([
        api.openEpub(book.id, locator),
        loadEpubModule(),
      ])
      const loader = await createNativeEpubLoader(book.id, bootstrap)
      return await new epubMod.EPUB(loader).init()
    } catch {
      // Fall back to reading the full file if the native EPUB cache path fails.
    }
  }
  return loadBookSource(book)
}

export async function loadBookSource(book: Book) {
  const type = book.mediaType || 'application/epub+zip'
  if (type === 'text/plain') {
    const bytes = await api.bookBytes(book.id)
    const epub = txtToEpub(bytes, `${book.title}.txt`)
    return new File([epub], `${book.title}.epub`, { type: 'application/epub+zip' })
  }
  const ext = type === 'application/pdf'
    ? 'pdf'
    : type === 'application/epub+zip'
      ? 'epub'
      : type.startsWith('application/')
        ? type.slice('application/'.length)
        : 'epub'
  const name = `${book.title}.${ext}`
  if (book.filePath) {
    try {
      const response = await fetch(api.bookFileUrl(book.filePath))
      if (response.ok) return new File([await response.blob()], name, { type })
    } catch {
      // Fall through to the binary IPC path.
    }
  }
  const bytes = await api.bookBytes(book.id)
  return new File([bytes], name, { type })
}
