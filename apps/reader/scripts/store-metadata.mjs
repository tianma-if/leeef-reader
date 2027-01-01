import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

export function readImageInfo(buffer) {
  assert(Buffer.isBuffer(buffer) && buffer.length >= 24, 'Image file is too small or invalid')

  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    const chunkType = buffer.subarray(12, 16).toString('ascii')
    assert.equal(chunkType, 'IHDR', 'PNG missing IHDR header')
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    const colorType = buffer[25]
    // PNG colorType: 4 = grayscale+alpha, 6 = RGBA
    const hasAlpha = colorType === 4 || colorType === 6
    return { format: 'png', width, height, hasAlpha }
  }

  // JPEG signature: FF D8
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 4 <= buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1
        continue
      }
      while (offset < buffer.length && buffer[offset] === 0xff) offset += 1
      if (offset >= buffer.length) break
      const marker = buffer[offset]
      offset += 1
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        continue
      }
      assert(offset + 2 <= buffer.length, 'Truncated JPEG segment')
      const segmentLength = buffer.readUInt16BE(offset)
      assert(segmentLength >= 2 && offset + segmentLength <= buffer.length, 'Malformed JPEG segment length')
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      if (isSof) {
        assert(segmentLength >= 7, 'Malformed JPEG SOF segment')
        const height = buffer.readUInt16BE(offset + 3)
        const width = buffer.readUInt16BE(offset + 5)
        return { format: 'jpeg', width, height, hasAlpha: false }
      }
      offset += segmentLength
    }
    throw new Error('Could not locate JPEG dimensions')
  }

  throw new Error('Unsupported image format (expected PNG or JPEG)')
}

export function extractReleaseNotes(body) {
  const extract = (start, end) => {
    const match = body.match(new RegExp(`${start}\\s*\\n([\\s\\S]*?)(?=${end})`))
    if (!match) throw new Error(`Missing release-note section: ${start}`)
    const bullets = match[1]
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^-\s+/.test(line))
    if (bullets.length === 0) throw new Error(`Release-note section is empty: ${start}`)
    const notes = bullets.join('\n')
    if ([...notes].length > 4000) throw new Error(`Release notes exceed 4000 characters: ${start}`)
    return bullets
  }

  return {
    zhBullets: extract('## 主要更新', '(?:\\n关联 Issue：|\\n## )'),
    enBullets: extract('## Key Changes', '(?:\\nRelated Issue:|\\n## |$)'),
  }
}

export function sanitizeAppStoreReleaseNotes(bullets, locale) {
  const isZh = locale.startsWith('zh')
  const cleaned = []
  for (const rawLine of bullets) {
    let line = rawLine.trim()
    // Drop bullets that are strictly Android / Google Play only
    const mentionsAndroid = /\bAndroid\b|\bGoogle Play\b|安卓/i.test(line)
    const mentionsIosOrCross = /\biOS\b|\biPad|\biPhone|\bmacOS\b|多端|跨端|移动端|双端/i.test(line)
    if (mentionsAndroid && !mentionsIosOrCross) {
      continue
    }
    if (mentionsAndroid) {
      line = isZh
        ? line
            .replace(/iOS\s*[与和及/、]\s*Android(\s*端)?/gi, '移动端')
            .replace(/Android\s*[与和及/、]\s*iOS(\s*端)?/gi, '移动端')
            .replace(/Android\s*端?/gi, '移动端')
            .replace(/Google\s*Play/gi, '应用商店')
            .replace(/安卓/g, '移动端')
        : line
            .replace(/\biOS\s+and\s+Android\b/gi, 'mobile')
            .replace(/\bAndroid\s+and\s+iOS\b/gi, 'mobile')
            .replace(/\bon\s+Android\b/gi, 'on mobile')
            .replace(/\bAndroid\b/gi, 'mobile')
            .replace(/\bGoogle\s+Play\b/gi, 'the store')
    }
    cleaned.push(line)
  }

  if (cleaned.length === 0) {
    cleaned.push(
      isZh ? '- 稳定性与阅读细节体验优化。' : '- Stability and reading experience improvements.',
    )
  }

  const text = cleaned.join('\n').trim()
  assert([...text].length <= 4000, `App Store release notes exceed 4000 characters (${locale})`)
  assert(!/\bAndroid\b|\bGoogle Play\b/i.test(text), `App Store release notes must not mention Android (${locale})`)
  return text
}

