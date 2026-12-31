<div align="center">
  <img src="assets/brand/leeef-reader-logo.png" alt="Leeef Reader Logo" width="64" height="64" />
  <h1>Leeef Reader</h1>
  <p>
    <b>开源跨平台电子书阅读器：私有云端到端多端同步，原生 MCP 让你的书库成为外部 AI 可管理、可检索的知识库。</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/leeef-reader/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/leeef-reader?color=eab308&amp;label=Stars" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="https://img.shields.io/github/v/release/tianma-if/leeef-reader?color=16a34a&amp;label=Release" alt="最新版本" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases"><img src="https://img.shields.io/github/downloads/tianma-if/leeef-reader/total?color=0284c7&amp;label=Downloads" alt="GitHub Release 下载量" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tianma-if/leeef-reader/ci.yml?branch=main&amp;label=CI" alt="CI 状态" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-2563eb" alt="License: AGPL v3" /></a>
    <a href="#sponsor"><img src="https://img.shields.io/badge/Sponsor-%E6%94%AF%E6%8C%81%E9%A1%B9%E7%9B%AE-ea4aaa?logo=github-sponsors" alt="赞助与支持" /></a>
  </p>
  <p>
    <a href="README.md">English</a> | <b>简体中文</b> | <a href="docs/i18n/README.zh-TW.md">繁體中文</a> | <a href="docs/i18n/README.ja.md">日本語</a> | <a href="docs/i18n/README.de.md">Deutsch</a> | <a href="docs/i18n/README.es.md">Español</a> | <a href="docs/i18n/README.fr.md">Français</a> | <a href="docs/i18n/README.pt-BR.md">Português (Brasil)</a>
  </p>
  <p>
    <a href="#downloads">📥 客户端下载</a> &nbsp;|&nbsp;
    <a href="#reading">📖 阅读体验</a> &nbsp;|&nbsp;
    <a href="#sync">☁️ 私有云同步</a> &nbsp;|&nbsp;
    <a href="#ai">🔌 MCP 与 AI</a> &nbsp;|&nbsp;
    <a href="#setup">⚡ 快速配置</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ 开发者指南</a> &nbsp;|&nbsp;
    <a href="#wechat-group"><img src="assets/readme/community/wechat.svg" alt="WeChat" width="16" height="16" align="absmiddle" /> 微信交流群</a>
  </p>
  <p>
    <img src="assets/readme/leeef-reader-hero-zh-CN.webp" alt="Leeef Reader 手机端阅读页与桌面端书架实机预览" width="900" />
  </p>
</div>

<a id="downloads"></a>
## 客户端下载

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/platforms/macos-dark.svg" /><img src="assets/readme/platforms/macos.svg" alt="下载 macOS 客户端" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/windows.svg" alt="下载 Windows 客户端" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/platforms/tux-dark.svg" /><img src="assets/readme/platforms/tux.svg" alt="下载 Linux x64 AppImage 客户端" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="assets/readme/platforms/google-play.svg" alt="从 Google Play 获取 Leeef Reader" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/app/id6805425493"><img src="assets/readme/platforms/app-store.svg" alt="从 App Store 下载 Leeef Reader" width="40" height="40" /></a>
</p>

