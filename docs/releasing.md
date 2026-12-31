# 商店与桌面端发布

当前正式资产走 [`.github/workflows/tauri-release.yml`](../.github/workflows/tauri-release.yml)：对 Draft Tag 手动调度，构建签名 macOS DMG/ZIP、Windows x64 NSIS 预览安装包、Linux x64 AppImage、Android APK/AAB（默认上传 Google Play production）和 iOS IPA（默认上传 App Store Connect、提交审核，并在审核通过后自动发布）。旧的 Flutter 工作流 `google-play.yml` / `ios-app-store.yml` / `macos-dmg.yml` 不得对正式 Tag 发版。

首次发布前，应先在 Apple Developer、App Store Connect 和 Google Play Console 创建应用；已登记的标识不可随意更换。仓库级发布约束见 [`AGENTS.md`](../AGENTS.md)，本页说明实际操作。

## 正式 Release 规则

- 正式 Tag 与 Release 标题使用 `vX.Y.Z`；`apps/reader/package.json`、`apps/reader/src-tauri/tauri.conf.json` 与 Rust crate 版本必须使用匹配的 `X.Y.Z`，Android `versionCode` 和 iOS `CFBundleVersion` 必须高于已经上传的构建。
- 必须按 SemVer 显式决定 patch、minor 或 major。用户可感知的新能力和新增平台不能仅因发版方便而归入 patch。
- 以上一个正式 Release 为基线审计变更，并使用中英文说明公开的用户可感知变化；构建、签名和公证细节留在 Actions 或关联 Issue。
- 先创建 Draft Release，在 Draft 内准备并核验 macOS、Windows、Linux 与 Android 资产，资产齐全后立即公开，不得停下来询问确认。Release 的 `published` 事件只审计已有资产；审计失败会尝试把 Release 恢复为 Draft。
- 正式发版默认交付 Google Play production（`completed`），并将 iOS 构建上传 App Store Connect、关联正式版本、提交审核，设置为审核通过后自动发布。internal、draft、TestFlight 测试分发和移动端真机回归均不是项目强制前置条件。平台自身的构建处理、资料与审核要求仍适用。
- Windows 在没有可信 Authenticode 证书时按预览版交付。安装包可以未签名，但必须带 Tauri Updater 签名、`SHA256SUMS-windows.txt`，并通过资产审计。无需在每次 Release 公开说明中重复写 SmartScreen 拦截提示（README 已统一说明），但不得宣称发布者签名。新增平台需选择 minor 或 major。

## 标准发布命令

发布规划器借鉴 EdgeEver 的显式版本升级、提交覆盖审计、双语变化映射和 Draft 准备边界。它默认只读，不会修改工作区、提交、Tag 或 GitHub 状态：

```bash
dart run tool/release.dart \
  --bump minor \
  --issue-title "Release Leeef Reader 1.1" \
  --label enhancement \
  --change-zh "新增面向用户的能力。" \
  --change-en "Add a new user-facing capability." \
  --change-commit "abcdef1"
```

多项变化按顺序重复 `--change-zh`、`--change-en` 和 `--change-commit`；一项变化可关联逗号分隔的多个提交。上一个正式 Release 之后的每个提交都必须被覆盖。不面向用户的提交使用带具体原因的显式排除：

```bash
--ignore-commit "1234567:仅调整 CI，不影响用户"
```

仅有发布流程、测试或文档调整且仍需发版时，使用 `--bump patch --maintenance`，不提供 `--change-*`，并用 `--ignore-commit` 为基线后的每个提交注明排除原因。工具仍执行完整提交覆盖审计；公开说明明确本次无用户可感知的功能变化，不虚构功能更新。

