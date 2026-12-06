<div align="center">
  <h1>
    <img src="assets/brand/leeef-reader-logo.png" alt="Leeef Reader logo" width="48" align="absmiddle" /> Leeef Reader
  </h1>
  <p>
    <b>Open-source, cross-platform ebook reader with private-cloud E2EE sync and native MCP—turning your library into an AI-accessible knowledge base.</b>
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
    <a href="#reading">📖 Reading Experience</a> &nbsp;|&nbsp;
    <a href="#sync">☁️ Private-Cloud Sync</a> &nbsp;|&nbsp;
    <a href="#ai">🔌 MCP &amp; AI</a> &nbsp;|&nbsp;
    <a href="#setup">⚡ Quick Setup</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ Developer Guide</a> &nbsp;|&nbsp;
    <a href="#community">💬 Community</a>
  </p>
  <p>
    <img src="assets/readme/leeef-reader-hero-en.webp" alt="Leeef Reader bookshelf of classics and a phone-sized preview of highlighted passages from Walden" width="900" />
  </p>
</div>

<a id="downloads"></a>
## Downloads

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/macos.svg" alt="Download Leeef Reader for macOS" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/windows.svg" alt="Download the Leeef Reader Windows Preview" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/android.svg" alt="Download the Leeef Reader Android APK" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="assets/readme/platforms/google-play.svg" alt="Get Leeef Reader on Google Play" width="40" height="40" /></a>
</p>

