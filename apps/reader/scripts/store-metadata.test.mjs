import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  extractReleaseNotes,
  formatGooglePlayChangelog,
  prepareAppStoreAssets,
  prepareGooglePlayAssets,
  sanitizeAppStoreReleaseNotes,
} from './store-metadata.mjs'

const SAMPLE_RELEASE_BODY = `## 主要更新

- 优化阅读器目录折叠交互：点击含子目录的父级目录项时直接展开或收起子章节。
- 优化书架返回导航与移动端悬浮菜单边界避让，防止菜单超出屏幕可视范围。
- 修复 Android 端从后台切回前台时可能出现短暂白屏的问题。

关联 Issue：#56, #52, #54

## Key Changes

- Refine table-of-contents parent items to expand or collapse subchapters directly on tap.
- Improve bookshelf back navigation and clamp mobile floating menus within viewport bounds.
- Eliminate a brief blank screen when resuming from the background on Android.

Related Issue: #56, #52, #54
`

test('extracts bilingual release bullets and strips Android-only bullets for App Store', () => {
  const { zhBullets, enBullets } = extractReleaseNotes(SAMPLE_RELEASE_BODY)
  assert.equal(zhBullets.length, 3)
  assert.equal(enBullets.length, 3)

  const zhIos = sanitizeAppStoreReleaseNotes(zhBullets, 'zh-Hans')
  const enIos = sanitizeAppStoreReleaseNotes(enBullets, 'en-US')
  assert(!/Android/i.test(zhIos))
  assert(!/Android/i.test(enIos))
  assert.equal(zhIos.split('\n').length, 2)
  assert.equal(enIos.split('\n').length, 2)

  // Cross-platform bullet mentioning both iOS and Android gets neutralized instead of dropped
  const mixedZh = sanitizeAppStoreReleaseNotes(['- 优化 iOS 与 Android 端的翻页响应速度。'], 'zh-Hans')
  assert.equal(mixedZh, '- 优化 移动端的翻页响应速度。')
  assert(!/Android/i.test(mixedZh))

  // Android-only release falls back cleanly
  const onlyAndroid = sanitizeAppStoreReleaseNotes(['- 修复 Android 返回键问题。'], 'zh-Hans')
  assert.equal(onlyAndroid, '- 稳定性与阅读细节体验优化。')
})

test('formats Google Play changelogs within 500 characters', () => {
  const longBullets = Array.from({ length: 20 }, (_, i) => `- Improvement item number ${i + 1} with detailed user-facing explanation of reading smoothness.`)
  const text = formatGooglePlayChangelog(longBullets, 'en-US', 500)
  assert([...text].length <= 500)
  assert(text.startsWith('• Improvement item number 1'))
})

test('validates real repository App Store metadata across 8 locales and bilingual iPhone/iPad screenshots', (t) => {
  const out = mkdtempSync(join(tmpdir(), 'leeef-appstore-'))
  t.after(() => rmSync(out, { recursive: true, force: true }))

  prepareAppStoreAssets({ outputDir: out, releaseBody: SAMPLE_RELEASE_BODY })

  const allLocales = ['zh-Hans', 'zh-Hant', 'en-US', 'ja', 'de-DE', 'es-ES', 'fr-FR', 'pt-BR']
  const screenshotLocales = new Set(['zh-Hans', 'en-US'])

  for (const locale of allLocales) {
    const metaDir = join(out, 'fastlane/metadata', locale)
    const name = readFileSync(join(metaDir, 'name.txt'), 'utf8').trim()
    const subtitle = readFileSync(join(metaDir, 'subtitle.txt'), 'utf8').trim()
    const desc = readFileSync(join(metaDir, 'description.txt'), 'utf8')
    const keywords = readFileSync(join(metaDir, 'keywords.txt'), 'utf8')
    const promo = readFileSync(join(metaDir, 'promotional_text.txt'), 'utf8')
    const supportUrl = readFileSync(join(metaDir, 'support_url.txt'), 'utf8').trim()
    const marketingUrl = readFileSync(join(metaDir, 'marketing_url.txt'), 'utf8').trim()
    const privacyUrl = readFileSync(join(metaDir, 'privacy_url.txt'), 'utf8').trim()
    const releaseNotes = readFileSync(join(metaDir, 'release_notes.txt'), 'utf8').trim()

    assert.equal(name, 'Leeef Reader')
    assert(subtitle.length > 0 && [...subtitle].length <= 30)
    assert(desc.length > 100 && [...desc].length <= 4000)
    assert(!/Android|Google Play/i.test(desc))
    assert(keywords.trim().length > 10 && [...keywords.trim()].length <= 100)
    assert(promo.trim().length > 10 && [...promo.trim()].length <= 170)
    assert(supportUrl.startsWith('https://'))
    assert(marketingUrl.startsWith('https://'))
    assert(privacyUrl.startsWith('https://'))
    assert(releaseNotes.length > 10 && !/Android|Google Play/i.test(releaseNotes))

    const shotsDir = join(out, 'fastlane/screenshots', locale)
    if (screenshotLocales.has(locale)) {
      const shots = readdirSync(shotsDir).sort()
      assert.deepEqual(shots, [
        '01-library.jpg',
        '02-reader.jpg',
        '03-notes.jpg',
        '04-statistics.jpg',
        '05-settings.jpg',
        'ipad-01-library.jpg',
        'ipad-02-reader.jpg',
        'ipad-03-notes.jpg',
        'ipad-04-statistics.jpg',
        'ipad-05-settings.jpg',
      ])
    } else {
      assert.equal(existsSync(shotsDir), false)
    }
  }
})

test('validates real repository Google Play listings across 8 locales, feature graphics, and 9:16 screenshots', (t) => {
  const out = mkdtempSync(join(tmpdir(), 'leeef-gplay-'))
  t.after(() => rmSync(out, { recursive: true, force: true }))

  prepareGooglePlayAssets({
    outputDir: out,
    releaseBody: SAMPLE_RELEASE_BODY,
    versionCode: 2031001,
  })

  const allLocales = ['zh-CN', 'zh-TW', 'en-US', 'ja-JP', 'de-DE', 'es-ES', 'fr-FR', 'pt-BR']
  const mediaLocales = new Set(['zh-CN', 'en-US'])

  for (const locale of allLocales) {
    const base = join(out, 'metadata/android', locale)
    const title = readFileSync(join(base, 'title.txt'), 'utf8')
    const shortDesc = readFileSync(join(base, 'short_description.txt'), 'utf8')
    const fullDesc = readFileSync(join(base, 'full_description.txt'), 'utf8')
    const changelog = readFileSync(join(base, 'changelogs/2031001.txt'), 'utf8')

    assert.equal(title, 'Leeef Reader')
    assert(!title.endsWith('\n'))
    assert(!shortDesc.includes('\n') && [...shortDesc].length <= 80)
    assert(fullDesc.length > 100 && [...fullDesc].length <= 4000)
    assert(changelog.length > 10 && [...changelog].length <= 500)

    const imagesDir = join(base, 'images')
    if (mediaLocales.has(locale)) {
      const shots = readdirSync(join(imagesDir, 'phoneScreenshots')).sort()
      assert.deepEqual(shots, [
        '01-library.jpg',
        '02-reader.jpg',
        '03-notes.jpg',
        '04-statistics.jpg',
        '05-settings.jpg',
      ])
    } else {
      assert.equal(existsSync(imagesDir), false)
    }
  }
})
