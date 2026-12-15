# AGENTS.md

本文件约束参与 Leeef Reader 开发与发布的 AI 代理和协作者。当前主线是 Tauri（`apps/reader`），不是 Flutter。技术栈与开发入口优先参考 `README.md` 和 `docs/tauri-reader.md`。

## UI 与交互设计

- 新增或调整 UI 与交互时，尽量参考 Readest 的界面布局、操作流程和交互反馈，并结合 Leeef Reader 的功能和各平台的使用习惯做适配。
- **组件与样式约束（shadcn/ui + Tailwind CSS v4）**：
  - 优先使用 `apps/reader/src/components/ui/` 中通过 shadcn/ui 安装的原生组件（缺失时使用 `bunx shadcn@latest add <component>` 安装），并使用 Tailwind CSS v4 原子类与语义化主题 Token（`bg-background`、`text-foreground`、`var(--highlight-gold)` 等）编排布局和样式。
  - **除非必要，禁止自己重复造轮子**：不得手写已有 shadcn/ui 等价物的交互控件（如 Switch、ToggleGroup、Popover、Collapsible、Progress、Dialog、Sheet、Tabs、Slider、Select 等），也不得在 `App.css` 等文件中新增常规布局/排版/卡片/按钮样式。
  - 仅在以下必要底层场景允许保留极少量原生 CSS：`foliate-view` 阅读 iframe 内部注入样式（`bookStyles.ts`）、移动端安全区与软键盘动态避让计算（`env(safe-area-inset-*)` / `--leeef-keyboard-bottom`）、以及跨组件/Portal 级底层状态联动（如翻页截屏隐藏、禁用遮罩模糊）。

## Android 调测规则

- Android 端的调试、测试和回归只允许使用通过 USB 连接的真机。禁止创建、启动或使用 Android 模拟器（包括 AVD）进行任何调测，也不得在未连接 USB 真机时回退到模拟器；此时应如实说明真机不可用并跳过相关调测。

## GitHub Actions 与 Release 规则