- **macOS**: Signed and notarized universal installer (DMG / ZIP) on [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Windows (Preview)**: Unsigned x64 installer (SmartScreen may warn) on [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Android**: Signed APK on [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest), or install via [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader).
- **iOS**: Install via the [App Store](https://apps.apple.com/app/id6805425493).

---

<a id="reading"></a>
## 1. Reading Experience

- **Ultra-smooth page turning**: Powered by GPU compositing and native iOS/Android rendering, supporting interruptible rapid swipes and chapter preloading for stutter-free reading—with finger-following slide turns on mobile, animated paging on desktop, plus continuous scrolling.
- **Typography & Chinese text**: Built-in reading fonts (Noto Serif SC, Noto Sans SC, LXGW WenKai, Zhuque Fangsong, Literata) and Simplified / Traditional Chinese conversion; Chinese TXT auto-detects encoding and chapters.
- **Broad format support**: Supports EPUB, PDF, TXT, MOBI, AZW3, and FB2.

<a id="sync"></a>
## 2. Private-Cloud Multi-Device Sync

- **Own-cloud sync**: Connect your own S3-compatible bucket or WebDAV server for end-to-end encrypted sync of books, progress, and highlights.
- **LAN pairing**: Pair desktop and mobile over local Wi-Fi to transfer settings without typing keys on mobile ([docs](docs/trusted-device-sync.md)).
- **EdgeEver sync**: Auto-sync highlights and notes by book and chapter to [EdgeEver](https://github.com/tianma-if/edgeever) without overwriting your own notes ([docs](docs/edgeever-excerpt-sync.md)).

<p align="center">
  <img src="assets/example/sync-edgeever-notes.png" alt="Example of Leeef Reader highlights auto-synced to EdgeEver, organized by book and chapter with a document outline" width="820" />
  <br />
  <sub>Example: Highlights and notes auto-synced from Leeef Reader to EdgeEver by book and chapter</sub>
</p>

<a id="ai"></a>
## 3. Native MCP & AI

- **Built-in MCP**: Enabled automatically on desktop—copy the connection config from Settings to connect Claude Code, Codex, Antigravity, and other agents to manage your bookshelves, bulk-import books, and read your library metadata, book text, and highlights on demand as a personal external knowledge base (mutations require confirmation; can be disabled anytime).
- **Bring-your-own model**: Configure any OpenAI-compatible model once on desktop (auto-synced to mobile after pairing) for cross-book Q&A and in-reader passage explanation, translation, and summarization.

---

<a id="setup"></a>
## Quick Setup & Desktop–Mobile Sync

Leeef Reader is designed around **"configure once on desktop, auto-sync to mobile"**—no official account to register, and no typing long API keys on a phone screen. In about two minutes, you can unlock the complete multi-device reading and AI workflow:

1. **Configure once on desktop** (macOS / Windows):
   - **Local MCP Server (enabled by default on desktop)**: Open `Settings → AI & Integrations → Local MCP Service` and click **Copy Connection Config** to hand it straight to Claude Code, Codex, Antigravity, or any MCP-compatible AI agent (you can disable it anytime). Once connected, your agent can take over tedious chores—bulk-importing/migrating local ebooks, managing bookshelves, and cleaning up metadata (all writes require confirmation)—and query your books, text, and highlights on demand as an external knowledge base. Your agent can also help provision and configure Cloudflare R2 / S3 or WebDAV if you're new to them.
   - **Cloud Sync**: Open `Settings → Multi-Device Sync`, connect your own S3-compatible storage (such as Cloudflare R2, AWS S3, or MinIO) or WebDAV server, and set the sync scope to **Settings & Library**.
   - **AI & Knowledge Base (optional)**: Open `Settings → AI & Integrations` to add any OpenAI-compatible API (OpenAI, DeepSeek, OpenRouter, etc.) for the built-in AI assistant, and optionally connect [EdgeEver](https://github.com/tianma-if/edgeever) for automatic excerpt sync.
2. **Pair your phone with desktop**:
   - On the same Wi-Fi, open `Settings → Multi-Device Sync → Pair New Device` on both devices, select your computer from nearby devices or scan its QR code, and confirm the verification code (if LAN discovery is restricted, you can transfer via an encrypted `.leeef-recovery` file instead).
3. **Automatic ongoing config sync after pairing**:
   - As soon as pairing completes, your cloud storage credentials, AI model settings, EdgeEver integration, and reading preferences arrive on your phone encrypted—ready to use with zero manual entry.
   - **No re-pairing ever needed**: Whenever you later switch AI models, rotate an API key, change your EdgeEver notebook, or adjust sync options on desktop, the changes are end-to-end encrypted and written to your cloud storage. Your phone **automatically pulls and applies them** on launch, foreground, reconnect, or periodic sync—even when your computer is offline or on another network (see [Trusted Device & Settings Sync](docs/trusted-device-sync.md)).

**Why it's worth setting up:**

- **Delegate chores to your AI Agent & turn your bookshelf into an external knowledge base (MCP)**: Desktop runs the local MCP server out of the box—drop its config into your AI agent to hand off bulk book imports/migrations, bookshelf management, metadata cleanup, and even S3 / WebDAV setup help (with confirmation before any write). Whenever you're researching, writing, or asking questions, your agent can read your bookshelf metadata, book text, and saved highlights on demand—plus generate spoiler-safe progress recaps and periodic reading reviews.
- **Seamless cross-device reading**: Books, covers, highlights, notes, bookmarks, and reading progress stay end-to-end encrypted and synced automatically—import on desktop, pick up on your phone right where you left off, with zero subscription fees or vendor lock-in.
- **Effortless AI & note-taking on every device**: Configure your keys once on desktop and enjoy cross-book Q&A plus in-reader explanation, translation, and summarization on mobile too—while every highlight and note flows into EdgeEver organized by book and chapter.
- **Full data ownership & peace of mind**: Every book and credential is encrypted on-device before reaching your own S3 / WebDAV storage, backed by local version history for accidental edits or deletes and encrypted offline recovery packages when switching devices.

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

Leeef Reader is a local reading app and does not provide or host any book content—please make sure you have the right to use the files you import. If you choose to connect third-party services such as AI models or cloud storage, their use and privacy are governed by those providers' own terms.

## License

[AGPL-3.0](LICENSE)
