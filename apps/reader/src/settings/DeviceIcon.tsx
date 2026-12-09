import { useId } from 'react'
import { MonitorSmartphone } from 'lucide-react'
import type { PairedDevice } from '../api'
import { cn } from '@/lib/utils'
import { t, useI18n } from '../i18n'

export type DevicePlatform = 'macos' | 'ios' | 'android' | 'windows' | 'linux' | 'unknown'
export type DeviceIconKind =
  | 'macbook'
  | 'mac-mini'
  | 'imac'
  | 'windows-desktop'
  | 'windows-laptop'
  | 'iphone'
  | 'ipad'
  | 'android-phone'
  | 'android-tablet'
  | 'linux-desktop'
  | 'linux-laptop'
  | 'unknown'

export type DeviceVisual = {
  platform: DevicePlatform
  kind: DeviceIconKind
  label: string
}

const IMAC_MODEL_IDS = new Set(['mac15,4', 'mac15,5', 'mac16,2', 'mac16,3'])
const MAC_MINI_FAMILY_MODEL_IDS = new Set([
  'mac13,1',
  'mac13,2',
  'mac14,3',
  'mac14,8',
  'mac14,12',
  'mac14,13',
  'mac14,14',
  'mac15,14',
  'mac16,9',
  'mac16,10',
  'mac16,11',
])

const IMAC_PATTERN = /imac/i
const MAC_MINI_PATTERN = /(?:mac\s*mini|macmini)/i
const MAC_DESKTOP_BOX_PATTERN = /(?:mac\s*studio|macstudio|mac\s*pro|macpro)/i
const TABLET_PATTERN = /(?:ipad|matepad|mipad|tablet|(?:^|[\s_-])(?:pad|tab)(?:$|[\s\d+_-]))/i
const LAPTOP_PATTERN =
  /(?:laptop|notebook|macbook|thinkpad|ideapad|yoga|zenbook|vivobook|probook|elitebook|spectre|envy|pavilion|surface\s*(?:laptop|book)|xps|latitude|inspiron|gram|matebook|magicbook|redmibook|xiaoxin|blade|zephyrus|rog\s*flow|legion\s*(?:5|7|9|pro|slim))/i

function normalizePlatform(raw?: string | null): DevicePlatform | null {
  const value = raw?.trim().toLowerCase()
  if (!value) return null
  if (value === 'macos' || value === 'darwin' || value === 'osx') return 'macos'
  if (value === 'ios' || value === 'ipados') return 'ios'
  if (value === 'android') return 'android'
  if (value === 'windows' || value === 'win32') return 'windows'
  if (value === 'linux') return 'linux'
  return null
}

function inferPlatform(combined: string): DevicePlatform {
  if (!combined) return 'unknown'
  if (/(?:iphone|ipad|ipados|\bios\b)/i.test(combined)) return 'ios'
  if (
    /(?:macbook|macos|imac|mac\s*mini|macmini|mac\s*studio|macstudio|mac\s*pro|macpro|\bmac\d+,\d+)/i.test(
      combined,
    )
  ) {
    return 'macos'
  }
  if (/(?:windows|win10|win11|\bsurface\b)/i.test(combined)) return 'windows'
  if (
    /(?:android|pixel|redmi|xiaomi|huawei|honor|oneplus|oppo|vivo|realme|iqoo|samsung|galaxy|matepad|mipad)/i.test(
      combined,
    )
  ) {
    return 'android'
  }
  if (/(?:linux|ubuntu|fedora|debian|\barch\b)/i.test(combined)) return 'linux'
  return 'unknown'
}

