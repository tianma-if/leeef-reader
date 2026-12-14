# Leeef Reader Official Website

Static bilingual (English & Simplified Chinese) official website built with [Astro](https://astro.build/) and Tailwind CSS v4, hosted at **https://leeefreader.org**.

## Local Development

```sh
cd apps/website
bun install
bun run dev
```

Type-check and production build:

```sh
bun run check
bun run build
bun run preview
```

## Automatic Deployment (GitHub Actions)

`.github/workflows/website-deploy.yml` automatically builds and deploys to Cloudflare Workers (`leeefreader.org` & `www.leeefreader.org`) on every push to `main` touching `apps/website/**` or `apps/reader/package.json`, and supports manual `workflow_dispatch`.

Configure these two secrets in GitHub (**Settings → Environments → `website`** or Repository Secrets):

- `CLOUDFLARE_ACCOUNT_ID`: Your Cloudflare Account ID
- `CLOUDFLARE_API_TOKEN`: A Cloudflare API Token with:
  - Account → **Workers Scripts: Edit**
  - Zone (`leeefreader.org`) → **Workers Routes: Edit** (for custom domain bindings)

## Manual Deploy (`leeefreader.org`)

`wrangler.jsonc` is preconfigured for Cloudflare Workers Static Assets (`./dist`) with custom domains `leeefreader.org` and `www.leeefreader.org`:

```sh
cd apps/website
bun run deploy
```
