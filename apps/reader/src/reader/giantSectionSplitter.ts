import { isTxtChapterHeading } from '../lib/txtChapters'

export const GIANT_SECTION_BYTES = 256 * 1024
const TARGET_SLICE_CHARS = 32_000
const MAX_SLICE_CHARS = 36_000
const MIN_SPLITTABLE_CHILDREN = 40
const SLICE_MARKER = '#__leeef_slice_'
const WRAPPER_TAGS = new Set(['div', 'section', 'article', 'main'])
const HEADING_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'header'])

export type CfiPart = {
  index: number
  id?: string
  offset?: number
  temporal?: number
  spatial?: number[]
  text?: string[]
  side?: string
}

export type ParsedCfi =
  | CfiPart[][]
  | { parent: CfiPart[][]; start: CfiPart[][]; end: CfiPart[][] }

export type CfiModule = {
  isCFI: RegExp
  parse: (cfi: string) => ParsedCfi
  collapse: (cfi: string | ParsedCfi, toEnd?: boolean) => CfiPart[][]
  joinIndir: (...xs: string[]) => string
  fromRange: (range: Range, filter?: (node: Node) => number) => string
  toRange: (doc: Document, parts: ParsedCfi, filter?: (node: Node) => number) => Range
}

type EpubSection = {
  id: string
  load: () => Promise<string | null> | string | null
  unload?: () => void
  createDocument?: () => Promise<Document | null>
  size?: number
  cfi?: string
  linear?: string
  pageSpread?: string
  resolveHref?: (href: string) => string
  mediaOverlay?: unknown
}

type SplittableBook = Omit<FoliateBook, 'sections'> & {
  sections?: EpubSection[]
  rendition?: { layout?: string }
  resolveCFI?: (cfi: string) => { index: number; anchor: (doc: Document) => Range | Element | null } | null
  getCFI?: (index: number, range?: Range | null) => string
  resolveHref?: (href: string) => { index: number; anchor: (doc: Document) => Element | number | null } | null
  splitTOCHref?: (href?: string) => [string, string | undefined] | Promise<[string, string | undefined]>
  getTOCFragment?: (doc: Document, id: string) => Element | null
}

type SliceInfo = {
  virtualIndex: number
  localIndex: number
  startChild: number
  endChild: number
  heading?: string
  html: string
  byteSize: number
  id: string
}

type SplitSectionPlan = {
  origIndex: number
  origId: string
  origCfi: string
  wrapperSteps: number[]
  slices: SliceInfo[]
  idToSlice: Map<string, number>
  synthesizedChapters: SliceInfo[]
}

const escapeCFI = (str: string) => str.replace(/[\^[\](),;=]/g, '^$&')

const partToString = ({ index, id, offset, temporal, spatial, text, side }: CfiPart) => {
  const param = side ? `;s=${side}` : ''
  return `/${index}`
    + (id ? `[${escapeCFI(id)}${param}]` : '')
    + (offset != null && index % 2 ? `:${offset}` : '')
    + (temporal ? `~${temporal}` : '')
    + (spatial ? `@${spatial.join(':')}` : '')
    + (text || (!id && side) ? `[${text?.map(escapeCFI).join(',') ?? ''}${param}]` : '')
}

const partsListToInner = (parts: CfiPart[][]) =>
  parts.map((stepList) => stepList.map(partToString).join('')).join('!')

const parsedToInner = (parsed: ParsedCfi): string =>
  Array.isArray(parsed)
    ? partsListToInner(parsed)
    : [parsed.parent, parsed.start, parsed.end].map(partsListToInner).join(',')

const cloneSteps = (steps: CfiPart[]): CfiPart[] =>
  steps.map((part) => ({
    ...part,
    spatial: part.spatial ? [...part.spatial] : undefined,
    text: part.text ? [...part.text] : undefined,
  }))

const sameStep = (a: CfiPart | undefined, b: CfiPart | undefined) =>
  Boolean(
    a
    && b
    && a.index === b.index
    && a.offset === b.offset
    && a.id === b.id
    && a.side === b.side
    && a.temporal === b.temporal,
  )

