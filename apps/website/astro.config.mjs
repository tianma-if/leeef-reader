import { defineConfig } from 'astro/config'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'

const site = process.env.SITE_URL || 'https://leeefreader.org'

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'always',
  image: {
    service: {
      entrypoint: './src/image-service.mjs',
      config: {
        kernel: 'lanczos3',
      },
    },
  },
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'zh', 'ja', 'de', 'es'],
    routing: {
      prefixDefaultLocale: false,
    },
  },
  integrations: [
    sitemap({
      filter: (page) => !page.endsWith('/404/') && !page.endsWith('/404'),
      lastmod: new Date(),
      i18n: {
        defaultLocale: 'en',
        locales: {
          en: 'en',
          zh: 'zh-CN',
          ja: 'ja',
          de: 'de',
          es: 'es',
        },
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
})