export function formatGooglePlayChangelog(bullets, locale, maxChars = 500) {
  const isZh = locale.startsWith('zh')
  const normalized = bullets.map((line) => line.replace(/^-\s+/, '• ').trim()).filter(Boolean)
  assert(normalized.length > 0, `Empty Google Play changelog (${locale})`)

  const selected = []
  for (const line of normalized) {
    const candidate = [...selected, line].join('\n')
    if ([...candidate].length <= maxChars) {
      selected.push(line)
    } else if (selected.length === 0) {
      const chars = [...line]
      selected.push(`${chars.slice(0, maxChars - 1).join('').trimEnd()}…`)
      break
    } else {
      break
    }
  }

  const fallback = isZh ? '• 稳定性与阅读体验优化。' : '• Stability and reading experience improvements.'
  const result = (selected.join('\n').trim() || fallback)
  assert([...result].length <= maxChars, `Google Play changelog exceeds ${maxChars} chars (${locale})`)
  return result
}

const VALID_IOS_IPHONE_SIZES = new Set([
  '1242x2688',
  '2688x1242',
  '1284x2778',
  '2778x1284',
  '1290x2796',
  '2796x1290',
  '1320x2868',
  '2868x1320',
])

const VALID_IOS_IPAD_SIZES = new Set([
  '2048x2732',
  '2732x2048',
  '2064x2752',
  '2752x2064',
])

function extractMarkdownField(source, label, locale) {
  const match = source.match(new RegExp(`^- ${label}[：:]?\\s*(.+)$`, 'm'))
  if (!match || !match[1].trim()) {
    throw new Error(`Missing metadata field "${label}" (${locale})`)
  }
  return match[1].trim()
}

function extractMarkdownSection(source, heading, locale) {
  const match = source.match(new RegExp(`## ${heading}\\s*\\n([\\s\\S]*?)(?=\\n## |$)`))
  if (!match || !match[1].trim()) {
    throw new Error(`Missing metadata section "## ${heading}" (${locale})`)
  }
  return match[1].trim()
}

