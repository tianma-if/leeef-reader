import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { generateKeyPairSync, randomBytes, sign, createHash } from 'node:crypto'
import { manifestForAssets, auditManifest, verifyUpdaterSignature, releaseIssuesToClose } from './release-assets.mjs'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const keyId = randomBytes(8)
const publicPacket = Buffer.concat([Buffer.from('Ed'), keyId, publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)])
const encodedPublicKey = Buffer.from(`untrusted comment: test key\n${publicPacket.toString('base64')}\n`).toString('base64')
function signed(payload) {
  const detached = sign(null, createHash('blake2b512').update(payload).digest(), privateKey)
  const packet = Buffer.concat([Buffer.from('ED'), keyId, detached])
  const comment = 'test asset'
  const global = sign(null, Buffer.concat([detached, Buffer.from(comment)]), privateKey)
  return Buffer.from(`untrusted comment: test signature\n${packet.toString('base64')}\ntrusted comment: ${comment}\n${global.toString('base64')}\n`).toString('base64')
}
function fixture(t, names) {
  const directory = mkdtempSync(join(tmpdir(), 'leeef-assets-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  for (const name of names) {
    writeFileSync(join(directory, name), name.endsWith('.sig') ? signed(Buffer.from(`asset-${name.slice(0, -4)}`)) : `asset-${name}`)
  }
  const exe = names.find(name => name.endsWith('windows-x64-setup.exe'))
  if (exe) {
    const hash = createHash('sha256').update(readFileSync(join(directory, exe))).digest('hex')
    writeFileSync(join(directory, 'SHA256SUMS-windows.txt'), `${hash}  ${exe}\n`)
  }
  const appImage = names.find(name => name.endsWith('linux-x64.AppImage'))
  if (appImage) {
    const hash = createHash('sha256').update(readFileSync(join(directory, appImage))).digest('hex')
    writeFileSync(join(directory, 'SHA256SUMS-linux.txt'), `${hash}  ${appImage}\n`)
  }
  return { directory, publicKey: encodedPublicKey, version: '2.7.0', tag: 'v2.7.0', repository: 'tianma-if/leeef-reader', notes: '主要更新\nKey Changes' }
}
const mac = ['.dmg', '.zip', '.app.tar.gz', '.app.tar.gz.sig'].map(ext => `Leeef-Reader-2.7.0-macos-universal${ext}`)
const win = ['.exe', '.exe.sig'].map(ext => `Leeef-Reader-2.7.0-windows-x64-setup${ext}`)
const linux = ['.AppImage', '.AppImage.sig'].map(ext => `Leeef-Reader-2.7.0-linux-x64${ext}`)

test('combined manifest keeps Mac architectures, Windows, and Linux', t => {
  const manifest = manifestForAssets(fixture(t, [...mac, ...win, ...linux]))
  assert.deepEqual(Object.keys(manifest.platforms).sort(), ['darwin-aarch64', 'darwin-x86_64', 'linux-x86_64', 'windows-x86_64'])
  assert.deepEqual(manifest.platforms['darwin-aarch64'], manifest.platforms['darwin-x86_64'])
  assert.match(manifest.platforms['windows-x86_64'].url, /\/v2\.7\.0\/Leeef-Reader-2\.7\.0-windows-x64-setup\.exe$/)
  assert(manifest.platforms['windows-x86_64'].signature.length > 0)
  assert.match(manifest.platforms['linux-x86_64'].url, /\/v2\.7\.0\/Leeef-Reader-2\.7\.0-linux-x64\.AppImage$/)
  assert(manifest.platforms['linux-x86_64'].signature.length > 0)
  auditManifest(structuredClone(manifest), manifest)
})

test('single platform retry preserves other platform entries', t => {
  const options = fixture(t, [...mac, ...win, ...linux])
  for (const required of ['macos', 'windows', 'linux']) {
    assert.equal(Object.keys(manifestForAssets({ ...options, required }).platforms).length, 4)
  }
})

test('all requires Windows and Linux, and partial assets fail even on another platform retry', t => {
  const options = fixture(t, mac)
  assert.throws(() => manifestForAssets(options))
  assert.equal(Object.keys(manifestForAssets({ ...options, required: 'macos' }).platforms).length, 2)
  writeFileSync(join(options.directory, win[0]), 'installer')
  assert.throws(() => manifestForAssets({ ...options, required: 'macos' }))

  const macAndWin = fixture(t, [...mac, ...win])
  assert.throws(() => manifestForAssets(macAndWin))
  assert.equal(Object.keys(manifestForAssets({ ...macAndWin, required: 'windows' }).platforms).length, 3)
  writeFileSync(join(macAndWin.directory, linux[0]), 'appimage')
  assert.throws(() => manifestForAssets({ ...macAndWin, required: 'windows' }))
})

test('single-platform Drafts can be prepared independently for Windows or Linux', t => {
  const winOnly = fixture(t, win)
  assert.deepEqual(Object.keys(manifestForAssets({ ...winOnly, required: 'windows' }).platforms), ['windows-x86_64'])
  const linuxOnly = fixture(t, linux)
  assert.deepEqual(Object.keys(manifestForAssets({ ...linuxOnly, required: 'linux' }).platforms), ['linux-x86_64'])
})

test('rejects empty installer, mismatched version, URL or signature, and dropped platform', t => {
  const options = fixture(t, [...mac, ...win, ...linux])
  const expected = manifestForAssets(options)
  for (const platformKey of ['windows-x86_64', 'linux-x86_64']) {
    for (const field of ['url', 'signature']) {
      const actual = structuredClone(expected)
      actual.platforms[platformKey][field] = 'incorrect'
      assert.throws(() => auditManifest(actual, expected))
    }
  }
  for (const platformKey of ['darwin-aarch64', 'linux-x86_64']) {
    const dropped = structuredClone(expected)
    delete dropped.platforms[platformKey]
    assert.throws(() => auditManifest(dropped, expected))
  }
  assert.throws(() => auditManifest({ ...expected, version: '2.6.0' }, expected))
  assert.throws(() => manifestForAssets({ ...options, tag: 'v2.6.0' }))
  const winChecksumPath = join(options.directory, 'SHA256SUMS-windows.txt')
  writeFileSync(winChecksumPath, `deadbeef  ${win[0]}\n`)
  assert.throws(() => manifestForAssets(options))
  const winHash = createHash('sha256').update(readFileSync(join(options.directory, win[0]))).digest('hex')
  writeFileSync(winChecksumPath, `${winHash}  ${win[0]}\n`)
  const linuxChecksumPath = join(options.directory, 'SHA256SUMS-linux.txt')
  writeFileSync(linuxChecksumPath, `deadbeef  ${linux[0]}\n`)
  assert.throws(() => manifestForAssets(options))
  const linuxHash = createHash('sha256').update(readFileSync(join(options.directory, linux[0]))).digest('hex')
  writeFileSync(linuxChecksumPath, `${linuxHash}  ${linux[0]}\n`)
  writeFileSync(join(options.directory, linux[0]), '')
  assert.throws(() => manifestForAssets(options))
})


test('updater verification rejects tampered payloads, comments and a different client key', () => {
  const payload = Buffer.from('installer')
  const signature = signed(payload)
  verifyUpdaterSignature(payload, signature, encodedPublicKey)
  assert.throws(() => verifyUpdaterSignature(Buffer.from('modified'), signature, encodedPublicKey))
  const commentTampered = Buffer.from(Buffer.from(signature, 'base64').toString().replace('trusted comment: test asset', 'trusted comment: changed')).toString('base64')
  assert.throws(() => verifyUpdaterSignature(payload, commentTampered, encodedPublicKey))
  const differentPacket = Buffer.from(publicPacket)
  differentPacket[2] ^= 1
  const differentKey = Buffer.from(`untrusted comment: different\n${differentPacket.toString('base64')}`).toString('base64')
  assert.throws(() => verifyUpdaterSignature(payload, signature, differentKey))
})

test('preflight validates versions, Draft state and release title', t => {
  const options = fixture(t, [])
  const releasePath = join(options.directory, 'release.json')
  const script = new URL('./release-assets.mjs', import.meta.url)
  const appVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version
  const tag = `v${appVersion}`
  const run = (release, platform = 'all', releaseTag = tag) => {
    writeFileSync(releasePath, JSON.stringify(release))
    return spawnSync(process.execPath, [fileURLToPath(script), 'preflight', releasePath, platform], {
      env: { ...process.env, RELEASE_TAG: releaseTag }, encoding: 'utf8',
    }).status
  }
  const draft = { tag_name: tag, name: tag, draft: true, prerelease: false }
  assert.equal(run(draft), 0)
  assert.notEqual(run({ ...draft, draft: false }), 0)
  assert.notEqual(run({ ...draft, prerelease: true }), 0)
  assert.notEqual(run({ ...draft, name: 'informal title' }), 0)
  assert.notEqual(run(draft, 'all', 'v0.0.0'), 0)
  assert.equal(run({ ...draft, draft: false }, 'appstore-submit'), 0)
  assert.equal(run({ ...draft, draft: false }, 'play-store'), 0)
  assert.equal(run({ ...draft, draft: false }, 'store-assets'), 0)
})

test('releaseIssuesToClose selects current and older release issues only', t => {
  const openIssues = [
    { number: 36, title: 'Release Leeef Reader 2.15.0', body: '<!-- leeef-release:v2.15.0 -->' },
    { number: 42, title: 'Release Leeef Reader 2.20.0', body: '' },
    { number: 43, title: 'Release Leeef Reader 2.21.0', body: '' },
    { number: 44, title: 'Release Leeef Reader 2.22.0', body: '' },
    { number: 45, title: 'Support custom fonts', body: 'Feature request' },
    { number: 46, title: 'Custom release tracker', body: '<!-- leeef-release:v2.19.0 -->' },
  ]
  const notes = '## 主要更新\n\n- 更新\n\n关联 Issue：#43\n\n## Key Changes\n\n- Update\n\nRelated Issue: #43\n'
  const actions = releaseIssuesToClose({ tag: 'v2.21.0', releaseNotes: notes, openIssues })
  assert.deepEqual(actions, [
    { number: 36, reason: 'completed', kind: 'superseded', version: '2.15.0' },
    { number: 42, reason: 'completed', kind: 'superseded', version: '2.20.0' },
    { number: 43, reason: 'completed', kind: 'current', version: '2.21.0' },
    { number: 46, reason: 'completed', kind: 'superseded', version: '2.19.0' },
  ])

  const options = fixture(t, [])
  const issuesPath = join(options.directory, 'open-issues.json')
  const script = new URL('./release-assets.mjs', import.meta.url)
  const appVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version
  const tag = `v${appVersion}`
  writeFileSync(issuesPath, JSON.stringify([
    { number: 99, title: `Release Leeef Reader ${appVersion}`, body: '' },
    { number: 100, title: 'Unrelated bug', body: '' },
  ]))
  const result = spawnSync(process.execPath, [fileURLToPath(script), 'close-issues', issuesPath], {
    env: { ...process.env, RELEASE_TAG: tag, RELEASE_NOTES: `关联 Issue：#99\nRelated Issue: #99` },
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), [
    { number: 99, reason: 'completed', kind: 'current', version: appVersion },
  ])
})
