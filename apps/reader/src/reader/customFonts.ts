import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { toast } from 'sonner'
import { api, isMobile, isTauriRuntime, type CustomFont } from '../api'
import { t } from '../i18n'
import { evictReadingFontCache } from './fontLoader'
import {
  DEFAULT_FONT_ID,
  getCustomFontEntries,
  getCustomReadingFonts,
  setCustomFonts,
  subscribeCustomFonts,
  type CustomFontMeta,
  type ReadingFont,
} from './fonts'

export const MAX_CUSTOM_FONT_BYTES = 64 * 1024 * 1024
const SUPPORTED_FONT_EXTENSIONS = new Set(['ttf', 'otf', 'woff2'])

let loaded = false
let pendingLoad: Promise<CustomFontMeta[]> | null = null

export function resetCustomFontsStateForTest() {
  loaded = false
  pendingLoad = null
  setCustomFonts([])
}

export async function refreshCustomFonts(): Promise<CustomFontMeta[]> {
  if (!isTauriRuntime()) {
    loaded = true
    setCustomFonts([])
    return []
  }
  const list = await api.listCustomFonts()
  loaded = true
  setCustomFonts(list)
  return list
}

export async function ensureCustomFontsLoaded(): Promise<CustomFontMeta[]> {
  if (loaded) return getCustomFontEntries()
  if (pendingLoad) return pendingLoad
  pendingLoad = refreshCustomFonts()
    .catch(() => {
      loaded = true
      return getCustomFontEntries()
    })
    .finally(() => {
      pendingLoad = null
    })
  return pendingLoad
}

export function validateCustomFontFile(file: Pick<File, 'name' | 'size'>) {
  const ext = file.name.split('.').pop()?.trim().toLowerCase() ?? ''
  const hasExtension = file.name.includes('.') && ext.length > 0
  if (hasExtension && !SUPPORTED_FONT_EXTENSIONS.has(ext)) {
    throw new Error(t('backend.customFont.unsupportedFormat'))
  }
  if (file.size <= 0) {
    throw new Error(t('backend.customFont.invalidFile'))
  }
  if (file.size > MAX_CUSTOM_FONT_BYTES) {
    throw new Error(t('backend.customFont.fileTooLarge'))
  }
}

export async function importCustomFontFile(file: File): Promise<CustomFont> {
  if (!isTauriRuntime()) {
    throw new Error(t('settings.reading.customFontDesktopOrAppOnly'))
  }
  validateCustomFontFile(file)
  const data = new Uint8Array(await file.arrayBuffer())
  const imported = await api.importCustomFont({ fileName: file.name, data })
  await refreshCustomFonts()
  return imported
}

export async function deleteCustomFontById(id: string): Promise<boolean> {
  if (!isTauriRuntime()) return false
  const removed = await api.deleteCustomFont(id)
  evictReadingFontCache(id)
  await refreshCustomFonts()
  return removed
}

export function formatFontByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

export function useCustomFonts(): {
  entries: CustomFontMeta[]
  readingFonts: ReadingFont[]
} {
  const [state, setState] = useState(() => ({
    entries: getCustomFontEntries(),
    readingFonts: getCustomReadingFonts(),
  }))

  useEffect(() => {
    setState({
      entries: getCustomFontEntries(),
      readingFonts: getCustomReadingFonts(),
    })
    const unsubscribe = subscribeCustomFonts(() => {
      setState({
        entries: getCustomFontEntries(),
        readingFonts: getCustomReadingFonts(),
      })
    })
    void ensureCustomFontsLoaded()
    return unsubscribe
  }, [])

  return state
}

export function useCustomFontActions({
  currentFontId,
  onSelectFont,
}: {
  currentFontId?: string
  onSelectFont: (fontId: string) => void
}) {
  const { entries, readingFonts } = useCustomFonts()
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const currentFontIdRef = useRef(currentFontId)
  currentFontIdRef.current = currentFontId
  const onSelectFontRef = useRef(onSelectFont)
  onSelectFontRef.current = onSelectFont

  const openFilePicker = () => {
    if (busy) return
    fileInputRef.current?.click()
  }

  const onFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || busy) return
    setBusy(true)
    void importCustomFontFile(file)
      .then((imported) => {
        onSelectFontRef.current(imported.id)
        toast.success(t('settings.reading.customFontImported', { name: imported.name }))
      })
      .catch((cause) => {
        toast.error(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        setBusy(false)
      })
  }

  const removeFont = (entry: Pick<CustomFontMeta, 'id' | 'name'>) => {
    if (busy) return
    setBusy(true)
    void deleteCustomFontById(entry.id)
      .then(() => {
        if (currentFontIdRef.current === entry.id) {
          onSelectFontRef.current(DEFAULT_FONT_ID)
        }
        toast.success(t('settings.reading.customFontDeleted', { name: entry.name }))
      })
      .catch((cause) => {
        toast.error(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        setBusy(false)
      })
  }

  return {
    entries,
    readingFonts,
    busy,
    accept: isMobile() ? undefined : '.ttf,.otf,.woff2',
    fileInputRef,
    openFilePicker,
    onFileInputChange,
    removeFont,
  }
}