export function prepareAppStoreAssets({
  rootDir = repoRoot,
  outputDir,
  releaseBody,
}) {
  assert(outputDir, 'outputDir is required')
  const { zhBullets, enBullets } = extractReleaseNotes(releaseBody)
  const zhNotes = sanitizeAppStoreReleaseNotes(zhBullets, 'zh-Hans')
  const enNotes = sanitizeAppStoreReleaseNotes(enBullets, 'en-US')

  mkdirSync(outputDir, { recursive: true })
  writeFileSync(join(outputDir, 'release-notes-zh-Hans.txt'), `${zhNotes}\n`)
  writeFileSync(join(outputDir, 'release-notes-en-US.txt'), `${enNotes}\n`)

  const locales = [
    {
      locale: 'zh-Hans',
      metadataPath: join(rootDir, 'store-assets/app-store/metadata.zh-CN.md'),
      screenshotsDir: join(rootDir, 'store-assets/screenshots/ios/zh-Hans'),
      nameLabel: 'App 名称',
      subtitleLabel: '副标题',
      keywordsLabel: '关键词',
      promoLabel: '促销文本',
      supportUrlLabel: '支持 URL',
      marketingUrlLabel: '营销 URL',
      privacyUrlLabel: '隐私政策 URL',
      descriptionHeading: '描述',
      releaseNotes: zhNotes,
    },
    {
      locale: 'zh-Hant',
      metadataPath: join(rootDir, 'store-assets/app-store/metadata.zh-TW.md'),
      nameLabel: 'App name',
      subtitleLabel: 'Subtitle',
      keywordsLabel: 'Keywords',
      promoLabel: 'Promotional text',
      supportUrlLabel: 'Support URL',
      marketingUrlLabel: 'Marketing URL',
      privacyUrlLabel: 'Privacy policy URL',
      descriptionHeading: 'Description',
      releaseNotes: enNotes,
    },
    {
      locale: 'en-US',
      metadataPath: join(rootDir, 'store-assets/app-store/metadata.en-US.md'),
      screenshotsDir: join(rootDir, 'store-assets/screenshots/ios/en-US'),
      nameLabel: 'App name',
      subtitleLabel: 'Subtitle',
      keywordsLabel: 'Keywords',
      promoLabel: 'Promotional text',
      supportUrlLabel: 'Support URL',
      marketingUrlLabel: 'Marketing URL',
      privacyUrlLabel: 'Privacy policy URL',
      descriptionHeading: 'Description',
      releaseNotes: enNotes,
    },
    {
      locale: 'ja',
      metadataPath: join(rootDir, 'store-assets/app-store/metadata.ja.md'),
      nameLabel: 'App name',
      subtitleLabel: 'Subtitle',
      keywordsLabel: 'Keywords',
      promoLabel: 'Promotional text',
      supportUrlLabel: 'Support URL',
      marketingUrlLabel: 'Marketing URL',
      privacyUrlLabel: 'Privacy policy URL',
      descriptionHeading: 'Description',
      releaseNotes: enNotes,
    },
    {
      locale: 'de-DE',
      metadataPath: join(rootDir, 'store-assets/app-store/metadata.de-DE.md'),
      nameLabel: 'App name',
      subtitleLabel: 'Subtitle',
      keywordsLabel: 'Keywords',
      promoLabel: 'Promotional text',
      supportUrlLabel: 'Support URL',
      marketingUrlLabel: 'Marketing URL',
      privacyUrlLabel: 'Privacy policy URL',
      descriptionHeading: 'Description',
      releaseNotes: enNotes,
    },
    {
      locale: 'es-ES',
      metadataPath: join(rootDir, 'store-assets/app-store/metadata.es-ES.md'),
      nameLabel: 'App name',
      subtitleLabel: 'Subtitle',
      keywordsLabel: 'Keywords',
      promoLabel: 'Promotional text',
      supportUrlLabel: 'Support URL',
      marketingUrlLabel: 'Marketing URL',
      privacyUrlLabel: 'Privacy policy URL',
      descriptionHeading: 'Description',
      releaseNotes: enNotes,
    },
    {
      locale: 'fr-FR',
      metadataPath: join(rootDir, 'store-assets/app-store/metadata.fr-FR.md'),
      nameLabel: 'App name',
      subtitleLabel: 'Subtitle',
      keywordsLabel: 'Keywords',
      promoLabel: 'Promotional text',
      supportUrlLabel: 'Support URL',
      marketingUrlLabel: 'Marketing URL',
      privacyUrlLabel: 'Privacy policy URL',
      descriptionHeading: 'Description',
      releaseNotes: enNotes,
    },
    {
      locale: 'pt-BR',
      metadataPath: join(rootDir, 'store-assets/app-store/metadata.pt-BR.md'),
      nameLabel: 'App name',
      subtitleLabel: 'Subtitle',
      keywordsLabel: 'Keywords',
      promoLabel: 'Promotional text',
      supportUrlLabel: 'Support URL',
      marketingUrlLabel: 'Marketing URL',
      privacyUrlLabel: 'Privacy policy URL',
      descriptionHeading: 'Description',
      releaseNotes: enNotes,
    },
  ]

  for (const cfg of locales) {
    const source = readFileSync(cfg.metadataPath, 'utf8')
    const name = extractMarkdownField(source, cfg.nameLabel, cfg.locale)
    const subtitle = extractMarkdownField(source, cfg.subtitleLabel, cfg.locale)
    const description = extractMarkdownSection(source, cfg.descriptionHeading, cfg.locale)
    const keywords = extractMarkdownField(source, cfg.keywordsLabel, cfg.locale)
    const promo = extractMarkdownField(source, cfg.promoLabel, cfg.locale)
    const supportUrl = extractMarkdownField(source, cfg.supportUrlLabel, cfg.locale)
    const marketingUrl = extractMarkdownField(source, cfg.marketingUrlLabel, cfg.locale)
    const privacyUrl = extractMarkdownField(source, cfg.privacyUrlLabel, cfg.locale)

    assert(!/[\r\n]/.test(name) && [...name].length <= 30, `App Store name > 30 chars (${cfg.locale})`)
    assert(!/[\r\n]/.test(subtitle) && [...subtitle].length <= 30, `App Store subtitle > 30 chars (${cfg.locale}): length=${[...subtitle].length}`)
    assert([...description].length <= 4000, `App Store description > 4000 chars (${cfg.locale})`)
    assert(!/\bAndroid\b|\bGoogle Play\b/i.test(description), `App Store description mentions Android (${cfg.locale})`)
    assert([...keywords].length <= 100, `App Store keywords > 100 chars (${cfg.locale}): length=${[...keywords].length}`)
    assert([...promo].length <= 170, `App Store promotional text > 170 chars (${cfg.locale}): length=${[...promo].length}`)
    assert(supportUrl.startsWith('https://'), `Invalid App Store support URL (${cfg.locale})`)
    assert(marketingUrl.startsWith('https://'), `Invalid App Store marketing URL (${cfg.locale})`)
    assert(privacyUrl.startsWith('https://'), `Invalid App Store privacy URL (${cfg.locale})`)

    const metaLocaleDir = join(outputDir, 'fastlane/metadata', cfg.locale)
    mkdirSync(metaLocaleDir, { recursive: true })
    writeFileSync(join(metaLocaleDir, 'name.txt'), `${name}\n`)
    writeFileSync(join(metaLocaleDir, 'subtitle.txt'), `${subtitle}\n`)
    writeFileSync(join(metaLocaleDir, 'description.txt'), `${description}\n`)
    writeFileSync(join(metaLocaleDir, 'keywords.txt'), `${keywords}\n`)
    writeFileSync(join(metaLocaleDir, 'promotional_text.txt'), `${promo}\n`)
    writeFileSync(join(metaLocaleDir, 'support_url.txt'), `${supportUrl}\n`)
    writeFileSync(join(metaLocaleDir, 'marketing_url.txt'), `${marketingUrl}\n`)
    writeFileSync(join(metaLocaleDir, 'privacy_url.txt'), `${privacyUrl}\n`)
    writeFileSync(join(metaLocaleDir, 'release_notes.txt'), `${cfg.releaseNotes}\n`)

    if (!cfg.screenshotsDir) {
      continue
    }

    assert(existsSync(cfg.screenshotsDir), `Missing iOS screenshots directory: ${cfg.screenshotsDir}`)
    const files = readdirSync(cfg.screenshotsDir)
      .filter((name) => /\.(jpe?g|png)$/i.test(name))
      .sort()
    assert(files.length > 0, `No iOS screenshots found in ${cfg.screenshotsDir}`)

    const targetShotsDir = join(outputDir, 'fastlane/screenshots', cfg.locale)
    mkdirSync(targetShotsDir, { recursive: true })

    let iphoneCount = 0
    let ipadCount = 0
    for (const file of files) {
      const srcPath = join(cfg.screenshotsDir, file)
      assert(statSync(srcPath).size > 0, `Empty iOS screenshot: ${srcPath}`)
      const info = readImageInfo(readFileSync(srcPath))
      assert.equal(info.hasAlpha, false, `iOS screenshot must not contain alpha channel: ${srcPath}`)
      const key = `${info.width}x${info.height}`
      if (VALID_IOS_IPHONE_SIZES.has(key)) {
        iphoneCount += 1
      } else if (VALID_IOS_IPAD_SIZES.has(key)) {
        assert(!/app_ipad_pro_129|2nd generation/i.test(file), `Ambiguous 2nd-gen iPad filename: ${file}`)
        ipadCount += 1
      } else {
        throw new Error(`Unsupported App Store screenshot resolution ${key} for ${srcPath}`)
      }
      copyFileSync(srcPath, join(targetShotsDir, file))
    }

    assert(iphoneCount >= 2 && iphoneCount <= 10, `Expected 2..10 iPhone screenshots for ${cfg.locale}, got ${iphoneCount}`)
    assert(ipadCount >= 1 && ipadCount <= 10, `Expected 1..10 iPad screenshots for ${cfg.locale}, got ${ipadCount}`)
  }

  return { zhNotes, enNotes }
}

