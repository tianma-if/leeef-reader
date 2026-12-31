import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, statSync, existsSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, createPublicKey, verify } from 'node:crypto'

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const updaterPublicKey = () => JSON.parse(readFileSync(join(appRoot, 'src-tauri/tauri.conf.json'))).plugins.updater.pubkey

// Tauri wraps Minisign public keys and signatures in an outer base64 layer.
// Verify the payload and trusted comment, including the fixed client key ID.
export function verifyUpdaterSignature(payload, signature, publicKey) {
  const keyText = Buffer.from(publicKey, 'base64').toString('utf8').trim().split(/\r?\n/)
  const sigText = Buffer.from(signature, 'base64').toString('utf8').trim().split(/\r?\n/)
  assert.equal(keyText.length, 2, 'Malformed updater public key')
  assert.equal(sigText.length, 4, 'Malformed updater signature')
  const key = Buffer.from(keyText[1], 'base64')
  const packet = Buffer.from(sigText[1], 'base64')
  const globalSignature = Buffer.from(sigText[3], 'base64')
  assert.equal(key.length, 42)
  assert.equal(packet.length, 74)
  assert.equal(globalSignature.length, 64)
  assert.equal(key.subarray(0, 2).toString(), 'Ed')
  assert.deepEqual(packet.subarray(2, 10), key.subarray(2, 10), 'Updater signing key does not match client public key')
  assert(sigText[2].startsWith('trusted comment: '))
  const algorithm = packet.subarray(0, 2).toString()
  assert(['Ed', 'ED'].includes(algorithm), 'Unsupported updater signature algorithm')
  const message = algorithm === 'ED' ? createHash('blake2b512').update(payload).digest() : payload
  const edKey = createPublicKey({
    key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key.subarray(10)]),
    format: 'der', type: 'spki',
  })
  const detached = packet.subarray(10)
  assert(verify(null, message, edKey, detached), 'Updater payload signature is invalid')
  assert(verify(null, Buffer.concat([detached, Buffer.from(sigText[2].slice(17))]), edKey, globalSignature), 'Updater trusted comment signature is invalid')
}

