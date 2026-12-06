<div align="center">
  <h1>
    <img src="assets/brand/leeef-reader-logo.png" alt="Leeef Reader Logo" width="48" align="absmiddle" /> Leeef Reader
  </h1>
  <p>
    <b>开源跨平台电子书阅读器：私有云端到端多端同步，原生 MCP 让你的书库成为外部 AI 可管理、可检索的知识库。</b>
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
    <a href="#reading">📖 阅读体验</a> &nbsp;|&nbsp;
    <a href="#sync">☁️ 私有云同步</a> &nbsp;|&nbsp;
    <a href="#ai">🔌 MCP 与 AI</a> &nbsp;|&nbsp;
    <a href="#setup">⚡ 快速配置</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ 开发者指南</a> &nbsp;|&nbsp;
    <a href="#community">💬 社区与反馈</a>
  </p>
  <p>
    <img src="assets/readme/leeef-reader-hero-zh-CN.webp" alt="Leeef Reader 的经典名著书架与手机尺寸的《瓦尔登湖》高亮节选" width="900" />
  </p>
</div>

<a id="downloads"></a>
## 客户端下载

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/macos.svg" alt="下载 macOS 客户端" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/windows.svg" alt="下载 Windows 预览版" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="assets/readme/platforms/android.svg" alt="下载 Android APK" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="assets/readme/platforms/google-play.svg" alt="从 Google Play 获取 Leeef Reader" width="40" height="40" /></a>
</p>