export function prepareGooglePlayAssets({
  rootDir = repoRoot,
  outputDir,
  releaseBody,
  versionCode,
}) {
  assert(outputDir, 'outputDir is required')
  if (versionCode !== undefined && versionCode !== null && String(versionCode) !== '') {
    assert(/^\d+$/.test(String(versionCode)), 'Numeric versionCode is required for Google Play metadata')
  }
  const changelogStem = versionCode ? String(versionCode) : 'default'
  const { zhBullets, enBullets } = extractReleaseNotes(releaseBody)

  const iconPath = join(rootDir, 'store-assets/google-play/app-icon-512.png')
  assert(existsSync(iconPath), `Missing Google Play icon: ${iconPath}`)
  const iconInfo = readImageInfo(readFileSync(iconPath))
  assert.equal(iconInfo.width, 512)
  assert.equal(iconInfo.height, 512)
  assert.equal(iconInfo.hasAlpha, false, 'Google Play icon must not have alpha')

  const locales = [
    {
      locale: 'zh-CN',
      listingPath: join(rootDir, 'store-assets/google-play/listing.zh-CN.md'),
      featureGraphicPath: join(rootDir, 'store-assets/google-play/feature-graphic-1024x500.png'),
      screenshotsDir: join(rootDir, 'store-assets/screenshots/android/zh-CN'),
      titleLabel: '应用名称',
      shortLabel: '简短说明',
      fullHeading: '完整说明',
      bullets: zhBullets,
    },
    {
      locale: 'zh-TW',
      listingPath: join(rootDir, 'store-assets/google-play/listing.zh-TW.md'),
      titleLabel: 'App name',
      shortLabel: 'Short description',
      fullHeading: 'Full Description',
      bullets: enBullets,
    },
    {
      locale: 'en-US',
      listingPath: join(rootDir, 'store-assets/google-play/listing.en-US.md'),
      featureGraphicPath: existsSync(join(rootDir, 'store-assets/google-play/feature-graphic-1024x500.en-US.png'))
        ? join(rootDir, 'store-assets/google-play/feature-graphic-1024x500.en-US.png')
        : join(rootDir, 'store-assets/google-play/feature-graphic-1024x500.png'),
      screenshotsDir: join(rootDir, 'store-assets/screenshots/android/en-US'),
      titleLabel: 'App name',
      shortLabel: 'Short description',
      fullHeading: 'Full Description',
      bullets: enBullets,
    },
    {
      locale: 'ja-JP',
      listingPath: join(rootDir, 'store-assets/google-play/listing.ja-JP.md'),
      titleLabel: 'App name',
      shortLabel: 'Short description',
      fullHeading: 'Full Description',
      bullets: enBullets,
    },
    {
      locale: 'de-DE',
      listingPath: join(rootDir, 'store-assets/google-play/listing.de-DE.md'),
      titleLabel: 'App name',
      shortLabel: 'Short description',
      fullHeading: 'Full Description',
      bullets: enBullets,
    },
    {
      locale: 'es-ES',
      listingPath: join(rootDir, 'store-assets/google-play/listing.es-ES.md'),
      titleLabel: 'App name',
      shortLabel: 'Short description',
      fullHeading: 'Full Description',
      bullets: enBullets,
    },
    {
      locale: 'fr-FR',
      listingPath: join(rootDir, 'store-assets/google-play/listing.fr-FR.md'),
      titleLabel: 'App name',
      shortLabel: 'Short description',
      fullHeading: 'Full Description',
      bullets: enBullets,
    },
    {
      locale: 'pt-BR',
      listingPath: join(rootDir, 'store-assets/google-play/listing.pt-BR.md'),
      titleLabel: 'App name',
      shortLabel: 'Short description',
      fullHeading: 'Full Description',
      bullets: enBullets,
    },
  ]

  const metadataRoot = join(outputDir, 'metadata/android')
  const whatsNewDir = join(outputDir, 'whatsnew')
  mkdirSync(whatsNewDir, { recursive: true })
  for (const cfg of locales) {
    const source = readFileSync(cfg.listingPath, 'utf8')
    const title = extractMarkdownField(source, cfg.titleLabel, cfg.locale)
    const shortDesc = extractMarkdownField(source, cfg.shortLabel, cfg.locale)
    const fullDesc = extractMarkdownSection(source, cfg.fullHeading, cfg.locale)
    const changelog = formatGooglePlayChangelog(cfg.bullets, cfg.locale, 500)

    assert(!/[\r\n]/.test(title) && [...title].length <= 30, `Invalid Google Play title (${cfg.locale})`)
    assert(!/[\r\n]/.test(shortDesc) && [...shortDesc].length <= 80, `Invalid Google Play short description (${cfg.locale}): length=${[...shortDesc].length}`)
    assert([...fullDesc].length <= 4000, `Google Play full description > 4000 chars (${cfg.locale})`)

    const localeDir = join(metadataRoot, cfg.locale)
    const changelogsDir = join(localeDir, 'changelogs')
    mkdirSync(changelogsDir, { recursive: true })

    // Important: Supply reads title.txt and short_description.txt verbatim without .strip!
    writeFileSync(join(localeDir, 'title.txt'), title)
    writeFileSync(join(localeDir, 'short_description.txt'), shortDesc)
    writeFileSync(join(localeDir, 'full_description.txt'), fullDesc)
    writeFileSync(join(changelogsDir, `${changelogStem}.txt`), changelog)
    writeFileSync(join(whatsNewDir, `whatsnew-${cfg.locale}`), changelog)

    if (!cfg.featureGraphicPath || !cfg.screenshotsDir) {
      continue
    }

    const imagesDir = join(localeDir, 'images')
    const phoneShotsDir = join(imagesDir, 'phoneScreenshots')
    mkdirSync(phoneShotsDir, { recursive: true })

    const fgInfo = readImageInfo(readFileSync(cfg.featureGraphicPath))
    assert.equal(fgInfo.width, 1024, `Feature graphic width must be 1024 (${cfg.locale})`)
    assert.equal(fgInfo.height, 500, `Feature graphic height must be 500 (${cfg.locale})`)
    assert.equal(fgInfo.hasAlpha, false, `Feature graphic must not contain alpha (${cfg.locale})`)

    copyFileSync(iconPath, join(imagesDir, `icon${extname(iconPath).toLowerCase()}`))
    copyFileSync(
      cfg.featureGraphicPath,
      join(imagesDir, `featureGraphic${extname(cfg.featureGraphicPath).toLowerCase()}`),
    )

    assert(existsSync(cfg.screenshotsDir), `Missing Android screenshots directory: ${cfg.screenshotsDir}`)
    const files = readdirSync(cfg.screenshotsDir)
      .filter((name) => /\.(jpe?g|png)$/i.test(name))
      .sort()
    assert(files.length >= 2 && files.length <= 8, `Expected 2..8 Android phone screenshots for ${cfg.locale}, got ${files.length}`)

    for (const file of files) {
      const srcPath = join(cfg.screenshotsDir, file)
      assert(statSync(srcPath).size > 0, `Empty Android screenshot: ${srcPath}`)
      const info = readImageInfo(readFileSync(srcPath))
      assert.equal(info.hasAlpha, false, `Android screenshot must not contain alpha: ${srcPath}`)
      const minSide = Math.min(info.width, info.height)
      const maxSide = Math.max(info.width, info.height)
      assert(minSide >= 320 && maxSide <= 3840, `Android screenshot dimensions out of 320..3840 range: ${srcPath}`)
      assert(
        maxSide <= 2 * minSide,
        `Android screenshot ${info.width}x${info.height} violates Google Play 2:1 max aspect ratio: ${srcPath}`,
      )
      copyFileSync(srcPath, join(phoneShotsDir, file))
    }
  }

  return { metadataRoot }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, releaseBodyPath, outputDir, extraArg] = process.argv.slice(2)
  const releaseBody = readFileSync(releaseBodyPath, 'utf8')
  const rootDir = process.env.REPO_ROOT ? resolve(process.env.REPO_ROOT) : repoRoot
  if (command === 'appstore') {
    prepareAppStoreAssets({ rootDir, outputDir: resolve(outputDir), releaseBody })
    console.log(`Prepared App Store metadata and screenshots in ${outputDir}`)
  } else if (command === 'googleplay') {
    const versionCode = extraArg || process.env.ANDROID_VERSION_CODE
    prepareGooglePlayAssets({ rootDir, outputDir: resolve(outputDir), releaseBody, versionCode })
    console.log(`Prepared Google Play metadata and screenshots in ${outputDir} (versionCode=${versionCode})`)
  } else {
    throw new Error(`Unknown command: ${command}`)
  }
}