const buildLocalCfi = (start: CfiPart[], end?: CfiPart[]): ParsedCfi => {
  if (!end) return [start]
  const sameAll =
    start.length === end.length && start.every((part, idx) => sameStep(part, end[idx]))
  if (sameAll) return [start]
  const localParent: CfiPart[] = []
  const localStart: CfiPart[] = []
  const localEnd: CfiPart[] = []
  let pushToParent = true
  const len = Math.max(start.length, end.length)
  for (let i = 0; i < len; i++) {
    const a = start[i]
    const b = end[i]
    pushToParent = pushToParent && Boolean(a && b && a.index === b.index && a.offset == null && b.offset == null)
    if (pushToParent && a) localParent.push(a)
    else {
      if (a) localStart.push(a)
      if (b) localEnd.push(b)
    }
  }
  return { parent: [localParent], start: [localStart], end: [localEnd] }
}

const matchesWrapperSteps = (localSteps: CfiPart[], wrapperSteps: number[]): boolean => {
  if (localSteps.length < wrapperSteps.length) return false
  for (let i = 0; i < wrapperSteps.length; i++) {
    if (localSteps[i]?.index !== wrapperSteps[i]) return false
  }
  return true
}

const childIndexFromStep = (step: number, totalChildren: number): number => {
  if (totalChildren <= 0) return 0
  if (step <= 1) return 0
  if (step % 2 === 0) {
    return Math.max(0, Math.min(totalChildren - 1, step / 2 - 1))
  }
  // Odd text-chunk step sits between child elements.
  return Math.max(0, Math.min(totalChildren - 1, Math.floor((step - 1) / 2)))
}

const findSliceForChild = (slices: SliceInfo[], childIdx: number): SliceInfo => {
  let lo = 0
  let hi = slices.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const slice = slices[mid]
    if (childIdx < slice.startChild) hi = mid - 1
    else if (childIdx >= slice.endChild) lo = mid + 1
    else return slice
  }
  return slices[Math.max(0, Math.min(slices.length - 1, lo))]
}

export function rewriteIncomingCfiForSplit(
  cfi: string,
  plan: SplitSectionPlan,
  cfiMod: CfiModule,
): { virtualIndex: number; localParts: ParsedCfi } | null {
  const parsed = cfiMod.parse(cfi)
  const collapsedStart = cfiMod.collapse(parsed, false)
  const collapsedEnd = cfiMod.collapse(parsed, true)
  const startLocal = collapsedStart[1] ? cloneSteps(collapsedStart[1]) : null
  const endLocal = collapsedEnd[1] ? cloneSteps(collapsedEnd[1]) : null
  const isRange = !Array.isArray(parsed)
  const depth = plan.wrapperSteps.length

  if (!startLocal || !matchesWrapperSteps(startLocal, plan.wrapperSteps) || startLocal.length <= depth) {
    return {
      virtualIndex: plan.slices[0].virtualIndex,
      localParts: startLocal ? [startLocal] : [[{ index: plan.wrapperSteps[0] ?? 4 }]],
    }
  }

  const totalChildren = plan.slices[plan.slices.length - 1].endChild
  const startStep = startLocal[depth].index
  const startChildIdx = childIndexFromStep(startStep, totalChildren)
  const slice = findSliceForChild(plan.slices, startChildIdx)
  const delta = slice.startChild * 2
  const sliceLen = slice.endChild - slice.startChild

  const shiftedStart = cloneSteps(startLocal)
  if (shiftedStart[depth].index >= 2) {
    shiftedStart[depth].index = Math.max(1, shiftedStart[depth].index - delta)
  }

  if (!isRange || !endLocal || !matchesWrapperSteps(endLocal, plan.wrapperSteps) || endLocal.length <= depth) {
    return {
      virtualIndex: slice.virtualIndex,
      localParts: [shiftedStart],
    }
  }

  const endChildIdx = childIndexFromStep(endLocal[depth].index, totalChildren)
  let shiftedEnd: CfiPart[]
  if (endChildIdx >= slice.startChild && endChildIdx < slice.endChild) {
    shiftedEnd = cloneSteps(endLocal)
    if (shiftedEnd[depth].index >= 2) {
      shiftedEnd[depth].index = Math.max(1, shiftedEnd[depth].index - delta)
    }
  } else {
    // Range crossed a virtual slice boundary: clamp to end of this slice.
    shiftedEnd = [
      ...plan.wrapperSteps.map((index) => ({ index })),
      { index: sliceLen * 2 },
    ]
  }

  return {
    virtualIndex: slice.virtualIndex,
    localParts: buildLocalCfi(shiftedStart, shiftedEnd),
  }
}

