# AGENTS.md

本文件约束参与 Leeef Reader 开发与发布的 AI 代理和协作者。当前主线是 Tauri（`apps/reader`），不是 Flutter。技术栈与开发入口优先参考 `README.md` 和 `docs/tauri-reader.md`。

## 协作表达与文档约定

- **主要供 AI 使用的执行细则**只写会影响执行或判断的项目特有要求，省略 AI 已知的常识、通用最佳实践和重复说明。方案、约束及 Issue/PR 回复只写项目特有要求、结论、关键依据和待办，保留影响决策的风险、例外和未验证项，按需展开。
- **仅维护中文版例外**：`docs/agent-issue-patrol.zh-CN.md`、`docs/agent-patrol-schedule.zh-CN.md` 为内部巡检细则，仅维护简体中文版，不创建英文副本。

## 变更风险评估

- **面向所有用户修复**：修复必须进入产品代码，对后续版本的所有用户生效；不得只处理维护者本机状态。
- **先评估后实现**：动手前说明功能价值、影响范围、最坏后果、回滚方案和未验证项；低价值但可能扰动成熟链路的需求，默认拒绝或提供低风险替代方案。
- **核心链路从严**：安装器、Tauri 自动升级、SQLite 书库与同步存储、受信任设备配对加解密与迁移、Android/iOS 原生桥接（`native-bridge`）及商店发布配置的机制变更按高风险处理，须评估并验证跨版本或对应平台链路；未完成对应平台及真机验证时须标明风险，不得保证“不影响现有用户/自动升级”。
- **超长文件演进**：不在功能或修复变更中顺手大拆存量超长文件；向 >1000 行的业务代码文件新增独立逻辑时优先外提为独立模块（i18n、数据、样式及测试文件除外）。
- **本地验证按需分级**：前端/UI 或 TypeScript 改动至少跑 `apps/reader` 的 `bun run test` 与 `bun run build`（及受影响的脚本测试）；涉及 Rust/Tauri 后端、SQLite 或 MCP 改动须补跑 `apps/reader/src-tauri` 的 `cargo test --lib`；移动端原生改动无可用 USB 真机时须明确记录真机验证未完成。

## UI 与交互设计

- 新增或调整 UI 与交互时，尽量参考 Readest 的界面布局、操作流程和交互反馈，并结合 Leeef Reader 的功能和各平台的使用习惯做适配。
- **组件与样式约束（shadcn/ui + Tailwind CSS v4）**：
  - 优先使用 `apps/reader/src/components/ui/` 中通过 shadcn/ui 安装的原生组件（缺失时使用 `bunx shadcn@latest add <component>` 安装），并使用 Tailwind CSS v4 原子类与语义化主题 Token（`bg-background`、`text-foreground`、`var(--highlight-gold)` 等）编排布局和样式。
  - **除非必要，禁止自己重复造轮子**：不得手写已有 shadcn/ui 等价物的交互控件（如 Switch、ToggleGroup、Popover、Collapsible、Progress、Dialog、Sheet、Tabs、Slider、Select 等），也不得在 `App.css` 等文件中新增常规布局/排版/卡片/按钮样式。
  - 仅在以下必要底层场景允许保留极少量原生 CSS：`foliate-view` 阅读 iframe 内部注入样式（`bookStyles.ts`）、移动端安全区与软键盘动态避让计算（`env(safe-area-inset-*)` / `--leeef-keyboard-bottom`）、以及跨组件/Portal 级底层状态联动（如翻页截屏隐藏、禁用遮罩模糊）。

## Android 调测规则

- Android 端的调试、测试和回归只允许使用通过 USB 连接的真机。禁止创建、启动或使用 Android 模拟器（包括 AVD）进行任何调测，也不得在未连接 USB 真机时回退到模拟器；此时应如实说明真机不可用并跳过相关调测。

## GitHub 协作

- **回复语言**：Issue、PR 及 Review（含行内意见）遵循对方指定语言，否则使用正文或讨论的主要语言；混合或不明时默认英文，不受本地对话语言影响。
  - **非中文 Issue / PR 中文简要说明**：查看、评审或巡检打开的非中文 Issue 或 PR 时，若尚未发过中文简要说明，单独发一条简短通俗的中文评论概括其反馈的问题/诉求或实现的功能（对 PR 同时附 1–2 句面向维护者的功能价值判断与建议）。每个 Issue / PR 仅发一次（仅核心目标或价值结论实质变化时补充），其余回复仍按对方语言回复。
- **基于 Issue 的提交**：基于 Issue 开发时，提交并推送须关联该 Issue（巡检自动修复写 `Refs #<编号>`，避开自动关闭关键词）。
- **合并后同步本地**：合并 PR 后，本地若在 `main` 且工作区干净，须 `git fetch` 并快进到 `origin/main`。工作区不干净或不能快进时停止并说明，禁止 reset、rebase 或覆盖改动。

## 巡检共用约定