当前 Tauri 发版：确认 `main` 与 `origin/main` 一致并复用已通过的 CI；创建跟踪 Issue、同步 `apps/reader/package.json` 与 `apps/reader/src-tauri/tauri.conf.json` 版本、推送正式 Tag、创建 Draft Release（双语说明中的 `关联 Issue：#<跟踪单>, #<已解决单>...` 与 `Related Issue: #<跟踪单>, #<已解决单>...` 须同时列出本次跟踪 Issue 及基线以来已完整解决的同仓库 Issue，核对提交 `Refs #<编号>` 与打开的 `awaiting-release` 标签，不列入 PR 编号或部分实现 Issue），以该 Tag 调度 `tauri-release.yml`（默认 `platforms: all`、`upload_play: true`、`upload_appstore: true`、`submit_appstore: true`）。macOS 的 DMG/ZIP、Tauri Updater `.app.tar.gz`、`.sig`、Windows 安装包及 `.sig`、Linux x64 AppImage 及 `.sig` 与 Android 资产上传到 Draft 后，由 finalize 合并 `latest.json`、验签并审计；`platforms: all` 的选中任务全部成功后自动公开 GitHub Release，并自动回链和关闭本次关联的跟踪 Issue、更早的旧版未关闭 Release 跟踪 Issue，以及说明中列出的本次已完整解决 Issue（同步移除 `awaiting-release` 标签）。单平台运行只准备 Draft 资产，不自动公开或关单；可以在准备完成后运行完整流程。Google Play production（`completed`）以及 App Store Connect 上传、版本关联和送审由该工作流直接执行，不依赖 `published` 事件，也不走旧的 Flutter Job。

若版本文件已因未公开的 Draft 递增，显式添加 `--pending-draft vX.Y.Z`。
工具会验证该 Draft 的 Tag、构建号与当前版本一致，并且位于上一正式 Release 与当前提交之间；
新版本从该 Draft 继续递增，但变更覆盖仍从上一正式 Release 开始，不能漏掉未公开版本中的用户变化。
旧 Draft、Tag 和资产保持不变。该选项不会跳过 CI 或公开前的资产审计。

发布规划器自身的回归测试：

```bash
flutter test test/release_tool_test.dart
```

| 平台 | 应用标识 | 工作流 | 产物/目标 |
| --- | --- | --- | --- |
| Windows | `dev.leeef.leeef-reader` | `Tauri signed release` | 未做 Authenticode 签名的 x64 NSIS 预览 `.exe`、Tauri Updater `.sig`、`SHA256SUMS-windows.txt` 与合并后的 `latest.json` |
| Linux | `dev.leeef.leeef-reader` | `Tauri signed release` | Ubuntu 22.04 构建（glibc ≤ 2.35）的 x64 AppImage、Tauri Updater `.AppImage.sig`、`SHA256SUMS-linux.txt` 与合并后的 `latest.json` |
| Android | `dev.leeef.leeef_reader` | `Tauri signed release` | 签名 APK/AAB；默认 Play production `completed` |
| iOS | `dev.leeef.leeefReader` | `Tauri signed release` | 签名 IPA；默认上传 App Store Connect、提交审核、审核通过后自动发布 |
| macOS | `dev.leeef.leeef-reader` | `Tauri signed release` | Developer ID 签名并公证的 universal DMG/ZIP，以及签名的 Tauri Updater 包与 `latest.json` |

Apple Team ID 当前为 `9KA3NM38B6`。iOS App Store bundle id 为 `dev.leeef.leeefReader`。Flutter 时代的 Share Extension 与 App Group 未迁到 Tauri，当前 IPA 只签主应用。

## Google Play

在 GitHub 创建受保护的 `google-play` Environment，并配置：

