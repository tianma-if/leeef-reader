import { APP_VERSION, LINKS, SUPPORTED_FORMATS } from '@/data/site'
import { localePath, type Locale } from '@/i18n/utils'

export const SITE_ORIGIN = 'https://leeefreader.org'

export interface FaqItem {
  question: string
  answer: string
}

export function buildOrganizationAndWebsite(siteOrigin = SITE_ORIGIN) {
  return [
    {
      '@type': 'Organization',
      '@id': `${siteOrigin}/#organization`,
      name: 'Leeef Reader',
      legalName: 'Zhengzhou Binggui Network Technology Co., Ltd.',
      url: `${siteOrigin}/`,
      logo: {
        '@type': 'ImageObject',
        url: `${siteOrigin}/brand/leeef-reader-logo.png`,
        width: 512,
        height: 512,
      },
      sameAs: [LINKS.github, LINKS.googlePlay, LINKS.appStore, LINKS.edgeeverSite],
    },
    {
      '@type': 'WebSite',
      '@id': `${siteOrigin}/#website`,
      name: 'Leeef Reader',
      alternateName: ['Leeef Reader 电子书阅读器', 'Leeef'],
      url: `${siteOrigin}/`,
      inLanguage: ['en', 'zh-CN'],
      publisher: { '@id': `${siteOrigin}/#organization` },
    },
  ]
}

export function buildSoftwareApplication(locale: Locale, siteOrigin = SITE_ORIGIN) {
  const isZh = locale === 'zh'
  return {
    '@type': 'SoftwareApplication',
    '@id': `${siteOrigin}/#app`,
    name: 'Leeef Reader',
    alternateName: isZh ? 'Leeef Reader 本地电子书阅读器' : 'Leeef Ebook Reader',
    description: isZh
      ? '开源跨平台本地电子书阅读器，支持 EPUB、PDF、TXT、MOBI、AZW3、FB2，内置 S3/WebDAV 端到端加密私有云同步与桌面端原生本机 MCP 服务。'
      : 'Open-source, cross-platform local ebook reader for EPUB, PDF, TXT, MOBI, AZW3, and FB2 with private-cloud E2EE S3/WebDAV sync and a native local MCP server.',
    applicationCategory: 'UtilitiesApplication',
    applicationSubCategory: 'Ebook Reader',
    operatingSystem: 'macOS, Windows, Android, iOS, iPadOS',
    softwareVersion: APP_VERSION,
    license: 'https://www.gnu.org/licenses/agpl-3.0.en.html',
    isAccessibleForFree: true,
    inLanguage: isZh ? 'zh-CN' : 'en',
    url: `${siteOrigin}${localePath(locale, '/')}`,
    downloadUrl: `${siteOrigin}${localePath(locale, '/download')}`,
    installUrl: LINKS.releasesLatest,
    screenshot: `${siteOrigin}/og-image.jpg`,
    image: `${siteOrigin}/brand/leeef-reader-logo.png`,
    author: { '@id': `${siteOrigin}/#organization` },
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    sameAs: [LINKS.github, LINKS.googlePlay, LINKS.appStore],
    featureList: isZh
      ? [
          `支持 ${SUPPORTED_FORMATS.join(' / ')} 本地离线阅读与 PDF 移动端重排`,
          '零账号私有云端到端加密多端同步（Cloudflare R2、AWS S3、MinIO、NAS、WebDAV）',
          '桌面端内置本机 MCP Server，一键接入 Claude Code、Codex、Antigravity',
          '支持 8 种界面语言、简繁实时转换、书摘导出与 16 周阅读热力图',
          '可选按书按章自动同步书摘至开源笔记 EdgeEver',
        ]
      : [
          `Offline reading for ${SUPPORTED_FORMATS.join(', ')} with mobile PDF reflow and margin cropping`,
          'Zero-account end-to-end encrypted multi-device sync via Cloudflare R2, AWS S3, MinIO, NAS, or WebDAV',
          'Built-in local desktop MCP server for Claude Code, Codex, Antigravity, and Cursor',
          '8 UI languages, live Simplified/Traditional Chinese conversion, quote cards, and 16-week reading heatmap',
          'Optional chapter-outlined excerpt and reading-stats sync to open-source EdgeEver',
        ],
  }
}

export function buildBreadcrumbList(
  locale: Locale,
  pageTitle: string,
  route: string,
  siteOrigin = SITE_ORIGIN,
) {
  const isZh = locale === 'zh'
  return {
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: isZh ? '首页' : 'Home',
        item: `${siteOrigin}${localePath(locale, '/')}`,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: pageTitle,
        item: `${siteOrigin}${localePath(locale, route)}`,
      },
    ],
  }
}

export function buildFaqPage(faqs: readonly FaqItem[]) {
  return {
    '@type': 'FAQPage',
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  }
}

export interface HowToStepInput {
  name: string
  text: string
}

export function buildArticle(options: {
  locale: Locale
  headline: string
  description: string
  route: string
  datePublished?: string
  dateModified?: string
  siteOrigin?: string
}) {
  const siteOrigin = options.siteOrigin || SITE_ORIGIN
  const url = `${siteOrigin}${localePath(options.locale, options.route)}`
  return {
    '@type': 'TechArticle',
    headline: options.headline,
    description: options.description,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    inLanguage: options.locale === 'zh' ? 'zh-CN' : 'en',
    image: `${siteOrigin}/og-image.jpg`,
    datePublished: options.datePublished || '2026-12-14',
    dateModified: options.dateModified || '2026-12-14',
    author: { '@id': `${siteOrigin}/#organization` },
    publisher: { '@id': `${siteOrigin}/#organization` },
  }
}

export function buildHowTo(options: {
  locale: Locale
  name: string
  description: string
  steps: readonly HowToStepInput[]
  siteOrigin?: string
}) {
  const siteOrigin = options.siteOrigin || SITE_ORIGIN
  return {
    '@type': 'HowTo',
    name: options.name,
    description: options.description,
    inLanguage: options.locale === 'zh' ? 'zh-CN' : 'en',
    image: `${siteOrigin}/og-image.jpg`,
    step: options.steps.map((s, idx) => ({
      '@type': 'HowToStep',
      position: idx + 1,
      name: s.name,
      text: s.text,
    })),
  }
}