export function rewriteOutgoingCfiForSplit(
  localCfi: string,
  origBaseCfi: string,
  wrapperSteps: number[],
  slice: SliceInfo,
  cfiMod: CfiModule,
): string {
  const parsed = cfiMod.parse(localCfi)
  const isRange = !Array.isArray(parsed)
  const depth = wrapperSteps.length
  const delta = slice.startChild * 2

  const shiftSteps = (steps: CfiPart[]) => {
    const next = cloneSteps(steps)
    if (matchesWrapperSteps(next, wrapperSteps) && next.length > depth && next[depth].index >= 2) {
      next[depth].index += delta
    }
    return next
  }

  const startLocal = cfiMod.collapse(parsed, false)[0]
  if (!startLocal) return cfiMod.joinIndir(origBaseCfi, localCfi)
  const shiftedStart = shiftSteps(startLocal)

  if (!isRange) {
    return cfiMod.joinIndir(origBaseCfi, `epubcfi(${parsedToInner([shiftedStart])})`)
  }
  const endLocal = cfiMod.collapse(parsed, true)[0]
  const shiftedEnd = endLocal ? shiftSteps(endLocal) : undefined
  const rebuilt = buildLocalCfi(shiftedStart, shiftedEnd)
  return cfiMod.joinIndir(origBaseCfi, `epubcfi(${parsedToInner(rebuilt)})`)
}

const escapeAttr = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

const serializeOpenTag = (el: Element): string => {
  const tag = el.tagName.toLowerCase()
  const attrs = Array.from(el.attributes)
    .map((attr) => ` ${attr.name}="${escapeAttr(attr.value)}"`)
    .join('')
  return `<${tag}${attrs}>`
}

const isLeafHeadingCandidate = (el: Element): string | null => {
  const tag = el.localName?.toLowerCase()
  if (!tag || !HEADING_TAGS.has(tag)) return null
  if (el.children.length > 1) return null
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
  if (!text || text.length > 70) return null
  return isTxtChapterHeading(text) ? text : null
}

const collectTocHrefs = (items: readonly TocItem[] | undefined, out: Set<string>) => {
  if (!items) return
  for (const item of items) {
    if (item.href) out.add(item.href)
    if (item.subitems?.length) collectTocHrefs(item.subitems, out)
  }
}

const hasNonWhitespaceDirectText = (el: Element): boolean => {
  for (const node of Array.from(el.childNodes)) {
    if ((node.nodeType === 3 || node.nodeType === 4) && node.nodeValue?.trim()) {
      return true
    }
  }
  return false
}

const findSplittableContainer = (doc: Document) => {
  const root = doc.documentElement
  const body = doc.body
  if (!root || !body) return null
  const rootChildren = Array.from(root.children)
  const bodyIdx = rootChildren.indexOf(body)
  if (bodyIdx < 0) return null

  const wrapperSteps: number[] = [(bodyIdx + 1) * 2]
  const wrappers: Element[] = []
  let container: Element = body

  while (
    container.children.length === 1
    && !hasNonWhitespaceDirectText(container)
    && WRAPPER_TAGS.has(container.firstElementChild?.localName?.toLowerCase() ?? '')
  ) {
    const child = container.firstElementChild!
    wrappers.push(child)
    wrapperSteps.push(2)
    container = child
  }

  if (hasNonWhitespaceDirectText(container)) return null
  if (container.children.length < MIN_SPLITTABLE_CHILDREN) return null

  return { container, wrappers, wrapperSteps }
}

