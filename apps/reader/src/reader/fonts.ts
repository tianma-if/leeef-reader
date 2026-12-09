import { t } from '../i18n'

export type ReadingFontGroup = 'publisher' | 'reading' | 'system'

export type ReadingFontFace = {
  file: string
  weight: '400' | '500'
}

export type ReadingFont = {
  id: string
  readonly label: string
  group: ReadingFontGroup
  family: string
  stack: string
  files: ReadingFontFace[]
  readonly sample: string
}

export const DEFAULT_FONT_ID = 'lxgw-wenkai'

export const READING_FONTS: ReadingFont[] = [
  {
    id: 'publisher',
    get label() { return t('font.publisher.label') },
    group: 'publisher',
    family: '',
    stack: 'Georgia, "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif',
    files: [],
    get sample() { return t('font.publisher.sample') },
  },
  {
    id: 'lxgw-wenkai',
    get label() { return t('font.lxgwWenkai.label') },
    group: 'reading',
    family: 'LXGW WenKai',
    stack: '"LXGW WenKai", "Kaiti SC", "STKaiti", serif',
    files: [
      { file: 'lxgw-wenkai/regular.woff2', weight: '400' },
      { file: 'lxgw-wenkai/medium.woff2', weight: '500' },
    ],
    get sample() { return t('font.sample.cjk') },
  },
  {
    id: 'noto-serif-sc',
    get label() { return t('font.notoSerifSc.label') },
    group: 'reading',
    family: 'Noto Serif SC',
    stack: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", serif',
    files: [
      { file: 'noto-serif-sc/chinese-simplified.woff2', weight: '400' },
      { file: 'noto-serif-sc/latin.woff2', weight: '400' },
      { file: 'noto-serif-sc/latin-ext.woff2', weight: '400' },
      { file: 'noto-serif-sc/chinese-simplified-500.woff2', weight: '500' },
      { file: 'noto-serif-sc/latin-500.woff2', weight: '500' },
      { file: 'noto-serif-sc/latin-ext-500.woff2', weight: '500' },
    ],
    get sample() { return t('font.sample.cjk') },
  },
  {
    id: 'noto-sans-sc',
    get label() { return t('font.notoSansSc.label') },
    group: 'reading',
    family: 'Noto Sans SC',
    stack: '"Noto Sans SC", "Source Han Sans SC", "PingFang SC", sans-serif',
    files: [
      { file: 'noto-sans-sc/chinese-simplified.woff2', weight: '400' },
      { file: 'noto-sans-sc/latin.woff2', weight: '400' },
      { file: 'noto-sans-sc/latin-ext.woff2', weight: '400' },
      { file: 'noto-sans-sc/chinese-simplified-500.woff2', weight: '500' },
      { file: 'noto-sans-sc/latin-500.woff2', weight: '500' },
      { file: 'noto-sans-sc/latin-ext-500.woff2', weight: '500' },
    ],
    get sample() { return t('font.sample.cjk') },
  },
  {
    id: 'zhuque-fangsong',
    get label() { return t('font.zhuqueFangsong.label') },
    group: 'reading',
    family: 'Zhuque Fangsong',
    stack: '"Zhuque Fangsong", FangSong, STFangsong, serif',
    files: [{ file: 'zhuque-fangsong/regular.ttf', weight: '400' }],
    get sample() { return t('font.sample.cjk') },
  },
  {
    id: 'literata',
    get label() { return t('font.literata.label') },
    group: 'reading',
    family: 'Literata',
    stack: 'Literata, Georgia, "Noto Serif SC", serif',
    files: [
      { file: 'literata/latin.woff2', weight: '400' },
      { file: 'literata/latin-ext.woff2', weight: '400' },
      { file: 'literata/latin-500.woff2', weight: '500' },
      { file: 'literata/latin-ext-500.woff2', weight: '500' },
    ],
    get sample() { return t('font.sample.latin') },
  },
  {
    id: 'sys-sans',
    get label() { return t('font.sysSans.label') },
    group: 'system',
    family: '',
    stack: '"PingFang SC", "HarmonyOS Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif',
    files: [],
    get sample() { return t('font.sample.systemCjk') },
  },
  {
    id: 'sys-serif',
    get label() { return t('font.sysSerif.label') },
    group: 'system',
    family: '',
    stack: '"Songti SC", "Noto Serif CJK SC", SimSun, serif',
    files: [],
    get sample() { return t('font.sample.systemCjk') },
  },
  {
    id: 'sys-kai',
    get label() { return t('font.sysKai.label') },
    group: 'system',
    family: '',
    stack: '"Kaiti SC", STKaiti, KaiTi, serif',
    files: [],
    get sample() { return t('font.sample.systemCjk') },
  },
]

const byId = new Map(READING_FONTS.map((font) => [font.id, font]))

export const resolveFont = (value?: string): ReadingFont => {
  const trimmed = value?.trim()
  if (!trimmed) return byId.get(DEFAULT_FONT_ID)!
  const match = byId.get(trimmed) ?? READING_FONTS.find((font) => font.family === trimmed)
  if (match) return match
  return {
    id: 'custom',
    get label() { return t('font.custom.label') },
    group: 'publisher',
    family: trimmed,
    stack: trimmed,
    files: [],
    sample: trimmed,
  }
}

export const shouldOverrideBookFont = (font: ReadingFont) => font.id !== 'publisher'

export const facesForWeight = (font: ReadingFont, weight = 500): ReadingFontFace[] => {
  if (!font.files.length) return []
  const preferred: '400' | '500' = weight >= 500 ? '500' : '400'
  const matched = font.files.filter((face) => face.weight === preferred)
  if (matched.length) return matched
  const fallback = font.files.filter((face) => face.weight === '400')
  return fallback.length ? fallback : font.files
}
