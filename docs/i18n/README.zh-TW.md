<div align="center">
  <img src="../../assets/brand/leeef-reader-logo.png" alt="Leeef Reader Logo" width="64" height="64" />
  <h1>Leeef Reader</h1>
  <p>
    <b>開源跨平台電子書閱讀器：私有雲端到端多裝置同步，原生 MCP 讓你的書庫成為外部 AI 可管理、可檢索的知識庫。</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/leeef-reader/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/leeef-reader?color=eab308&amp;label=Stars" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="https://img.shields.io/github/v/release/tianma-if/leeef-reader?color=16a34a&amp;label=Release" alt="最新版本" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases"><img src="https://img.shields.io/github/downloads/tianma-if/leeef-reader/total?color=0284c7&amp;label=Downloads" alt="GitHub Release 下載次數" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tianma-if/leeef-reader/ci.yml?branch=main&amp;label=CI" alt="CI 狀態" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-2563eb" alt="License: AGPL v3" /></a>
    <a href="#sponsor"><img src="https://img.shields.io/badge/Sponsor-%E6%94%AF%E6%8C%81%E5%B0%88%E6%A1%88-ea4aaa?logo=github-sponsors" alt="贊助與支持" /></a>
  </p>
  <p>
    <a href="../../README.md">English</a> | <a href="../../README.zh-CN.md">简体中文</a> | <b>繁體中文</b> | <a href="README.ja.md">日本語</a> | <a href="README.de.md">Deutsch</a> | <a href="README.es.md">Español</a> | <a href="README.fr.md">Français</a> | <a href="README.pt-BR.md">Português (Brasil)</a>
  </p>
  <p>
    <a href="#downloads">📥 客戶端下載</a> &nbsp;|&nbsp;
    <a href="#reading">📖 閱讀體驗</a> &nbsp;|&nbsp;
    <a href="#sync">☁️ 私有雲同步</a> &nbsp;|&nbsp;
    <a href="#ai">🔌 MCP 與 AI</a> &nbsp;|&nbsp;
    <a href="#setup">⚡ 快速設定</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ 開發者指南</a> &nbsp;|&nbsp;
    <a href="#wechat-group"><img src="../../assets/readme/community/wechat.svg" alt="WeChat" width="16" height="16" align="absmiddle" /> 微信交流群</a>
  </p>
  <p>
    <img src="../../assets/readme/leeef-reader-hero-zh-CN.webp" alt="Leeef Reader 手機端閱讀頁與桌面端書架實機預覽" width="900" />
  </p>
</div>

<a id="downloads"></a>
## 客戶端下載

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/macos-dark.svg" /><img src="../../assets/readme/platforms/macos.svg" alt="下載 macOS 客戶端" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="下載 Windows 客戶端" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/tux-dark.svg" /><img src="../../assets/readme/platforms/tux.svg" alt="下載 Linux x64 AppImage 客戶端" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="../../assets/readme/platforms/google-play.svg" alt="在 Google Play 取得 Leeef Reader" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/app/id6805425493"><img src="../../assets/readme/platforms/app-store.svg" alt="在 App Store 下載 Leeef Reader" width="40" height="40" /></a>
</p>

