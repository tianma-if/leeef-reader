<div align="center">
  <img src="../../assets/brand/leeef-reader-logo.png" alt="Leeef Reader ロゴ" width="64" height="64" />
  <h1>Leeef Reader</h1>
  <p>
    <b>プライベートクラウドによるエンドツーエンド暗号化同期とネイティブ MCP を備えた、オープンソースのクロスプラットフォーム電子書籍リーダー。あなたの蔵書を AI から検索・管理できるナレッジベースに変えます。</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/leeef-reader/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/leeef-reader?color=eab308&amp;label=Stars" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="https://img.shields.io/github/v/release/tianma-if/leeef-reader?color=16a34a&amp;label=Release" alt="最新リリース" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases"><img src="https://img.shields.io/github/downloads/tianma-if/leeef-reader/total?color=0284c7&amp;label=Downloads" alt="GitHub Release ダウンロード数" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tianma-if/leeef-reader/ci.yml?branch=main&amp;label=CI" alt="CI ステータス" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-2563eb" alt="ライセンス: AGPL v3" /></a>
    <a href="#sponsor"><img src="https://img.shields.io/badge/Sponsor-Leeef_Reader-ea4aaa?logo=github-sponsors" alt="スポンサー・支援" /></a>
  </p>
  <p>
    <a href="../../README.md">English</a> | <a href="../../README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <b>日本語</b> | <a href="README.de.md">Deutsch</a> | <a href="README.es.md">Español</a> | <a href="README.fr.md">Français</a> | <a href="README.pt-BR.md">Português (Brasil)</a>
  </p>
  <p>
    <a href="#downloads">📥 ダウンロード</a> &nbsp;|&nbsp;
    <a href="#reading">📖 読書体験</a> &nbsp;|&nbsp;
    <a href="#sync">☁️ プライベートクラウド同期</a> &nbsp;|&nbsp;
    <a href="#ai">🔌 MCP と AI</a> &nbsp;|&nbsp;
    <a href="#setup">⚡ クイックセットアップ</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ 開発者ガイド</a> &nbsp;|&nbsp;
    <a href="#community">💬 コミュニティ</a>
  </p>
  <p>
    <img src="../../assets/readme/leeef-reader-hero-en.webp" alt="Leeef Reader のモバイル読書画面とデスクトップ本棚のプレビュー" width="900" />
  </p>
</div>

<a id="downloads"></a>
## ダウンロード

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/macos-dark.svg" /><img src="../../assets/readme/platforms/macos.svg" alt="macOS 版 Leeef Reader をダウンロード" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="Windows 版 Leeef Reader をダウンロード" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/tux-dark.svg" /><img src="../../assets/readme/platforms/tux.svg" alt="Linux x64 AppImage 版 Leeef Reader をダウンロード" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="../../assets/readme/platforms/google-play.svg" alt="Google Play で Leeef Reader を入手" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/app/id6805425493"><img src="../../assets/readme/platforms/app-store.svg" alt="App Store で Leeef Reader をダウンロード" width="40" height="40" /></a>
</p>