export function resolveDeviceVisual(
  device: Pick<PairedDevice, 'platform' | 'model' | 'name'>,
): DeviceVisual {
  const model = device.model?.trim() ?? ''
  const name = device.name?.trim() ?? ''
  const normalizedModel = model.toLowerCase()
  const combined = `${model} ${name}`.trim()
  const platform = normalizePlatform(device.platform) ?? inferPlatform(combined)

  if (platform === 'ios') {
    const isTablet = normalizedModel.includes('ipad') || name.toLowerCase().includes('ipad')
    return {
      platform,
      kind: isTablet ? 'ipad' : 'iphone',
      label: isTablet ? 'iPad' : 'iPhone',
    }
  }

  if (platform === 'android') {
    const isTablet = TABLET_PATTERN.test(model) || TABLET_PATTERN.test(name)
    return {
      platform,
      kind: isTablet ? 'android-tablet' : 'android-phone',
      label: isTablet ? t('settings.device.androidTablet') : t('settings.device.androidPhone'),
    }
  }

  if (platform === 'macos') {
    if (IMAC_MODEL_IDS.has(normalizedModel) || IMAC_PATTERN.test(combined)) {
      return { platform, kind: 'imac', label: 'iMac' }
    }
    if (
      MAC_MINI_FAMILY_MODEL_IDS.has(normalizedModel) ||
      MAC_MINI_PATTERN.test(combined) ||
      MAC_DESKTOP_BOX_PATTERN.test(combined)
    ) {
      return {
        platform,
        kind: 'mac-mini',
        label: MAC_DESKTOP_BOX_PATTERN.test(combined) ? t('settings.device.macDesktop') : 'Mac mini',
      }
    }
    return { platform, kind: 'macbook', label: 'MacBook' }
  }

  if (platform === 'windows') {
    const laptop = LAPTOP_PATTERN.test(combined)
    return {
      platform,
      kind: laptop ? 'windows-laptop' : 'windows-desktop',
      label: laptop ? t('settings.device.windowsLaptop') : t('settings.device.windowsDesktop'),
    }
  }

  if (platform === 'linux') {
    const laptop = LAPTOP_PATTERN.test(combined)
    return {
      platform,
      kind: laptop ? 'linux-laptop' : 'linux-desktop',
      label: laptop ? t('settings.device.linuxLaptop') : t('settings.device.linuxDesktop'),
    }
  }

  return {
    platform: 'unknown',
    kind: 'unknown',
    label: t('settings.device.pairedFallback'),
  }
}

