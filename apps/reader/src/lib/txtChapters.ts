export type TxtChapter = {
  title: string
  paragraphs: string[]
  isContinuation?: boolean
}

export const MAX_TXT_CHAPTER_CHARS = 40_000
const FALLBACK_CHUNK_PARAGRAPHS = 80
const FALLBACK_CHUNK_CHARS = 24_000

const LEADING_DECORATION_RE = /^(?:[#*•·\-—=]+\s*)?(?:[【\[]\s*)?/u
const LEADING_NUMBER_PREFIX_RE = /^(?:[1-9]\d{0,5}|0\d{1,5})\s*(?:[.、．)\]]\s*|\s+(?=[第卷上中下前后端终序楔引后後尾终大完番]|(?:chapter|part|book|section|volume|vol\.?|act|prologue|epilogue|preface|introduction|afterword|foreword)\b))/iu

const STRONG_ZH_CHAPTER_RE =
  /^第\s*[零〇一二三四五六七八九十百千万两\d]+\s*(?:[章节卷]|回(?![合事头来去到答复顾避报音忆的了]))(?:$|[\s：:、，,·.\-—（(【\[《「『】\]]|[^\s。；])/u

const WEAK_ZH_CHAPTER_RE =
  /^第\s*[零〇一二三四五六七八九十百千万两\d]+\s*[部篇集话幕](?:$|[\s：:、·.\-—（(【\[《】\]])/u

const SPECIAL_ZH_HEADING_RE =
  /^(?:序章|序言|前言|引言|楔子|引子|后记|後記|尾声|尾聲|终章|終章|大结局|大結局|完本感言|全书完|全書完|番外|卷\s*[零〇一二三四五六七八九十百千万两\d]+|[上中下前后端终]卷)(?:$|[\s：:、·.\-—（(【\[《】\]\d零〇一二三四五六七八九十百千万两])/u

const EN_CHAPTER_RE =
  /^(?:(?:chapter|part|book|section|volume|vol\.?|act)\s+(?:\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)|(?:prologue|epilogue|preface|introduction|afterword|foreword))(?:$|[\s:.\-—–].*)$/iu

const NUMBERED_FALLBACK_RE = /^([1-9]\d{0,4})\s*[.、．]\s*(\S.*)$/u

const DISALLOWED_PROSE_CHARS_RE = /[。“”";；]/u
const SENTENCE_TERMINATOR_RE = /[！？!?]/gu
const EN_INTERNAL_SENTENCE_RE = /[.!?]\s+[A-Z]/

const countSentenceTerminators = (line: string) =>
  line.match(SENTENCE_TERMINATOR_RE)?.length ?? 0

export const isTxtChapterHeading = (raw: string): boolean => {
  const line = raw.trim()
  if (!line || line.length > 70) return false
  if (DISALLOWED_PROSE_CHARS_RE.test(line)) return false
  if (/[,，]$/.test(line)) return false

  const terminators = countSentenceTerminators(line)
  if (terminators >= 3) return false

  let core = line.replace(LEADING_DECORATION_RE, '').trim()
  core = core.replace(LEADING_NUMBER_PREFIX_RE, '').trim()
  if (!core) return false

  if (STRONG_ZH_CHAPTER_RE.test(core)) {
    if (line.length > 65) return false
    if (line.length > 35 && terminators >= 2) return false
    return true
  }

  if (EN_CHAPTER_RE.test(core)) {
    if (line.length > 65) return false
    if (EN_INTERNAL_SENTENCE_RE.test(core)) return false
    return true
  }

  if (WEAK_ZH_CHAPTER_RE.test(core) || SPECIAL_ZH_HEADING_RE.test(core)) {
    if (line.length > 40) return false
    if (/[，,]/.test(line)) return false
    if (terminators >= 2) return false
    return true
  }

  return false
}

const isNumberedFallbackHeading = (raw: string): { num: number; title: string } | null => {
  const line = raw.trim()
  if (!line || line.length > 45) return null
  if (DISALLOWED_PROSE_CHARS_RE.test(line) || /[，,]/.test(line)) return null
  if (countSentenceTerminators(line) >= 2) return null
  const match = line.match(NUMBERED_FALLBACK_RE)
  if (!match) return null
  const num = Number(match[1])
  if (!Number.isSafeInteger(num) || num <= 0) return null
  return { num, title: line }
}

const splitOversizedParagraph = (paragraph: string, maxChars: number): string[] => {
  if (paragraph.length <= maxChars) return [paragraph]
  const parts: string[] = []
  let start = 0
  while (start < paragraph.length) {
    let end = Math.min(paragraph.length, start + maxChars)
    if (end < paragraph.length) {
      const searchStart = Math.max(start + Math.floor(maxChars * 0.6), start)
      const slice = paragraph.slice(searchStart, end)
      const breakIdx = Math.max(
        slice.lastIndexOf('。'),
        slice.lastIndexOf('！'),
        slice.lastIndexOf('？'),
        slice.lastIndexOf('. '),
        slice.lastIndexOf('! '),
        slice.lastIndexOf('? '),
      )
      if (breakIdx >= 0) {
        end = searchStart + breakIdx + 1
      }
    }
    const piece = paragraph.slice(start, end).trim()
    if (piece) parts.push(piece)
    start = end
  }
  return parts
}

export const enforceChapterSizeCap = (
  chapters: TxtChapter[],
  maxChars = MAX_TXT_CHAPTER_CHARS,
): TxtChapter[] => {
  const result: TxtChapter[] = []
  for (const chapter of chapters) {
    let totalChars = 0
    for (const p of chapter.paragraphs) totalChars += p.length
    if (totalChars <= maxChars) {
      result.push(chapter)
      continue
    }

    const parts: string[][] = []
    let current: string[] = []
    let currentChars = 0
    const flush = () => {
      if (current.length) {
        parts.push(current)
        current = []
        currentChars = 0
      }
    }

    for (const rawParagraph of chapter.paragraphs) {
      for (const paragraph of splitOversizedParagraph(rawParagraph, maxChars)) {
        if (current.length > 0 && currentChars + paragraph.length > maxChars) {
          flush()
        }
        current.push(paragraph)
        currentChars += paragraph.length
      }
    }
    flush()

    if (!parts.length) {
      result.push(chapter)
      continue
    }
    parts.forEach((paragraphs, partIdx) => {
      result.push({
        title: partIdx === 0 ? chapter.title : `${chapter.title} (${partIdx + 1})`,
        paragraphs,
        isContinuation: partIdx > 0,
      })
    })
  }
  return result
}

const splitByLines = (
  lines: string[],
  fallbackTitle: string,
  isHeading: (line: string) => boolean,
): TxtChapter[] => {
  const chapters: TxtChapter[] = []
  let current: TxtChapter = { title: fallbackTitle, paragraphs: [] }

  const flush = () => {
    if (current.paragraphs.some((p) => p.trim())) chapters.push(current)
  }

  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (isHeading(line)) {
      flush()
      current = { title: line, paragraphs: [] }
      continue
    }
    current.paragraphs.push(line)
  }
  flush()
  return chapters
}

const detectMonotonicNumberedLines = (lines: string[]): Set<number> => {
  const candidates: { lineIndex: number; num: number }[] = []
  for (let i = 0; i < lines.length; i++) {
    const parsed = isNumberedFallbackHeading(lines[i])
    if (parsed) candidates.push({ lineIndex: i, num: parsed.num })
  }
  if (candidates.length < 5) return new Set()

  // Require broadly increasing sequence with substantial content between headings
  // so small inline numbered lists (1. 2. 3. on consecutive lines) are ignored.
  const accepted = new Set<number>()
  let lastNum = 0
  let lastLineIdx = -10
  for (const candidate of candidates) {
    if (candidate.num > lastNum && candidate.num - lastNum <= 5 && candidate.lineIndex - lastLineIdx >= 3) {
      accepted.add(candidate.lineIndex)
      lastNum = candidate.num
      lastLineIdx = candidate.lineIndex
    }
  }
  return accepted.size >= 5 ? accepted : new Set()
}

export const splitTxtChapters = (
  text: string,
  fallbackTitle: string,
  maxChapterChars = MAX_TXT_CHAPTER_CHARS,
): TxtChapter[] => {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const matchedHeadingCount = lines.reduce(
    (count, line) => count + (isTxtChapterHeading(line) ? 1 : 0),
    0,
  )

  if (matchedHeadingCount >= 1) {
    const chapters = splitByLines(lines, fallbackTitle, isTxtChapterHeading)
    if (chapters.length > 0) {
      return enforceChapterSizeCap(chapters, maxChapterChars)
    }
  }

  const numberedLineIndices = detectMonotonicNumberedLines(lines)
  if (numberedLineIndices.size >= 5) {
    const chapters: TxtChapter[] = []
    let current: TxtChapter = { title: fallbackTitle, paragraphs: [] }
    const flush = () => {
      if (current.paragraphs.some((p) => p.trim())) chapters.push(current)
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim()
      if (!line) continue
      if (numberedLineIndices.has(i)) {
        flush()
        current = { title: line, paragraphs: [] }
        continue
      }
      current.paragraphs.push(line)
    }
    flush()
    if (chapters.length > 0) {
      return enforceChapterSizeCap(chapters, maxChapterChars)
    }
  }

  const nonEmpty = lines.map((line) => line.trim()).filter(Boolean)
  if (!nonEmpty.length) {
    return [{ title: fallbackTitle, paragraphs: [text] }]
  }

  const chunks: TxtChapter[] = []
  let current: string[] = []
  let currentChars = 0
  const flushChunk = () => {
    if (!current.length) return
    chunks.push({
      title: `${fallbackTitle} ${chunks.length + 1}`,
      paragraphs: current,
    })
    current = []
    currentChars = 0
  }
  for (const rawParagraph of nonEmpty) {
    for (const paragraph of splitOversizedParagraph(rawParagraph, maxChapterChars)) {
      if (
        current.length >= FALLBACK_CHUNK_PARAGRAPHS
        || (current.length > 0 && currentChars + paragraph.length > Math.min(FALLBACK_CHUNK_CHARS, maxChapterChars))
      ) {
        flushChunk()
      }
      current.push(paragraph)
      currentChars += paragraph.length
    }
  }
  flushChunk()
  return chunks.length ? chunks : [{ title: fallbackTitle, paragraphs: [text] }]
}
