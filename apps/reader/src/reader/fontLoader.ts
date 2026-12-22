import { api } from '../api'
import { t } from '../i18n'
import { ensureCustomFontsLoaded } from './customFonts'
import {
  customFontCssFamily,
  facesForWeight,
  isCustomFontId,
  resolveFont,
  type ReadingFontFace,
} from './fonts'

const buffers = new Map<string, Promise<ArrayBuffer>>()
const mounted = new WeakMap<Document, Set<string>>()

const fontUrl = (file: string) => new URL(`/fonts/${file}`, window.location.href).href

const toTightArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer) {
    return bytes.buffer
  }
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

const loadBuffer = (face: ReadingFontFace) => {
  const hit = buffers.get(face.file)
  if (hit) return hit
  const pending = (
    face.custom
      ? api.readCustomFontBytes(face.file).then(toTightArrayBuffer)
      : fetch(fontUrl(face.file)).then(async (response) => {
          if (!response.ok) throw new Error(t('reader.error.loadFontFailed', { file: face.file }))
          return response.arrayBuffer()
        })
  ).catch((cause) => {
    buffers.delete(face.file)
    throw cause
  })
  buffers.set(face.file, pending)
  return pending
}

export const evictReadingFontCache = (fontId: string) => {
  buffers.delete(fontId)
  if (typeof document !== 'undefined') {
    mounted.get(document)?.delete(`${fontId}:400`)
    mounted.get(document)?.delete(`${fontId}:500`)
    const family = customFontCssFamily(fontId)
    for (const face of Array.from(document.fonts ?? [])) {
      if (face.family === family || face.family === `"${family}"`) {
        document.fonts.delete(face)
      }
    }
  }
}

export const preloadReadingFont = (fontFamily?: string, fontWeight = 500) => {
  const start = () => {
    const font = resolveFont(fontFamily)
    for (const face of facesForWeight(font, fontWeight)) {
      void loadBuffer(face).catch(() => undefined)
    }
  }
  if (isCustomFontId(fontFamily)) {
    void ensureCustomFontsLoaded().then(start).catch(() => undefined)
    return
  }
  start()
}

export const mountReadingFont = async (
  doc: Document,
  fontFamily?: string,
  fontWeight = 500,
) => {
  if (isCustomFontId(fontFamily)) {
    await ensureCustomFontsLoaded().catch(() => undefined)
  }
  const font = resolveFont(fontFamily)
  const faces = facesForWeight(font, fontWeight)
  if (!faces.length || !font.family) return
  const win = doc.defaultView
  if (!win?.FontFace) return
  let keys = mounted.get(doc)
  if (!keys) {
    keys = new Set()
    mounted.set(doc, keys)
  }
  const weightKey = `${font.id}:${faces[0].weight}`
  if (keys.has(weightKey)) {
    await doc.fonts.ready.catch(() => undefined)
    return
  }
  for (const entry of faces) {
    const buffer = await loadBuffer(entry)
    const face = new win.FontFace(font.family, buffer, {
      style: 'normal',
      weight: entry.weight,
      display: 'swap',
    })
    await face.load()
    doc.fonts.add(face)
  }
  keys.add(weightKey)
  await doc.fonts.ready.catch(() => undefined)
}

export const mountReadingFontOnView = async (
  view: FoliateViewElement | null | undefined,
  fontFamily?: string,
  fontWeight = 500,
) => {
  if (!view) return
  const docs = (view.renderer?.getContents?.() ?? [])
    .map((item) => item.doc)
    .filter((doc): doc is Document => Boolean(doc))
  await Promise.all(
    docs.map((doc) => mountReadingFont(doc, fontFamily, fontWeight).catch(() => undefined)),
  )
}