export function releaseVersion(tag, root = appRoot) {
  const version = JSON.parse(readFileSync(join(root, 'package.json'))).version
  assert.match(version, /^\d+\.\d+\.\d+$/)
  assert.equal(tag, `v${version}`, 'Release tag must match package.json')
  assert.equal(JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'))).version, version)
  const cargo = readFileSync(join(root, 'src-tauri/Cargo.toml'), 'utf8')
  assert.equal(cargo.match(/^version = "([^"]+)"/m)?.[1], version)
  return version
}

// Build from the assets actually attached to this release. This also preserves
// the other desktop platforms when only one platform is rebuilt in a Draft.
export function manifestForAssets({ directory, version, tag, repository, notes, required = 'all', publicKey = updaterPublicKey() }) {
  assert.equal(tag, `v${version}`)
  assert.match(repository, /^[\w.-]+\/[\w.-]+$/)
  assert(['all', 'macos', 'windows', 'linux'].includes(required))
  const platforms = {}
  const nonempty = (name) => {
    assert(statSync(join(directory, name)).size > 0, `Empty asset: ${name}`)
  }
  const asset = (name) => {
    nonempty(name)
    nonempty(`${name}.sig`)
    const signature = readFileSync(join(directory, `${name}.sig`), 'utf8').trim()
    assert(signature.length > 0)
    verifyUpdaterSignature(readFileSync(join(directory, name)), signature, publicKey)
    return { url: `https://github.com/${repository}/releases/download/${tag}/${name}`, signature }
  }
  const verifyChecksum = (checksumFile, assetName, label) => {
    const checksum = readFileSync(join(directory, checksumFile), 'utf8').trim()
    const hash = createHash('sha256').update(readFileSync(join(directory, assetName))).digest('hex')
    assert.equal(checksum, `${hash}  ${assetName}`, `${label} SHA-256 manifest does not match the installer`)
  }
  const mac = `Leeef-Reader-${version}-macos-universal`
  const win = `Leeef-Reader-${version}-windows-x64-setup.exe`
  const linux = `Leeef-Reader-${version}-linux-x64.AppImage`
  const hasMac = [`.dmg`, `.zip`, `.app.tar.gz`, `.app.tar.gz.sig`].some(ext => existsSync(join(directory, mac + ext)))
  const hasWin = [win, `${win}.sig`, 'SHA256SUMS-windows.txt'].some(name => existsSync(join(directory, name)))
  const hasLinux = [linux, `${linux}.sig`, 'SHA256SUMS-linux.txt'].some(name => existsSync(join(directory, name)))
  if (required === 'all' || required === 'macos' || hasMac) {
    nonempty(`${mac}.dmg`)
    nonempty(`${mac}.zip`)
    platforms['darwin-aarch64'] = platforms['darwin-x86_64'] = asset(`${mac}.app.tar.gz`)
  }
  if (required === 'all' || required === 'windows' || hasWin) {
    platforms['windows-x86_64'] = asset(win)
    verifyChecksum('SHA256SUMS-windows.txt', win, 'Windows')
  }
  if (required === 'all' || required === 'linux' || hasLinux) {
    platforms['linux-x86_64'] = asset(linux)
    verifyChecksum('SHA256SUMS-linux.txt', linux, 'Linux')
  }
  return { version, notes, pub_date: new Date().toISOString(), platforms }
}

export function auditManifest(actual, expected) {
  assert.equal(actual.version, expected.version)
  assert.deepEqual(actual.platforms, expected.platforms, 'Updater URLs and signatures must match release assets')
}

export const AWAITING_RELEASE_LABEL = 'awaiting-release'

function parseSemver(version) {
  const match = version?.match(/^(\d+)\.(\d+)\.(\d+)$/)
  return match ? match.slice(1).map(Number) : null
}

function compareSemver(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

function issueReleaseVersion(issue) {
  const titleMatch = issue.title?.trim().match(/^Release Leeef Reader (\d+\.\d+\.\d+)$/i)
  if (titleMatch) return titleMatch[1]
  const bodyMatch = issue.body?.match(/<!--\s*leeef-release:v(\d+\.\d+\.\d+)\s*-->/i)
  return bodyMatch?.[1] ?? null
}

export function parseReferencedIssueNumbers(releaseNotes = '') {
  const referenced = new Set()
  for (const match of releaseNotes.matchAll(/(?:^|\r?\n)\s*(?:关联\s*Issues?\s*[：:]|Related\s+Issues?\s*:)\s*([^\r\n]+)/gi)) {
    for (const numMatch of match[1].matchAll(/#([1-9]\d*)/g)) {
      const number = Number(numMatch[1])
      if (Number.isSafeInteger(number)) referenced.add(number)
    }
  }
  return [...referenced]
}

export function detectIssueLanguage(issue) {
  const text = `${issue?.title ?? ''}\n${issue?.body ?? ''}`
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
  const cjkCount = (text.match(/\p{Script=Han}/gu) ?? []).length
  const latinWordCount = (text.match(/[A-Za-z]{2,}/g) ?? []).length
  return cjkCount >= 4 && cjkCount > latinWordCount ? 'zh' : 'en'
}

export function issueReleaseComment({ tag, url, language = 'en' }) {
  const marker = `<!-- leeef-release-issue:${tag} -->`
  return `${marker}\n${language === 'zh'
    ? `本问题已在 [${tag}](${url}) 发布，发布后的必要审计已通过。`
    : `Released in [${tag}](${url}). Required post-publication audits passed.`}`
}

function hasLabel(issue, targetName) {
  return Array.isArray(issue?.labels) &&
    issue.labels.some((label) => (typeof label === 'string' ? label : label?.name) === targetName)
}

function hasReleaseBacklink(issue, tag) {
  if (!Array.isArray(issue?.comments)) return false
  const marker = `<!-- leeef-release-issue:${tag} -->`
  const tagUrlPart = `/releases/tag/${tag}`
  return issue.comments.some((comment) => {
    const body = typeof comment === 'string' ? comment : (comment?.body ?? '')
    return body.includes(marker) || body.includes(tagUrlPart)
  })
}

function isPullRequest(issue) {
  return Boolean(issue?.pull_request) || /\/pull\/\d+$/.test(issue?.url ?? '')
}

function isClosedIssue(issue) {
  return typeof issue?.state === 'string' && issue.state.toLowerCase() === 'closed'
}

export function releaseIssuesToClose({ tag, releaseNotes = '', openIssues = [] }) {
  assert.match(tag, /^v\d+\.\d+\.\d+$/, 'Release tag must be vX.Y.Z')
  const currentVersion = tag.slice(1)
  const currentSemver = parseSemver(currentVersion)
  const referenced = new Set(parseReferencedIssueNumbers(releaseNotes))
  const actions = []
  const seen = new Set()
  for (const issue of openIssues) {
    if (!issue || isPullRequest(issue)) continue
    const number = Number(issue.number)
    if (!Number.isInteger(number) || number <= 0 || seen.has(number)) continue
    const closed = isClosedIssue(issue)
    const removeAwaitingRelease = hasLabel(issue, AWAITING_RELEASE_LABEL)
    const version = issueReleaseVersion(issue)
    if (version === currentVersion) {
      seen.add(number)
      if (closed && !removeAwaitingRelease) continue
      const action = { number, reason: 'completed', kind: 'current', version: currentVersion }
      if (closed) action.close = false
      if (removeAwaitingRelease) action.removeAwaitingRelease = true
      actions.push(action)
      continue
    }
    const semver = parseSemver(version)
    if (semver && compareSemver(semver, currentSemver) < 0) {
      seen.add(number)
      if (closed && !removeAwaitingRelease) continue
      const action = { number, reason: 'completed', kind: 'superseded', version }
      if (closed) action.close = false
      if (removeAwaitingRelease) action.removeAwaitingRelease = true
      actions.push(action)
      continue
    }
    if (!version && referenced.has(number)) {
      seen.add(number)
      const language = detectIssueLanguage(issue)
      const skipComment = hasReleaseBacklink(issue, tag)
      if (closed && skipComment && !removeAwaitingRelease) continue
      const action = { number, reason: 'completed', kind: 'resolved', version: currentVersion, language }
      if (closed) action.close = false
      if (skipComment) action.skipComment = true
      if (removeAwaitingRelease) action.removeAwaitingRelease = true
      actions.push(action)
    }
  }
  return actions.sort((a, b) => a.number - b.number)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, directory, required = 'all'] = process.argv.slice(2)
  if (command === 'referenced-issues') {
    console.log(JSON.stringify(parseReferencedIssueNumbers(process.env.RELEASE_NOTES ?? '')))
  } else if (command === 'issue-comment') {
    assert(process.env.RELEASE_TAG, 'RELEASE_TAG is required')
    assert(process.env.RELEASE_URL, 'RELEASE_URL is required')
    console.log(issueReleaseComment({
      tag: process.env.RELEASE_TAG,
      url: process.env.RELEASE_URL,
      language: process.env.ISSUE_LANG === 'zh' ? 'zh' : 'en',
    }))
  } else {
    const version = releaseVersion(process.env.RELEASE_TAG)
    if (command === 'preflight') {
      const release = JSON.parse(readFileSync(directory, 'utf8'))
      assert.equal(release.tag_name, process.env.RELEASE_TAG)
      assert.equal(release.name, process.env.RELEASE_TAG, 'Release title must be vX.Y.Z')
      if (!['appstore-submit', 'play-store', 'store-assets'].includes(required)) {
        assert.equal(release.draft, true, 'Builds may only upload to a Draft Release')
      }
      assert.equal(release.prerelease, false)
      console.log(`Validated Draft ${release.tag_name}`)
    } else if (command === 'close-issues') {
      const openIssues = JSON.parse(readFileSync(directory, 'utf8'))
      const actions = releaseIssuesToClose({
        tag: process.env.RELEASE_TAG,
        releaseNotes: process.env.RELEASE_NOTES ?? '',
        openIssues,
      })
      console.log(JSON.stringify(actions))
    } else {
      assert(['generate', 'audit'].includes(command))
      const manifest = manifestForAssets({
        directory, version, tag: process.env.RELEASE_TAG,
        repository: process.env.GITHUB_REPOSITORY,
        notes: process.env.RELEASE_NOTES ?? '', required,
      })
      const target = join(directory, 'latest.json')
      if (command === 'generate') writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`)
      else auditManifest(JSON.parse(readFileSync(target, 'utf8')), manifest)
      console.log(`${command}: ${Object.keys(manifest.platforms).join(', ')}`)
    }
  }
}