- `ANDROID_KEYSTORE_BASE64`：上传密钥库的单行 base64。
- `ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。
- `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`：有对应应用发布权限的服务账号 JSON。

首次 AAB 通常需在 Play Console 手工创建应用并上传；随后工作流才能通过 API 更新轨道。官方仓库的 `tauri-release.yml` 从正式 Tag 构建签名 AAB，并以 `production` + `completed` 提交 Google Play，随后由 `play-store` 任务通过 Fastlane `supply` 自动同步 `store-assets/google-play/` 的中英文商店标题、简短/完整说明、512×512 图标、中英双语 1024×500 置顶大图以及 `store-assets/screenshots/android/{zh-CN,en-US}/` 的手机端截图（`sync_image_upload: true` 按 SHA-256 增量更新并清理旧截图）。每个新构建的 `versionCode` 必须高于 Play Console 已上传的构建；仅更新 Google Play 商店详情与截图时，可对已公开 Release 调度 `platforms: play-store`（或双商店一起用 `platforms: store-assets`）。Play App Signing 与仓库外保存的 upload key 应同时启用。

`changes_not_sent_for_review` 默认关闭；只有 Play 明确要求人工送审时才开启。若签名 AAB 已成功构建并保留为 Actions artifact，但商店提交失败，可在最新工作流上设置 `artifact_run_id` 和 `release_tag` 重试上传：工作流会校验原始运行来自官方仓库、对应同一 Tag 提交，且签名构建、权限检查和资产保存均成功，然后复用该 AAB，不重编译、不移动 Tag。复用来源仅接受原始构建工作流，不接受仅上传的重试运行。

本地正式构建时，在 `android/key.properties` 写入：

```properties
storeFile=/absolute/path/to/upload.jks
storePassword=...
keyAlias=...
keyPassword=...
```

然后运行 `bun run tauri android build --aab --target aarch64`。该文件和密钥库已被 Git 忽略。

也可以不创建本地文件，改用 `ANDROID_KEYSTORE_PATH`、`ANDROID_KEYSTORE_PASSWORD`、
`ANDROID_KEY_ALIAS` 和 `ANDROID_KEY_PASSWORD` 环境变量；CI 与临时发布机推荐使用这种方式。

正式 Android 包通过 Google Play Flexible Update 更新。应用启动、回到前台以及持续运行期间每 6 小时检查一次；发现新版后先显示说明，用户通过 Google Play 的系统确认后，安装包在后台下载，下载完成时 Leeef Reader 再提示“重启以更新”。Google Play 要求首次下载前由用户确认，应用不能绕过这个系统步骤。

该能力只对从 Google Play 安装、且当前账号有权获取更高 `versionCode` 的构建生效。如需真机回归，可通过 internal track 或 Internal App Sharing 验证：从旧版本启动，接受 Play 更新，等待后台下载完成，再确认重启后版本已升级。该检查不作为正式上架的前置门禁。直接侧载的 APK 仍可手动查看 GitHub Releases，但不会自行下载安装包。

Leeef Reader 不申请 `android.permission.REQUEST_INSTALL_PACKAGES`。发布工作流会检查合并后的 manifest，防止依赖意外加入 APK 自安装权限；请勿为侧载更新绕过这一约束。

## App Store Connect / TestFlight

在 GitHub 创建受保护的 `app-store` Environment：

- Variables：`APPSTORE_ISSUER_ID`、`APPSTORE_API_KEY_ID`。
- Secrets：`APPSTORE_API_PRIVATE_KEY`（`.p8` 内容）、`APPSTORE_CERTIFICATES_FILE_BASE64`（Apple Distribution `.p12` 的 base64）、`APPSTORE_CERTIFICATES_PASSWORD`。

API Key 至少需要 App Manager 权限。`tauri-release.yml` 的 iOS job 使用 `app-store` Environment：导入 Apple Distribution 证书，下载 bundle id `dev.leeef.leeefReader` 的 App Store provisioning profile，执行 `bun run tauri ios build --export-method app-store-connect`，把 IPA 上传到 App Store Connect；`ios-submit` 从 GitHub Release 双语说明生成“版本更新内容”（自动剥离仅 Android 的条目以避免 App Review 竞品平台告警），同步 `store-assets/app-store/` 的中英双语描述、关键词、促销文本以及 `store-assets/screenshots/ios/{zh-Hans,en-US}/` 的 iPhone 与 iPad 截图（默认开启 `upload_appstore_screenshots: true` 覆盖旧截图），关联精确版本与 build，提交审核，并设置为审核通过后自动发布。关闭 `upload_appstore` 可复用已经处理完成的 build；关闭 `submit_appstore` 才会停止在仅上传/TestFlight 状态。当前 Tauri 包没有 Flutter 时代的 Share Extension；不要再去下载 `dev.leeef.leeefReader.ShareExtension` 的 profile。

`CFBundleShortVersionString` 来自 `package.json` 版本。`CFBundleVersion` 默认是 `major * 1000000 + minor * 1000 + patch`（例如 2.2.0 → `2002000`），高于 Flutter 最后一次的 `25`。同一版本再次上传时用 `ios_build_number` 覆盖。工作流固定使用对应版本与 build 送审；上传成功、送审成功和正式上架是三个不同状态，发布审计必须分别记录。若 Apple 因缺少商店资料、协议或合规问卷拒绝送审，工作流必须失败并在 App Store Connect 补齐阻塞项后重跑，不能把仅上传成功当成发版完成。

iOS 客户端启动、回到前台以及持续运行期间每 6 小时查询公开 App Store 版本；发现新版时引导用户前往 App Store。App Store 应用不能自行下载和替换 IPA，后台下载与安装由 iOS 的“App 更新”系统设置控制，因此不得宣称应用内可以绕过系统自动安装。

## macOS DMG 与自动更新

macOS 正式包由 `tauri-release.yml` 执行 `bun run tauri build --target universal-apple-darwin --bundles dmg,app`，使用 Developer ID 签名并通过 App Store Connect API 公证。`createUpdaterArtifacts` 同时生成 `.app.tar.gz` 与 `.sig`；工作流为 Intel 和 Apple Silicon 写入同一 universal 包的 `latest.json` 条目。

GitHub 的 `macos-distribution` Environment 配置：

- Variables：`APPSTORE_ISSUER_ID`、`APPSTORE_API_KEY_ID`。
- Secrets：`MACOS_CERTIFICATES_FILE_BASE64`、`MACOS_CERTIFICATES_PASSWORD`、`MACOS_CERTIFICATE_NAME`、`APPSTORE_API_PRIVATE_KEY`。
- Tauri Updater 签名 Secret：`TAURI_SIGNING_PRIVATE_KEY`。对应公钥固定在 `apps/reader/src-tauri/tauri.conf.json`；丢失后不能为已安装客户端发布可信更新。

正式发布时，先创建 Draft Release，再以该 Draft 的 Tag 作为 `release_tag` 运行工作流；工作流会从 Tag 构建、签名、公证，并向 Draft 附加 DMG、ZIP、`.app.tar.gz`、`.sig` 与 `latest.json`。Tag 必须与 `apps/reader/package.json` 和 `apps/reader/src-tauri/tauri.conf.json` 的版本一致。macOS Job 不单独上传 `latest.json`；finalize 从该 Release 的桌面资产统一生成它，避免覆盖 Windows 条目。完整流程的所有平台任务与审计成功后立即公开 Release。已安装的 macOS 客户端启动时立即检查，持续运行期间每 5 分钟静默下载并验证签名；安装准备完成后提示用户重启。

首次配置更新签名时，将仓库外保存的私钥写入 GitHub Environment：

```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY \
  --repo tianma-if/leeef-reader \
  --env macos-distribution \
  < /path/to/tauri-updater-private-key
