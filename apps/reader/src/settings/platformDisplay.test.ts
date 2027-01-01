import { describe, expect, it } from 'vitest'
import { formatDevicePlatform, formatWindowsVersionLabel } from './platformDisplay'

describe('platformDisplay', () => {
  it('formats known Windows 11 NT builds with release names', () => {
    expect(formatDevicePlatform('windows', '10.0.22000')).toBe('Windows 11 (21H2)')
    expect(formatDevicePlatform('windows', '10.0.22621')).toBe('Windows 11 (22H2)')
    expect(formatDevicePlatform('windows', '10.0.22631')).toBe('Windows 11 (23H2)')
    expect(formatDevicePlatform('windows', '10.0.26100')).toBe('Windows 11 (24H2)')
    expect(formatDevicePlatform('windows', '10.0.26200')).toBe('Windows 11 (25H2)')
    expect(formatDevicePlatform('Windows', '10.0.26100.3194')).toBe('Windows 11 (24H2)')
  })

  it('falls back to Windows 11 build label for unknown builds >= 22000', () => {
    expect(formatDevicePlatform('windows', '10.0.27802')).toBe('Windows 11 (Build 27802)')
    expect(formatWindowsVersionLabel('10.0.26120')).toBe('Windows 11 (Build 26120)')
  })

  it('preserves Windows 10 and non-NT version strings', () => {
    expect(formatDevicePlatform('windows', '10.0.19045')).toBe('Windows 10.0.19045')
    expect(formatDevicePlatform('windows', '10.0.19045.5011')).toBe('Windows 10.0.19045.5011')
    expect(formatDevicePlatform('windows', '11')).toBe('Windows 11')
    expect(formatDevicePlatform('windows', null)).toBe('Windows')
  })

  it('formats non-Windows platforms cleanly', () => {
    expect(formatDevicePlatform('macos', '26.6.2')).toBe('macOS 26.6.2')
    expect(formatDevicePlatform('android', '17')).toBe('Android 17')
    expect(formatDevicePlatform('ios', '18.3')).toBe('iOS 18.3')
    expect(formatDevicePlatform('linux', '24.04')).toBe('Linux 24.04')
    expect(formatDevicePlatform(null, '1.0')).toBeNull()
  })
})
