const PLATFORM_LABELS: Record<string, string> = {
  macos: 'macOS',
  ios: 'iOS',
  android: 'Android',
  windows: 'Windows',
  linux: 'Linux',
}

const WINDOWS_11_MIN_BUILD = 22_000

const WINDOWS_11_BUILD_RELEASES: Record<number, string> = {
  22_000: '21H2',
  22_621: '22H2',
  22_631: '23H2',
  26_100: '24H2',
  26_200: '25H2',
}

/** Formats Windows NT `10.0.<build>` strings so Windows 11 builds are labeled clearly. */
export function formatWindowsVersionLabel(osVersion: string): string {
  const trimmed = osVersion.trim()
  const match = /^10\.0\.(\d+)(?:\.\d+)?$/.exec(trimmed)
  if (!match) return `Windows ${trimmed}`

  const build = Number(match[1])
  if (!Number.isFinite(build) || build < WINDOWS_11_MIN_BUILD) {
    return `Windows ${trimmed}`
  }

  const release = WINDOWS_11_BUILD_RELEASES[build]
  return release ? `Windows 11 (${release})` : `Windows 11 (Build ${build})`
}

/** Formats a paired device platform and OS version for human-readable UI display. */
export function formatDevicePlatform(
  platform?: string | null,
  osVersion?: string | null,
): string | null {
  const normalized = platform?.trim().toLowerCase()
  if (!normalized) return null

  const label = PLATFORM_LABELS[normalized] ?? platform!.trim()
  const version = osVersion?.trim()
  if (!version) return label
  if (normalized === 'windows') return formatWindowsVersionLabel(version)
  return `${label} ${version}`
}
