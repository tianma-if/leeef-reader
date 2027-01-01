import { APP_VERSION, LINKS, SUPPORTED_FORMATS } from '@/data/site'
import { LOCALE_META, localePath, pickLocale, type Locale } from '@/i18n/utils'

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
      alternateName: ['Leeef Reader 电子书阅读器', 'Leeef Reader 電子書閱讀器', 'Leeef Reader 電子書籍リーダー', 'Leeef'],
      url: `${siteOrigin}/`,
      inLanguage: ['en', 'zh-CN', 'zh-TW', 'ja', 'de', 'es', 'fr', 'pt-BR'],
      publisher: { '@id': `${siteOrigin}/#organization` },
    },
  ]
}

export function buildSoftwareApplication(locale: Locale, siteOrigin = SITE_ORIGIN) {
  const htmlLang = LOCALE_META[locale].htmlLang
  const alternateName = pickLocale(locale, {
    en: 'Leeef Ebook Reader',
    zh: 'Leeef Reader 本地电子书阅读器',
    'zh-tw': 'Leeef Reader 本機電子書閱讀器',
    ja: 'Leeef Reader ローカル電子書籍リーダー',
    de: 'Leeef E-Book-Reader',
    es: 'Leeef Reader Lector de E-Books',
    fr: 'Leeef Reader Liseuse locale',
    'pt-br': 'Leeef Reader Leitor de E-Books Local',
  })
  const description = pickLocale(locale, {
    en: 'Open-source, cross-platform local ebook reader for EPUB, PDF, TXT, MOBI, AZW3, and FB2 with private-cloud E2EE S3/WebDAV sync and a native local MCP server.',
    zh: '开源跨平台本地电子书阅读器，支持 EPUB、PDF、TXT、MOBI、AZW3、FB2，内置 S3/WebDAV 端到端加密私有云同步与桌面端原生本机 MCP 服务。',
    'zh-tw': '開源跨平台本機電子書閱讀器，支援 EPUB、PDF、TXT、MOBI、AZW3、FB2，內建 S3/WebDAV 端對端加密私有雲同步與桌面端原生本機 MCP 服務。',
    ja: 'EPUB・PDF・TXT・MOBI・AZW3・FB2 に対応したオープンソースのクロスプラットフォーム電子書籍リーダー。S3 / WebDAV によるエンドツーエンド暗号化プライベートクラウド同期とデスクトップ内蔵ネイティブ MCP サーバーを搭載。',
    de: 'Open-Source, plattformübergreifender lokaler E-Book-Reader für EPUB, PDF, TXT, MOBI, AZW3 und FB2 mit Ende-zu-Ende-verschlüsselter Private-Cloud-Synchronisierung (S3/WebDAV) und nativem lokalem MCP-Server.',
    es: 'Lector de libros electrónicos local, multiplataforma y de código abierto para EPUB, PDF, TXT, MOBI, AZW3 y FB2 con sincronización cifrada de extremo a extremo en nube privada (S3/WebDAV) y servidor MCP local nativo.',
    fr: 'Liseuse locale open-source multiplateforme pour EPUB, PDF, TXT, MOBI, AZW3 et FB2 avec synchronisation cloud privé chiffrée de bout en bout (S3/WebDAV) et serveur MCP local natif.',
    'pt-br': 'Leitor de e-books local, multiplataforma e de código aberto para EPUB, PDF, TXT, MOBI, AZW3 e FB2 com sincronização criptografada de ponta a ponta em nuvem privada (S3/WebDAV) e servidor MCP local nativo.',
  })
  const featureList = pickLocale(locale, {
    en: [
      `Offline reading for ${SUPPORTED_FORMATS.join(', ')} with mobile PDF reflow and margin cropping`,
      'Zero-account end-to-end encrypted multi-device sync via Cloudflare R2, AWS S3, MinIO, NAS, or WebDAV',
      'Built-in local desktop MCP server for Claude Code, Codex, Antigravity, and Cursor',
      '8 UI languages, live Simplified/Traditional Chinese conversion, quote cards, and 16-week reading heatmap',
      'Real-time chapter-outlined excerpt and reading-stats sync to EdgeEver, Notion, and Obsidian',
    ],
    zh: [
      `支持 ${SUPPORTED_FORMATS.join(' / ')} 本地离线阅读与 PDF 移动端重排`,
      '零账号私有云端到端加密多端同步（Cloudflare R2、AWS S3、MinIO、NAS、WebDAV）',
      '桌面端内置本机 MCP Server，一键接入 Claude Code、Codex、Antigravity',
      '支持 8 种界面语言、简繁实时转换、书摘导出与 16 周阅读热力图',
      '支持按书按章实时同步书摘与阅读统计至 EdgeEver、Notion、Obsidian',
    ],
    'zh-tw': [
      `支援 ${SUPPORTED_FORMATS.join(' / ')} 本機離線閱讀與行動端 PDF 重排`,
      '零帳號私有雲端對端加密多端同步（Cloudflare R2、AWS S3、MinIO、NAS、WebDAV）',
      '桌面端內建本機 MCP Server，一鍵接入 Claude Code、Codex、Antigravity',
      '支援 8 種介面語言、簡繁即時轉換、書摘匯出與 16 週閱讀熱力圖',
      '支援按書按章即時同步書摘與閱讀統計至 EdgeEver、Notion、Obsidian',
    ],
    ja: [
      `${SUPPORTED_FORMATS.join(' / ')} のローカルオフライン読書とモバイル PDF リフロー・余白自動トリミング`,
      'アカウント不要のエンドツーエンド暗号化マルチデバイス同期（Cloudflare R2・AWS S3・MinIO・NAS・WebDAV）',
      'Claude Code・Codex・Antigravity・Cursor と連携できるデスクトップ内蔵ローカル MCP サーバー',
      '8 言語 UI、簡体字・繁体字リアルタイム変換、引用カード出力、16 週間読書ヒートマップ',
      'EdgeEver・Notion・Obsidian への書籍・章別ハイライト＆読書統計リアルタイム同期',
    ],
    de: [
      `Offline-Lesen für ${SUPPORTED_FORMATS.join(', ')} mit mobilem PDF-Reflow und automatischem Randzuschnitt`,
      'Kontolose, Ende-zu-Ende-verschlüsselte Multi-Geräte-Synchronisierung über Cloudflare R2, AWS S3, MinIO, NAS oder WebDAV',
      'Integrierter lokaler Desktop-MCP-Server für Claude Code, Codex, Antigravity und Cursor',
      '8 UI-Sprachen, Live-Konvertierung Chinesisch (Kurz-/Langzeichen), Zitatkarten und 16-Wochen-Lese-Heatmap',
      'Kapitelweise Echtzeit-Synchronisierung von Auszügen und Lesestatistiken mit EdgeEver, Notion und Obsidian',
    ],
    es: [
      `Lectura sin conexión para ${SUPPORTED_FORMATS.join(', ')} con reflujo de PDF móvil y recorte automático de márgenes`,
      'Sincronización multidispositivo cifrada de extremo a extremo sin cuenta mediante Cloudflare R2, AWS S3, MinIO, NAS o WebDAV',
      'Servidor MCP local nativo en escritorio para Claude Code, Codex, Antigravity y Cursor',
      '8 idiomas de interfaz, conversión instantánea de chino simplificado/tradicional, tarjetas de citas y mapa de calor de 16 semanas',
      'Sincronización en tiempo real de extractos por libro y capítulo con EdgeEver, Notion y Obsidian',
    ],
    fr: [
      `Lecture hors ligne pour ${SUPPORTED_FORMATS.join(', ')} avec reflot PDF mobile et recadrage automatique des marges`,
      'Synchronisation multi-appareils chiffrée de bout en bout sans compte via Cloudflare R2, AWS S3, MinIO, NAS ou WebDAV',
      'Serveur MCP local natif sur ordinateur pour Claude Code, Codex, Antigravity et Cursor',
      '8 langues d’interface, conversion chinois simplifié/traditionnel en direct, cartes de citations et carte de chaleur sur 16 semaines',
      'Synchronisation temps réel des extraits et statistiques par livre et chapitre vers EdgeEver, Notion et Obsidian',
    ],
    'pt-br': [
      `Leitura offline para ${SUPPORTED_FORMATS.join(', ')} com reflow de PDF no celular e recorte automático de margens`,
      'Sincronização multidispositivo com criptografia de ponta a ponta sem conta via Cloudflare R2, AWS S3, MinIO, NAS ou WebDAV',
      'Servidor MCP local nativo no desktop para Claude Code, Codex, Antigravity e Cursor',
      '8 idiomas de interface, conversão ao vivo de chinês simplificado/tradicional, cartões de citações e mapa de calor de 16 semanas',
      'Sincronização em tempo real de destaques e estatísticas por livro e capítulo com EdgeEver, Notion e Obsidian',
    ],
  })

  return {
    '@type': 'SoftwareApplication',
    '@id': `${siteOrigin}/#app`,
    name: 'Leeef Reader',
    alternateName,
    description,
    applicationCategory: 'UtilitiesApplication',
    applicationSubCategory: 'Ebook Reader',
    operatingSystem: 'macOS, Windows, Linux, Android, iOS, iPadOS',
    softwareVersion: APP_VERSION,
    license: 'https://www.gnu.org/licenses/agpl-3.0.en.html',
    isAccessibleForFree: true,
    inLanguage: htmlLang,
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
    featureList,
  }
}

export function buildBreadcrumbList(
  locale: Locale,
  pageTitle: string,
  route: string,
  siteOrigin = SITE_ORIGIN,
) {
  const homeLabel = pickLocale(locale, {
    en: 'Home',
    zh: '首页',
    'zh-tw': '首頁',
    ja: 'ホーム',
    de: 'Startseite',
    es: 'Inicio',
    fr: 'Accueil',
    'pt-br': 'Início',
  })
  return {
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: homeLabel,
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
    inLanguage: LOCALE_META[options.locale].htmlLang,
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
    inLanguage: LOCALE_META[options.locale].htmlLang,
    image: `${siteOrigin}/og-image.jpg`,
    step: options.steps.map((s, idx) => ({
      '@type': 'HowToStep',
      position: idx + 1,
      name: s.name,
      text: s.text,
    })),
  }
}