- **macOS**：前往 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下載通用安裝包。
- **Windows**：前往 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下載 x64 安裝包。
- **Linux**：前往 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下載 x64 AppImage（[使用說明](../linux.zh-CN.md)）。
- **Android**：透過 [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader) 安裝。
- **iOS / iPadOS**：透過 [App Store](https://apps.apple.com/app/id6805425493) 安裝（暫未上架中國大陸 App Store，需使用非中國大陸區 Apple ID 下載）。

---

<a id="why"></a>
## 為什麼做 Leeef Reader

Leeef Reader 面向擁有**本機自有書庫**的跨領域重度讀者，專注於解決電子書長期累積中的三個核心痛點：

- **個人書庫不被平台鎖死**：商業閱讀會員雖然能同步，卻把多年累積的數百本書、閱讀進度與書摘鎖在單一封閉生態裡。你的書庫、進度與筆記應該掌握在自己的私有雲中——零訂閱、無綁定。
- **AI 時代的雙向知識閉環**：讀書，本質上是建構個人知識體系的過程。透過原生 MCP，外部 AI 既能協助清洗與整理龐雜書庫，又能反向讀取這些書籍與書摘作為**長期知識供給**，輔助內容創作與決策參考。
- **書摘自動沉澱為結構化筆記**：不止於零散劃線或手動匯出，而是按書、按章節即時彙整並產生目錄大綱（即時同步到 [EdgeEver](https://github.com/tianma-if/edgeever)、Notion、Obsidian），方便長期回看與複用。

---

<a id="reading"></a>
## 1. 閱讀體驗

- **極致絲滑翻頁**：由 GPU 合成與 iOS / Android 原生渲染驅動，支援連續滑動打斷與章節預載，長時間翻頁不卡頓；手機端跟手滑動、桌面端流暢翻頁，同時兼顧分頁與連續捲動。
- **多格式與閱讀自訂**：支援 EPUB、PDF（含 **PDF 重排**與自動裁邊）、TXT、MOBI、AZW3、FB2；內建精選字體、護眼／深色主題與 **墨水屏（E-Ink）模式**，支援簡繁轉換、TTS 語音朗讀，並已支援 8 種常見介面語言。
- **書摘、金句卡片與閱讀統計**：支援整頁下拉快速新增／取消書籤、跨書書摘與筆記檢索、匯出 Markdown / TXT、產生精美金句分享圖卡，並內建閱讀時長、連續閱讀天數與閱讀時段習慣統計。

<a id="sync"></a>
## 2. 私有雲多裝置同步

- **免帳號自有雲端到端同步**：連接你自己的 S3 相容儲存（Cloudflare R2、AWS S3、MinIO、其他雲端供應商或自有 NAS / VPS）或 WebDAV，書籍、封面、進度、書摘、筆記、書籤與書架皆於本機端到端加密後再上傳——零訂閱費、無平台鎖定；以每本書約 5 MB 估算，僅 Cloudflare R2 的免費額度即可存放約 2,000 本書且免出口流量費，並搭配本機歷史版本回溯與加密離線還原包。
- **電腦一次設定，手機免密直連雲端同步**：同一個 Wi-Fi 僅需在首次配對時用於掃碼或區域網路探索，即可將雲端儲存、AI 模型與整合設定加密傳送至手機，免去在手機上手動填寫金鑰的麻煩；配對完成後，手機與電腦各自直接連接你的私有雲（S3 / WebDAV）同步，即使電腦關機也能隨時同步，日後於電腦端更換模型、金鑰或偏好設定也會經由私有雲加密自動同步，無需再次配對（[設計文件（簡體中文）](../trusted-device-sync.md)）。
- **隨時一鍵匯出遷出，來去自由**：桌面端支援單本、多選或整庫明文匯出（`設定 → 資料與備份`），按書架資料夾與「書名 - 作者」還原標準電子書檔案，並附帶 Markdown 書摘與開放的 `library.json`，輕鬆遷移至其他閱讀軟體。
- **多平台筆記即時同步（EdgeEver / Notion / Obsidian）**：透過統一的筆記連接器將書摘與筆記按書建檔、按章節即時彙整至 [EdgeEver](https://github.com/tianma-if/edgeever)、Notion 或本機 Obsidian 儲存庫並產生目錄大綱，僅增量更新受管書摘區，不覆寫你的手寫內容與雙向連結；亦可選擇開啟（預設關閉）閱讀統計自動同步（[連接器說明（簡體中文）](../note-connectors.md)）。

<p align="center">
  <img src="../../assets/example/sync-notes/edgeever.png" alt="Leeef Reader 同步至 EdgeEver 的書摘範例：按書建檔、按章節自動分組並產生目錄大綱" width="820" />
  <br />
  <sub>範例 1：同步至 EdgeEver —— 按書建檔、按章自動彙整並產生章節大綱</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion1.png" alt="Leeef Reader 同步至 Notion 資料庫範例：自動維護書名、作者、書摘數、評分與進度欄位" width="420" />
      <br />
      <sub>範例 2（左）：同步至 Notion 資料庫（自動維護作者、書摘數與進度）</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion2.png" alt="Leeef Reader 同步至 Notion 單書頁面範例：按章節分組彙整書摘並產生右側目錄大綱" width="420" />
      <br />
      <sub>範例 2（右）：Notion 單書頁面按章彙整書摘與目錄大綱</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/obsidian.png" alt="Leeef Reader 同步至本機 Obsidian 儲存庫的書摘範例：自動維護 YAML 筆記屬性、按章彙整書摘並產生大綱" width="820" />
  <br />
  <sub>範例 3：同步至本機 Obsidian 儲存庫 —— 自動維護 YAML 筆記屬性（進度、書摘數、標籤）與章節大綱</sub>
</p>

<a id="ai"></a>
## 3. 原生 MCP 與 AI

- **開箱即用的本機 MCP 服務**：桌面端預設自動啟用（可隨時停用），一鍵複製連線設定即可接入 Claude Code、Codex、Antigravity 或任何支援 MCP 的 AI Agent——一方面可交由 Agent 批次匯入、清洗整理龐雜書庫、增量歸架並設定測試 S3 / WebDAV 同步（寫入變更前需確認）；另一方面可在**內容創作與決策參考**時按需檢索引用書庫全文、書摘與閱讀統計，讓整個書庫成為外部 AI 的個人知識供給。
- **自備模型全平台問答**：在桌面端設定任意 OpenAI 相容 API（OpenAI、DeepSeek、OpenRouter 等，配對後自動同步至手機），支援跨書問答以及閱讀中的段落解釋、翻譯與章節摘要。
- **Tailscale 與內網穿透遠端接入**：支援切換監聽位址與固定連接埠；搭配 Tailscale 或內網穿透，甚至能將本機 MCP 映射至雲端，不受裝置與地理環境限制，隨時隨地無障礙存取個人書庫。

### MCP 能力一覽

| 能力模組 | 支援的能力 |
| --- | --- |
| **書庫與中繼資料** | 列出／檢索書籍、查看中繼資料與書庫統計；匯入本機電子書（EPUB / PDF / TXT / MOBI / AZW3 / FB2）、編輯書名／作者／簡介／評分、軟刪除書籍。 |
| **正文閱讀與全文檢索** | 讀取書籍目錄、依章節或 PDF 頁碼分段讀取正文（雲端書籍按需自動下載），以及單書或本機全庫關鍵字全文檢索（附上下文片段）。 |
| **多層書架管理** | 檢視巢狀書架結構與歸屬；建立、重新命名、移動或刪除書架（保留書籍），以及將書籍加入、移出或移動至指定書架。 |
| **書摘、筆記與書籤** | 列出並跨書檢索書摘與筆記（附章節出處與跳回桌面端原頁的 `leeef-reader://` 深連結）；新增、編輯或刪除書摘（開啟筆記連接器時自動觸發同步）與書籤。 |
| **進度、回顧與統計** | 查詢閱讀進度、依目前進度的防劇透前情回顧（附續讀連結）、連續閱讀天數、每週／時段閱讀習慣、指定日期區間回顧與閱讀工作階段紀錄；更新閱讀進度。 |
| **私有雲同步設定與診斷** | 查看同步狀態與已配對裝置（憑證去識別化）、不儲存設定即測試 S3 / WebDAV 讀寫連線、設定 S3 相容／WebDAV 同步與範圍，以及手動觸發同步。 |

> 預設僅監聽本機 `127.0.0.1`（可依需求切換監聽位址與固定連接埠）並採用 Bearer Token 驗證，同時提供 MCP Tools 與 `leeef://` Resources。所有書庫與同步設定寫入皆須經過兩階段確認（`confirm_write` → `apply_write`）並記錄稽核日誌；同步憑證僅寫不讀，絕不回傳。

### MCP 典型指令範例

- *「幫我把 Cloudflare R2 寫入 Leeef Reader 多裝置同步設定，測試讀寫連線，並開啟全書庫同步。」*
- *「把 `~/Downloads/ebooks` 裡的電子書批次匯入，依主題歸類到不同書架，並補齊缺少的簡介。」*
- *「結合我書庫裡相關書籍的正文與書摘，整理關於『長期主義與複利決策』的論據與原文出處，作為這篇文章的寫作素材。」*
- *「我上次讀《湖濱散記》停在哪裡？結合我目前的進度與附近書摘，做一份防劇透的前情回顧。」*
- *「檢索我所有書摘中關於『清醒地生活』的段落，並附上能跳回原書頁面的連結。」*
- *「回顧我本月的閱讀時長、連續閱讀天數，以及各本書累積的書摘與筆記。」*

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure-mcp-connect.png" alt="貼上本機 MCP 連線設定，一鍵將 Leeef Reader 接入外部 AI Agent" width="760" />
  <br />
  <sub>範例 1：貼上本機 MCP 設定，一步接入外部 AI Agent</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure.png" alt="AI Agent 讀取書庫後依閱讀偏好規劃多層書架目錄方案" width="760" />
  <br />
  <sub>範例 2：讀取全庫後，依閱讀偏好規劃多層主題書架結構</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manager-library-data-cleaning.png" alt="使用者確認後，AI Agent 清理書庫：分類書籍、規範 106 本書名與作者、安全去重 22 本冗餘副本並完整保留書摘與書籤" width="760" />
  <br />
  <sub>範例 3：確認後清理書庫——自動分類、規範書名與作者並安全去重（完整保留所有書摘與書籤）</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-book-added.png" alt="後續新增書籍時，由 AI Agent 增量歸架、清理書名浮水印、補全作者並移除損壞或重複版本" width="760" />
  <br />
  <sub>範例 4：持續增量維護——自動歸檔新匯入書籍、補齊缺少資訊並清理重複或損壞版本</sub>
</p>

---

<a id="setup"></a>
## 快速設定（2 分鐘建置跨裝置工作流）

1. **在電腦端完成一次性設定**（macOS / Windows / Linux）：
   - **接入外部 AI Agent（MCP）**：開啟 `設定 → AI 與整合 → 本機 MCP 服務`，點擊 **「複製連線設定」** 貼到 Claude Code、Codex 或 Antigravity（你的 Agent 也能協助建立 Cloudflare R2 / S3 或 WebDAV，並透過 MCP 直接寫入與測試同步設定）。
   - **啟用私有雲同步**：開啟 `設定 → 多裝置同步`（或交由已連線的 AI Agent 透過 MCP 設定），填入 S3 相容儲存或 WebDAV 憑證，並將 `同步範圍` 設為 **「設定與書庫」**。
   - **選用 AI 與筆記連接器**：在 `設定 → AI 與整合` 中填入任意 OpenAI 相容 API 金鑰，並可依需求新增 EdgeEver、Notion 或 Obsidian `筆記連接器`。
2. **手機與電腦加密配對（一次性）**：
   - 僅首次配對需位於相同 Wi-Fi：在兩台裝置開啟 `設定 → 多裝置同步` 並點擊 **「配對新裝置」**，於手機選擇發現的電腦或掃描 QR Code，核對確認碼即可一次接收全部加密設定，手機端無需額外操作（跨網路亦可使用加密離線還原包匯入）。
3. **直連私有雲，跨裝置獨立同步**：
   - 配對完成後，手機與電腦會**各自直接連線至你的私有雲（S3 / WebDAV）同步**，即使電腦關機或處於不同網路，手機仍可隨時同步；日後在電腦端更新模型、金鑰或偏好設定，手機也會透過私有雲自動拉取生效。

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/sync-multi-device.png" alt="Leeef Reader 多裝置同步設定頁：設定 S3 相容儲存或 WebDAV 與已配對裝置" width="420" />
      <br />
      <sub>設定 → 多裝置同步：私有雲儲存與已配對裝置</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/mcp.png" alt="Leeef Reader AI 與整合設定頁：本機 MCP 服務一鍵複製 JSON 設定與自訂 AI 模型" width="420" />
      <br />
      <sub>設定 → AI 與整合：本機 MCP 服務與自訂 AI 模型</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/sync-setting.png" alt="Leeef Reader AI 與整合設定頁：網路書庫（OPDS / WebDAV）與多平台筆記連接器（EdgeEver / Notion / Obsidian）" width="840" />
  <br />
  <sub>設定 → AI 與整合：網路書庫（OPDS / WebDAV）與多平台筆記連接器（EdgeEver / Notion / Obsidian）</sub>
</p>

---

<a id="developer-guide"></a>
## 開發者指南

### 快速開始

```sh
cd apps/reader
bun install
bun run fonts:fetch   # 首次執行時拉取內建閱讀字體
bun run tauri dev
```

測試：`bun run test`（前端）與 `cargo test --lib`（於 `apps/reader/src-tauri` 執行）。Android 除錯僅使用 **USB 實體裝置**，行動端建置請參閱 [docs/tauri-reader.md（簡體中文）](../tauri-reader.md)。

### 架構與技術堆疊

- **應用程式與介面**：Tauri 2、Vite、React 19、TypeScript、Tailwind CSS v4 與 shadcn/ui。
- **閱讀引擎**：系統 WebView 內 vendored 的 [foliate-js](https://github.com/johnfactotum/foliate-js) 與 PDF.js，行動端跟手滑動截圖由 `native-bridge` 原生外掛提供（[效能記錄（簡體中文）](../page-turn-performance.md)）。
- **後端與 MCP**：Rust（`apps/reader/src-tauri`）、SQLite（`rusqlite`）與官方 Rust MCP SDK（`rmcp`）。

<details>
<summary>📁 展開檢視：專案目錄結構</summary>

```text
apps/reader                 Tauri 2 + Vite + React 客戶端
apps/reader/public/vendor/foliate-js
                            Vendored 電子書分頁器（EPUB / MOBI / AZW3 / FB2 / PDF）
apps/reader/src-tauri       Rust 主程式、SQLite、端到端加密同步、EdgeEver 同步與 MCP
apps/reader/src-tauri/plugins/native-bridge
                            行動端翻頁截圖與原生檔案選擇器
docs                        架構、翻頁效能、可信裝置配對與發佈文件
store-assets                商店文案、隱私權政策與截圖
assets/brand                Logo 與品牌識別
.github/workflows           CI 與多平台發佈工作流
```

</details>

---

<a id="community"></a>
## 社群與回饋

- **問題回報與功能建議**：[GitHub Issues](https://github.com/tianma-if/leeef-reader/issues)
- **發佈版本與更新日誌**：[GitHub Releases](https://github.com/tianma-if/leeef-reader/releases)
- **隱私權政策**：[privacy-policy.zh-CN.md](../../store-assets/privacy-policy.zh-CN.md) / [privacy-policy.en-US.md](../../store-assets/privacy-policy.en-US.md)

<a id="wechat-group"></a>
### 微信交流群

歡迎加入 **天馬 AI 交流群**，這裡聚集了大量 Vibe Coding 與 AI 玩家，一起交流前沿 AI 生產力、個人知識管理與內容創作實踐。

> 掃描下方 QR Code 或加入微信 `m1245207870`（備註「Leeef 進群」），群主將手動邀請入群。

<p align="center">
  <img src="../../assets/readme/wechat-group-qr.jpg" alt="微信聯絡人 QR Code" width="260" />
</p>

## 相關專案

- [EdgeEver](https://github.com/tianma-if/edgeever) — 開源 AI 原生筆記應用與個人知識庫（可於 Cloudflare 100% 免費託管或 Docker 自託管），原生支援 Leeef Reader 按書按章同步書摘與閱讀統計。

## 友情連結

- [LINUX DO](https://linux.do/) — 技術交流與開源專案分享社群。

<a id="sponsor"></a>
## 贊助與支持

Leeef Reader 是一款免費開源專案。持續推進 macOS、Windows、Linux、Android 與 iOS 跨平台開發、實體裝置測試以及簽章與發佈基礎設施，皆需要長期的心力與資源投入。

- [支持 Leeef Reader](../sponsor.zh-CN.md) — 透過微信支付或支付寶自願贊助

## 致謝

- EPUB 分頁與格式適配使用 [foliate-js](https://github.com/johnfactotum/foliate-js)，原始碼 vendored 於本儲存庫。
- 應用程式介面採用 [shadcn/ui](https://ui.shadcn.com/) 與 [Tauri](https://tauri.app/)。
- 行動端滑動翻頁依據當代 WebView 閱讀器的公開互動行為獨立實作。
- Leeef Reader 的介面與互動設計參考了 [Readest](https://github.com/readest/readest) 與 iReader。

## 商標與品牌使用

Leeef Reader 名稱、Logo 及其他品牌識別用於區分官方專案。Fork 或修改版本可註明其「基於 Leeef Reader」，但不得暗示官方身分或誤導使用者。開源授權條款不授予商標權利；其他使用須事先取得專案維護者的書面許可。

## 免責聲明

Leeef Reader 僅作為本機電子書閱讀器與多裝置同步工具，不提供、不內建也不託管任何書源或電子書內容，請支持正版並確保所匯入檔案之合法使用權。文件與截圖中顯示的書籍及書摘僅供本機功能示範；如涉及著作權或隱私疑慮，請聯繫專案維護者立即移除。若選擇連結第三方 AI 模型或雲端儲存服務，其使用方式與隱私規則以各服務供應商之條款為準。

## 授權條款

[AGPL-3.0](../../LICENSE)
