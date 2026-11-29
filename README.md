<div align="center">
  <h1>
    <img src="assets/brand/leeef-reader-logo.png" alt="Leeef Reader logo" width="48" align="absmiddle" /> Leeef Reader
  </h1>
  <p>
    <b>Open-source, offline-first cross-platform ebook reader. Smooth finger-following page turns, encrypted sync on your own cloud, bring-your-own AI, EdgeEver excerpt sync &amp; native MCP — no account required.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/leeef-reader/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/leeef-reader?style=social" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/network/members"><img src="https://img.shields.io/github/forks/tianma-if/leeef-reader?style=social" alt="GitHub Forks" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases"><img src="https://img.shields.io/github/downloads/tianma-if/leeef-reader/total?style=social&amp;logo=github&amp;label=Release%20Downloads" alt="GitHub Release Downloads" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="https://img.shields.io/github/v/release/tianma-if/leeef-reader?style=social" alt="Latest Release" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-blue.svg" alt="License: AGPL v3" /></a>
    <a href="#sponsor"><img src="https://img.shields.io/badge/Sponsor-Afdian-ea4aaa?logo=github-sponsors" alt="Sponsor Leeef Reader" /></a>
  </p>
  <p>
    <a href="README.zh-CN.md">简体中文</a> | <b>English</b>
  </p>
  <p>
    <a href="#downloads">📥 Downloads</a> &nbsp;|&nbsp;
    <a href="#features">✨ Features</a> &nbsp;|&nbsp;
    <a href="#ai-mcp">🤖 AI, MCP &amp; EdgeEver</a> &nbsp;|&nbsp;
    <a href="#sync-backup">🔄 Sync &amp; Backup</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ Developer Guide</a> &nbsp;|&nbsp;
    <a href="#community">💬 Community</a>
  </p>
</div>