```

私钥必须与 `tauri.conf.json` 的 `plugins.updater.pubkey` 匹配。不要重新生成或提交私钥；应把它作为发布凭据加密备份。

## Windows x64 预览版与自动更新

Windows 使用 `windows-2022` Runner，从正式 Tag 构建 NSIS 安装器。`tauri.windows.conf.json` 自动覆盖打包目标，不改变 macOS 的 DMG/App 配置。当前覆盖 x64，不宣称提供 ARM64 原生包。CI 会在 Windows 上运行前端测试、Rust 库测试和不带 Authenticode 的 NSIS 构建；CI 包不上传正式 Release。

当前没有可购买的可信 Authenticode 证书，做法与 EdgeEver 的 Windows 预览版相同：安装包和主程序不做发布者签名，SmartScreen、杀毒软件或组织策略可能提示风险或阻止安装。这是预览阶段的预期现象，已在 README 中统一说明；无需在每次 Release 公开说明中重复附加该提示，但仍不得宣称发布者签名或建议用户关闭系统安全控制。

更新通道不依赖未签名文件。Tauri Updater 使用已经配置在 `macos-distribution` 的固定私钥为安装包生成 `.sig`，公钥内置在客户端。`finalize` 用这把公钥验证签名，并核对 `SHA256SUMS-windows.txt` 与安装包字节一致后，才把 `windows-x86_64` 写入 `latest.json`。签名缺失、公钥不匹配或校验和不一致时，Release 保持 Draft。不要新生成这把私钥。

以后买到可导出的代码签名证书时，把 `WINDOWS_CERTIFICATE_BASE64`、`WINDOWS_CERTIFICATE_PASSWORD` 和 `WINDOWS_TIMESTAMP_URL` 配进同一个 Environment。工作流会改签全部 PE 和安装包，并核验证书指纹与时间戳。签名会改变文件字节，因此必须先签名，再生成 `.sig`、校验和与 `latest.json`。证书缺失时继续发未签名预览版，不得伪造 PFX。

产物是 `Leeef-Reader-X.Y.Z-windows-x64-setup.exe`、同名 `.sig` 和 `SHA256SUMS-windows.txt`。Tauri 2 直接复用安装器进行更新，不需要另造更新 ZIP。`finalize` 下载该 Draft 的资产，生成同时包含 `darwin-aarch64`、`darwin-x86_64`、`windows-x86_64` 和 `linux-x86_64` 的 `latest.json`，并确认 URL、版本、签名与附件一致。单平台重试会保留已存在的其他桌面平台；发现残缺资产时失败，不会静默删除更新入口。

手动选择 `platforms: windows` 或 `platforms: linux` 只准备对应平台的 Draft 资产。`platforms: all` 才会在全部任务成功且资产审计通过后公开。所有构建上传必须针对 Draft；`appstore-submit`、`play-store` 与 `store-assets` 只做商店图文同步与送审，允许复用已公开 Release。`published` 事件只审计现有附件，失败恢复 Draft，不构建或上传资产。

## Linux x64 AppImage 与自动更新

Linux 对齐 EdgeEver 策略：使用 `ubuntu-22.04` Runner 从正式 Tag 构建 x86_64 AppImage。`tauri.linux.conf.json` 自动覆盖打包目标为 `["appimage"]`，整理 Linux MIME 关联并关闭 `bundleMediaFramework` 以控制包体，不影响 macOS 和 Windows 配置。构建过程固定启用 `APPIMAGE_EXTRACT_AND_RUN=1` 与 `NO_STRIP=true`（Rust release profile 已自带 `strip = true`，避免 `linuxdeploy` 在较新工具链上处理 `.relr.dyn` 失败）。

产物是 `Leeef-Reader-X.Y.Z-linux-x64.AppImage`、同名 `.sig` 和 `SHA256SUMS-linux.txt`。CI 与发布工作流都会运行 `apps/reader/scripts/verify-linux-package.mjs`，核验主二进制和 AppImage 解包后的二进制均为 ELF64 x86_64 且不超过 glibc 2.35 基线，并检查 `.desktop` 启动器中的电子书 MIME 类型与 `leeef-reader://` 深链声明。

