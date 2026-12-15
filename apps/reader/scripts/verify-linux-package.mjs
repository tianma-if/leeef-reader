import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_MAX_GLIBC = [2, 35]

const REQUIRED_MIME_TYPES = [
  'application/epub+zip',
  'application/x-mobipocket-ebook',
  'application/vnd.amazon.ebook',
  'application/x-fictionbook+xml',
  'x-scheme-handler/leeef-reader',
]

export function assertElfX64Header(headerOutput, label) {
  assert.match(headerOutput, /Class:\s+ELF64/, `${label} must be a 64-bit ELF executable`)
  assert.match(
    headerOutput,
    /Machine:\s+Advanced Micro Devices X86-64/,
    `${label} must target Linux x64`,
  )
}

export function parseGlibcVersions(versionInfoOutput) {
  return [...versionInfoOutput.matchAll(/GLIBC_(\d+)\.(\d+)/g)].map((match) => [
    Number(match[1]),
    Number(match[2]),
  ])
}

export function compareVersions(a, b) {
  if (a[0] !== b[0]) return a[0] - b[0]
  return a[1] - b[1]
}

export function assertGlibcBaseline(versionInfoOutput, label, maximum = DEFAULT_MAX_GLIBC) {
  const versions = parseGlibcVersions(versionInfoOutput)
  assert(versions.length > 0, `${label} must declare its glibc symbol requirements`)
  let highest = versions[0]
  for (const version of versions) {
    if (compareVersions(version, highest) > 0) highest = version
  }
  assert(
    compareVersions(highest, maximum) <= 0,
    `${label} requires glibc ${highest.join('.')}, exceeding the ${maximum.join('.')} baseline`,
  )
  return highest.join('.')
}

export function assertDesktopEntry(content) {
  assert.match(content, /^\[Desktop Entry\]/m, 'Desktop entry must start with [Desktop Entry]')
  assert.match(content, /^Exec=.*leeef_reader/m, 'Desktop entry Exec must launch leeef_reader')
  const mimeMatch = content.match(/^MimeType=(.+)$/m)
  assert(mimeMatch, 'Desktop entry must declare MimeType')
  const mimeTypes = new Set(
    mimeMatch[1]
      .split(';')
      .map((item) => item.trim())
      .filter(Boolean),
  )
  for (const required of REQUIRED_MIME_TYPES) {
    assert(mimeTypes.has(required), `Desktop entry MimeType is missing ${required}`)
  }
}

function runReadelf(args, path, label) {
  const result = spawnSync('readelf', [...args, path], { encoding: 'utf8' })
  assert.equal(
    result.status,
    0,
    `${label} readelf ${args.join(' ')} failed: ${result.stderr || result.stdout}`,
  )
  return result.stdout
}

function assertExecutableFile(path, label) {
  assert(existsSync(path), `${label} is missing: ${path}`)
  const stats = statSync(path)
  assert(stats.isFile() && stats.size > 0, `${label} is empty: ${path}`)
  assert((stats.mode & 0o111) !== 0, `${label} must be executable: ${path}`)
}

export function verifyLinuxPackage({
  binaryPath,
  appImagePath,
  maximumGlibc = DEFAULT_MAX_GLIBC,
}) {
  const resolvedBinary = resolve(binaryPath)
  const resolvedAppImage = resolve(appImagePath)

  assertExecutableFile(resolvedBinary, 'Linux release binary')
  assertElfX64Header(runReadelf(['-h'], resolvedBinary, 'Linux release binary'), 'Linux release binary')
  const binaryMaxGlibc = assertGlibcBaseline(
    runReadelf(['--version-info'], resolvedBinary, 'Linux release binary'),
    'Linux release binary',
    maximumGlibc,
  )

  assertExecutableFile(resolvedAppImage, 'Linux AppImage')
  assertElfX64Header(runReadelf(['-h'], resolvedAppImage, 'Linux AppImage'), 'Linux AppImage')

  const extractDir = mkdtempSync(join(tmpdir(), 'leeef-appimage-verify-'))
  try {
    const extract = spawnSync(resolvedAppImage, ['--appimage-extract'], {
      cwd: extractDir,
      env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: '1' },
      encoding: 'utf8',
    })
    assert.equal(
      extract.status,
      0,
      `Failed to extract AppImage: ${extract.stderr || extract.stdout}`,
    )

    const appDir = join(extractDir, 'squashfs-root')
    assert(existsSync(appDir), 'Extracted AppImage is missing squashfs-root')
    assertExecutableFile(join(appDir, 'AppRun'), 'AppImage AppRun')

    const packagedBinary = join(appDir, 'usr', 'bin', 'leeef_reader')
    assertExecutableFile(packagedBinary, 'Packaged AppImage binary')
    assertElfX64Header(
      runReadelf(['-h'], packagedBinary, 'Packaged AppImage binary'),
      'Packaged AppImage binary',
    )
    const packagedMaxGlibc = assertGlibcBaseline(
      runReadelf(['--version-info'], packagedBinary, 'Packaged AppImage binary'),
      'Packaged AppImage binary',
      maximumGlibc,
    )

    const entries = readdirSync(appDir)
    const desktopFile = entries.find((name) => name.endsWith('.desktop'))
    assert(desktopFile, 'Extracted AppImage is missing a .desktop entry')
    assertDesktopEntry(readFileSync(join(appDir, desktopFile), 'utf8'))

    const hasIcon = existsSync(join(appDir, '.DirIcon')) || entries.some((name) => name.endsWith('.png'))
    assert(hasIcon, 'Extracted AppImage is missing an application icon')

    return {
      ok: true,
      binaryPath: resolvedBinary,
      appImagePath: resolvedAppImage,
      binaryMaxGlibc,
      packagedMaxGlibc,
      desktopFile,
    }
  } finally {
    rmSync(extractDir, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [binaryPath, appImagePath] = process.argv.slice(2)
  assert(binaryPath && appImagePath, 'Usage: node scripts/verify-linux-package.mjs <binary> <appimage>')
  const result = verifyLinuxPackage({ binaryPath, appImagePath })
  process.stdout.write(`${JSON.stringify(result)}\n`)
}
