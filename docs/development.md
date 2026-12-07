# 開発と検証

作業環境のセットアップとプルリクエストの手順は [貢献ガイド](../CONTRIBUTING.md) を参照してください。

## 日常の検証

`npm run check:fast` は整合性、翻訳生成物、Chrome・設定画面・iCUE・macOS ヘルパーの JS 構文、iCUE 公式 CLI によるソース検証、TypeScript、全単体テストを順番に確認します。CI の `npm run check` も同じ高速チェックを実行してからビルドとパッケージ検査に進みます。依存が導入済みなら `node scripts/check-fast.mjs` でも直接実行できます。

`npm test` と `npm run test:unit` は同じ全単体テストです。単一ファイルやテスト名で絞る場合は Node を直接使用します。

```sh
node --test tests/media-model.test.mjs
node --test --test-name-pattern="seek" tests/media-seek.test.mjs
```

## セットアップと検証のトラブル対応

`npm run doctor` は Node.js・主要依存・Git の不足を終了コード 1 で報告します。Rust の有無も表示します。Windows SDK、C++ リンカー、ブラウザの確認は、該当するビルドやテストを実行して行います。

| 症状 | 確認すること |
|---|---|
| Node.js のバージョンが [package.json](../package.json) の Volta 設定と異なる | リポジトリのルートで `volta which node` と `node --version` を実行します。必要に応じて `volta setup` を実行してターミナルを開き直します。 |
| `doctor` が Git を `MISSING` と表示する | Git をインストールし、ターミナルを開き直して `git --version` で PATH を確認します。 |
| `doctor` が依存を `MISSING` と表示する、またはモジュールを読み込めない | リポジトリのルートで `npm ci` を実行し、成功してからチェックを再実行します。 |
| テストで `listen EPERM` が出る | Chrome・iCUE のテストは `127.0.0.1` を使います。ローカル待ち受けを許可する環境で再実行します。環境を変更できない場合は、実行結果をプルリクエストに記録します。 |
| Playwright が Chromium を見つけられない | ブラウザテストを行う場合は `npm run test:chrome:install` で準備します。 |

## 変更に応じた追加検査

| 変更範囲 | 関連テスト・追加手順 |
|---|---|
| アクション・対象選択 | `tests/plugin-routing.test.mjs`、`tests/media-model.test.mjs`、`tests/media-state.test.mjs` |
| シーク | `tests/media-seek.test.mjs`、`tests/plugin-routing.test.mjs` |
| 設定画面 | `tests/settings.test.mjs`、`tests/localization.test.mjs`。実ブラウザでの接続解除・再設定・日本語／英語レイアウトは `node tests/settings-e2e.mjs`（初回は `npm run test:chrome:install`） |
| 描画・画像 | `tests/artwork.test.mjs`、`tests/control-display.test.mjs`、`tests/scrolling-text.test.mjs`。`npm run marketplace:build` 後に `npm run marketplace:check` |
| Chrome 通信・権限 | `tests/chrome-*.test.mjs`、`npm run chrome:security:check`。実ブラウザ確認は `npm run test:chrome:e2e` |
| Rust・ネイティブ通信 | `tests/native-client.test.mjs`、`npm run test:native`、`npm run build`、`npm run test:smoke` |
| 翻訳 | `npm run locales:build` 後に `npm run locales:check`、`tests/localization.test.mjs` |
| iCUE ウィジェット／内蔵・独立ブリッジ | `tests/icue-widget.test.mjs`、`tests/icue-server.test.mjs`、`tests/icue-runtime.test.mjs`、`tests/icue-integration.test.mjs`、`tests/plugin-routing.test.mjs`、`tests/settings.test.mjs`、`npm run icue:check`、`npm run test:icue:e2e`、`npm run icue:pack`、`npm run icue:bridge:pack`。ネイティブ変更時はRustテストとビルドも実施。実機確認は別途 iCUE / XENEON EDGE で実施 |
| 文書・コマンド・バージョン | `npm run consistency:check` |

macOS のビルド・権限・検証は [macOS ガイド](macos.md) を参照してください。`npm run build` はホスト OS に対応するヘルパーを同梱します。

[GitHub Actions](../.github/workflows/build.yml) は3環境のビルドを `scripts/assemble-universal.mjs` で統合します。共通ファイルが一致し、Windows x64・macOS arm64・macOS x64 の資産とライセンス一覧が揃っていることを検査します。統合後に `npm run build` や `npm run pack:review` を実行すると画像ランタイムがホスト用だけに作り直されるため、統合先へ直接 `scripts/check-package.mjs --universal --plugin <パス>` と `scripts/validate-plugin.mjs <パス>` を実行し、Elgato CLI でパッケージ化します。最終インストーラーは全3環境で展開・検査します。手動実行と成果物の取得は [README](../README.md#github-actions-でビルド) を参照してください。

Rust が導入済みなら、macOS でも `npm run test:native` で差分 JSON の生成とメディアキーの対応表を検証できます。Windows API を使うテストと Windows 用ヘルパーのビルドには、Windows x64 の Developer PowerShell for Visual Studio と C++ ビルドツールが必要です。実ブラウザテストの初回準備は `npm run test:chrome:install` です。これらを実行できない場合は未検証として記録します。

iCUEのブラウザテストも既存のPlaywright / Chromiumを共用します。`check:fast` はウィジェットのJS構文、公式CLIのソース検証、単体テストを含みます。ブラウザテスト、ネイティブビルド、配布物生成は含みません。初期値のブリッジモードはStream Deckプラグイン内で自動起動し、既存Rustヘルパー・メディア状態・Chrome接続を共有します。Stream Deckアプリなしで動作する独立ブリッジも維持します。明示的に切り替えるiCUE標準モードはMedia Data Providerだけを使用します。構成・権限・独立版とのポート競合は [ウィジェット README](../icue-widget/README.md) を参照してください。

## 配布前

iCUE 5.52.93のインポーターと公式CLI 0.5.2では自己署名証明書の権限タイプ名と項目名が異なります。`npm run icue:check` は `scripts/check-icue.mjs` 経由で一時コピーだけをCLI表記へ変換し、ソースと配布manifestの `self-signed-certificate` / `domain` を維持します。詳細は [互換性の説明](../icue-widget/README.md#icue-55293と公式cliの権限表記の差) を参照してください。

`npm run check` は高速チェック、ストア素材の検査、OS 別ビルド、パッケージ資産の検査を実行します。正式配布は [README のビルド手順](../README.md#windows-x64-ビルド) と [総合監査](guideline-audit.md) に従います。実機確認・公開者確認の記録は自動テストとは別に必要です。

編集先の一覧は [AGENTS.md](../AGENTS.md)、実装の責務は [ソース構成](source-structure.md)、生成物の編集元は [ドキュメント一覧](README.md) を参照してください。