Linux 更新通道与 macOS / Windows 共用 `macos-distribution` 中的固定 `TAURI_SIGNING_PRIVATE_KEY`（Minisign Ed25519）与客户端内置公钥。`finalize` 用该公钥验证 `.AppImage.sig` 并核对 `SHA256SUMS-linux.txt` 后，才把 `linux-x86_64` 写入合并后的 `latest.json`。Tauri 2 更新插件在后台下载并验签新版 AppImage，用户确认重启后原地替换当前 AppImage 并拉起新进程（要求用户对当前 AppImage 及所在目录具备写权限）。用户侧运行与排障说明见 [`docs/linux.zh-CN.md`](linux.zh-CN.md) 与 [`docs/linux.md`](linux.md)；在首个包含 Linux 资产的正式版本公开前，不提前在 README 或官网露出 Linux 下载入口。

Windows、Linux 和 macOS 在后台下载并验证更新，用户点击“立即重启”后才安装。Windows 安装阶段会退出应用并由安装器重启，Linux 原地替换 AppImage 后重启。正式发布不会在开发者本机下载安装包或启动应用。

发布资产、Linux 产物体检与商店元数据审计回归：

```bash
cd apps/reader
node --test scripts/release-assets.test.mjs scripts/store-metadata.test.mjs scripts/verify-linux-package.test.mjs
```