- **macOS**：已签名并公证的通用安装包（DMG / ZIP），前往 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下载。
- **Windows（预览版）**：未签名 x64 安装包（SmartScreen 可能提示拦截），前往 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下载。
- **Android**：在 [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) 下载已签名 APK，或通过 [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader) 安装。
- **iOS**：通过 [App Store](https://apps.apple.com/app/id6805425493) 安装。

---

<a id="reading"></a>
## 1. 阅读体验

- **极致丝滑翻页体验**：GPU 与双端原生渲染驱动，支持连滑打断与章节预加载，久翻不卡顿；手机端跟手滑动、桌面端流畅翻页，支持分页与连续滚动。
- **中文排版与字体**：内置思源宋体、思源黑体、霞鹜文楷、朱雀仿宋等字体，支持简繁切换；中文 TXT 自动识别编码与章节。
- **主流格式覆盖**：支持 EPUB、PDF、TXT、MOBI、AZW3、FB2。

<a id="sync"></a>
## 2. 私有云多端同步

- **自有云同步**：接入自己的 S3 兼容存储或 WebDAV，端到端加密同步书籍、进度与书摘。
- **局域网配对**：同一 Wi-Fi 下电脑与手机一键配对同步配置，无需在手机重复填写密钥（[说明](docs/trusted-device-sync.md)）。
- **EdgeEver 同步**：将高亮与批注按书、按章自动同步至 [EdgeEver](https://github.com/tianma-if/edgeever)，不覆盖你的手写正文（[说明](docs/edgeever-excerpt-sync.md)）。

<p align="center">
  <img src="assets/example/sync-edgeever-notes.png" alt="Leeef Reader 同步至 EdgeEver 的书摘示例：按书建档、按章节自动分组并生成目录大纲" width="820" />
  <br />
  <sub>示例：高亮与批注按书、按章自动同步至 EdgeEver，并生成章节大纲</sub>
</p>

<a id="ai"></a>
## 3. 原生 MCP 与 AI

- **内置 MCP**：桌面端默认自动开启，设置中一键复制连接配置即可接入 Claude Code、Codex、Antigravity 等 Agent，既能代管书架与批量导入/整理书籍，也能按需读取书架书籍信息、正文与书摘，将整座个人书库变成 AI Agent 的外部知识库（改库前需确认，可随时停用）。
- **自带模型**：在桌面端接入任意 OpenAI 兼容模型（配对后自动同步至手机），全端支持跨书问答，以及阅读时划词解释、翻译与总结。

---

<a id="setup"></a>
## 快速配置与电脑-手机协同

Leeef Reader 采用 **「电脑端统一配置，手机端免密自动同步」** 设计——无需注册官方账号，也不用忍受在手机上输入长串密钥的繁琐，花两分钟即可搭好完整的多端阅读与 AI 书库：

1. **在电脑端完成一次性配置**（macOS / Windows）：
   - **本机 MCP 服务（桌面端默认已开启）**：打开 `设置 → AI 与集成 → 本机 MCP 服务`，直接点击 **「复制连接配置」** 丢给 Claude Code、Codex、Antigravity 等 AI Agent（不需要时也可随时停用）。之后既可以把批量导书/迁入、管理书架分类、补全元数据等杂活交给 Agent（改库操作均需确认），也可以让 Agent 在需要时随时查阅书架书籍信息、正文与书摘，直接当成外部知识库；前期不熟悉的 Cloudflare R2 / S3 或 WebDAV 搭建与配置，也能顺手让 Agent 协助搞定。
   - **云端同步**：打开 `设置 → 多端同步`，接入自有的 S3 兼容存储（如 Cloudflare R2、AWS S3、MinIO 等）或 WebDAV，并将同步范围设为 **「配置与书库」**。
   - **AI 与知识库（可选）**：打开 `设置 → AI 与集成`，填入任意 OpenAI 兼容 API（如 OpenAI、DeepSeek、OpenRouter 等）解锁内置 AI 助手，按需接入 [EdgeEver](https://github.com/tianma-if/edgeever) 自动沉淀书摘。
2. **手机与电脑一键配对**：
   - 在同一 Wi-Fi 下，电脑与手机均打开 `设置 → 多端同步 → 配对新设备`，手机选择发现的电脑或扫描二维码，核对确认码即可完成加密配对（局域网受限时，也可通过加密的 `.leeef-recovery` 恢复包离线导入）。
3. **配对后，手机自动持续同步电脑端配置**：
   - 配对完成的瞬间，电脑端的云存储凭据、AI 模型配置、EdgeEver 设置与阅读偏好会加密同步到手机，手机端零输入直接可用。
   - **后续更改全自动同步，无需再次配对**：之后在电脑端更换 AI 模型、更新 API Key、调整 EdgeEver 目标笔记本或修改同步选项时，变更会端到端加密写入你的云端存储；手机端在启动、切回前台、恢复联网或定时检查时**自动拉取生效**，不再要求电脑在线或处于同一局域网（详见 [可信设备与配置同步](docs/trusted-device-sync.md)）。

**配置完成后的巨大好处：**

- **把杂活交给 AI Agent，同时把书库变成外部知识库（MCP）**：桌面端开箱即带本机 MCP，把连接配置丢给 AI Agent 后，无论是批量导入/从旧书库迁入电子书、管理书架与补全元数据，还是协助搭建 S3 / WebDAV 同步，都能一句话让 Agent 代劳（写操作带确认门禁）；日常写作、研究或提问时，Agent 还能按需检索并阅读书架上的书籍信息、正文内容与你的高亮书摘，生成防剧透进度回顾与周期阅读复盘，让整座书库真正活起来。
- **跨端无缝接续阅读**：电脑导入的书籍、封面、高亮、批注、书签与阅读进度全自动端到端加密同步，拿起手机即可从上次离开的那一页继续读，零订阅费、无平台锁定。
- **全端免折腾享用 AI 与知识沉淀**：只在电脑配置一次，手机和电脑即可同步使用跨书问答与划词解释、翻译、总结；所有高亮与批注也会按书按章自动汇总进 EdgeEver，彻底告别在手机上反复复制粘贴密钥。
- **数据完全自主可控**：书籍与敏感凭据均在本机端到端加密后存放在你自己的云端存储，配合本机历史版本恢复与离线加密恢复包，换机或误删都能安心找回。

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

Leeef Reader 仅作为本地阅读工具，不提供也不托管任何电子书内容，请自行确保所导入文件的合规来源。如选择接入第三方 AI、云存储等服务，相关使用方式与隐私规则以对应服务商的条款为准。

## 许可证

[AGPL-3.0](LICENSE)
