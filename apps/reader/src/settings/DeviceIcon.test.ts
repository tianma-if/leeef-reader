import { describe, expect, it } from 'vitest'
import { resolveDeviceVisual } from './DeviceIcon'

describe('resolveDeviceVisual', () => {
  it('distinguishes iPhone and Android phones', () => {
    expect(
      resolveDeviceVisual({
        platform: 'ios',
        model: 'iPhone17,1',
        name: 'tianma的iPhone',
      }),
    ).toEqual({
      platform: 'ios',
      kind: 'iphone',
      label: 'iPhone',
    })

    expect(
      resolveDeviceVisual({
        platform: 'android',
        model: '24094RAD4C',
        name: 'Redmi Note 14 Pro+',
      }),
    ).toEqual({
      platform: 'android',
      kind: 'android-phone',
      label: 'Android 手机',
    })
  })

  it('distinguishes iPad and Android tablets', () => {
    expect(
      resolveDeviceVisual({
        platform: 'ios',
        model: 'iPad14,5',
        name: 'iPad Pro',
      }),
    ).toEqual({
      platform: 'ios',
      kind: 'ipad',
      label: 'iPad',
    })

    expect(
      resolveDeviceVisual({
        platform: 'android',
        model: 'Xiaomi Pad 7',
        name: 'Xiaomi Pad 7',
      }),
    ).toEqual({
      platform: 'android',
      kind: 'android-tablet',
      label: 'Android 平板',
    })
  })

  it('distinguishes Mac mini, iMac, MacBook, and Windows PCs/laptops', () => {
    expect(
      resolveDeviceVisual({
        platform: 'macos',
        model: 'Mac16,11',
        name: 'tianma的Mac mini',
      }),
    ).toEqual({
      platform: 'macos',
      kind: 'mac-mini',
      label: 'Mac mini',
    })

    expect(
      resolveDeviceVisual({
        platform: 'macos',
        model: 'Mac16,3',
        name: '我的 iMac',
      }),
    ).toEqual({
      platform: 'macos',
      kind: 'imac',
      label: 'iMac',
    })

    expect(
      resolveDeviceVisual({
        platform: 'macos',
        model: 'Mac15,12',
        name: 'tianma的MacBook Air',
      }),
    ).toEqual({
      platform: 'macos',
      kind: 'macbook',
      label: 'MacBook',
    })

    expect(
      resolveDeviceVisual({
        platform: 'windows',
        model: null,
        name: 'DESKTOP-9K2V1A',
      }),
    ).toEqual({
      platform: 'windows',
      kind: 'windows-desktop',
      label: 'Windows 电脑',
    })

    expect(
      resolveDeviceVisual({
        platform: 'windows',
        model: 'ThinkPad X1 Carbon',
        name: 'Work-PC',
      }),
    ).toEqual({
      platform: 'windows',
      kind: 'windows-laptop',
      label: 'Windows 笔记本',
    })
  })

  it('infers device icon for legacy records without explicit platform metadata', () => {
    expect(
      resolveDeviceVisual({
        platform: null,
        model: 'iPhone17,1',
        name: '我的手机',
      }),
    ).toMatchObject({ platform: 'ios', kind: 'iphone' })

    expect(
      resolveDeviceVisual({
        platform: null,
        model: 'MacBookPro18,3',
        name: 'Studio',
      }),
    ).toMatchObject({ platform: 'macos', kind: 'macbook' })

    expect(
      resolveDeviceVisual({
        platform: null,
        model: null,
        name: '未知设备',
      }),
    ).toEqual({
      platform: 'unknown',
      kind: 'unknown',
      label: '已配对设备',
    })
  })
})
