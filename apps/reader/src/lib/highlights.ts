export type HighlightColor = {
  id: string
  label: string
}

export const HIGHLIGHT_COLORS: readonly HighlightColor[] = [
  { id: '#c4a35a', label: '金色' },
  { id: '#529b6f', label: '青绿' },
  { id: '#488bc2', label: '天蓝' },
  { id: '#c25272', label: '桃粉' },
] as const

export const DEFAULT_HIGHLIGHT_COLOR = HIGHLIGHT_COLORS[0].id
