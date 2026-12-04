export const READING_BRIGHTNESS_STORAGE_KEY = 'leeef_reading_brightness_v1'
const STORAGE_VERSION = 1

export const MIN_BRIGHTNESS_MOBILE = 1
export const MIN_BRIGHTNESS_DESKTOP = 20
export const MAX_BRIGHTNESS = 100
export const DEFAULT_BRIGHTNESS_MOBILE = 60
export const DEFAULT_BRIGHTNESS_DESKTOP = 100
export const MAX_DESKTOP_DIM_OPACITY = 0.72

type StorageReader = Pick<Storage, 'getItem'>
type StorageWriter = Pick<Storage, 'setItem' | 'removeItem'>

export type ReadingBrightnessPreference = {
  /** On mobile devices with native screen brightness control, follow the OS brightness. */
  followSystem: boolean
  /** Brightness level in percentage: 1-100 on native mobile, 20-100 for software dimming. */
  level: number
}

type PersistedPayload = {
  version: number
  followSystem: boolean
  level: number
}

function defaultStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    const storage = window.localStorage
    return storage && typeof storage.getItem === 'function' ? storage : null
  } catch {
    return null
  }
}

export function minBrightnessFor(nativeHardware: boolean): number {
  return nativeHardware ? MIN_BRIGHTNESS_MOBILE : MIN_BRIGHTNESS_DESKTOP
}

export function defaultReadingBrightnessPreference(
  nativeHardware: boolean,
): ReadingBrightnessPreference {
  return nativeHardware
    ? { followSystem: true, level: DEFAULT_BRIGHTNESS_MOBILE }
    : { followSystem: false, level: DEFAULT_BRIGHTNESS_DESKTOP }
}

export function clampBrightness(level: number, nativeHardware: boolean): number {
  const min = minBrightnessFor(nativeHardware)
  if (!Number.isFinite(level)) {
    return nativeHardware ? DEFAULT_BRIGHTNESS_MOBILE : DEFAULT_BRIGHTNESS_DESKTOP
  }
  return Math.min(MAX_BRIGHTNESS, Math.max(min, Math.round(level)))
}

export function readReadingBrightnessPreference(
  nativeHardware: boolean,
  storage?: StorageReader | null,
): ReadingBrightnessPreference {
  const fallback = defaultReadingBrightnessPreference(nativeHardware)
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return fallback

  try {
    const raw = target.getItem(READING_BRIGHTNESS_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<PersistedPayload> | null
    if (!parsed || typeof parsed !== 'object' || parsed.version !== STORAGE_VERSION) {
      return fallback
    }
    const followSystem = nativeHardware ? parsed.followSystem !== false : false
    const level =
      typeof parsed.level === 'number'
        ? clampBrightness(parsed.level, nativeHardware)
        : fallback.level
    return { followSystem, level }
  } catch {
    return fallback
  }
}

export function writeReadingBrightnessPreference(
  preference: ReadingBrightnessPreference,
  nativeHardware: boolean,
  storage?: StorageWriter | null,
): void {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return

  const payload: PersistedPayload = {
    version: STORAGE_VERSION,
    followSystem: nativeHardware ? preference.followSystem : false,
    level: clampBrightness(preference.level, nativeHardware),
  }

  try {
    target.setItem(READING_BRIGHTNESS_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    try {
      target.removeItem(READING_BRIGHTNESS_STORAGE_KEY)
    } catch {
      // Ignore storage errors in restricted environments.
    }
  }
}

export function brightnessLevelToNative(level: number): number {
  return clampBrightness(level, true) / 100
}

export function nativeToBrightnessLevel(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_BRIGHTNESS_MOBILE
  return clampBrightness(Math.round(value * 100), true)
}

export function desktopDimOpacity(level: number): number {
  const clamped = clampBrightness(level, false)
  if (clamped >= MAX_BRIGHTNESS) return 0
  const fraction = (MAX_BRIGHTNESS - clamped) / (MAX_BRIGHTNESS - MIN_BRIGHTNESS_DESKTOP)
  return Math.round(fraction * MAX_DESKTOP_DIM_OPACITY * 1000) / 1000
}