Leeef Reader is a local-first ebook reader built for people who want their library, progress, and notes to stay on their own devices. Import your books and start reading right away with no Leeef account. Whenever you want multi-device sync, AI reading assistance, or knowledge-base workflows, plug in your own cloud storage, AI model, [EdgeEver](https://github.com/tianma-if/edgeever) workspace, or local AI agents via MCP.

> 💡 **Your Books Stay on Your Device**<br>
> No mandatory sign-in, no official cloud lock-in, no ads. Your books, shelves, highlights, and reading progress stay locally on your device—and optional cloud storage or AI keys remain entirely under your control.

> ⭐ If Leeef Reader is useful to you, consider giving it a Star. Your support helps more readers discover an open, local-first ebook reader.

## Why Leeef

Leeef Reader is built around three simple ideas for long-term reading:

- **Your library belongs to you**: Import your EPUB, PDF, TXT, MOBI, AZW3, and FB2 files and start reading with no account and no vendor lock-in. When you want multi-device sync, connect your own S3 or WebDAV storage with end-to-end encryption.
- **Pure, tactile reading**: No feeds, rankings, or ads competing for your attention—just clean typography, curated fonts, distraction-free themes, smooth finger-following page turns on mobile, and clean Chinese TXT support out of the box.
- **Reading that connects to your knowledge workflow**: Highlight and take notes effortlessly, ask your own AI model to explain or summarize any passage, sync book excerpts straight into EdgeEver, and open up your local library to AI agents via native MCP.

## Screenshots

<p align="center">
  <img src="store-assets/screenshots/android/01-library-zh-CN.jpg" alt="Leeef library with shelves, tags, and book covers" width="220" />
  &nbsp;
  <img src="store-assets/screenshots/android/02-reader-zh-CN.jpg" alt="Leeef paginated reader with chapter text" width="220" />
  &nbsp;
  <img src="store-assets/screenshots/android/03-notes-zh-CN.jpg" alt="Leeef notes with excerpts and bookmarks" width="220" />
</p>

<a id="downloads"></a>
## Downloads

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/macos.svg" alt="Download Leeef Reader for macOS" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/windows.svg" alt="Download the Leeef Reader Windows Preview" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/android.svg" alt="Download the Leeef Reader Android APK" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="assets/readme/platforms/google-play.svg" alt="Get Leeef Reader on Google Play" width="40" height="40" /></a>
</p>

- **macOS**: Signed and notarized universal installer (DMG / ZIP) on [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Windows (Preview)**: Unsigned x64 installer on [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest). Windows SmartScreen may show a warning because the preview build is not Authenticode-signed; download only from this repository and do not disable SmartScreen to install it.
- **Android**: Signed APK on [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest), or install via [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader).
- **iOS**: Distributed via App Store Connect (not attached to GitHub Releases).

> Upgrading from the legacy Flutter app? It does not auto-update or auto-migrate libraries to the new client.

<a id="features"></a>
## Feature Matrix & Capabilities

A calm, distraction-free reading workspace connecting immersive reading, personal notes, and AI workflows:

| Module | Core Capabilities & Features |
| :--- | :--- |
| **Library & Organization** | • **Six Formats, Offline-First**: Import EPUB, PDF, TXT, MOBI, AZW3, and FB2 locally—no account, no ads, no tracking<br>• **Clean Chinese TXT Support**: Automatically handles common Chinese encodings without garbled text and detects chapters for clean paginated reading<br>• **Shelves, Tags & Metadata**: Nested shelves, tags, search, unread / reading / finished filters, clean default book covers, and cover / metadata editing |
| **Reading Experience** | • **Smooth Finger-Following Page Turns**: Responsive slide paging that follows your finger on mobile, smooth animated paging on desktop, plus continuous scrolling on both<br>• **Curated Fonts & Typography**: Built-in reading fonts (Noto Serif SC, Noto Sans SC, LXGW WenKai, Zhuque Fangsong, Literata, plus publisher & system fonts), adjustable font size, line height, and single / two-column layout<br>• **Themes & Chinese Conversion**: Paper, sepia, and night reading themes synced with app appearance, plus one-click Simplified / Traditional Chinese conversion |
| **Excerpts, Notes & Stats** | • **Highlights, Notes & Bookmarks**: Multi-color highlights, inline annotations, and bookmarks anchored to each book; dedicated Notes view with book sidebar and filters by book, type, and color<br>• **Portable Export**: Export highlights and notes to clean Markdown or plain text<br>• **Reading Stats**: Track total reading time, reading days, finished books, and time spent per book<br>• **Local Recovery History**: Inspect and restore accidentally deleted or overwritten highlights and reading positions |
| **AI & Native MCP** | • **Bring-Your-Own AI**: Connect OpenAI, DeepSeek, OpenRouter, xAI, or any OpenAI-compatible model on desktop for in-app library chat (with confirmation before any library change)<br>• **In-Reader Selection Assistant**: Select any passage while reading to explain, translate, or summarize—with saved per-passage chat history and one-click save to note<br>• **Built-In MCP Server**: Turn on MCP in Settings and copy the connection config so Claude Code, Codex, and other AI agents can search your books, recap progress, and manage your library safely |
| **Sync & Knowledge Flow** | • **Native EdgeEver Excerpt Sync**: Automatically sync highlights and notes per book to your [EdgeEver](https://github.com/tianma-if/edgeever) notebook—grouped by chapter while preserving your own handwritten notes<br>• **Zero-Account Device Pairing**: Pair mobile and desktop over local Wi-Fi so settings and keys arrive on your phone safely without typing secrets on mobile<br>• **Encrypted Own-Cloud Sync**: Sync settings—and optionally books, covers, shelves, tags, highlights, bookmarks, progress, and reading time—via **your own** S3-compatible storage or WebDAV<br>• **Encrypted Backup & Recovery**: Export password-protected library backups and sync recovery packages for peace of mind |

---

<a id="ai-mcp"></a>
## AI, MCP & EdgeEver Integration

### Built-In MCP for AI Agents

Enable MCP in **Settings** and copy the ready-to-use JSON configuration to connect AI clients such as Claude Code, Codex, and Antigravity directly to your local library.

- **Import local ebooks**: Let an agent import local EPUB, TXT, PDF, FB2, MOBI, or AZW3 files with automatic title, author, and cover extraction.
- **Search highlights across books**: Find quotes and notes by keyword, book, color, or date—with desktop links that jump straight to the passage without moving your saved reading position.
- **Pick up where you left off**: Ask your agent for a quick recap of your current book, nearby highlights, and a link to resume reading.
- **Review your reading week**: Summarize reading time, highlights, and notes by book across any date range.
- **Safe by design**: Any action that modifies your library always previews a plan and requires explicit confirmation before applying.

### Bring-Your-Own AI Reading Assistant

- Configure any OpenAI-compatible service on desktop (OpenAI, DeepSeek, OpenRouter, xAI, and similar)—Leeef never sells AI credits or locks you into a single provider.
- Ask questions across your library in the AI tab, or select any passage while reading to explain, translate, summarize, and save insights directly as notes.

### Native EdgeEver Excerpt Sync

Connect Leeef Reader to your self-hosted [EdgeEver](https://github.com/tianma-if/edgeever) workspace to turn reading highlights into lasting knowledge notes automatically:

- **One note per book**: Keeps a single dedicated note per book in your chosen EdgeEver notebook, updating cleanly without duplicates.
- **Ordered & chapter-grouped**: Highlights and annotations are organized by chapter and reading order.
- **Your writing stays untouched**: Synced excerpts live inside a clearly marked section—any personal reflections you write outside it in EdgeEver are always preserved.

For setup details, see [docs/edgeever-excerpt-sync.md](docs/edgeever-excerpt-sync.md).

> 💡 **Workflow Inspiration:**<br>
> Keep your library and credentials on desktop, pair your phone over Wi-Fi for distraction-free reading on the go, let your highlights flow into EdgeEver automatically, and use Claude Code or Codex via MCP whenever you want to search across books or review what you read this week.

---

<a id="sync-backup"></a>
## Data Sovereignty, Sync & Backup

- **Offline & local by default**: Everything stays on your device unless you choose to sync. Leeef has no official cloud subscription and sells neither AI nor storage.
- **Own-cloud encrypted sync**: Connect **your own** S3-compatible bucket or WebDAV server. Pair your phone with your desktop over local Wi-Fi to transfer settings securely (credentials stay off mobile settings forms). Books and reading data sync is end-to-end encrypted and opt-in; lost devices can be revoked anytime. See [docs/trusted-device-sync.md](docs/trusted-device-sync.md).
- **Backup, disaster recovery & undo history**: Export a password-protected library backup (`.leeef-backup`) or a sync recovery package (`.leeef-recovery`, for recovering if all trusted devices are lost). Overwritten or deleted highlights and reading positions are also kept in local history so you can restore them anytime.

---

<a id="developer-guide"></a>
## Developer Guide

### Quick Start

Install [Bun 1.3.14](https://bun.sh/docs/installation) first.

```sh
cd apps/reader
bun install
bun run tauri dev
```

Run Rust / MCP tests:

```sh
cd apps/reader/src-tauri
cargo test --lib
```

Android debug builds must use a **USB physical device** (do not use an emulator). See [docs/tauri-reader.md](docs/tauri-reader.md) for mobile build and signing notes.

### Architecture & Tech Stack

- **App & UI**: Tauri 2, Vite, React, TypeScript, Tailwind CSS v4, and shadcn/ui.
- **Reader Engine**: Vendored [foliate-js](https://github.com/johnfactotum/foliate-js) in the system WebView, with native mobile slide-capture in `native-bridge` ([benchmarks](docs/page-turn-performance.md)).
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
docs                        Architecture, page-turn benchmarks, pairing & sync docs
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

- [EdgeEver](https://github.com/tianma-if/edgeever) — Open-source AI-native note-taking app & personal knowledge base (100% free on Cloudflare or Docker), natively supported for Leeef Reader excerpt sync.

<a id="sponsor"></a>
## Sponsor & Support

Leeef Reader is a free, open-source project. Sustaining cross-platform development across macOS, Windows, Android, and iOS, real-device testing, and code-signing infrastructure takes ongoing effort and resources.

- [Sponsor on Afdian](https://afdian.com/a/tianma-if) — Voluntary support for continued development

## Acknowledgements

- EPUB pagination and format adapters use [foliate-js](https://github.com/johnfactotum/foliate-js), vendored in this repository.
- The app chrome uses [shadcn/ui](https://ui.shadcn.com/) and [Tauri](https://tauri.app/).
- Mobile slide page-turns were independently implemented against the public behavior of contemporary WebView readers.
- Leeef Reader draws inspiration for its interface and interactions from [Readest](https://github.com/readest/readest).
- Thanks to [Anxcye/anx-reader](https://github.com/Anxcye/anx-reader) for inspiration.

## Trademark and Brand Use

The Leeef Reader name, logo, and other brand identifiers distinguish the official project. Forks and modified versions may state that they are based on Leeef Reader, but must not imply official status or mislead users. The open-source license does not grant trademark rights; other uses require prior written permission from the project maintainers.

## Disclaimer

Leeef Reader is an independent open-source application. It is not affiliated with, authorized, sponsored, or endorsed by Amazon, Apple, Google, or any ebook store.

Leeef does not host your library. Content you import is your responsibility. Optional third-party AI, TTS, and object-storage services are operated by those providers under their own terms.

## License

[AGPL-3.0](LICENSE)
