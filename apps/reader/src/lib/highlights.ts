import { t } from '../i18n'

export type HighlightColor = {
  id: string
  readonly label: string
}

export const HIGHLIGHT_COLORS: readonly HighlightColor[] = [
  { id: '#c4a35a', get label() { return t('highlight.gold') } },
  { id: '#529b6f', get label() { return t('highlight.green') } },
  { id: '#488bc2', get label() { return t('highlight.blue') } },
  { id: '#c25272', get label() { return t('highlight.pink') } },
] as const

export const DEFAULT_HIGHLIGHT_COLOR = HIGHLIGHT_COLORS[0].id
