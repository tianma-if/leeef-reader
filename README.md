<div align="center">
  <img src="assets/brand/leeef-reader-logo.png" alt="Leeef Reader logo" width="64" height="64" />
  <h1>Leeef Reader</h1>
  <p>
    <b>Open-source, cross-platform ebook reader with encrypted private-cloud sync and native MCP—turning your library into an AI-accessible knowledge base.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/leeef-reader/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/leeef-reader?color=eab308&amp;label=Stars" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="https://img.shields.io/github/v/release/tianma-if/leeef-reader?color=16a34a&amp;label=Release" alt="Latest Release" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases"><img src="https://img.shields.io/github/downloads/tianma-if/leeef-reader/total?color=0284c7&amp;label=Downloads" alt="GitHub Release Downloads" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tianma-if/leeef-reader/ci.yml?branch=main&amp;label=CI" alt="CI Status" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-2563eb" alt="License: AGPL v3" /></a>
    <a href="#sponsor"><img src="https://img.shields.io/badge/Sponsor-Leeef_Reader-ea4aaa?logo=github-sponsors" alt="Sponsor &amp; Support" /></a>
  </p>
  <p>
    <b>English</b> | <a href="README.zh-CN.md">简体中文</a> | <a href="docs/i18n/README.zh-TW.md">繁體中文</a> | <a href="docs/i18n/README.ja.md">日本語</a> | <a href="docs/i18n/README.de.md">Deutsch</a> | <a href="docs/i18n/README.es.md">Español</a> | <a href="docs/i18n/README.fr.md">Français</a> | <a href="docs/i18n/README.pt-BR.md">Português (Brasil)</a>
  </p>
  <p>
    <a href="#downloads">📥 Downloads</a> &nbsp;|&nbsp;
    <a href="#reading">📖 Reading Experience</a> &nbsp;|&nbsp;
    <a href="#sync">☁️ Private-Cloud Sync</a> &nbsp;|&nbsp;
    <a href="#ai">🔌 MCP &amp; AI</a> &nbsp;|&nbsp;
    <a href="#setup">⚡ Quick Setup</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ Developer Guide</a> &nbsp;|&nbsp;
    <a href="#community">💬 Community</a>
  </p>
  <p>
    <img src="assets/readme/leeef-reader-hero-en.webp" alt="Leeef Reader mobile reading and desktop bookshelf preview" width="900" />
  </p>
</div>

<a id="downloads"></a>
## Downloads

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/platforms/macos-dark.svg" /><img src="assets/readme/platforms/macos.svg" alt="Download Leeef Reader for macOS" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/windows.svg" alt="Download Leeef Reader for Windows" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/platforms/tux-dark.svg" /><img src="assets/readme/platforms/tux.svg" alt="Download Leeef Reader for Linux (x64 AppImage)" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="assets/readme/platforms/google-play.svg" alt="Get Leeef Reader on Google Play" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/app/id6805425493"><img src="assets/readme/platforms/app-store.svg" alt="Download Leeef Reader on the App Store" width="40" height="40" /></a>
</p>