const getHTMLFragment = (doc: Document, id: string): Element | null =>
  doc.getElementById(id) ?? doc.querySelector(`[name="${CSS.escape(id)}"]`)

const stripQueryAndHash = (href: string) => {
  const hashIdx = href.indexOf('#')
  return hashIdx >= 0 ? href.slice(0, hashIdx) : href
}

const splitHrefHash = (href: string): [string, string | undefined] => {
  const hashIdx = href.indexOf('#')
  if (hashIdx < 0) return [href, undefined]
  return [href.slice(0, hashIdx), href.slice(hashIdx + 1) || undefined]
}

const labelText = (label: unknown): string => {
  if (typeof label === 'string') return label.trim()
  if (Array.isArray(label)) return labelText(label[0])
  return ''
}

const isLikelyBrokenProseTocLabel = (label: string): boolean => {
  const trimmed = label.trim()
  if (!trimmed) return true
  if (trimmed.length > 45 && /[。！？]/.test(trimmed)) return true
  if (/[。]/.test(trimmed)) return true
  return false
}

function buildSectionSlices(
  doc: Document,
  origId: string,
  hasInternalToc: boolean,
  tocFragments: Set<string>,
): { wrapperSteps: number[]; slices: Omit<SliceInfo, 'virtualIndex'>[]; idToSlice: Map<string, number> } | null {
  const found = findSplittableContainer(doc)
  if (!found) return null
  const { container, wrappers, wrapperSteps } = found
  const children = Array.from(container.children)

  const serializer = new XMLSerializer()
  const isXhtml = doc.documentElement.namespaceURI === 'http://www.w3.org/1999/xhtml'
    && (doc.contentType === 'application/xhtml+xml' || doc.contentType === 'text/xml')

  const headHtml = doc.head ? serializer.serializeToString(doc.head) : ''
  const htmlOpen = serializeOpenTag(doc.documentElement)
  const bodyOpen = serializeOpenTag(doc.body)
  const wrapperOpen = wrappers.map(serializeOpenTag).join('')
  const wrapperClose = wrappers
    .slice()
    .reverse()
    .map((el) => `</${el.tagName.toLowerCase()}>`)
    .join('')
  const prefix = `${isXhtml ? '<?xml version="1.0" encoding="utf-8"?>\n' : '<!DOCTYPE html>\n'}${htmlOpen}${headHtml}${bodyOpen}${wrapperOpen}`
  const suffix = `${wrapperClose}</body></html>`

  const headingIndices = new Map<number, string>()
  if (!hasInternalToc) {
    for (let i = 1; i < children.length; i++) {
      const heading = isLeafHeadingCandidate(children[i])
      if (heading) headingIndices.set(i, heading)
    }
  }

  const useDetectedHeadings = headingIndices.size >= 2
  const rawBounds: { startChild: number; endChild: number; heading?: string }[] = []

  let sliceStart = 0
  let sliceChars = 0
  let currentHeading: string | undefined

  const pushSlice = (endChild: number) => {
    if (endChild <= sliceStart) return
    rawBounds.push({ startChild: sliceStart, endChild, heading: currentHeading })
    sliceStart = endChild
    sliceChars = 0
    currentHeading = undefined
  }

  for (let i = 0; i < children.length; i++) {
    const child = children[i]
    const charLen = child.textContent?.length ?? 0

    if (useDetectedHeadings) {
      const detected = headingIndices.get(i)
      if (detected) {
        if (i > sliceStart) pushSlice(i)
        currentHeading = detected
      } else if (i > sliceStart && sliceChars + charLen > MAX_SLICE_CHARS) {
        pushSlice(i)
      }
    } else {
      const childId = child.getAttribute('id')
      const isTocAnchor = Boolean(childId && tocFragments.has(childId))
      const isHeadingTag = /^h[1-6]$/i.test(child.localName)
      const nearTarget = sliceChars >= Math.floor(TARGET_SLICE_CHARS * 0.5)
      if (
        i > sliceStart
        && (sliceChars + charLen > TARGET_SLICE_CHARS || (nearTarget && (isTocAnchor || isHeadingTag)))
      ) {
        pushSlice(i)
      }
    }
    sliceChars += charLen
  }
  pushSlice(children.length)

  if (rawBounds.length <= 1) return null

  const idToSlice = new Map<string, number>()
  const encoder = new TextEncoder()
  const slices: Omit<SliceInfo, 'virtualIndex'>[] = []

  for (let localIndex = 0; localIndex < rawBounds.length; localIndex++) {
    const bound = rawBounds[localIndex]
    const parts: string[] = [prefix]
    for (let i = bound.startChild; i < bound.endChild; i++) {
      const child = children[i]
      const ownId = child.getAttribute('id')
      if (ownId && !idToSlice.has(ownId)) idToSlice.set(ownId, localIndex)
      const ownName = child.getAttribute('name')
      if (ownName && !idToSlice.has(ownName)) idToSlice.set(ownName, localIndex)
      for (const anchored of child.querySelectorAll('[id], [name]')) {
        const aId = anchored.getAttribute('id')
        if (aId && !idToSlice.has(aId)) idToSlice.set(aId, localIndex)
        const aName = anchored.getAttribute('name')
        if (aName && !idToSlice.has(aName)) idToSlice.set(aName, localIndex)
      }
      parts.push(isXhtml ? serializer.serializeToString(child) : child.outerHTML)
    }
    parts.push(suffix)
    const html = parts.join('')
    slices.push({
      localIndex,
      startChild: bound.startChild,
      endChild: bound.endChild,
      heading: bound.heading,
      html,
      byteSize: encoder.encode(html).byteLength,
      id: `${origId}${SLICE_MARKER}${localIndex}`,
    })
  }

  return { wrapperSteps, slices, idToSlice }
}

