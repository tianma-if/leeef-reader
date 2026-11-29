<div align="center">
  <h1>
    <img src="assets/brand/leeef-reader-logo.png" alt="Leeef Reader Logo" width="48" align="absmiddle" /> Leeef Reader
  </h1>
  <p>
    <b>开源、离线优先的跨平台电子书阅读器。手机跟手滑动翻页、自有云加密同步、自带 AI 助手、EdgeEver 书摘同步与原生 MCP —— 无需账号，开箱即读。</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/leeef-reader/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/leeef-reader?style=social" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/network/members"><img src="https://img.shields.io/github/forks/tianma-if/leeef-reader?style=social" alt="GitHub Forks" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases"><img src="https://img.shields.io/github/downloads/tianma-if/leeef-reader/total?style=social&amp;logo=github&amp;label=Release%20Downloads" alt="GitHub Release 附件下载量" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="https://img.shields.io/github/v/release/tianma-if/leeef-reader?style=social" alt="最新版本" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-blue.svg" alt="License: AGPL v3" /></a>
    <a href="#sponsor"><img src="https://img.shields.io/badge/Sponsor-爱发电支持-ea4aaa?logo=github-sponsors" alt="赞助与支持" /></a>
  </p>
  <p>
    <b>简体中文</b> | <a href="README.md">English</a>
  </p>
  <p>
    <a href="#downloads">📥 客户端下载</a> &nbsp;|&nbsp;
    <a href="#features">✨ 核心功能</a> &nbsp;|&nbsp;
    <a href="#ai-mcp">🤖 AI、MCP 与 EdgeEver</a> &nbsp;|&nbsp;
    <a href="#sync-backup">🔄 同步与备份</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ 开发者指南</a> &nbsp;|&nbsp;
    <a href="#community">💬 社区与反馈</a>
  </p>
</div>

