import { pinyin } from 'pinyin-pro'

const PINYIN_TOKEN_CACHE_LIMIT = 4000
const ASCII_LETTER_RE = /[a-zü]/i

const TONE_VOWEL_MAP: Record<string, string> = {
  ā: 'a',
  á: 'a',
  ǎ: 'a',
  à: 'a',
  ē: 'e',
  é: 'e',
  ě: 'e',
  è: 'e',
  ê: 'e',
  ī: 'i',
  í: 'i',
  ǐ: 'i',
  ì: 'i',
  ō: 'o',
  ó: 'o',
  ǒ: 'o',
  ò: 'o',
  ū: 'u',
  ú: 'u',
  ǔ: 'u',
  ù: 'u',
  ǖ: 'v',
  ǘ: 'v',
  ǚ: 'v',
  ǜ: 'v',
  ü: 'v',
  ń: 'n',
  ň: 'n',
  ǹ: 'n',
  ḿ: 'm',
}

const TONE_VOWEL_RE = /[āáǎàēéěèêīíǐìōóǒòūúǔùǖǘǚǜüńňǹḿ]/g

type PinyinTokens = readonly (readonly string[])[]

const tokenCache = new Map<string, PinyinTokens>()

export function stripPinyinTone(syllable: string): string {
  return syllable
    .toLowerCase()
    .replace(TONE_VOWEL_RE, (ch) => TONE_VOWEL_MAP[ch] ?? ch)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
}

export function normalizePinyinQuery(rawQuery: string): string {
  return stripPinyinTone(rawQuery)
}

function buildPinyinTokens(text: string): PinyinTokens {
  const tokens: string[][] = []
  const entries = pinyin(text, {
    toneType: 'none',
    type: 'all',
    nonZh: 'consecutive',
    v: true,
  })

  for (const entry of entries) {
    if (entry.isZh) {
      const candidates: string[] = []
      const seen = new Set<string>()
      const addCandidate = (raw: string) => {
        const normalized = stripPinyinTone(raw)
        if (!normalized || seen.has(normalized)) return
        seen.add(normalized)
        candidates.push(normalized)
      }
      addCandidate(entry.pinyin)
      for (const poly of entry.polyphonic) {
        addCandidate(poly)
      }
      if (candidates.length > 0) {
        tokens.push(candidates)
      }
      continue
    }

    for (const ch of entry.origin.toLowerCase()) {
      const normalized = ch === 'ü' ? 'v' : ch
      if ((normalized >= 'a' && normalized <= 'z') || (normalized >= '0' && normalized <= '9')) {
        tokens.push([normalized])
      }
    }
  }

  return tokens
}

function getPinyinTokens(text: string): PinyinTokens {
  const cached = tokenCache.get(text)
  if (cached) {
    tokenCache.delete(text)
    tokenCache.set(text, cached)
    return cached
  }
  const built = buildPinyinTokens(text)
  if (tokenCache.size >= PINYIN_TOKEN_CACHE_LIMIT) {
    const oldestKey = tokenCache.keys().next().value
    if (oldestKey !== undefined) {
      tokenCache.delete(oldestKey)
    }
  }
  tokenCache.set(text, built)
  return built
}

function matchesTokensFrom(
  tokens: PinyinTokens,
  startTokenIndex: number,
  normalizedQuery: string,
): boolean {
  const qLen = normalizedQuery.length
  const tLen = tokens.length
  const stride = qLen + 1
  const failed = new Uint8Array((tLen + 1) * stride)

  const search = (tokenIdx: number, queryPos: number): boolean => {
    if (queryPos === qLen) return true
    if (tokenIdx === tLen) return false

    const stateKey = tokenIdx * stride + queryPos
    if (failed[stateKey]) return false

    const readings = tokens[tokenIdx]
    const remainingLen = qLen - queryPos
    const qChar = normalizedQuery[queryPos]

    for (const reading of readings) {
      if (reading[0] === qChar && search(tokenIdx + 1, queryPos + 1)) {
        return true
      }
      if (reading.length > 1) {
        if (
          remainingLen >= reading.length &&
          normalizedQuery.startsWith(reading, queryPos) &&
          search(tokenIdx + 1, queryPos + reading.length)
        ) {
          return true
        }
        if (
          remainingLen < reading.length &&
          reading.startsWith(normalizedQuery.slice(queryPos))
        ) {
          return true
        }
      }
    }

    failed[stateKey] = 1
    return false
  }

  return search(startTokenIndex, 0)
}

export function matchesPinyinTokens(text: string, rawQuery: string): boolean {
  const normalizedQuery = normalizePinyinQuery(rawQuery)
  if (!normalizedQuery) return false
  const tokens = getPinyinTokens(text)
  for (let i = 0; i < tokens.length; i += 1) {
    if (matchesTokensFrom(tokens, i, normalizedQuery)) {
      return true
    }
  }
  return false
}

export function hasPinyinQueryChars(rawQuery: string): boolean {
  return ASCII_LETTER_RE.test(rawQuery)
}

export function matchesTextQuery(text: string, rawQuery: string): boolean {
  const trimmed = rawQuery.trim()
  if (!trimmed) return true
  if (text.toLowerCase().includes(trimmed.toLowerCase())) return true
  if (!hasPinyinQueryChars(trimmed)) return false
  return matchesPinyinTokens(text, trimmed)
}

export function clearPinyinSearchCache(): void {
  tokenCache.clear()
}
