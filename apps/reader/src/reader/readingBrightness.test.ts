import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BRIGHTNESS_DESKTOP,
  DEFAULT_BRIGHTNESS_MOBILE,
  MAX_DESKTOP_DIM_OPACITY,
  MIN_BRIGHTNESS_DESKTOP,
  MIN_BRIGHTNESS_MOBILE,
  READING_BRIGHTNESS_STORAGE_KEY,
  brightnessLevelToNative,
  clampBrightness,
  desktopDimOpacity,
  nativeToBrightnessLevel,
  readReadingBrightnessPreference,
  writeReadingBrightnessPreference,
} from './readingBrightness'

function makeMemoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
}

describe('readingBrightness', () => {
  it('returns sensible defaults for mobile native brightness and desktop dimming', () => {
    const storage = makeMemoryStorage()
    expect(readReadingBrightnessPreference(true, storage)).toEqual({
      followSystem: true,
      level: DEFAULT_BRIGHTNESS_MOBILE,
    })
    expect(readReadingBrightnessPreference(false, storage)).toEqual({
      followSystem: false,
      level: DEFAULT_BRIGHTNESS_DESKTOP,
    })
  })

  it('persists and clamps per-device brightness preferences', () => {
    const storage = makeMemoryStorage()
    writeReadingBrightnessPreference({ followSystem: false, level: 37.6 }, true, storage)
    expect(readReadingBrightnessPreference(true, storage)).toEqual({
      followSystem: false,
      level: 38,
    })

    // Reading the same storage on a non-native environment clamps to desktop bounds and disables followSystem.
    writeReadingBrightnessPreference({ followSystem: true, level: 5 }, true, storage)
    expect(readReadingBrightnessPreference(false, storage)).toEqual({
      followSystem: false,
      level: MIN_BRIGHTNESS_DESKTOP,
    })
  })

  it('ignores malformed storage entries safely', () => {
    const storage = makeMemoryStorage()
    storage.setItem(READING_BRIGHTNESS_STORAGE_KEY, '{invalid')
    expect(readReadingBrightnessPreference(true, storage)).toEqual({
      followSystem: true,
      level: DEFAULT_BRIGHTNESS_MOBILE,
    })
  })

  it('converts cleanly between percentage levels and native 0..1 brightness', () => {
    expect(clampBrightness(-10, true)).toBe(MIN_BRIGHTNESS_MOBILE)
    expect(clampBrightness(150, true)).toBe(100)
    expect(brightnessLevelToNative(1)).toBe(0.01)
    expect(brightnessLevelToNative(65)).toBe(0.65)
    expect(brightnessLevelToNative(100)).toBe(1)
    expect(nativeToBrightnessLevel(0)).toBe(MIN_BRIGHTNESS_MOBILE)
    expect(nativeToBrightnessLevel(0.424)).toBe(42)
    expect(nativeToBrightnessLevel(1)).toBe(100)
    expect(nativeToBrightnessLevel(Number.NaN)).toBe(DEFAULT_BRIGHTNESS_MOBILE)
  })

  it('maps desktop brightness smoothly to dimming overlay opacity without blacking out the screen', () => {
    expect(desktopDimOpacity(100)).toBe(0)
    expect(desktopDimOpacity(60)).toBe(0.36)
    expect(desktopDimOpacity(MIN_BRIGHTNESS_DESKTOP)).toBe(MAX_DESKTOP_DIM_OPACITY)
    expect(desktopDimOpacity(0)).toBe(MAX_DESKTOP_DIM_OPACITY)
  })
})