const rewriteTocItems = (
  items: TocItem[],
  plansByOrigId: Map<string, SplitSectionPlan>,
  sectionIndexByOrigId: Map<string, number>,
): TocItem[] => {
  const result: TocItem[] = []
  for (const item of items) {
    const rewrittenChildren = item.subitems?.length
      ? rewriteTocItems(item.subitems, plansByOrigId, sectionIndexByOrigId)
      : undefined
    const href = item.href
    if (!href) {
      result.push(rewrittenChildren ? { ...item, subitems: rewrittenChildren } : item)
      continue
    }
    const [rawPath, fragment] = splitHrefHash(href)
    const decodedPath = decodeURI(rawPath)
    const plan = plansByOrigId.get(decodedPath) ?? plansByOrigId.get(rawPath)
    if (!plan) {
      result.push(rewrittenChildren ? { ...item, subitems: rewrittenChildren } : item)
      continue
    }

    if (fragment) {
      const localIdx = plan.idToSlice.get(fragment) ?? 0
      const targetSlice = plan.slices[localIdx] ?? plan.slices[0]
      result.push({
        ...item,
        href: `${targetSlice.id}#${fragment}`,
        ...(rewrittenChildren ? { subitems: rewrittenChildren } : {}),
      })
      continue
    }

    if (!rewrittenChildren?.length && plan.synthesizedChapters.length >= 2) {
      const origLabel = labelText(item.label)
      const firstDetectedStartsAfterIntro = plan.synthesizedChapters[0].localIndex > 0
      const isFirstSection = sectionIndexByOrigId.get(plan.origId) === 0
      const synthesizedItems: TocItem[] = plan.synthesizedChapters.map((slice) => ({
        label: slice.heading ?? origLabel,
        href: slice.id,
      }))

      if (origLabel && isTxtChapterHeading(origLabel)) {
        // Real volume/part heading: nest detected chapters underneath it.
        result.push({
          ...item,
          href: plan.slices[0].id,
          subitems: synthesizedItems,
        })
      } else {
        if (firstDetectedStartsAfterIntro && isFirstSection && origLabel && !isLikelyBrokenProseTocLabel(origLabel)) {
          result.push({
            ...item,
            href: plan.slices[0].id,
          })
        }
        result.push(...synthesizedItems)
      }
      continue
    }

    result.push({
      ...item,
      href: plan.slices[0].id,
      ...(rewrittenChildren ? { subitems: rewrittenChildren } : {}),
    })
  }
  return result
}