1. **Fork 工作流边界**：仅官方仓库需要的签名、商店交付、GitHub Release 资产上传和发布审计 Job，必须使用 `github.repository == 'tianma-if/leeef-reader'` 的 Job 级门禁，避免下游 Fork 分配 Runner 或尝试访问官方 Environment。
2. **版本格式与递增**：正式 Tag 和 GitHub Release 标题使用 `vX.Y.Z`，不得使用 Draft 或 Prerelease 作为最终状态。发版必须显式选择 SemVer 的 `patch`、`minor` 或 `major`；未指定时由发布代理根据变更自行决定并在审计记录中说明依据，不得为此暂停发版询问用户。禁止为了维持发版节奏把用户可感知的新能力或新平台压成 patch。版本写在 `apps/reader/src-tauri/tauri.conf.json` 与 `apps/reader/package.json`，必须与 Tag 一致。
3. **发布基线与官网边界**：以上一个正式 Release 为审计基线。Release 说明必须覆盖该基线后的全部客户端用户可感知变化；纯测试、重构、CI、文档或官网目录（`apps/website/**`）提交不计入客户端 SemVer 递增，也不进入公开 Release 说明，但必须在发布审计记录中给出明确理由。官网通过 `.github/workflows/website-deploy.yml` 独立验证与部署，不耦合进客户端 CI 门禁，并通过 `.gitattributes` 的 `export-ignore` 从 GitHub Release 自动源码包中排除。
4. **平台范围**：不得在 Release 中宣称尚未交付或未经验证的平台。Android 以 Google Play 轨道中的 Play App Signing 构建为准，iOS 以 App Store Connect/TestFlight 构建为准，macOS 以签名、公证且带 Tauri Updater 签名资产与 `latest.json` 的 universal DMG/ZIP 为准。Windows 在没有可信 Authenticode 证书时按 EdgeEver 的预览版交付：未签名的 x64 NSIS 安装包，加上与客户端内置公钥匹配的 Tauri Updater 签名、`SHA256SUMS-windows.txt` 和合并后的 `latest.json`。无需在每次 Release 公开说明中重复写 SmartScreen 拦截提示（README 已统一说明），但不得宣称 Authenticode 签名或发布者身份。缺少更新签名、校验和或资产审计失败时，不得把 Windows 列为已交付。获得证书后改为签署全部 PE 和安装包，并在签名完成后再生成更新清单。Linux 对齐 EdgeEver 交付 x64 AppImage：固定在 Ubuntu 22.04 构建并校验 ELF64 x86_64 与 glibc ≤ 2.35 基线，附带与客户端内置公钥匹配的 Tauri Updater 签名（`.AppImage.sig`）、`SHA256SUMS-linux.txt` 和合并后的 `latest.json`（`linux-x86_64`）；缺少更新签名、校验和、基线校验或资产审计失败时，不得把 Linux 列为已交付。
5. **验证命令**：正式发布前必须通过 `apps/reader` 的 `bun ci` 与 `bun run build`、`apps/reader/src-tauri` 的 `cargo test --lib`，以及 `.github/workflows/ci.yml`。移动端真机回归作为建议检查，不是 production 发布的前置门禁；未执行时如实记录，不得宣称通过。不得对 `published` 事件跑旧的 Flutter Job（`google-play.yml` / `ios-app-store.yml` / `macos-dmg.yml`）。
6. **Draft 内准备资产后自动公开与关单**：先创建 `vX.Y.Z` Draft Release，再通过带 `release_tag` 的正式资产工作流构建、签名、公证并上传资产。macOS DMG、ZIP、`.app.tar.gz`、Windows x64 安装器、Linux x64 AppImage、对应 `.sig`、`SHA256SUMS-{windows,linux}.txt` 和合并的 `latest.json` 齐全且完整工作流成功后必须立即公开该 Release，并自动关闭本次关联的 Release 跟踪 Issue 及更早的未关闭旧版发布跟踪 Issue，不得暂停询问用户确认。`published` 事件只允许审计已有资产，禁止在 Release 已公开后才首次构建或上传正式资产。
7. **签名边界**：签名证书、密钥库、API Key、Tauri Updater 私钥及密码必须保存在仓库外或受保护的 GitHub Environment 中，严禁提交到 Git。Android 正式交付必须启用 Play App Signing；桌面端更新包（macOS `.app.tar.gz`、Windows NSIS `.exe`、Linux `.AppImage`）必须使用与客户端内置公钥匹配的固定私钥签名，`latest.json` 必须引用同一 Release 的更新包并内嵌其签名。
8. **失败处理**：任一阻塞验证、签名、公证、上传或资产审计失败时，Release 必须保持或恢复为 Draft；修复并重新执行门禁后才可公开。不得发布已知损坏、缺少声明资产或版本不一致的 Release。
9. **商店交付**：正式发版默认同时交付 Google Play production（`completed`），并将 iOS 构建上传 App Store Connect、关联正式版本、提交审核，设置为审核通过后自动发布；不要求先经过 internal、draft、TestFlight 测试分发或真机回归，也不得为此暂停询问用户选择渠道。平台自身要求的构建处理、资料与审核仍需完成。商店上传或送审不等于正式上架，商店状态必须单独核验并写入跟踪 Issue；完成 GitHub Release 公开与商店提交/送审后即可关闭跟踪 Issue（不得长期保留为 Open 等待人工审核），后续审核或上架复核结果继续追加到该 Issue 评论中。
10. **发布后行为**：发布流程默认不得下载、覆盖安装或启动开发者机器上的现有应用。已安装的 macOS / Windows / Linux 客户端通过 Tauri Updater 更新，Android 客户端通过 Google Play Flexible Update 更新，iOS 客户端遵循 App Store 自动更新设置；只有用户明确要求时才执行本机安装验收。
11. **Release 说明**：公开说明使用中英文双语，只写用户可感知的变化、影响和必要的升级提醒。类型检查、构建命令、签名、公证、资产复用等技术验证细节留在 Actions 或关联 Issue，不写入公开正文。推荐结构：

```md
## 主要更新

- 面向用户说明本次变化及影响。

关联 Issue：#<issue-number>

## Key Changes

- Summarize the user-visible change and its impact.

Related Issue: #<issue-number>
```

Google Play production、iOS App Store Connect 上传与 macOS Tauri Updater 资产已接到 `.github/workflows/tauri-release.yml`。不要用旧的 `google-play.yml` / `ios-app-store.yml` / `macos-dmg.yml` 对正式 Tag 发版。

## 标准发布入口

正式资产走 `tauri-release.yml`（`workflow_dispatch`，`release_tag`，默认 `platforms: all`）。不要对 `main` 打正式 Tag 走旧的 Flutter 资产 Job。