- **macOS**：[GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) からユニバーサルインストーラーをダウンロード。
- **Windows**：[GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) から x64 インストーラーをダウンロード。
- **Linux**：[GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) から x64 AppImage をダウンロード（[Linux 利用ガイド](../linux.md)）。
- **Android**：[Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader) からインストール。
- **iOS / iPadOS**：[App Store](https://apps.apple.com/app/id6805425493) からインストール（中国本土の App Store では未配信のため、中国本土以外の Apple ID が必要です）。

---

<a id="why"></a>
## なぜ Leeef Reader を作ったのか

Leeef Reader は、**ローカルに自分の電子書籍ライブラリを持つ**多読家のために設計されており、長年の読書で蓄積される 3 つの課題を解決することに焦点を当てています。

- **蔵書を特定プラットフォームに閉じ込めない**：商用サブスクリプションでも同期はできますが、長年集めた数百冊の書籍・読書履歴・ハイライトが閉じたエコシステムにロックされてしまいます。あなたの蔵書は自身のプライベートクラウドに置くべきです——月額課金もベンダーロックインもありません。
- **AI 時代の双方向ナレッジループ**：読書とは、本質的に個人の知識体系を構築するプロセスです。ネイティブ MCP により、外部 AI エージェントは散らかった蔵書の整理・クレンジングを行えるだけでなく、**執筆や意思決定のための外部知識**として書籍本文やハイライトを自在に参照できます。
- **単なるエクスポートではなく構造化ノートへ**：ハイライトとメモを書籍・章ごとに目次アウトライン付きのノートへ自動集約（[EdgeEver](https://github.com/tianma-if/edgeever)・Notion・Obsidian へリアルタイム同期）し、あとから何度も振り返って活用できます。

---

<a id="reading"></a>
## 1. 読書体験

- **極めて滑らかなページめくり**：GPU 合成と iOS / Android のネイティブ描画により、連続スワイプへの即応や章の先読みに対応し、引っかかりのない読書を実現。モバイルでは指に追従するスライドめくり、デスクトップでは滑らかなアニメーションページ送りに対応し、連続スクロールも選べます。
- **幅広いフォーマットと読書機能**：EPUB、PDF（**PDF リフロー**と余白トリミング対応）、TXT、MOBI、AZW3、FB2 に対応。厳選フォント、ペーパー調・ダークテーマ、**E-Ink モード**、中国語簡体字・繁体字変換、TTS 読み上げに加え、主要 8 言語の UI を備えています。
- **ハイライト・引用カード・読書統計**：ページ全体の引き下げジェスチャーでブックマークを切り替え、複数書籍を横断したハイライト・メモ検索、Markdown / TXT エクスポート、シェア用引用画像カードの作成、さらに読書時間・連続読書日数・読書習慣の統計も内蔵しています。

<a id="sync"></a>
## 2. プライベートクラウドによるマルチデバイス同期

- **アカウント不要・独自クラウドでの暗号化同期**：ご自身の S3 互換ストレージ（Cloudflare R2、AWS S3、MinIO、その他のクラウド、自宅 NAS / VPS など）または WebDAV サーバーに接続。書籍、表紙、読書位置、ハイライト、メモ、ブックマーク、本棚はすべて端末上でエンドツーエンド暗号化してからアップロードされます。サブスクリプション料金やベンダーロックインはなく、1 冊あたり約 5 MB とすると Cloudflare R2 の無料枠だけで約 2,000 冊を転送料無料で保存可能。ローカルのバージョン履歴や暗号化オフライン復旧パッケージも備えています。
- **デスクトップで一度設定すれば、モバイルはクラウドへ直接同期**：同一 Wi-Fi での検出や QR ペアリングが必要なのは初回のみ。クラウド・AI・連携設定を暗号化してスマートフォンへ転送するため、モバイル側での手動キー入力は不要です。ペアリング後はデスクトップとモバイルがそれぞれ直接プライベートクラウド（S3 / WebDAV）と同期するため、PC の電源がオフでもいつでも同期可能。その後のモデル変更、キー更新、同期設定の変更もクラウド経由で自動同期され、再ペアリングは不要です（[設計ドキュメント（zh-CN）](../trusted-device-sync.md)）。
- **ワンクリック書き出し、いつでも出入り自由**：デスクトップ版では単冊・一括・ライブラリ全体の平文書き出し（`設定 → データとバックアップ`）に対応。本棚フォルダと「書名 - 著者名」で標準電子書籍を復元し、Markdown ハイライトとオープンな `library.json` も併せて出力できます。
- **リアルタイムノート同期（EdgeEver / Notion / Obsidian）**：統合ノートコネクタにより、ハイライトとメモを書籍・章ごとに [EdgeEver](https://github.com/tianma-if/edgeever)、Notion、またはローカルの Obsidian Vault へリアルタイム同期し、目次アウトラインを生成。管理対象ブロックのみを更新するため、ご自身の追記やバックリンクは上書きされません。任意の読書統計自動同期にも対応しています（[コネクタ仕様（zh-CN）](../note-connectors.md)）。

<p align="center">
  <img src="../../assets/example/sync-notes/edgeever.png" alt="Leeef Reader のハイライトを EdgeEver へ自動同期し、書籍・章ごとに整理してアウトラインを生成した例" width="820" />
  <br />
  <sub>例 1：EdgeEver への同期 —— 書籍・章ごとにハイライトとメモを自動集約しアウトラインを生成</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion1.png" alt="Leeef Reader から Notion データベースへの同期例：書名・著者・ハイライト数・評価・進捗プロパティを自動更新" width="420" />
      <br />
      <sub>例 2（左）：Notion データベース（著者・ハイライト数・進捗を自動更新）</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion2.png" alt="Leeef Reader から Notion 書籍ページへの同期例：章ごとのハイライト集約と右側の目次アウトライン" width="420" />
      <br />
      <sub>例 2（右）：Notion 書籍ページ（章ごとのハイライト集約とアウトライン）</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/obsidian.png" alt="Leeef Reader のハイライトをローカルの Obsidian Vault へ同期し、YAML プロパティと章別アウトラインを自動維持している例" width="820" />
  <br />
  <sub>例 3：ローカル Obsidian Vault への同期 —— YAML プロパティ（進捗・ハイライト数・タグ）と章別アウトラインを自動維持</sub>
</p>

<a id="ai"></a>
## 3. ネイティブ MCP と AI

- **組み込みローカル MCP サービス**：デスクトップ版ではデフォルトで自動起動（いつでも無効化可能）。ワンクリックで接続設定をコピーするだけで Claude Code、Codex、Antigravity や任意の MCP 対応 AI エージェントと連携できます。一括インポート、蔵書クレンジング、継続的な自動仕分け、S3 / WebDAV 同期の設定・テストを委任できる（変更操作は事前確認が必要）だけでなく、**執筆や意思決定の外部知識**として本文・ハイライト・読書統計をオンデマンドで参照させることもできます。
- **お好みの AI モデルをそのまま利用**：OpenAI 互換 API（OpenAI、DeepSeek、OpenRouter など）をデスクトップで一度設定するだけでモバイルへ自動同期。蔵書横断 Q&A や、読書中の箇所解説・翻訳・章の要約に活用できます。
- **Tailscale・トンネル連携によるリモートアクセス**：待受アドレスと固定ポートの設定に対応。Tailscale やトンネリングと組み合わせれば、ローカル MCP をリモートやクラウド上のエージェントへ公開でき、端末や場所を問わずいつでも蔵書へアクセスできます。

### MCP 機能一覧

| 領域 | 対応機能 |
| --- | --- |
| **ライブラリ・メタデータ** | 書籍の一覧取得・検索、メタデータや統計の確認。ローカル電子書籍（EPUB / PDF / TXT / MOBI / AZW3 / FB2）のインポート、タイトル・著者・紹介文・評価の編集、書籍のソフト削除。 |
| **本文閲覧・全文検索** | 目次（TOC）の確認、章や PDF ページ範囲指定での本文読み取り（クラウド同期済み書籍はオンデマンド取得）、単一書籍またはローカル蔵書横断の全文キーワード検索（前後スニペット付き）。 |
| **本棚管理** | 多階層の本棚構造と所属書籍の確認。本棚の作成・名称変更・移動・削除（書籍は保持）、書籍の追加・削除・本棚間移動。 |
| **ハイライト・メモ・ブックマーク** | 書籍横断でのハイライト・メモの一覧と検索（章の出典とデスクトップ版へ戻れる `leeef-reader://` ディープリンク付き）。ハイライト（ノートコネクタ有効時は自動同期）とブックマークの作成・編集・削除。 |
| **進捗・振り返り・統計** | 読書進捗、保存済み位置までのネタバレなし振り返り（再開リンク付き）、連続読書日数、曜日・時間帯別の読書習慣、期間指定の読書サマリー、セッション履歴の取得。読書進捗の更新。 |
| **プライベートクラウド同期** | 同期状態やペアリング済み端末の確認（認証情報はマスク）、設定を保存せずに行う S3 / WebDAV の読み書き疎通テスト、S3 互換 / WebDAV 同期設定と対象範囲の更新、手動同期の実行。 |

> デフォルトでは `127.0.0.1` のみで待ち受け（待受アドレスと固定ポートの変更にも対応）、Bearer トークン認証で保護された MCP Tools と `leeef://` Resources を提供します。ライブラリおよび同期設定への変更はすべて 2 段階確認（`confirm_write` → `apply_write`）と監査ログ記録を経て実行され、同期用認証情報は書き込み専用で返却されません。

### MCP プロンプト例

- *「Cloudflare R2 バケットを使ってマルチデバイス同期を設定し、読み書きの疎通確認をして、ライブラリ全体の同期を有効にして。」*
- *「`~/Downloads/ebooks` にある電子書籍を一括インポートして、テーマ別の本棚に分類し、欠けている紹介文を補完して。」*
- *「蔵書とハイライトから『長期的・複利的な意思決定』に関する根拠と出典箇所を抜き出して、記事の構成案を作って。」*
- *「『ウォールデン』を前回どこまで読んだ？現在の読書位置までのネタバレなしあらすじをまとめて。」*
- *「すべてのハイライトから『意識的に生きる』に関する箇所を検索し、元のページへ戻れるリンクを付けて。」*
- *「今月の読書時間、連続読書日数、各書籍で保存したハイライトを振り返って。」*

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure-mcp-connect.png" alt="ワンクリックでコピーしたローカル MCP 接続設定を貼り付けて外部 AI エージェントと連携する例" width="760" />
  <br />
  <sub>例 1：ローカル MCP 設定を貼り付けて、1 ステップで AI エージェントと接続</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure.png" alt="AI エージェントが蔵書を分析し、読書傾向に合わせた 2 階層のテーマ別本棚構成を提案している例" width="760" />
  <br />
  <sub>例 2：蔵書全体を分析し、読書傾向に合わせた多階層の本棚ツリーを設計</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manager-library-data-cleaning.png" alt="ユーザー確認後、AI エージェントが書籍分類、106 冊のタイトル・著者名正規化、22 冊の重複コピー削除をハイライトやブックマークを保持したまま実行している例" width="760" />
  <br />
  <sub>例 3：確認後にライブラリをクリーンアップ——分類・書名と著者名の正規化・ハイライトを保持した安全な重複排除</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-book-added.png" alt="新しく追加した書籍を AI エージェントが自動分類し、タイトルの透かし除去、著者名補完、破損版の削除を行っている例" width="760" />
  <br />
  <sub>例 4：継続的なメンテナンス——新着書籍の自動仕分け、欠損メタデータの補完、重複・破損版の整理</sub>
</p>

---

<a id="setup"></a>
## クイックセットアップ（2 分で整うクロスデバイス環境）

1. **デスクトップで初回設定を行う**（macOS / Windows / Linux）：
   - **AI エージェントを接続（MCP）**：`設定 → AI と連携 → ローカル MCP サービス` を開き、**「接続設定をコピー」** をクリックして Claude Code、Codex、Antigravity に貼り付けます（Cloudflare R2 / S3 や WebDAV の準備から同期設定の書き込み・テストまで、エージェントに MCP 経由で手伝ってもらうこともできます）。
   - **プライベートクラウド同期を有効化**：`設定 → マルチデバイス同期` を開くか（または接続済み AI エージェントに MCP 経由で依頼し）、S3 互換ストレージまたは WebDAV の認証情報を入力して `同期範囲` を **「設定とライブラリ」** に設定します。
   - **AI とノートコネクタ（任意）**：`設定 → AI と連携` で OpenAI 互換 API キーを追加し、必要に応じて EdgeEver・Notion・Obsidian の `ノートコネクタ` を追加します。
2. **スマートフォンとデスクトップをペアリング（初回のみ）**：
   - 同一 Wi-Fi が必要なのは初回ペアリング時のみです。両端末で `設定 → マルチデバイス同期` を開いて **「新しいデバイスをペアリング」** をタップし、検出された PC を選ぶか QR コードをスキャンして確認コードを照合すると、暗号化された設定が一括転送されます（異なるネットワーク間では暗号化オフライン復旧パッケージも利用できます）。
3. **プライベートクラウド経由で独立同期**：
   - ペアリング完了後は、スマートフォンと PC が**それぞれ直接プライベートクラウド（S3 / WebDAV）と同期**します。PC がオフのときや外出先でもモバイル単体で同期でき、今後デスクトップでモデル・キー・設定を変更した際もクラウド経由で自動反映されます。

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/sync-multi-device.png" alt="Leeef Reader のマルチデバイス同期設定画面：S3 互換ストレージ・WebDAV とペアリング済みデバイス" width="420" />
      <br />
      <sub>設定 → マルチデバイス同期：プライベートクラウドとペアリング済みデバイス</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/mcp.png" alt="Leeef Reader の AI と連携設定画面：ローカル MCP サービスのワンクリック JSON 設定とカスタム AI モデル" width="420" />
      <br />
      <sub>設定 → AI と連携：ローカル MCP サービスと AI モデル</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/sync-setting.png" alt="Leeef Reader の AI と連携設定画面：ネットワークライブラリ（OPDS / WebDAV）とマルチプラットフォーム対応ノートコネクタ（EdgeEver / Notion / Obsidian）" width="840" />
  <br />
  <sub>設定 → AI と連携：ネットワークライブラリ（OPDS / WebDAV）とノートコネクタ（EdgeEver / Notion / Obsidian）</sub>
</p>

---

<a id="developer-guide"></a>
## 開発者ガイド

### クイックスタート

```sh
cd apps/reader
bun install
bun run fonts:fetch   # 初回実行時に同梱の読書フォントを取得
bun run tauri dev
```

テスト：`bun run test`（フロントエンド）および `cargo test --lib`（`apps/reader/src-tauri` 内）。Android のデバッグには **USB 接続の実機のみ** を使用します。モバイルビルドの詳細は [docs/tauri-reader.md（zh-CN）](../tauri-reader.md) を参照してください。

### アーキテクチャと技術スタック

- **アプリ＆UI**：Tauri 2、Vite、React 19、TypeScript、Tailwind CSS v4、shadcn/ui。
- **リーダーエンジン**：システム WebView 内に同梱（vendored）した [foliate-js](https://github.com/johnfactotum/foliate-js) と PDF.js、モバイルのスライドキャプチャを担うネイティブプラグイン `native-bridge`（[ベンチマーク（zh-CN）](../page-turn-performance.md)）。
- **バックエンド＆MCP**：Rust（`apps/reader/src-tauri`）、SQLite（`rusqlite`）、公式 Rust MCP SDK（`rmcp`）。

<details>
<summary>📁 クリックして展開：プロジェクト構成</summary>

```text
apps/reader                 Tauri 2 + Vite + React クライアント
apps/reader/public/vendor/foliate-js
                            同梱の電子書籍ページネーター（EPUB / MOBI / AZW3 / FB2 / PDF）
apps/reader/src-tauri       Rust ホスト、SQLite、暗号化同期、EdgeEver 同期、MCP
apps/reader/src-tauri/plugins/native-bridge
                            モバイル向けページキャプチャ＆ネイティブファイルピッカー
docs                        アーキテクチャ、ページめくり性能、デバイス連携、リリース文書
store-assets                ストア掲載文、プライバシーポリシー、スクリーンショット
assets/brand                ロゴ・ブランドアセット
.github/workflows           CI およびマルチプラットフォームリリースワークフロー
```

</details>

---

<a id="community"></a>
## コミュニティとフィードバック

- **不具合報告・機能要望**：[GitHub Issues](https://github.com/tianma-if/leeef-reader/issues)
- **リリース・変更履歴**：[GitHub Releases](https://github.com/tianma-if/leeef-reader/releases)
- **プライバシーポリシー**：[privacy-policy.en-US.md](../../store-assets/privacy-policy.en-US.md)

## 関連プロジェクト

- [EdgeEver](https://github.com/tianma-if/edgeever) — オープンソースの AI ネイティブノートアプリ＆パーソナルナレッジベース（Cloudflare で完全無料、または Docker でセルフホスト可能）。Leeef Reader からの書籍・章単位のハイライトおよび読書統計の自動同期をネイティブサポートしています。

## リンク

- [LINUX DO](https://linux.do/) — 技術やオープンソースプロジェクトを共有するコミュニティ。

<a id="sponsor"></a>
## スポンサー・支援

Leeef Reader は無料のオープンソースプロジェクトです。macOS、Windows、Linux、Android、iOS での継続的な開発、実機テスト、コード署名インフラの維持には継続的な労力とリソースが必要です。

- [Leeef Reader を支援する](../sponsor.md) — WeChat Pay または Alipay による任意のご支援

## 謝辞

- EPUB のページネーションと各種フォーマット対応には、本リポジトリに同梱した [foliate-js](https://github.com/johnfactotum/foliate-js) を使用しています。
- アプリ UI には [shadcn/ui](https://ui.shadcn.com/) と [Tauri](https://tauri.app/) を採用しています。
- モバイルのスライドページめくりは、現代の WebView リーダーの公開挙動を参考に独自実装しています。
- インターフェースとインタラクションの設計にあたり、[Readest](https://github.com/readest/readest) および iReader からインスピレーションを得ています。

## 商標およびブランド利用について

Leeef Reader の名称、ロゴ、その他のブランド識別子は公式プロジェクトを識別するためのものです。フォークや改変版では「Leeef Reader に基づく」旨を明記できますが、公式版であると誤認させたりユーザーを誤導したりしてはなりません。オープンソースライセンスは商標権を付与するものではなく、その他の利用にはプロジェクトメンテナーの事前の書面による許可が必要です。

## 免責事項

Leeef Reader はローカルの電子書籍リーダーおよびマルチデバイス同期ツールです。書籍ソースや電子書籍コンテンツの提供・同梱・ホスティングは一切行いません。正規版を応援し、インポートするファイルを利用する正当な権利があることをご確認ください。ドキュメントやスクリーンショット内の書籍・抜粋はローカル機能のデモンストレーションのみを目的としています。著作権やプライバシー上の懸念がある場合は、速やかに削除いたしますのでメンテナーまでご連絡ください。AI モデルやクラウドストレージなどのサードパーティサービスを接続する場合、その利用およびプライバシーは各プロバイダーの規約に従います。

## ライセンス

[AGPL-3.0](../../LICENSE)
