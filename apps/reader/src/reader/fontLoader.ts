import { t } from '../i18n'
import { facesForWeight, resolveFont } from './fonts'

const buffers = new Map<string, Promise<ArrayBuffer>>()
const mounted = new WeakMap<Document, Set<string>>()

const fontUrl = (file: string) => new URL(`/fonts/${file}`, window.location.href).href

const loadBuffer = (file: string) => {
  const hit = buffers.get(file)
  if (hit) return hit
  const pending = fetch(fontUrl(file)).then(async (response) => {
    if (!response.ok) throw new Error(t('reader.error.loadFontFailed', { file }))
    return response.arrayBuffer()
  })
  buffers.set(file, pending)
  return pending
}

export const preloadReadingFont = (fontFamily?: string, fontWeight = 500) => {
  const font = resolveFont(fontFamily)
  for (const face of facesForWeight(font, fontWeight)) {
    void loadBuffer(face.file).catch(() => undefined)
  }
}

export const mountReadingFont = async (
  doc: Document,
  fontFamily?: string,
  fontWeight = 500,
) => {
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
    const buffer = await loadBuffer(entry.file)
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