const hasExternalAssets = (doc: Document): boolean =>
  Boolean(doc.querySelector('link[href], [src], [poster], object[data], [srcset]'))

async function loadDocumentForSplit(section: EpubSection): Promise<{
  doc: Document | null
  mimeType: DOMParserSupportedType
  keepLoaded: boolean
}> {
  if (!section.createDocument) {
    return { doc: null, mimeType: 'application/xhtml+xml', keepLoaded: false }
  }
  const rawDoc = await section.createDocument()
  if (!rawDoc) {
    return { doc: null, mimeType: 'application/xhtml+xml', keepLoaded: false }
  }
  const mimeType: DOMParserSupportedType =
    rawDoc.contentType === 'text/html' ? 'text/html' : 'application/xhtml+xml'
  if (!hasExternalAssets(rawDoc) || !section.load) {
    return { doc: rawDoc, mimeType, keepLoaded: false }
  }
  // Section references external CSS/images: use the loader-resolved blob so asset URLs stay valid.
  try {
    const resolvedUrl = await section.load()
    if (!resolvedUrl) return { doc: rawDoc, mimeType, keepLoaded: false }
    const response = await fetch(resolvedUrl)
    if (!response.ok) return { doc: rawDoc, mimeType, keepLoaded: false }
    const resolvedText = await response.text()
    const parsed = new DOMParser().parseFromString(resolvedText, mimeType)
    if (parsed.querySelector('parsererror')) {
      return { doc: new DOMParser().parseFromString(resolvedText, 'text/html'), mimeType: 'text/html', keepLoaded: true }
    }
    return { doc: parsed, mimeType, keepLoaded: true }
  } catch {
    return { doc: rawDoc, mimeType, keepLoaded: false }
  }
}