Leeef Reader 是一款把书库、阅读进度和笔记留在你自己设备上的跨平台电子书阅读器。导入书籍即可开始阅读，无需注册 Leeef 账号。当你需要跨设备同步、AI 阅读助手或知识库联动时，随时可以接入你自己的云存储、AI 模型、[EdgeEver](https://github.com/tianma-if/edgeever) 笔记空间，或通过原生 MCP 让本地 AI Agent 直接协作。

> 💡 **书与笔记，完全留在你自己的设备上**<br>
> 无需账号、没有官方云绑定、没有广告。你的书籍、书架、书摘和进度全部保存在本机；可选的云存储与 AI 密钥完全由你掌控。

> ⭐ 如果 Leeef Reader 对你有帮助，欢迎点个 Star。你的支持会让更多人发现这款开放、离线优先的电子书阅读器。

## 为什么选择 Leeef

Leeef Reader 围绕三个简单但长期重要的原则设计：

- **书库和笔记真正属于你**：无需注册账号、不绑定任何平台，导入 EPUB、PDF、TXT、MOBI、AZW3 或 FB2 即可开读；需要多端同步时，直接接入你自己的 S3 或 WebDAV 加密同步。
- **回到安静纯粹的阅读本身**：没有信息流、榜单和广告打扰，专注排版、精选字体与护眼主题，手机端提供顺滑跟手的翻页手感，中文 TXT 也能自动分章、干净阅读。
- **让阅读自然沉淀为知识**：划词即可调用你自己的 AI 解释、翻译或总结，书摘可自动同步至 EdgeEver 形成读书笔记，开启内置 MCP 即可让 AI Agent 协助检索书摘与复盘阅读。

## 界面预览

<p align="center">
  <img src="store-assets/screenshots/android/01-library-zh-CN.jpg" alt="Leeef 书库：书架、标签与封面" width="220" />
  &nbsp;
  <img src="store-assets/screenshots/android/02-reader-zh-CN.jpg" alt="Leeef 分页阅读界面" width="220" />
  &nbsp;
  <img src="store-assets/screenshots/android/03-notes-zh-CN.jpg" alt="Leeef 笔记：书摘与书签" width="220" />
</p>

<a id="downloads"></a>
## 客户端下载

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/macos.svg" alt="下载 macOS 客户端" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/windows.svg" alt="下载 Windows 预览版" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/android.svg" alt="下载 Android APK" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="assets/readme/platforms/google-play.svg" alt="从 Google Play 获取 Leeef Reader" width="40" height="40" /></a>
</p>

- **macOS**：已签名并公证的通用安装包（DMG / ZIP），前往 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下载。
- **Windows（预览版）**：未签名的 x64 安装包，前往 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下载。因预览版尚未做 Authenticode 签名，Windows SmartScreen 可能会弹出拦截提示；请仅从本仓库下载，不要为了安装而关闭 SmartScreen。
- **Android**：在 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下载已签名 APK，或通过 [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader) 安装。
- **iOS**：通过 App Store Connect 交付，不附在 GitHub Release 中。

> 如果正在使用旧版 Flutter 客户端：旧版不会自动升级到当前版本，书库也不会自动迁移。

<a id="features"></a>
## 核心功能与场景矩阵

专注、克制且面向 AI 时代的个人阅读空间，串联「静心阅读 · 书摘沉淀 · 知识互联」：

| 模块 | 核心功能与特性 |
| :--- | :--- |
| **书库与整理** | • **六大格式、离线优先**：本地导入 EPUB、PDF、TXT、MOBI、AZW3 与 FB2，无需账号，无广告、无追踪<br>• **真正好用的中文 TXT**：自动识别常见中文编码不乱码，自动识别章节，享受与 EPUB 一致的分页阅读体验<br>• **书架、标签与元数据**：多层嵌套书架、标签、搜索、未读 / 在读 / 读完筛选，清爽的默认封面与元数据编辑 |
| **沉浸阅读体验** | • **手机跟手滑动翻页**：手机端丝滑跟手的滑动翻页，桌面端流畅动画翻页，两端均支持切换连续滚动<br>• **精选字体与排版**：内置思源宋体、思源黑体、霞鹜文楷、朱雀仿宋、Literata 及书籍原字体 / 系统字体；字号、行距、单栏 / 双栏自由调节<br>• **主题与简繁转换**：纸张、护眼、夜间主题与应用壳层日夜联动，支持一键简繁切换 |
| **书摘、笔记与统计** | • **高亮、批注与书签**：多色高亮、批注与书签绑定到书籍；独立笔记页配备按书侧栏，支持按书籍、类型与颜色筛选<br>• **便携导出**：一键将书摘与笔记导出为规整的 Markdown 或纯文本 TXT<br>• **阅读统计**：统计累计阅读时长、阅读天数、读完本数与各书阅读时长排行<br>• **本地误删恢复**：随时查看并还原被覆盖或误删的书摘与阅读位置 |
| **AI 助手与原生 MCP** | • **自带 AI 模型**：桌面端配置 OpenAI、DeepSeek、OpenRouter、xAI 等任意 OpenAI 兼容模型，应用内直接对话检索书库（改库前始终先请你确认）<br>• **阅读划词助手**：阅读时划选任意段落即可解释、翻译或总结，保留段落对话记录，支持一键存为笔记<br>• **内置 MCP 服务**：在设置里一键开启并复制配置，即可让 Claude Code、Codex 等 AI Agent 安全检索书库、复盘阅读与整理书架 |
| **同步与知识联动** | • **EdgeEver 书摘自动同步**：按书自动同步高亮与批注到你的 [EdgeEver](https://github.com/tianma-if/edgeever) 笔记本，按章节分组且完整保留你的手写正文<br>• **零账号局域网配对**：同一 Wi-Fi 下手机与电脑一键配对同步配置，密钥无需在手机上重复填写<br>• **自有云加密同步**：使用**你自己的** S3 兼容存储或 WebDAV 同步设置，并可按需开启加密同步书籍、封面、书架、标签、书摘、书签、进度与时长<br>• **加密备份与灾难恢复**：支持导出受密码保护的书库备份与同步空间恢复包，数据安全有兜底 |

---

<a id="ai-mcp"></a>
## AI、MCP 与 EdgeEver 互联

### 内置 MCP，连接你的 AI Agent

在**设置**中开启 MCP 并一键复制 JSON 配置，即可让 Claude Code、Codex、Antigravity 等 AI 客户端直接接入本地书库：

- **导入本机电子书**：让 Agent 帮你把本机 EPUB、TXT、PDF、FB2、MOBI 或 AZW3 收入书库，自动提取书名、作者与封面。
- **跨书检索书摘**：按关键词、书名、颜色或时间搜出历史划线与批注，点击桌面链接即可临时回看原文，不打乱当前续读点。
- **接续上次阅读**：快速回顾当前在读进度与附近书摘，并附上直达书页的续读链接。
- **复盘阅读周期**：按任意时间范围汇总各书的阅读时长、书摘与批注。
- **安全可控**：所有会修改书库的操作都会先生成待确认计划，经你确认后才会执行。

### 自带模型 AI 阅读助手

- 在桌面端接入任意 OpenAI 兼容服务（OpenAI、DeepSeek、OpenRouter、xAI 等），应用内不出售 AI 额度，也不绑定任何厂商。
- 既可以在 AI 页面跨书问答、检索书库，也可以在阅读时划词解释、翻译、概括，并把有价值的回答一键保存为笔记。

### EdgeEver 书摘自动同步

Leeef Reader 原生支持对接你自托管的 [EdgeEver](https://github.com/tianma-if/edgeever) 知识库，让阅读中的灵感自动沉淀：

- **一书一笔记，自动去重**：在指定笔记本中为每本有书摘的书维护唯一笔记，反复同步不重复建篇。
- **按章分组、按位排序**：高亮原文与批注按书中顺序和章节整齐排布。
- **保留你的手写思考**：同步书摘位于明确分隔区域内，你在 EdgeEver 中写在区外的个人笔记与总结永不被覆盖。

详细配置与行为说明见 [docs/edgeever-excerpt-sync.md](docs/edgeever-excerpt-sync.md)。

> 💡 **场景启发：**<br>
> 在电脑上管好书库与凭据，局域网配对把配置带到手机；日常离线安静读书、随手划线，书摘自动流入 EdgeEver 沉淀为结构化笔记；复盘时打开 Claude Code 或 Codex 连上 MCP，跨书检索观点、总结一周阅读，一点即可回到书页原文。

---

<a id="sync-backup"></a>
## 数据主权、多端同步与备份

- **默认完全本地**：除非主动开启同步，所有书籍与阅读记录都只留在你的设备上。应用内不出售云存储，也没有强制订阅。
- **自有云端到端加密同步**：使用**你自己的** S3 兼容存储桶或 WebDAV。电脑与手机在同一 Wi-Fi 下配对即可安全同步配置（云存储与 AI 密钥无需在手机填写）；书籍与阅读数据同步默认关闭，开启后全程加密传输，设备遗失可随时撤销授权。详见 [docs/trusted-device-sync.md](docs/trusted-device-sync.md)。
- **备份、恢复与历史防误删**：支持导出受密码保护的书库备份（`.leeef-backup`）与全设备丢失兜底的恢复包（`.leeef-recovery`）；本地同时保留书摘与阅读位置的覆盖/删除历史，随时可还原。

---

<a id="developer-guide"></a>
## 开发者指南

### 快速开始

请先安装 [Bun 1.3.14](https://bun.sh/docs/installation)。

```sh
cd apps/reader
bun install
bun run tauri dev
```

运行 Rust / MCP 单元测试：

```sh
cd apps/reader/src-tauri
cargo test --lib
```

Android 调试构建仅支持 **USB 真机**（请勿使用模拟器）。移动端构建与签名说明见 [docs/tauri-reader.md](docs/tauri-reader.md)。

### 架构与技术栈

- **应用与界面**：Tauri 2、Vite、React、TypeScript、Tailwind CSS v4 与 shadcn/ui。
- **阅读引擎**：系统 WebView 内 vendored 的 [foliate-js](https://github.com/johnfactotum/foliate-js)，移动端跟手翻页截屏能力由 `native-bridge` 插件提供（[性能记录](docs/page-turn-performance.md)）。
- **原生与 MCP**：Rust（`apps/reader/src-tauri`）、SQLite（`rusqlite`）与官方 Rust MCP SDK（`rmcp`）。

<details>
<summary>📁 展开查看：项目目录结构</summary>

```text
apps/reader                 Tauri 2 + Vite + React 客户端
apps/reader/public/vendor/foliate-js
                            vendored 电子书分页器（EPUB / MOBI / AZW3 / FB2 / PDF）
apps/reader/src-tauri       Rust 宿主、SQLite、加密同步、EdgeEver 同步与 MCP
apps/reader/src-tauri/plugins/native-bridge
                            移动端翻页截图与原生文件选择
docs                        架构、翻页性能、配对与同步文档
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

## 关联项目

- [EdgeEver](https://github.com/tianma-if/edgeever) —— 开源 AI 原生笔记应用与个人知识库（Cloudflare 100% 免费托管或 Docker 自托管），Leeef Reader 原生支持将书摘自动同步至 EdgeEver。

<a id="sponsor"></a>
## 赞助与支持

Leeef Reader 是一款免费开源项目。持续推进 macOS、Windows、Android 与 iOS 跨平台开发、真机回归测试以及签名与发布维护，都需要长期的时间与资源投入。

- [在爱发电支持 Leeef Reader](https://afdian.com/a/tianma-if) —— 自愿赞助，助力项目持续演进

## 致谢

- EPUB 分页与格式适配使用 [foliate-js](https://github.com/johnfactotum/foliate-js)，源码 vendored 在本仓库。
- 应用壳层使用 [shadcn/ui](https://ui.shadcn.com/) 与 [Tauri](https://tauri.app/)。
- 移动端滑动翻页依据当代 WebView 阅读器的公开交互独立实现。
- Leeef Reader 的界面与交互设计借鉴了 [Readest](https://github.com/readest/readest)。
- 感谢 [Anxcye/anx-reader](https://github.com/Anxcye/anx-reader) 提供的灵感。

## 商标与品牌使用

Leeef Reader 名称、Logo 及其他品牌标识用于识别官方项目。Fork 或修改版可以说明其「基于 Leeef Reader」，但不得暗示官方身份或误导用户。开源许可不授予商标权利；其他使用须事先取得项目维护者的书面许可。

## 免责声明

Leeef Reader 是一款完全独立的开源软件，与 Amazon、Apple、Google 或任何电子书商店不存在授权、赞助或隶属关系。

Leeef 不托管你的书库。你导入的内容由你负责。可选的第三方 AI、TTS 与对象存储服务由对应提供商运营，适用其自身条款。

## 许可证

[AGPL-3.0](LICENSE)