- **macOS**：前往 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下载通用安装包。
- **Windows**：前往 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下载 x64 安装包。
- **Linux**：前往 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下载 x64 AppImage（[使用说明](docs/linux.zh-CN.md)）。
- **Android**：通过 [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader) 安装。
- **iOS / iPadOS**：通过 [App Store](https://apps.apple.com/app/id6805425493) 安装（暂未上架中国大陆 App Store，需使用非国区 Apple ID 下载）。

---

<a id="why"></a>
## 为什么做 Leeef Reader

Leeef Reader 面向拥有**本地自有书库**的跨领域重度读者，致力于解决电子书长期积累中的三个核心痛点：

- **个人书库不被平台锁死**：商业阅读会员虽能同步，却把多年积累的几百本书、阅读进度与书摘锁在单一封闭生态里。你的书库、进度与笔记应该掌握在自己的私有云里，零订阅、无绑定。
- **AI 时代的双向知识闭环**：读书，本质上是构建个人知识体系的过程。通过原生 MCP，外部 AI 既能帮你清洗和整理庞杂书库，又能反向读取这些书籍与书摘作为**长期知识供给**，辅助内容创作与决策参考。
- **书摘自动沉淀为结构化笔记**：不止于零散划线或手动导出，而是按书、按章节实时汇总并生成目录大纲（实时同步到 [EdgeEver](https://github.com/tianma-if/edgeever)、Notion、Obsidian），方便长期回看与复用。

---

<a id="reading"></a>
## 1. 阅读体验

- **极致丝滑翻页**：GPU 与双端原生渲染驱动，支持连滑打断与章节预加载，久翻不卡顿；手机端跟手滑动、桌面端流畅翻页，兼顾分页与连续滚动。
- **多格式与阅读定制**：支持 EPUB、PDF（含 **PDF 重排**与自动裁边）、TXT、MOBI、AZW3、FB2；内置精选字体、护眼/深色主题与 **墨水屏（E-Ink）模式**，支持简繁切换、语音朗读，并已适配 8 种常见界面语言。
- **书摘、金句卡片与阅读统计**：支持整页下拉快速添加/取消书签、跨书书摘与批注检索、导出 Markdown / TXT、生成精美的金句分享图片卡片，并内置阅读时长、连续阅读天数与阅读时段习惯统计。

<a id="sync"></a>
## 2. 私有云多端同步

- **无账号自有云端到端同步**：接入你自己的 S3 兼容存储（Cloudflare R2、AWS S3、MinIO、其他云厂商或自有 NAS / VPS）或 WebDAV，书籍、封面、进度、书摘、批注、书签与书架均在本机端到端加密后同步——零订阅费、无平台锁定；以每本书约 5 MB 估算，仅 Cloudflare R2 的免费额度即可存放约 2,000 本书且免出口流量费，并配合本机历史版本回滚与离线加密恢复包，换机或误删都能安心找回。
- **电脑一次配置，手机免密直连云端同步**：同一 Wi-Fi 仅用于首次扫码或局域网发现，将云存储、AI 模型与集成配置加密同步至手机，无需在手机端重复填写；配对完成后，手机与电脑各自直接连接你的私有云（S3 / WebDAV）同步，电脑关机也能随时同步，后续电脑端更换模型或密钥均通过私有云加密自动下发，无需二次配对（[设计说明](docs/trusted-device-sync.md)）。
- **随时一键导出迁出，来去自由**：桌面端支持单本、多选或整库明文导出（`设置 → 数据与备份`），按书架目录和「书名 - 作者」还原标准电子书文件，并附带 Markdown 书摘与开放的 `library.json`，轻松迁移至其他阅读软件。
- **多平台笔记实时同步（EdgeEver / Notion / Obsidian）**：通过统一的笔记连接器将书摘与批注按书建档、按章节实时汇总至 [EdgeEver](https://github.com/tianma-if/edgeever)、Notion 或本地 Obsidian 仓库并生成目录大纲，仅增量更新受管书摘区，绝不覆盖你的手写正文与双链；另可选开启（默认关闭）阅读统计自动同步（[连接器说明](docs/note-connectors.md)）。

<p align="center">
  <img src="assets/example/sync-notes/edgeever.png" alt="Leeef Reader 同步至 EdgeEver 的书摘示例：按书建档、按章节自动分组并生成目录大纲" width="820" />
  <br />
  <sub>示例 1：同步至 EdgeEver —— 按书建档、按章自动汇总并生成章节大纲</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/example/sync-notes/notion1.png" alt="Leeef Reader 同步至 Notion 数据库示例：自动维护书名、作者、书摘数、评分与进度列" width="420" />
      <br />
      <sub>示例 2（左）：同步至 Notion 数据库（自动维护作者、书摘数与进度）</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/example/sync-notes/notion2.png" alt="Leeef Reader 同步至 Notion 单书页面示例：按章节分组汇总书摘并生成右侧目录大纲" width="420" />
      <br />
      <sub>示例 2（右）：Notion 单书页面按章汇总书摘与目录大纲</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="assets/example/sync-notes/obsidian.png" alt="Leeef Reader 同步至本地 Obsidian 仓库的书摘示例：自动维护 YAML 笔记属性、按章汇总书摘并生成大纲" width="820" />
  <br />
  <sub>示例 3：同步至本地 Obsidian 仓库 —— 自动维护 YAML 笔记属性（进度、书摘数、标签）与章节大纲</sub>
</p>

<a id="ai"></a>
## 3. 原生 MCP 与 AI

- **开箱即用的本机 MCP**：桌面端默认自动开启（可随时停用），一键复制连接配置即可接入 Claude Code、Codex、Antigravity 等 AI Agent——一方面可交由 Agent 批量导书、清洗整理几百本散乱书库、增量归架并配置测试 S3 / WebDAV 同步（变更前需确认）；另一方面可在**内容创作与决策参考**时按需检索引用书库全文、书摘与阅读统计，让整个书库成为外部 AI 的个人知识供给。
- **自带模型全端问答**：在桌面端接入任意 OpenAI 兼容模型（OpenAI、DeepSeek、OpenRouter 等，配对后自动同步至手机），全端支持跨书问答，以及阅读中划词解释、翻译与章节总结。
- **Tailscale 与内网穿透远程接入**：支持切换监听地址与固定端口；搭配 Tailscale 或内网穿透，甚至可以把本机 MCP 映射到云端，不限设备与地理环境，随时无障碍访问个人书库。

### MCP 能力一览

| 能力模块 | 支持的能力 |
| --- | --- |
| **书库与元数据** | 列出/检索书籍、查看元数据与书库统计；导入本地电子书（EPUB / PDF / TXT / MOBI / AZW3 / FB2）、编辑书名/作者/简介/评分、软删除书籍。 |
| **正文阅读与全文检索** | 读取书籍目录、按章节或 PDF 页码分段读取正文（云端书籍按需自动下载），以及单书或本地全库关键词全文检索（附上下文片段）。 |
| **多级书架管理** | 查看嵌套书架结构与归属；创建、重命名、移动或删除书架（保留书籍），以及将书籍加入、移出或移动至指定书架。 |
| **书摘、批注与书签** | 列出并跨书检索书摘与批注（附章节出处与跳回桌面端原页的 `leeef-reader://` 深链接）；新增、编辑或删除书摘（开启笔记连接器时自动触发同步）与书签。 |
| **进度、回顾与统计** | 查询阅读进度、基于当前进度的防剧透前情回顾（附续读链接）、连续阅读天数、周/时段阅读习惯、指定日期范围复盘与会话记录；更新阅读进度。 |
| **私有云同步配置与诊断** | 查看同步状态与已配对设备（凭据脱敏）、不落盘测试 S3 / WebDAV 读写连通性、配置 S3 兼容/WebDAV 同步与范围，以及手动触发同步。 |

> 默认仅监听本机 `127.0.0.1`（可按需切换监听地址与固定端口）并采用 Bearer Token 鉴权，同时提供 MCP Tools 与 `leeef://` Resources。所有书库与同步配置写入均经过两阶段确认（`confirm_write` → `apply_write`）并记录审计日志；同步凭据仅写不读，绝不回传。

### MCP 典型指令示例

- *「帮我把 Cloudflare R2 写入 Leeef Reader 多端同步配置，测试读写连通性，并开启全书库同步。」*
- *「把 `~/Downloads/ebooks` 里的电子书批量导入，按主题归类进不同书架，并补全缺失简介。」*
- *「结合我书库里相关书籍的正文和书摘，整理关于『长期主义与复利决策』的论据与原文出处，作为这篇文章的写作素材。」*
- *「我上次读《春秋》停在哪了？结合我的当前进度和附近书摘，做个防剧透前情回顾。」*
- *「检索我所有书摘里关于『清醒地生活』的段落，并附上跳回桌面端原文位置的链接。」*
- *「复盘我本月的阅读时长、连续阅读天数，以及各本书沉淀的书摘与批注。」*

<p align="center">
  <img src="assets/example/ai/ai-manage-library-structure-mcp-connect.png" alt="粘贴本机 MCP 连接配置，一键将 Leeef Reader 接入外部 AI Agent" width="760" />
  <br />
  <sub>示例 1：粘贴本机 MCP 配置，一键接入外部 AI Agent</sub>
</p>

<p align="center">
  <img src="assets/example/ai/ai-manage-library-structure.png" alt="AI Agent 读取书库后按阅读偏好生成 4 大类 2 层书架目录方案" width="760" />
  <br />
  <sub>示例 2：读取全库后，按阅读偏好规划多级书架目录方案</sub>
</p>

<p align="center">
  <img src="assets/example/ai/ai-manager-library-data-cleaning.png" alt="用户确认后，AI Agent 对书库的书籍进行清洗：归类、规范化 106 本书名与作者、安全去重 22 本冗余副本并完整保留书摘与书签" width="760" />
  <br />
  <sub>示例 3：确认后对书库的书籍进行清洗——归类、规范书名与作者并安全去重（完整保留书摘与书签）</sub>
</p>

<p align="center">
  <img src="assets/example/ai/ai-manage-library-book-added.png" alt="后续新增书籍时，一句话让 AI Agent 自动增量归架、清理书名水印、补全作者并移除损坏或重复旧版" width="760" />
  <br />
  <sub>示例 4：后续新增书籍时，一句话增量归架、补全作者并清理重复或损坏旧版</sub>
</p>

---

<a id="setup"></a>
## 快速配置（2 分钟搭好全端工作流）

1. **在电脑端完成一次性配置**（macOS / Windows / Linux）：
   - **接入外部 AI Agent（MCP）**：打开 `设置 → AI 与集成 → 本机 MCP 服务`，点击 **「复制连接配置」** 粘贴到 Claude Code、Codex 或 Antigravity（不熟悉 Cloudflare R2 / S3 或 WebDAV 搭建时，也可直接让 Agent 协助创建并经由 MCP 写入和测试多端同步配置）。
   - **配置私有云同步**：打开 `设置 → 多端同步`（或直接交由已接入的 AI Agent 通过 MCP 配置并测试连接），填入 S3 兼容存储或 WebDAV 凭据，并将 `同步范围` 设为 **「配置与书库」**。
   - **配置内置 AI 与笔记连接器（可选）**：在 `设置 → AI 与集成` 中填入 OpenAI 兼容 API，按需添加 EdgeEver、Notion 或 Obsidian `笔记连接器`。
2. **手机与电脑加密配对（一次性）**：
   - 仅首次配对需在同一 Wi-Fi 下：双端打开 `设置 → 多端同步` 并点击 **「配对新设备」**，手机选择发现的电脑或扫描二维码，核对确认码即可一步接收全部加密配置，手机端无需再做额外配置（跨网络可导出离线加密恢复包导入）。
3. **直连私有云，跨端独立同步**：
   - 配对完成后，手机与电脑**各自直接连接你的私有云（S3 / WebDAV）同步**，即使电脑关机或不在同一网络，手机也能随时独立同步书库、进度与书摘；此后电脑端修改任何模型、密钥或偏好，手机端都会从私有云自动拉取生效。

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/example/setting/sync-multi-device.png" alt="Leeef Reader 多端同步设置页：配置 S3 兼容存储或 WebDAV 并管理已配对设备" width="420" />
      <br />
      <sub>设置 → 多端同步：私有云存储与已配对设备</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/example/setting/mcp.png" alt="Leeef Reader AI 与集成设置页：本机 MCP 服务一键复制连接配置与自定义 AI 模型" width="420" />
      <br />
      <sub>设置 → AI 与集成：本机 MCP 服务与自定义 AI 模型</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="assets/example/sync-notes/sync-setting.png" alt="Leeef Reader AI 与集成设置页：网络书库（OPDS / WebDAV）与多平台笔记连接器（EdgeEver / Notion / Obsidian）" width="840" />
  <br />
  <sub>设置 → AI 与集成：网络书库（OPDS / WebDAV）与多平台笔记连接器（EdgeEver / Notion / Obsidian）</sub>
</p>

---

<a id="developer-guide"></a>
## 开发者指南

### 快速开始

```sh
cd apps/reader
bun install
bun run fonts:fetch   # 首次拉取内置阅读字体
bun run tauri dev
```

测试：`bun run test`（前端）与 `cargo test --lib`（`apps/reader/src-tauri`）。Android 调测仅使用 **USB 真机**，移动端构建详见 [docs/tauri-reader.md](docs/tauri-reader.md)。

### 架构与技术栈

- **应用与界面**：Tauri 2、Vite、React 19、TypeScript、Tailwind CSS v4 与 shadcn/ui。
- **阅读引擎**：系统 WebView 内 vendored 的 [foliate-js](https://github.com/johnfactotum/foliate-js) 与 PDF.js，移动端跟手滑动截屏能力由 `native-bridge` 原生插件提供（[性能记录](docs/page-turn-performance.md)）。
- **原生与 MCP**：Rust（`apps/reader/src-tauri`）、SQLite（`rusqlite`）与官方 Rust MCP SDK（`rmcp`）。

<details>
<summary>📁 展开查看：项目目录结构</summary>

```text
apps/reader                 Tauri 2 + Vite + React 客户端
apps/reader/public/vendor/foliate-js
                            vendored 电子书分页器（EPUB / MOBI / AZW3 / FB2 / PDF）
apps/reader/src-tauri       Rust 宿主、SQLite、端到端加密同步、EdgeEver 同步与 MCP
apps/reader/src-tauri/plugins/native-bridge
                            移动端翻页截图与原生文件选择
docs                        架构、翻页性能、可信设备配对与发版文档
store-assets                商店文案、隐私政策与截图
assets/brand                Logo 与品牌标识
.github/workflows           CI 与多平台发布工作流
```

</details>

---

<a id="community"></a>
## 社区与反馈

- **问题反馈与功能建议**：[GitHub Issues](https://github.com/tianma-if/leeef-reader/issues)
- **发布包与更新日志**：[GitHub Releases](https://github.com/tianma-if/leeef-reader/releases)
- **隐私政策**：[privacy-policy.zh-CN.md](store-assets/privacy-policy.zh-CN.md)

<a id="wechat-group"></a>
### 微信交流群

欢迎加入 **天马 AI 交流群**，这里聚集了大量 Vibe Coding 与 AI 玩家，一起交流前沿 AI 生产力、个人知识管理与内容创作实践。

> 扫描下方二维码或添加微信 `m1245207870`（备注“Leeef 进群”），群主将手动邀请入群。

<p align="center">
  <img src="assets/readme/wechat-group-qr.jpg" alt="微信联系人二维码" width="260" />
</p>

## 关联项目

- [EdgeEver](https://github.com/tianma-if/edgeever) —— 开源 AI 原生笔记应用与个人知识库（Cloudflare 100% 免费托管或 Docker 自托管），Leeef Reader 原生支持将书摘（按书按章）与阅读统计自动同步至 EdgeEver。

## 友情链接

- [LINUX DO](https://linux.do/) —— 技术交流与开源项目分享社区。

<a id="sponsor"></a>
## 赞助与支持

Leeef Reader 是一款免费开源项目。持续推进 macOS、Windows、Linux、Android 与 iOS 跨平台开发、真机回归测试以及签名与发布维护，都需要长期的时间与资源投入。

- [支持 Leeef Reader](docs/sponsor.zh-CN.md) —— 通过微信支付或支付宝自愿赞助

## 致谢

- EPUB 分页与格式适配使用 [foliate-js](https://github.com/johnfactotum/foliate-js)，源码 vendored 在本仓库。
- 应用壳层使用 [shadcn/ui](https://ui.shadcn.com/) 与 [Tauri](https://tauri.app/)。
- 移动端滑动翻页依据当代 WebView 阅读器的公开交互独立实现。
- Leeef Reader 的界面与交互设计参考了 [Readest](https://github.com/readest/readest) 与 iReader。

## 商标与品牌使用

Leeef Reader 名称、Logo 及其他品牌标识用于识别官方项目。Fork 或修改版可以说明其「基于 Leeef Reader」，但不得暗示官方身份或误导用户。开源许可不授予商标权利；其他使用须事先取得项目维护者的书面许可。

## 免责声明

Leeef Reader 仅作为本地阅读器与多端同步工具，不提供、不内置也不托管任何书源或电子书内容，请支持正版阅读并确保所导入文件的合规来源。文档与截图中的书籍及书摘仅用于本地功能演示；如涉及版权或隐私问题，请联系项目维护者及时移除。如选择接入第三方 AI、云存储等服务，相关使用方式与隐私规则以对应服务商的条款为准。

## 许可证

[AGPL-3.0](LICENSE)
