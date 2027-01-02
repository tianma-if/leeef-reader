import { compareLocaleStrings, type SupportedLocale } from '../i18n'

type NaturalSegment =
  | { kind: 'text'; value: string }
  | { kind: 'number'; value: number }

const CHINESE_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  兩: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}

const CHINESE_UNITS: Record<string, number> = {
  十: 10,
  百: 100,
  千: 1000,
  万: 10000,
  萬: 10000,
}

const UNIT_CONTEXT_CHARS = new Set([
  '卷',
  '册',
  '冊',
  '部',
  '集',
  '篇',
  '回',
  '章',
  '话',
  '話',
  '季',
  '辑',
  '輯',
  '期',
  '节',
  '節',
  '幕',
  '折',
  '版',
  '讲',
  '講',
  '课',
  '課',
  '番',
  '号',
  '號',
])

const SEPARATOR_BEFORE_RE = /[\s\-_.:：/\\(\（\[【<《「『、,，·•]/
const SEPARATOR_AFTER_RE = /[\s\-_.:：/\\)\）\]】>》」』、,，·•]/
const UNIT_AFTER_RE = /[\s\-_.:：/\\)\）\]】>》」』、,，·•之]/

const TOKEN_RE =
  /([0-9０-９]+)|([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫⅰⅱⅲⅳⅴⅵⅶⅷⅸⅹⅺⅻ])|([零〇一二两兩三四五六七八九十百千万萬]+)/g

function parseArabicDigits(raw: string): number | null {
  if (raw.length > 15) return null
  let normalized = ''
  for (const ch of raw) {
    const code = ch.charCodeAt(0)
    normalized += code >= 0xff10 && code <= 0xff19 ? String.fromCharCode(code - 0xfee0) : ch
  }
  const value = Number(normalized)
  return Number.isSafeInteger(value) ? value : null
}

function parseUnicodeRomanNumeral(ch: string): number | null {
  const code = ch.charCodeAt(0)
  if (code >= 0x2160 && code <= 0x216b) return code - 0x2160 + 1
  if (code >= 0x2170 && code <= 0x217b) return code - 0x2170 + 1
  return null
}

export function parseChineseNumeral(raw: string): number | null {
  if (!raw) return null
  const hasUnit = [...raw].some((ch) => ch in CHINESE_UNITS)
  if (!hasUnit) {
    if (raw.length === 1) {
      return raw in CHINESE_DIGITS ? CHINESE_DIGITS[raw] : null
    }
    let digits = ''
    for (const ch of raw) {
      if (!(ch in CHINESE_DIGITS) || ch === '两' || ch === '兩') return null
      digits += String(CHINESE_DIGITS[ch])
    }
    if (digits.length > 15) return null
    const value = Number(digits)
    return Number.isSafeInteger(value) ? value : null
  }

  let total = 0
  let section = 0
  let digit: number | null = null
  let lastUnit = Number.POSITIVE_INFINITY
  let sawZero = false

  for (const ch of raw) {
    if (ch in CHINESE_DIGITS) {
      const value = CHINESE_DIGITS[ch]
      if (value === 0) {
        if (digit !== null) return null
        sawZero = true
      } else {
        if (digit !== null) return null
        digit = value
      }
      continue
    }

    const unit = CHINESE_UNITS[ch]
    if (!unit) return null
    if (unit === 10000) {
      const base = section + (digit ?? 0)
      if (base === 0 && !sawZero) {
        total += 10000
      } else {
        total += base * 10000
      }
      section = 0
      digit = null
      lastUnit = 10000
      sawZero = false
      continue
    }

    if (unit >= lastUnit) return null
    const factor = digit ?? (unit === 10 && section === 0 && !sawZero ? 1 : null)
    if (factor === null) return null
    section += factor * unit
    digit = null
    lastUnit = unit
    sawZero = false
  }

  const value = total + section + (digit ?? 0)
  return Number.isSafeInteger(value) ? value : null
}

function isContextualChineseNumeral(text: string, start: number, end: number, raw: string): boolean {
  const before = start > 0 ? text[start - 1] : ''
  const after = end < text.length ? text[end] : ''

  if (before === '第') return true

  const separatorAfter = end === text.length || SEPARATOR_AFTER_RE.test(after)
  if (UNIT_CONTEXT_CHARS.has(before) && separatorAfter) return true

  if (UNIT_CONTEXT_CHARS.has(after)) {
    const afterUnitOk = end + 1 >= text.length || UNIT_AFTER_RE.test(text[end + 1])
    if (afterUnitOk) return true
  }

  const separatorBefore = start === 0 || SEPARATOR_BEFORE_RE.test(before)
  if (separatorBefore && separatorAfter && raw !== '两' && raw !== '兩') {
    return true
  }

  return false
}

export function tokenizeNaturalSort(text: string): NaturalSegment[] {
  const segments: NaturalSegment[] = []
  let textStart = 0

  const pushText = (chunk: string) => {
    if (!chunk) return
    const prev = segments[segments.length - 1]
    if (prev && prev.kind === 'text') {
      prev.value += chunk
    } else {
      segments.push({ kind: 'text', value: chunk })
    }
  }

  for (const match of text.matchAll(TOKEN_RE)) {
    const start = match.index ?? 0
    const raw = match[0]
    const end = start + raw.length

    let numericValue: number | null = null
    if (match[1]) {
      numericValue = parseArabicDigits(raw)
    } else if (match[2]) {
      numericValue = parseUnicodeRomanNumeral(raw)
    } else if (match[3] && isContextualChineseNumeral(text, start, end, raw)) {
      numericValue = parseChineseNumeral(raw)
    }

    if (numericValue === null) continue
    pushText(text.slice(textStart, start))
    segments.push({ kind: 'number', value: numericValue })
    textStart = end
  }

  pushText(text.slice(textStart))
  return segments
}

export function compareNaturalStrings(
  left: string,
  right: string,
  localeOverride?: SupportedLocale,
): number {
  const leftSegments = tokenizeNaturalSort(left)
  const rightSegments = tokenizeNaturalSort(right)
  const len = Math.min(leftSegments.length, rightSegments.length)

  for (let i = 0; i < len; i += 1) {
    const a = leftSegments[i]
    const b = rightSegments[i]
    if (a.kind === 'number' && b.kind === 'number') {
      if (a.value !== b.value) return a.value - b.value
      continue
    }
    if (a.kind === 'text' && b.kind === 'text') {
      const cmp = compareLocaleStrings(a.value, b.value, localeOverride)
      if (cmp !== 0) return cmp
      continue
    }
    return a.kind === 'number' ? -1 : 1
  }

  if (leftSegments.length !== rightSegments.length) {
    return leftSegments.length - rightSegments.length
  }

  return compareLocaleStrings(left, right, localeOverride)
}