- 每轮读取本文件和 [Issue 巡检细则](docs/agent-issue-patrol.zh-CN.md)；规则文件缺失或无法读取时仅报告，不凭记忆写入。定时巡检按对应细则的默认授权边界执行（调用方声明更窄范围时从严），禁止修改主工作区、关闭 Issue/PR、发布版本、执行部署或安装/启动本地新版应用。巡检对话用中文简短汇报，GitHub 沟通语言按 [GitHub 协作](#github-协作) 执行。
- **巡检标签约定**：Issue 的 `awaiting-implementation` 表示维护者已批准自动实现，`awaiting-plan-confirmation` 表示因高风险改动或方案阻塞等待维护者确认，`awaiting-release` 表示整条 Issue 全部诉求已合入 `main`、等待下次正式 Release 后自动回链并关单（三者互斥，见 [Issue 巡检细则](docs/agent-issue-patrol.zh-CN.md)）。
- 状态默认存于 `git rev-parse --git-common-dir` 下的 `agent-patrol/<仓库目录>/`，可由调用方指定。状态不提交，交接沿用同一目录。
- 扫描成功才推进时间，失败项保留待重试。写入超时先查结果，状态丢失从 GitHub 历史恢复。无实质变化时只简报当前状态。
- **GitHub 写入校验**：发评论、评审或创建 Issue 优先使用 GitHub MCP 工具或 `gh issue/pr ... --body-file -`（若用 `gh api` 从 stdin 读正文必须用 `-F body=@-`，禁止 `-f body=@-`）；写入后须核对远端返回的实际 `body`（非空且非 `@-` 等字面占位符）再记入状态。
- 各任务加独占锁，原子写入状态。巡检使用独立 `git worktree`（禁止建在主工作区或 `.git/` 内，可由调用方指定）：
  - **写入专用 worktree**（用于 Issue 巡检改代码与推送）：默认 `${XDG_CACHE_HOME:-~/.cache}/agent-patrol/<仓库目录>/worktree`（不可写时回退 `${TMPDIR:-/tmp}/agent-patrol/<仓库目录>/worktree`），共用状态目录中的 `workspace-write.lock`。仅写入 worktree 遇归属不明改动、持锁失败或无法无冲突解决的推送冲突时转为只读。
  - 主工作区未提交改动或分支切换不阻塞巡检，所有巡检均禁止改动主工作区。

## GitHub Actions 与 Release 规则

1. **Fork 工作流边界**：仅官方仓库需要的签名、商店交付、GitHub Release 资产上传和发布审计 Job，必须使用 `github.repository == 'tianma-if/leeef-reader'` 的 Job 级门禁，避免下游 Fork 分配 Runner 或尝试访问官方 Environment。
2. **版本格式与递增**：正式 Tag 和 GitHub Release 标题使用 `vX.Y.Z`，不得使用 Draft 或 Prerelease 作为最终状态。发版必须显式选择 SemVer 的 `patch`、`minor` 或 `major`；未指定时由发布代理根据变更自行决定并在审计记录中说明依据，不得为此暂停发版询问用户。禁止为了维持发版节奏把用户可感知的新能力或新平台压成 patch。版本写在 `apps/reader/src-tauri/tauri.conf.json` 与 `apps/reader/package.json`，必须与 Tag 一致。
3. **发布基线与官网边界**：以上一个正式 Release 为审计基线。Release 说明必须覆盖该基线后的全部客户端用户可感知变化；纯测试、重构、CI、文档或官网目录（`apps/website/**`）提交不计入客户端 SemVer 递增，也不进入公开 Release 说明，但必须在发布审计记录中给出明确理由。官网通过 `.github/workflows/website-deploy.yml` 独立验证与部署，不耦合进客户端 CI 门禁，并通过 `.gitattributes` 的 `export-ignore` 从 GitHub Release 自动源码包中排除。
4. **平台范围**：不得在 Release 中宣称尚未交付或未经验证的平台。Android 以 Google Play 轨道中的 Play App Signing 构建为准，iOS 以 App Store Connect/TestFlight 构建为准，macOS 以签名、公证且带 Tauri Updater 签名资产与 `latest.json` 的 universal DMG/ZIP 为准。Windows 在没有可信 Authenticode 证书时按 EdgeEver 的预览版交付：未签名的 x64 NSIS 安装包，加上与客户端内置公钥匹配的 Tauri Updater 签名、`SHA256SUMS-windows.txt` 和合并后的 `latest.json`。无需在每次 Release 公开说明中重复写 SmartScreen 拦截提示（README 已统一说明），但不得宣称 Authenticode 签名或发布者身份。缺少更新签名、校验和或资产审计失败时，不得把 Windows 列为已交付。获得证书后改为签署全部 PE 和安装包，并在签名完成后再生成更新清单。Linux 对齐 EdgeEver 交付 x64 AppImage：固定在 Ubuntu 22.04 构建并校验 ELF64 x86_64 与 glibc ≤ 2.35 基线，附带与客户端内置公钥匹配的 Tauri Updater 签名（`.AppImage.sig`）、`SHA256SUMS-linux.txt` 和合并后的 `latest.json`（`linux-x86_64`）；缺少更新签名、校验和、基线校验或资产审计失败时，不得把 Linux 列为已交付。
5. **验证命令**：正式发布前必须通过 `apps/reader` 的 `bun ci` 与 `bun run build`、`apps/reader/src-tauri` 的 `cargo test --lib`，以及 `.github/workflows/ci.yml`。移动端真机回归作为建议检查，不是 production 发布的前置门禁；未执行时如实记录，不得宣称通过。不得对 `published` 事件跑旧的 Flutter Job（`google-play.yml` / `ios-app-store.yml` / `macos-dmg.yml`）。
6. **Draft 内准备资产后自动公开与关单**：先创建 `vX.Y.Z` Draft Release，再通过带 `release_tag` 的正式资产工作流构建、签名、公证并上传资产。macOS DMG、ZIP、`.app.tar.gz`、Windows x64 安装器、Linux x64 AppImage、对应 `.sig`、`SHA256SUMS-{windows,linux}.txt` 和合并的 `latest.json` 齐全且完整工作流成功后必须立即公开该 Release，并自动关闭本次关联的 Release 跟踪 Issue、更早的未关闭旧版发布跟踪 Issue，以及公开说明 `关联 Issue` / `Related Issue` 中列出的本次已完整解决 Issue（按 Issue 主要语言回链 Release 后关闭并移除 `awaiting-release` 标签；已关闭的 Issue 仅补回链与清理该标签，保留原关闭原因），不得暂停询问用户确认。`published` 事件只允许审计已有资产，禁止在 Release 已公开后才首次构建或上传正式资产。
7. **签名边界**：签名证书、密钥库、API Key、Tauri Updater 私钥及密码必须保存在仓库外或受保护的 GitHub Environment 中，严禁提交到 Git。Android 正式交付必须启用 Play App Signing；桌面端更新包（macOS `.app.tar.gz`、Windows NSIS `.exe`、Linux `.AppImage`）必须使用与客户端内置公钥匹配的固定私钥签名，`latest.json` 必须引用同一 Release 的更新包并内嵌其签名。
8. **失败处理**：任一阻塞验证、签名、公证、上传或资产审计失败时，Release 必须保持或恢复为 Draft；修复并重新执行门禁后才可公开。不得发布已知损坏、缺少声明资产或版本不一致的 Release。
9. **商店交付**：正式发版默认同时交付 Google Play production（`completed`），并将 iOS 构建上传 App Store Connect、关联正式版本、提交审核，设置为审核通过后自动发布；不要求先经过 internal、draft、TestFlight 测试分发或真机回归，也不得为此暂停询问用户选择渠道。平台自身要求的构建处理、资料与审核仍需完成。商店上传或送审不等于正式上架，商店状态必须单独核验并写入跟踪 Issue；完成 GitHub Release 公开与商店提交/送审后即可关闭跟踪 Issue（不得长期保留为 Open 等待人工审核），后续审核或上架复核结果继续追加到该 Issue 评论中。
10. **发布后行为**：发布流程默认不得下载、覆盖安装或启动开发者机器上的现有应用。已安装的 macOS / Windows / Linux 客户端通过 Tauri Updater 更新，Android 客户端通过 Google Play Flexible Update 更新，iOS 客户端遵循 App Store 自动更新设置；只有用户明确要求时才执行本机安装验收。
11. **Release 说明**：公开说明使用中英文双语，只写用户可感知的变化、影响和必要的升级提醒。类型检查、构建命令、签名、公证、资产复用等技术验证细节留在 Actions 或关联 Issue，不写入公开正文。外部贡献在对应条目末尾注明账号与 PR（如 `感谢 @username（#<pr>）。` / `Thanks to @username (#<pr>).`），维护者本人无需署名。`关联 Issue` / `Related Issue` 固定先写本次发布跟踪 Issue，再按编号顺序列出上一正式 Release 基线以来本次已完整解决的同仓库 Issue（须同时核对基线后提交的 `Refs #<编号>` 与打开的 `awaiting-release` Issue；无已解决功能/修复 Issue 时仅写跟踪 Issue；禁止列入 PR 编号、仅相关或仅完成部分阶段的 Issue），正式公开后由工作流自动回链并关闭。推荐结构：

```md
## 主要更新

- 面向用户说明本次变化及影响。

关联 Issue：#<release-issue>, #<resolved-issue>

## Key Changes

- Summarize the user-visible change and its impact.

Related Issue: #<release-issue>, #<resolved-issue>
```

Google Play production、iOS App Store Connect 上传与 macOS Tauri Updater 资产已接到 `.github/workflows/tauri-release.yml`。不要用旧的 `google-play.yml` / `ios-app-store.yml` / `macos-dmg.yml` 对正式 Tag 发版。

## 标准发布入口

正式资产走 `tauri-release.yml`（`workflow_dispatch`，`release_tag`，默认 `platforms: all`）。不要对 `main` 打正式 Tag 走旧的 Flutter 资产 Job。