function SkeuoDeviceArtwork({ kind }: { kind: Exclude<DeviceIconKind, 'unknown'> }) {
  const uid = useId().replace(/:/g, '')
  const id = (name: string) => `${uid}-${name}`
  const url = (name: string) => `url(#${uid}-${name})`

  return (
    <svg viewBox="0 0 40 40" className="size-10" aria-hidden="true">
      <defs>
        <radialGradient id={id('shadow')} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#000000" stopOpacity="0.24" />
          <stop offset="65%" stopColor="#000000" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={id('alu')} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#c4cad3" />
          <stop offset="18%" stopColor="#eef0f4" />
          <stop offset="50%" stopColor="#dfe3e9" />
          <stop offset="82%" stopColor="#f3f5f8" />
          <stop offset="100%" stopColor="#bac0ca" />
        </linearGradient>

        <linearGradient id={id('aluTop')} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#f9fafc" />
          <stop offset="100%" stopColor="#dce0e6" />
        </linearGradient>

        <linearGradient id={id('aluStand')} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#aeb5c0" />
          <stop offset="45%" stopColor="#e5e8ed" />
          <stop offset="100%" stopColor="#c9cfd8" />
        </linearGradient>

        <linearGradient id={id('darkFrame')} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#5b6170" />
          <stop offset="50%" stopColor="#282c36" />
          <stop offset="100%" stopColor="#464c5a" />
        </linearGradient>

        <linearGradient id={id('titanium')} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#a7a198" />
          <stop offset="45%" stopColor="#5e5b57" />
          <stop offset="100%" stopColor="#8d8880" />
        </linearGradient>

        <linearGradient id={id('sheen')} x1="0%" y1="0%" x2="80%" y2="90%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.26" />
          <stop offset="42%" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="43%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>

        {(kind === 'macbook' || kind === 'imac') && (
          <>
            <linearGradient id={id('macWall')} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1e3a8a" />
              <stop offset="48%" stopColor="#3b82f6" />
              <stop offset="78%" stopColor="#ec4899" />
              <stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
            <radialGradient id={id('macGlow')} cx="72%" cy="68%" r="60%">
              <stop offset="0%" stopColor="#fb923c" stopOpacity="0.85" />
              <stop offset="50%" stopColor="#e879f9" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0" />
            </radialGradient>
          </>
        )}

        {(kind === 'windows-desktop' || kind === 'windows-laptop') && (
          <>
            <linearGradient id={id('winWall')} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#071a3d" />
              <stop offset="55%" stopColor="#0d3272" />
              <stop offset="100%" stopColor="#0a214d" />
            </linearGradient>
            <radialGradient id={id('winBloom')} cx="52%" cy="46%" r="48%">
              <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.95" />
              <stop offset="48%" stopColor="#2563eb" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={id('winPetal')} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.9" />
              <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.65" />
            </linearGradient>
          </>
        )}

        {(kind === 'iphone' || kind === 'ipad') && (
          <linearGradient id={id('iosWall')} x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#1e1b4b" />
            <stop offset="38%" stopColor="#6366f1" />
            <stop offset="72%" stopColor="#f472b6" />
            <stop offset="100%" stopColor="#fbbf24" />
          </linearGradient>
        )}

        {(kind === 'android-phone' || kind === 'android-tablet') && (
          <>
            <linearGradient id={id('andWall')} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#064e3b" />
              <stop offset="45%" stopColor="#10b981" />
              <stop offset="82%" stopColor="#6ee7b7" />
              <stop offset="100%" stopColor="#bef264" />
            </linearGradient>
            <radialGradient id={id('andGlow')} cx="30%" cy="72%" r="60%">
              <stop offset="0%" stopColor="#d9f99d" stopOpacity="0.75" />
              <stop offset="55%" stopColor="#34d399" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#064e3b" stopOpacity="0" />
            </radialGradient>
          </>
        )}

        {(kind === 'linux-desktop' || kind === 'linux-laptop') && (
          <linearGradient id={id('linuxWall')} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#232836" />
            <stop offset="100%" stopColor="#11141c" />
          </linearGradient>
        )}
      </defs>

      {kind === 'mac-mini' && (
        <g>
          <ellipse cx="20" cy="29.6" rx="14.5" ry="2.6" fill={url('shadow')} />
          <path
            d="M9.5 25.5h21v2.1a1.6 1.6 0 0 1-1.6 1.6H11.1a1.6 1.6 0 0 1-1.6-1.6v-2.1Z"
            fill="#2b2f38"
            stroke="#454b59"
            strokeWidth="0.45"
          />
          <path
            d="M8.8 13.5h22.4c1.9 0 3.4 1.1 3.8 2.6l.3 1.2H4.7l.3-1.2c.4-1.5 1.9-2.6 3.8-2.6Z"
            fill={url('aluTop')}
          />
          <rect
            x="4.5"
            y="16"
            width="31"
            height="10.4"
            rx="3.4"
            fill={url('alu')}
            stroke="#9fa6b2"
            strokeWidth="0.65"
          />
          <path d="M7.8 16.5h24.4" stroke="#ffffff" strokeWidth="0.9" strokeOpacity="0.85" strokeLinecap="round" />
          <path d="M7.5 25.6h25" stroke="#8b929f" strokeWidth="0.7" strokeOpacity="0.55" strokeLinecap="round" />
          <rect x="9.3" y="19.6" width="1.25" height="3.2" rx="0.6" fill="#2d3139" />
          <rect x="12.2" y="19.6" width="1.25" height="3.2" rx="0.6" fill="#2d3139" />
          <circle cx="15.8" cy="21.2" r="0.75" fill="#3a3f4a" />
          <circle cx="30.6" cy="21.2" r="0.95" fill="#ffffff" />
          <circle cx="30.6" cy="21.2" r="0.95" fill="#22c55e" fillOpacity="0.2" />
        </g>
      )}

      {kind === 'macbook' && (
        <g>
          <ellipse cx="20" cy="31.2" rx="16.5" ry="2.2" fill={url('shadow')} />
          <rect x="6.5" y="8" width="27" height="18.2" rx="2.4" fill={url('alu')} stroke="#9da4b0" strokeWidth="0.6" />
          <rect x="7.5" y="9" width="25" height="16.2" rx="1.6" fill="#14161b" />
          <rect x="8.6" y="10.1" width="22.8" height="14" rx="0.8" fill={url('macWall')} />
          <rect x="8.6" y="10.1" width="22.8" height="14" rx="0.8" fill={url('macGlow')} />
          <path d="M17.2 10.1h5.6v1.1a.6.6 0 0 1-.6.6h-4.4a.6.6 0 0 1-.6-.6v-1.1Z" fill="#14161b" />
          <rect x="13.5" y="22.2" width="13" height="1.35" rx="0.65" fill="#ffffff" fillOpacity="0.55" />
          <rect x="8.6" y="10.1" width="22.8" height="14" rx="0.8" fill={url('sheen')} />
          <path
            d="M3.2 26.2h33.6c.7 0 1.2.5 1.2 1.2v.4c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2v-.4c0-.7.5-1.2 1.2-1.2Z"
            fill={url('alu')}
            stroke="#9aa1ad"
            strokeWidth="0.6"
          />
          <path d="M16.5 26.3h7c0 .7-.6 1.2-1.3 1.2h-4.4c-.7 0-1.3-.5-1.3-1.2Z" fill="#9ea5b2" />
          <path d="M4.2 29.4h31.6" stroke="#828996" strokeWidth="0.6" strokeOpacity="0.6" strokeLinecap="round" />
        </g>
      )}

      {kind === 'imac' && (
        <g>
          <ellipse cx="20" cy="34.5" rx="11.5" ry="2" fill={url('shadow')} />
          <path d="M16.4 26.5h7.2l.9 6.6H15.5l.9-6.6Z" fill={url('aluStand')} stroke="#9da4b0" strokeWidth="0.5" />
          <rect x="13.2" y="32.6" width="13.6" height="1.5" rx="0.7" fill={url('alu')} stroke="#9da4b0" strokeWidth="0.5" />
          <rect x="4.5" y="5.5" width="31" height="21.5" rx="2.4" fill={url('alu')} stroke="#a3aab5" strokeWidth="0.6" />
          <path d="M5.5 7.2c0-.5.4-.9.9-.9h27.2c.5 0 .9.4.9.9v15.2h-29V7.2Z" fill="#15171c" />
          <rect x="6.6" y="7.4" width="26.8" height="14.2" rx="0.6" fill={url('macWall')} />
          <rect x="6.6" y="7.4" width="26.8" height="14.2" rx="0.6" fill={url('macGlow')} />
          <rect x="13.8" y="19.6" width="12.4" height="1.3" rx="0.65" fill="#ffffff" fillOpacity="0.55" />
          <rect x="6.6" y="7.4" width="26.8" height="14.2" rx="0.6" fill={url('sheen')} />
          <line x1="6" y1="22.8" x2="34" y2="22.8" stroke="#ffffff" strokeWidth="0.6" strokeOpacity="0.7" />
        </g>
      )}

      {kind === 'windows-desktop' && (
        <g>
          <ellipse cx="20" cy="34.5" rx="12" ry="2" fill={url('shadow')} />
          <rect x="18" y="26.5" width="4" height="5.8" fill={url('darkFrame')} stroke="#4b5263" strokeWidth="0.45" />
          <rect x="12.5" y="32" width="15" height="1.9" rx="0.9" fill={url('darkFrame')} stroke="#4b5263" strokeWidth="0.45" />
          <rect x="4.5" y="5.5" width="31" height="21.5" rx="2" fill={url('darkFrame')} stroke="#52596b" strokeWidth="0.55" />
          <rect x="6" y="7" width="28" height="18.2" rx="0.9" fill={url('winWall')} />
          <rect x="6" y="7" width="28" height="18.2" rx="0.9" fill={url('winBloom')} />
          <path
            d="M13 18.2c1.2-5.4 6.2-7.8 11.8-6.4-2.4 2.1-3.4 4.8-1.8 7.5-3.8-.8-7.2-.2-10-1.1Z"
            fill={url('winPetal')}
          />
          <path
            d="M15.8 11.4c3.4-2.2 8.2-1.8 11.4 1.6-3.2 1-5.6 2.8-6.8 5.2-2.6-1.8-4.2-4.2-4.6-6.8Z"
            fill="#93c5fd"
            fillOpacity="0.55"
          />
          <rect x="6" y="23.2" width="28" height="2" rx="0.4" fill="#0f172a" fillOpacity="0.65" />
          <rect x="16.2" y="23.7" width="1.1" height="1.1" rx="0.2" fill="#38bdf8" />
          <rect x="18.1" y="23.7" width="1.1" height="1.1" rx="0.2" fill="#e2e8f0" fillOpacity="0.85" />
          <rect x="20" y="23.7" width="1.1" height="1.1" rx="0.2" fill="#e2e8f0" fillOpacity="0.85" />
          <rect x="21.9" y="23.7" width="1.1" height="1.1" rx="0.2" fill="#e2e8f0" fillOpacity="0.85" />
          <rect x="6" y="7" width="28" height="18.2" rx="0.9" fill={url('sheen')} />
        </g>
      )}

      {kind === 'windows-laptop' && (
        <g>
          <ellipse cx="20" cy="31.2" rx="16.5" ry="2.2" fill={url('shadow')} />
          <rect x="6.5" y="8" width="27" height="18.2" rx="1.8" fill={url('darkFrame')} stroke="#52596b" strokeWidth="0.55" />
          <rect x="7.9" y="9.4" width="24.2" height="15.4" rx="0.8" fill={url('winWall')} />
          <rect x="7.9" y="9.4" width="24.2" height="15.4" rx="0.8" fill={url('winBloom')} />
          <path
            d="M14 19.2c1.1-4.5 5.4-6.5 10.2-5.3-2 1.8-2.9 4-1.5 6.3-3.2-.7-6.2-.2-8.7-1Z"
            fill={url('winPetal')}
          />
          <path
            d="M16.4 13.4c2.9-1.9 7-1.5 9.8 1.4-2.8.8-4.8 2.4-5.9 4.4-2.2-1.5-3.6-3.6-3.9-5.8Z"
            fill="#93c5fd"
            fillOpacity="0.55"
          />
          <rect x="7.9" y="23" width="24.2" height="1.8" rx="0.3" fill="#0f172a" fillOpacity="0.65" />
          <rect x="16.7" y="23.4" width="1" height="1" rx="0.2" fill="#38bdf8" />
          <rect x="18.4" y="23.4" width="1" height="1" rx="0.2" fill="#e2e8f0" fillOpacity="0.85" />
          <rect x="20.1" y="23.4" width="1" height="1" rx="0.2" fill="#e2e8f0" fillOpacity="0.85" />
          <rect x="21.8" y="23.4" width="1" height="1" rx="0.2" fill="#e2e8f0" fillOpacity="0.85" />
          <rect x="7.9" y="9.4" width="24.2" height="15.4" rx="0.8" fill={url('sheen')} />
          <path
            d="M3.2 26.2h33.6c.7 0 1.2.5 1.2 1.1v.5c0 1-.8 1.8-1.8 1.8H3.8c-1 0-1.8-.8-1.8-1.8v-.5c0-.6.5-1.1 1.2-1.1Z"
            fill={url('darkFrame')}
            stroke="#52596b"
            strokeWidth="0.55"
          />
        </g>
      )}

      {kind === 'iphone' && (
        <g>
          <ellipse cx="20" cy="37.2" rx="8.5" ry="1.8" fill={url('shadow')} />
          <rect x="11.2" y="3.5" width="17.6" height="33" rx="4.4" fill={url('titanium')} />
          <rect x="12.2" y="4.5" width="15.6" height="31" rx="3.5" fill="#121317" />
          <rect x="13.2" y="5.5" width="13.6" height="29" rx="2.6" fill={url('iosWall')} />
          <path d="M13.2 21c4.2-3.4 9.2-2.2 13.6-5.8v19.3H13.2V21Z" fill="#fda4af" fillOpacity="0.28" />
          <rect x="17.3" y="6.8" width="5.4" height="1.7" rx="0.85" fill="#0d0e12" />
          <rect x="17.1" y="32.7" width="5.8" height="1" rx="0.5" fill="#ffffff" fillOpacity="0.85" />
          <rect x="13.2" y="5.5" width="13.6" height="29" rx="2.6" fill={url('sheen')} />
        </g>
      )}

      {kind === 'android-phone' && (
        <g>
          <ellipse cx="20" cy="37.2" rx="8.5" ry="1.8" fill={url('shadow')} />
          <rect x="11.6" y="3.5" width="16.8" height="33" rx="2.7" fill={url('darkFrame')} stroke="#555c6e" strokeWidth="0.45" />
          <rect x="12.4" y="4.3" width="15.2" height="31.4" rx="2.1" fill="#101216" />
          <rect x="13.2" y="5.1" width="13.6" height="29.8" rx="1.5" fill={url('andWall')} />
          <rect x="13.2" y="5.1" width="13.6" height="29.8" rx="1.5" fill={url('andGlow')} />
          <path d="M13.2 22.5c3.8-4.2 8.8-1.2 13.6-5.2v17.6H13.2V22.5Z" fill="#065f46" fillOpacity="0.32" />
          <rect x="15.2" y="10.2" width="9.6" height="2.4" rx="1.2" fill="#ecfdf5" fillOpacity="0.75" />
          <circle cx="20" cy="6.8" r="0.95" fill="#0d0f13" />
          <circle cx="15.7" cy="31.3" r="1.05" fill="#ffffff" fillOpacity="0.82" />
          <circle cx="18.6" cy="31.3" r="1.05" fill="#fef08a" fillOpacity="0.88" />
          <circle cx="21.4" cy="31.3" r="1.05" fill="#bae6fd" fillOpacity="0.88" />
          <circle cx="24.3" cy="31.3" r="1.05" fill="#ffffff" fillOpacity="0.82" />
          <rect x="13.2" y="5.1" width="13.6" height="29.8" rx="1.5" fill={url('sheen')} />
        </g>
      )}

      {kind === 'ipad' && (
        <g>
          <ellipse cx="20" cy="36.8" rx="11.5" ry="1.8" fill={url('shadow')} />
          <rect x="7.5" y="4" width="25" height="32" rx="3.4" fill={url('alu')} stroke="#9ca3af" strokeWidth="0.6" />
          <rect x="8.6" y="5.1" width="22.8" height="29.8" rx="2.4" fill="#13151a" />
          <rect x="9.9" y="6.4" width="20.2" height="27.2" rx="1.5" fill={url('iosWall')} />
          <path d="M9.9 19c6-4.5 13-2.5 20.2-7.5v22.1H9.9V19Z" fill="#c084fc" fillOpacity="0.3" />
          <rect x="13.5" y="30.2" width="13" height="1.9" rx="0.95" fill="#ffffff" fillOpacity="0.45" />
          <rect x="16.5" y="32.7" width="7" height="0.8" rx="0.4" fill="#ffffff" fillOpacity="0.85" />
          <rect x="9.9" y="6.4" width="20.2" height="27.2" rx="1.5" fill={url('sheen')} />
        </g>
      )}

      {kind === 'android-tablet' && (
        <g>
          <ellipse cx="20" cy="33.5" rx="14.5" ry="2" fill={url('shadow')} />
          <rect x="4.5" y="7.5" width="31" height="24" rx="2.6" fill={url('darkFrame')} stroke="#555c6e" strokeWidth="0.55" />
          <rect x="5.6" y="8.6" width="28.8" height="21.8" rx="1.9" fill="#101216" />
          <rect x="6.8" y="9.8" width="26.4" height="19.4" rx="1.2" fill={url('andWall')} />
          <rect x="6.8" y="9.8" width="26.4" height="19.4" rx="1.2" fill={url('andGlow')} />
          <path d="M6.8 21.2c7-4 15.5-1.5 26.4-5.4v13.4H6.8v-8Z" fill="#065f46" fillOpacity="0.3" />
          <circle cx="20" cy="11.2" r="0.7" fill="#0d0f13" />
          <rect x="11.5" y="14.2" width="17" height="2.4" rx="1.2" fill="#ecfdf5" fillOpacity="0.72" />
          <circle cx="15.5" cy="26.8" r="1" fill="#ffffff" fillOpacity="0.82" />
          <circle cx="18.5" cy="26.8" r="1" fill="#fef08a" fillOpacity="0.88" />
          <circle cx="21.5" cy="26.8" r="1" fill="#bae6fd" fillOpacity="0.88" />
          <circle cx="24.5" cy="26.8" r="1" fill="#ffffff" fillOpacity="0.82" />
          <rect x="6.8" y="9.8" width="26.4" height="19.4" rx="1.2" fill={url('sheen')} />
        </g>
      )}

      {kind === 'linux-desktop' && (
        <g>
          <ellipse cx="20" cy="34.5" rx="12" ry="2" fill={url('shadow')} />
          <rect x="18" y="26.5" width="4" height="5.8" fill={url('darkFrame')} stroke="#4b5263" strokeWidth="0.45" />
          <rect x="12.5" y="32" width="15" height="1.9" rx="0.9" fill={url('darkFrame')} stroke="#4b5263" strokeWidth="0.45" />
          <rect x="4.5" y="5.5" width="31" height="21.5" rx="2" fill={url('darkFrame')} stroke="#52596b" strokeWidth="0.55" />
          <rect x="6" y="7" width="28" height="18.2" rx="0.9" fill={url('linuxWall')} />
          <path d="m11.5 13 3.2 2.4-3.2 2.4" fill="none" stroke="#f59e0b" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="17" y1="17.8" x2="23.5" y2="17.8" stroke="#34d399" strokeWidth="1.7" strokeLinecap="round" />
          <rect x="6" y="7" width="28" height="18.2" rx="0.9" fill={url('sheen')} />
        </g>
      )}

      {kind === 'linux-laptop' && (
        <g>
          <ellipse cx="20" cy="31.2" rx="16.5" ry="2.2" fill={url('shadow')} />
          <rect x="6.5" y="8" width="27" height="18.2" rx="1.8" fill={url('darkFrame')} stroke="#52596b" strokeWidth="0.55" />
          <rect x="7.9" y="9.4" width="24.2" height="15.4" rx="0.8" fill={url('linuxWall')} />
          <path d="m13 14.5 2.8 2.1-2.8 2.1" fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="18" y1="18.7" x2="23.5" y2="18.7" stroke="#34d399" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="7.9" y="9.4" width="24.2" height="15.4" rx="0.8" fill={url('sheen')} />
          <path
            d="M3.2 26.2h33.6c.7 0 1.2.5 1.2 1.1v.5c0 1-.8 1.8-1.8 1.8H3.8c-1 0-1.8-.8-1.8-1.8v-.5c0-.6.5-1.1 1.2-1.1Z"
            fill={url('darkFrame')}
            stroke="#52596b"
            strokeWidth="0.55"
          />
        </g>
      )}
    </svg>
  )
}

export function DeviceIcon({
  device,
  className,
}: {
  device: Pick<PairedDevice, 'platform' | 'model' | 'name'>
  className?: string
}) {
  useI18n()
  const visual = resolveDeviceVisual(device)

  if (visual.kind === 'unknown') {
    return (
      <div
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-muted-foreground',
          className,
        )}
        title={visual.label}
        aria-label={visual.label}
        role="img"
        data-device-platform={visual.platform}
        data-device-kind={visual.kind}
      >
        <MonitorSmartphone className="size-5" aria-hidden="true" />
      </div>
    )
  }

  return (
    <div
      className={cn('flex size-10 shrink-0 items-center justify-center', className)}
      title={visual.label}
      aria-label={visual.label}
      role="img"
      data-device-platform={visual.platform}
      data-device-kind={visual.kind}
    >
      <SkeuoDeviceArtwork kind={visual.kind} />
    </div>
  )
}