export async function normalizeLargeEpubBook<T extends FoliateBook>(
  rawBook: T,
  cfiMod: CfiModule,
  thresholdBytes = GIANT_SECTION_BYTES,
): Promise<T> {
  const book = rawBook as unknown as SplittableBook
  if (!book.sections?.length) return rawBook
  if (book.rendition?.layout === 'pre-paginated') return rawBook
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') return rawBook

  const hasGiant = book.sections.some((section) => (section.size ?? 0) >= thresholdBytes)
  if (!hasGiant) return rawBook

  const allTocHrefs = new Set<string>()
  collectTocHrefs(book.toc, allTocHrefs)
  const tocFragmentsByPath = new Map<string, Set<string>>()
  for (const href of allTocHrefs) {
    const [rawPath, fragment] = splitHrefHash(href)
    if (!fragment) continue
    const decoded = decodeURI(rawPath)
    let set = tocFragmentsByPath.get(decoded)
    if (!set) {
      set = new Set()
      tocFragmentsByPath.set(decoded, set)
    }
    set.add(fragment)
  }

  const origSections = book.sections
  const sectionIndexByOrigId = new Map<string, number>()
  origSections.forEach((section, idx) => sectionIndexByOrigId.set(section.id, idx))

  const newSections: EpubSection[] = []
  const origToFirstVirtual = new Map<number, number>()
  const planByOrigIndex = new Map<number, SplitSectionPlan>()
  const plansByOrigId = new Map<string, SplitSectionPlan>()
  const virtualSliceMeta = new Map<number, { plan: SplitSectionPlan; slice: SliceInfo }>()
  const virtualIndexBySliceId = new Map<string, number>()
  const activeUrls = new Map<string, string>()
  const retainedOrigSections: EpubSection[] = []

  let anySplit = false

  for (let origIndex = 0; origIndex < origSections.length; origIndex++) {
    const origSection = origSections[origIndex]
    const firstVirtualIndex = newSections.length
    origToFirstVirtual.set(origIndex, firstVirtualIndex)

    if ((origSection.size ?? 0) < thresholdBytes || !origSection.createDocument) {
      newSections.push(origSection)
      continue
    }

    const tocFragments = tocFragmentsByPath.get(origSection.id) ?? new Set<string>()
    const { doc, mimeType, keepLoaded } = await loadDocumentForSplit(origSection)
    const built = doc
      ? buildSectionSlices(doc, origSection.id, tocFragments.size > 0, tocFragments)
      : null

    if (!built) {
      if (keepLoaded) origSection.unload?.()
      newSections.push(origSection)
      continue
    }

    anySplit = true
    if (keepLoaded) retainedOrigSections.push(origSection)

    const origCfi = origSection.cfi ?? `epubcfi(/6/${(origIndex + 1) * 2})`
    const slices: SliceInfo[] = built.slices.map((rawSlice, offset) => ({
      ...rawSlice,
      virtualIndex: firstVirtualIndex + offset,
    }))
    const synthesizedChapters = slices.filter((slice) => Boolean(slice.heading))
    const plan: SplitSectionPlan = {
      origIndex,
      origId: origSection.id,
      origCfi,
      wrapperSteps: built.wrapperSteps,
      slices,
      idToSlice: built.idToSlice,
      synthesizedChapters,
    }
    planByOrigIndex.set(origIndex, plan)
    plansByOrigId.set(origSection.id, plan)

    for (const slice of slices) {
      virtualSliceMeta.set(slice.virtualIndex, { plan, slice })
      virtualIndexBySliceId.set(slice.id, slice.virtualIndex)
      newSections.push({
        id: slice.id,
        load: () => {
          const hit = activeUrls.get(slice.id)
          if (hit) return hit
          const url = URL.createObjectURL(new Blob([slice.html], { type: mimeType }))
          activeUrls.set(slice.id, url)
          return url
        },
        unload: () => {
          const hit = activeUrls.get(slice.id)
          if (hit) {
            URL.revokeObjectURL(hit)
            activeUrls.delete(slice.id)
          }
        },
        createDocument: async () => new DOMParser().parseFromString(slice.html, mimeType),
        size: slice.byteSize,
        cfi: origCfi,
        linear: origSection.linear,
        pageSpread: origSection.pageSpread,
        resolveHref: origSection.resolveHref,
        mediaOverlay: origSection.mediaOverlay,
      })
    }
  }

  if (!anySplit) return rawBook

  const origResolveCFI = book.resolveCFI?.bind(book)
  const origResolveHref = book.resolveHref?.bind(book)
  const origSplitTOCHref = book.splitTOCHref?.bind(book)
  const origDestroy = book.destroy?.bind(book)

  book.sections = newSections

  if (book.toc?.length) {
    book.toc = rewriteTocItems(book.toc, plansByOrigId, sectionIndexByOrigId)
  } else {
    const synthesized: TocItem[] = []
    for (const plan of planByOrigIndex.values()) {
      for (const slice of plan.synthesizedChapters) {
        synthesized.push({ label: slice.heading ?? plan.origId, href: slice.id })
      }
    }
    if (synthesized.length) book.toc = synthesized
  }

  book.resolveCFI = (cfi: string) => {
    const resolved = origResolveCFI?.(cfi)
    if (!resolved) return null
    const plan = planByOrigIndex.get(resolved.index)
    if (!plan) {
      const mapped = origToFirstVirtual.get(resolved.index)
      return mapped !== undefined ? { ...resolved, index: mapped } : resolved
    }
    const rewritten = rewriteIncomingCfiForSplit(cfi, plan, cfiMod)
    if (!rewritten) {
      return { index: plan.slices[0].virtualIndex, anchor: () => null }
    }
    return {
      index: rewritten.virtualIndex,
      anchor: (doc: Document) => cfiMod.toRange(doc, rewritten.localParts),
    }
  }

  book.getCFI = (virtualIndex: number, range?: Range | null) => {
    const meta = virtualSliceMeta.get(virtualIndex)
    const section = newSections[virtualIndex]
    const baseCfi = section?.cfi ?? `epubcfi(/6/${(virtualIndex + 1) * 2})`
    if (!meta) {
      if (!range) return baseCfi
      return cfiMod.joinIndir(baseCfi, cfiMod.fromRange(range))
    }
    if (!range) {
      // Point to the first child of this virtual slice in canonical original coordinates.
      const firstStep = (meta.slice.startChild + 1) * 2
      const wrapperPath = meta.plan.wrapperSteps.map((step) => `/${step}`).join('')
      return cfiMod.joinIndir(meta.plan.origCfi, `epubcfi(${wrapperPath}/${firstStep})`)
    }
    const localCfi = cfiMod.fromRange(range)
    return rewriteOutgoingCfiForSplit(
      localCfi,
      meta.plan.origCfi,
      meta.plan.wrapperSteps,
      meta.slice,
      cfiMod,
    )
  }

  book.resolveHref = (href: string) => {
    const markerIdx = href.indexOf(SLICE_MARKER)
    if (markerIdx >= 0) {
      const afterMarker = href.slice(markerIdx + SLICE_MARKER.length)
      const extraHash = afterMarker.indexOf('#')
      const sliceId = extraHash >= 0
        ? href.slice(0, markerIdx + SLICE_MARKER.length + extraHash)
        : href
      const fragment = extraHash >= 0 ? afterMarker.slice(extraHash + 1) : undefined
      const vIdx = virtualIndexBySliceId.get(sliceId)
      if (vIdx !== undefined) {
        return {
          index: vIdx,
          anchor: fragment ? (doc: Document) => getHTMLFragment(doc, fragment) : () => 0,
        }
      }
    }
    const [rawPath, fragment] = splitHrefHash(href)
    const decodedPath = decodeURI(rawPath)
    const plan = plansByOrigId.get(decodedPath) ?? plansByOrigId.get(rawPath)
    if (plan) {
      const localIdx = fragment ? (plan.idToSlice.get(fragment) ?? 0) : 0
      const targetSlice = plan.slices[localIdx] ?? plan.slices[0]
      return {
        index: targetSlice.virtualIndex,
        anchor: fragment ? (doc: Document) => getHTMLFragment(doc, fragment) : () => 0,
      }
    }
    const resolved = origResolveHref?.(href)
    if (!resolved) return null
    const mapped = origToFirstVirtual.get(resolved.index)
    return mapped !== undefined ? { ...resolved, index: mapped } : resolved
  }

  book.splitTOCHref = (href?: string) => {
    if (!href) return ['', undefined]
    const markerIdx = href.indexOf(SLICE_MARKER)
    if (markerIdx >= 0) {
      const afterMarker = href.slice(markerIdx + SLICE_MARKER.length)
      const extraHash = afterMarker.indexOf('#')
      if (extraHash >= 0) {
        return [
          href.slice(0, markerIdx + SLICE_MARKER.length + extraHash),
          afterMarker.slice(extraHash + 1) || undefined,
        ]
      }
      return [href, undefined]
    }
    const [rawPath, fragment] = splitHrefHash(href)
    const decodedPath = decodeURI(rawPath)
    const plan = plansByOrigId.get(decodedPath) ?? plansByOrigId.get(rawPath)
    if (plan) {
      const localIdx = fragment ? (plan.idToSlice.get(fragment) ?? 0) : 0
      const targetSlice = plan.slices[localIdx] ?? plan.slices[0]
      return [targetSlice.id, fragment]
    }
    if (origSplitTOCHref) return origSplitTOCHref(href)
    return [stripQueryAndHash(href), fragment]
  }

  book.destroy = () => {
    for (const url of activeUrls.values()) {
      URL.revokeObjectURL(url)
    }
    activeUrls.clear()
    for (const retained of retainedOrigSections) {
      retained.unload?.()
    }
    retainedOrigSections.length = 0
    return origDestroy?.()
  }

  return rawBook
}