- **macOS**: Universal installer on [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Windows**: x64 installer on [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Linux**: x64 AppImage on [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) ([Linux usage guide](docs/linux.md)).
- **Android**: Install via [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader).
- **iOS / iPadOS**: Install via the [App Store](https://apps.apple.com/app/id6805425493) (not yet available on the China mainland App Store; use a non-China mainland Apple ID).

---

<a id="why"></a>
## Why Leeef Reader

Leeef Reader is built for heavy, wide-ranging readers who own a **local ebook library**, focusing on three persistent pain points:

- **No platform lock-in for your library**: Commercial subscriptions can sync books, but lock years of ebooks, reading history, and highlights inside a single closed ecosystem. Your library belongs in your own private cloud—zero subscription fees, zero vendor lock-in.
- **A two-way AI knowledge loop**: Reading, at its core, is the process of building a personal knowledge system. With native MCP, external AI agents can both organize and clean up a sprawling library and draw from your books and excerpts as **external knowledge** for writing and decision-making.
- **Structured notes instead of static exports**: Highlights and annotations can automatically sync by book and chapter into browsable outlined notes (real-time sync to [EdgeEver](https://github.com/tianma-if/edgeever), Notion, and Obsidian) for effortless review and reuse.

---

<a id="reading"></a>
## 1. Reading Experience

- **Ultra-smooth page turning**: Powered by GPU compositing and native iOS / Android rendering, supporting interruptible rapid swipes and chapter preloading for stutter-free reading—finger-following slide turns on mobile, animated paging on desktop, plus continuous scrolling.
- **Broad formats & reading essentials**: Supports EPUB, PDF (with **PDF reflow** and margin cropping), TXT, MOBI, AZW3, and FB2; includes curated fonts, paper & dark themes, **E-Ink mode**, Simplified/Traditional Chinese conversion, TTS read-aloud, and UI support for 8 common languages.
- **Excerpts, quote cards & reading stats**: Whole-page pull-down gesture to toggle bookmarks, cross-book excerpt & note search, Markdown / TXT export, shareable quote image cards, and reading statistics (reading time, streaks, active days, and reading habits).

<a id="sync"></a>
## 2. Private-Cloud Multi-Device Sync

- **Zero-account, encrypted own-cloud sync**: Connect your own S3-compatible storage (Cloudflare R2, AWS S3, MinIO, other cloud providers, or your own NAS / VPS) or WebDAV server. Books, covers, progress, excerpts, notes, bookmarks, and shelves are end-to-end encrypted on-device before upload—zero subscription fees or vendor lock-in. At ~5 MB per book, Cloudflare R2's free tier alone holds ~2,000 books with zero egress fees, backed by local version history and encrypted offline recovery packages.
- **Configure once on desktop, sync directly via your cloud**: Same-Wi-Fi discovery or QR pairing is only needed once to transfer cloud, AI, and integration configs to your phone—no manual key entry on mobile. Once paired, desktop and mobile each sync directly with your private cloud (S3 / WebDAV), so your phone stays in sync even when your computer is off; any later model switches, key rotations, or sync updates on desktop are automatically synced encrypted through your cloud storage with no re-pairing ever needed ([design docs (zh-CN)](docs/trusted-device-sync.md)).
- **One-click export, free to come and go**: Desktop supports single-book, batch, and full-library export (`Settings → Data & Backup`) into standard DRM-free ebook files organized by bookshelf with readable filenames, Markdown highlights, and an open `library.json`—easy to migrate to any other reader anytime.
- **Real-time note sync (EdgeEver / Notion / Obsidian)**: Auto-sync excerpts and notes by book and chapter in real time to [EdgeEver](https://github.com/tianma-if/edgeever), Notion, or a local Obsidian vault with structured outlines—updating only the managed excerpt block without overwriting your handwritten prose or backlinks—plus optional reading statistics sync ([connector docs (zh-CN)](docs/note-connectors.md)).

<p align="center">
  <img src="assets/example/sync-notes/edgeever.png" alt="Example of Leeef Reader excerpts auto-synced to EdgeEver, organized by book and chapter with a document outline" width="820" />
  <br />
  <sub>Example 1: Excerpts and notes auto-synced to EdgeEver by book and chapter with a document outline</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/example/sync-notes/notion1.png" alt="Leeef Reader synced to a Notion database with book title, author, excerpt count, rating, and progress columns" width="420" />
      <br />
      <sub>Example 2 (Left): Notion database view with auto-populated metadata &amp; excerpt counts</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/example/sync-notes/notion2.png" alt="Leeef Reader Notion book page showing chapter-grouped excerpts and table of contents outline" width="420" />
      <br />
      <sub>Example 2 (Right): Notion book page with chapter-grouped excerpts &amp; outline</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="assets/example/sync-notes/obsidian.png" alt="Example of Leeef Reader excerpts synced to a local Obsidian vault with YAML frontmatter properties and chapter outline" width="820" />
  <br />
  <sub>Example 3: Excerpts auto-synced to a local Obsidian vault with YAML frontmatter properties (progress, excerpt count, tags) and chapter outline</sub>
</p>

<a id="ai"></a>
## 3. Native MCP & AI

- **Built-in local MCP server**: Enabled automatically on desktop (can be disabled anytime)—copy the connection config in one click to connect Claude Code, Codex, Antigravity, or any MCP-compatible AI agent. Delegate bulk imports, library cleanup, incremental filing, and S3/WebDAV sync setup (mutations require confirmation), or let your agent query full text, excerpts, and reading stats on demand as **external knowledge for writing and decision-making**.
- **Bring-your-own AI model**: Configure any OpenAI-compatible API (OpenAI, DeepSeek, OpenRouter, etc.) once on desktop—auto-synced to mobile—for cross-book Q&A and in-reader passage explanation, translation, and chapter summarization.
- **Remote & cloud access via Tailscale or tunneling**: Supports configurable bind addresses and fixed ports—pair with Tailscale or secure tunneling to expose your local MCP server to remote or cloud agents for seamless access across any device or location.

### MCP Capabilities

| Area | Capabilities |
| --- | --- |
| **Library & Metadata** | List/search books, inspect metadata & library stats; import local ebooks (EPUB / PDF / TXT / MOBI / AZW3 / FB2), edit title/author/description/rating, and soft-delete books. |
| **Full-Text & Search** | Inspect book TOC, read chapters or PDF page ranges (downloads cloud-synced books on demand), and search full text within one book or across locally available books with context snippets. |
| **Bookshelves** | Inspect nested bookshelf trees; create, rename, move, or delete shelves (preserving books), and add, remove, or move books between shelves. |
| **Excerpts & Bookmarks** | List and search excerpts/notes across books with chapter citations and `leeef-reader://` deep links; create, edit, or delete excerpts (auto-syncs to configured Note Connectors) and bookmarks. |
| **Progress, Recaps & Stats** | Query reading progress, spoiler-free recaps up to your saved position (with resume links), streaks, weekday/hourly habits, date-range reviews, and session history; update reading progress. |
| **Private-Cloud Sync** | Inspect sync status & paired devices (credentials redacted), test S3/WebDAV read/write connectivity without saving, configure S3-compatible/WebDAV sync & scope, and trigger sync on demand. |

> Defaults to `127.0.0.1` only (with optional custom bind address and fixed port) with Bearer token auth, exposing both MCP Tools and `leeef://` Resources. Every library or sync-config mutation uses a two-phase confirmation flow (`confirm_write` → `apply_write`) with audit logging; sync credentials are write-only and never returned.

### Example MCP Prompts

- *"Configure multi-device sync using my Cloudflare R2 bucket, test read/write connectivity, and enable full library sync."*
- *"Import the ebooks in `~/Downloads/ebooks`, organize them into bookshelves by topic, and fill in missing descriptions."*
- *"Pull supporting arguments and exact citations from my books and excerpts on long-term compounding decisions to outline an essay."*
- *"Where did I leave off in Walden? Give me a spoiler-free recap up to my current reading position."*
- *"Search all my excerpts for passages about 'living deliberately' and include deep links back to the original pages."*
- *"Review my reading time, active streak, and saved excerpts across books for this month."*

<p align="center">
  <img src="assets/example/ai/ai-manage-library-structure-mcp-connect.png" alt="Connecting Leeef Reader to an external AI agent by pasting the one-click local MCP connection config" width="760" />
  <br />
  <sub>Example 1: Paste the local MCP config to connect your AI agent in one step</sub>
</p>

<p align="center">
  <img src="assets/example/ai/ai-manage-library-structure.png" alt="AI agent inspecting the library and proposing a 2-level topical bookshelf hierarchy tailored to reading preferences" width="760" />
  <br />
  <sub>Example 2: Inspect the library and design a multi-level bookshelf tree tailored to reading preferences</sub>
</p>

<p align="center">
  <img src="assets/example/ai/ai-manager-library-data-cleaning.png" alt="After user confirmation, AI agent cleans up the library: categorizing books, normalizing 106 titles and authors, safely deduplicating 22 redundant copies, and preserving all excerpts and bookmarks" width="760" />
  <br />
  <sub>Example 3: Clean up the library after confirmation—categorize books, normalize titles &amp; authors, and safely deduplicate while preserving all excerpts</sub>
</p>

<p align="center">
  <img src="assets/example/ai/ai-manage-library-book-added.png" alt="Ongoing incremental library maintenance via AI agent: classifying newly added books, cleaning title watermarks, filling missing authors, and removing broken editions" width="760" />
  <br />
  <sub>Example 4: Ongoing maintenance—auto-file new imports, fill missing metadata &amp; remove duplicate or broken editions</sub>
</p>

---

<a id="setup"></a>
## Quick Setup (2-Minute Cross-Device Workflow)

1. **Configure once on desktop** (macOS / Windows / Linux):
   - **Connect your AI Agent (MCP)**: Open `Settings → AI & Integrations → Local MCP Server` and click **Copy Connection Config** to paste into Claude Code, Codex, or Antigravity (your agent can also help provision Cloudflare R2 / S3 or WebDAV and write/test the sync config directly via MCP).
   - **Enable private-cloud sync**: Open `Settings → Multi-Device Sync` (or delegate it to your connected AI agent via MCP), enter your S3-compatible or WebDAV credentials, and set `Sync Scope` to **Settings & Library**.
   - **Optional AI & Note Connectors**: Under `Settings → AI & Integrations`, add any OpenAI-compatible API key and optionally add EdgeEver, Notion, or Obsidian under `Note Connectors`.
2. **Pair your phone with desktop (one-time)**:
   - Same Wi-Fi is only needed for initial pairing: open `Settings → Multi-Device Sync` on both devices and tap **Pair New Device**, select your computer or scan its QR code, and confirm the verification code to receive all encrypted configs—no extra setup on mobile (or use an encrypted offline recovery package across networks).
3. **Sync independently via your private cloud**:
   - Once paired, your phone and computer **each sync directly with your private cloud (S3 / WebDAV)**—so mobile sync works anytime even when your computer is turned off or on a different network. Any future model, key, or preference updates on desktop are automatically pulled by your phone via your private cloud.

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/example/setting/sync-multi-device.png" alt="Leeef Reader Multi-Device Sync settings showing S3-compatible or WebDAV storage and paired devices" width="420" />
      <br />
      <sub>Settings → Multi-Device Sync: private-cloud storage &amp; paired devices</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/example/setting/mcp.png" alt="Leeef Reader AI &amp; Integrations settings showing Local MCP Server one-click JSON config and custom AI model" width="420" />
      <br />
      <sub>Settings → AI &amp; Integrations: Local MCP Server &amp; AI model</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="assets/example/sync-notes/sync-setting.png" alt="Leeef Reader AI &amp; Integrations settings showing OPDS / WebDAV Network Libraries and multi-platform Note Connectors (EdgeEver / Notion / Obsidian)" width="840" />
  <br />
  <sub>Settings → AI &amp; Integrations: Network Libraries (OPDS / WebDAV) &amp; Note Connectors (EdgeEver / Notion / Obsidian)</sub>
</p>

---

<a id="developer-guide"></a>
## Developer Guide

### Quick Start

```sh
cd apps/reader
bun install
bun run fonts:fetch   # Fetch bundled reading fonts on first run
bun run tauri dev
```

Tests: `bun run test` (frontend) and `cargo test --lib` (in `apps/reader/src-tauri`). Android debugging uses **USB physical devices only**; see [docs/tauri-reader.md (zh-CN)](docs/tauri-reader.md) for mobile builds.

### Architecture & Tech Stack

- **App & UI**: Tauri 2, Vite, React 19, TypeScript, Tailwind CSS v4, and shadcn/ui.
- **Reader Engine**: Vendored [foliate-js](https://github.com/johnfactotum/foliate-js) and PDF.js in the system WebView, with native mobile slide-capture in `native-bridge` ([benchmarks (zh-CN)](docs/page-turn-performance.md)).
- **Backend & MCP**: Rust (`apps/reader/src-tauri`) with SQLite (`rusqlite`) and the official Rust MCP SDK (`rmcp`).

<details>
<summary>📁 Expand to view: Project Structure</summary>

```text
apps/reader                 Tauri 2 + Vite + React client
apps/reader/public/vendor/foliate-js
                            Vendored ebook paginator (EPUB / MOBI / AZW3 / FB2 / PDF)
apps/reader/src-tauri       Rust host, SQLite, encrypted sync, EdgeEver sync & MCP
apps/reader/src-tauri/plugins/native-bridge
                            Native mobile page capture & file picker
docs                        Architecture, page-turn benchmarks, pairing & release docs
store-assets                Store listings, privacy policies & screenshots
assets/brand                Logo and brand marks
.github/workflows           CI and multi-platform release workflows
```

</details>

---

<a id="community"></a>
## Community & Feedback

- **Issues & Feature Requests**: [GitHub Issues](https://github.com/tianma-if/leeef-reader/issues)
- **Releases & Changelogs**: [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases)
- **Privacy Policy**: [privacy-policy.en-US.md](store-assets/privacy-policy.en-US.md)

## Related Projects

- [EdgeEver](https://github.com/tianma-if/edgeever) — Open-source AI-native note-taking app & personal knowledge base (100% free on Cloudflare or Docker), natively supported for Leeef Reader book-and-chapter excerpt and reading-stats sync.

## Friendly Links

- [LINUX DO](https://linux.do/) — A community for sharing technology and open-source projects.

<a id="sponsor"></a>
## Sponsor & Support

Leeef Reader is a free, open-source project. Sustaining cross-platform development across macOS, Windows, Linux, Android, and iOS, real-device testing, and code-signing infrastructure takes ongoing effort and resources.

- [Support Leeef Reader](docs/sponsor.md) — Voluntary donation via WeChat Pay or Alipay

## Acknowledgements

- EPUB pagination and format adapters use [foliate-js](https://github.com/johnfactotum/foliate-js), vendored in this repository.
- The app chrome uses [shadcn/ui](https://ui.shadcn.com/) and [Tauri](https://tauri.app/).
- Mobile slide page-turns were independently implemented against the public behavior of contemporary WebView readers.
- Leeef Reader draws inspiration for its interface and interactions from [Readest](https://github.com/readest/readest) and iReader.

## Trademark and Brand Use

The Leeef Reader name, logo, and other brand identifiers distinguish the official project. Forks and modified versions may state that they are based on Leeef Reader, but must not imply official status or mislead users. The open-source license does not grant trademark rights; other uses require prior written permission from the project maintainers.

## Disclaimer

Leeef Reader is a local ebook reader and multi-device sync tool. It does not provide, bundle, or host any book sources or ebook content—please support legitimate editions and ensure you have the right to use the files you import. Books and excerpts shown in documentation or screenshots are for local feature demonstration only; if any content raises copyright or privacy concerns, please contact the maintainers for prompt removal. If you choose to connect third-party services such as AI models or cloud storage, their use and privacy are governed by those providers' own terms.

## License

[AGPL-3.0](LICENSE)