## 发布检查

1. 确认 `main` 与 `origin/main` 一致且工作区干净；以上一个正式 Release 为基线整理中英文用户变更，并在 `关联 Issue` / `Related Issue` 列出本次跟踪 Issue 及全部已完整解决的同仓库 Issue（核对 `Refs #<编号>` 与打开的 `awaiting-release` Issue）。
2. 显式选择 SemVer 级别，同步更新 `package.json`、`tauri.conf.json`、`Cargo.toml` 与锁文件；确认移动端构建号严格递增。
3. 等待当前源码提交的跨平台 CI 全部通过；该工作流执行 `apps/reader` 的 Bun 测试/构建、`apps/reader/src-tauri` 的 `cargo test --lib`，以及 Windows x64 NSIS 和 Linux x64 AppImage（Ubuntu 22.04 / glibc ≤ 2.35）构建检查。发布规划器会直接复用这一结果，不重复执行同一套门禁。
4. 创建 `vX.Y.Z` Draft Release，使用同一 Tag 运行 `Tauri signed release`（默认 `platforms: all`），确认 macOS DMG/ZIP/`.app.tar.gz`/`.sig`、Windows x64 安装器/`.sig`/`SHA256SUMS-windows.txt`、Linux x64 AppImage/`.sig`/`SHA256SUMS-linux.txt`、合并的 `latest.json` 与 Android APK/AAB 已上传且工作流成功。Windows 没有 Authenticode 证书时，安装包保持未签名预览版。
5. 完整流程审计成功后由 finalize 立即公开 GitHub Release。Google Play production 与 App Store Connect 上传由 `tauri-release.yml` 直接执行，无需先经过测试渠道，也不得为此询问用户。建议检查真机导入、阅读、分享导入、后台音频、同步和 Android 更新流程；如未执行，如实记录，不阻塞正式上架或送审，也不得将其标记为通过。
6. 在 Intel 与 Apple Silicon Mac 上验证 DMG 可挂载、拖入 Applications，并运行 `spctl --assess --type execute --verbose "Leeef Reader.app"`；从前一正式版本启动应用，确认新版 `.app.tar.gz` 静默下载并验签后出现“重启以更新”，重启后版本号已更新。该 macOS 验收仍按发布后行为执行，默认不覆盖安装开发者机器上的现有应用。
7. 确认 `tauri-release.yml` 的 macOS、Windows、Linux、Android、iOS、finalize job 已成功，且本次发布跟踪 Issue 与说明中列出的已解决 Issue 均已由工作流自动回链、关闭并清理 `awaiting-release` 标签（若因历史原因仍为 Open 则手动补齐）；分别核验 Play 生产轨道、App Store Connect 处理/送审和正式上架状态并记录在跟踪 Issue 评论中，不将上传成功等同于上架成功。
