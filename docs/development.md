# 開発と検証

作業環境の準備とプルリクエストの手順は [貢献ガイド](CONTRIBUTING.md)、インストーラーの作成は [ビルドと配布](build.md) を参照してください。

## 日常の検証

プラグイン本体と iCUE ブリッジは Rolldown でバンドルします。`npm run watch` はプラグインのコード、アセット、翻訳カタログを監視して通常版を再ビルドします。翻訳の生成と sharp のパッケージ化にも Rolldown を使います。シミュレーターとサイトの UI は Vite 8 経由で Rolldown を使い、単独の CSS は Lightning CSS で圧縮します。

`npm run lint` は Oxlint で `app/src`、`scripts`、`tests`、`vitest.config.mjs` を検査します。高速チェックではエラーのみを表示します。

`npm run check:fast` は整合性、翻訳生成物、Chrome・設定画面・シミュレーター・iCUE・macOS ヘルパーの JS 構文、iCUE 公式 CLI によるソース検証、Oxlint、TypeScript、全単体テストを順番に確認します。CI は高速チェックとストア素材の検査を実行してから、配布構成をビルド・検査します。依存が導入済みなら `node scripts/check-fast.mjs` でも直接実行できます。

### Vitest で変更を確認する

`npm test` と `npm run test:unit` は `tests/**/*.test.mjs` をすべて実行します。編集中は目的に合わせて次のコマンドを使えます。

| 目的 | コマンド |
|---|---|
| 保存するたびに関連テストを再実行 | `npm run test:watch` |
| ブラウザでテストを選んで結果を確認 | `npm run test:ui` |
| Git の未コミットの変更を確認 | `npm run test:changed` |
| 比較元のコミットやブランチを指定 | `npm run test:changed -- origin/main` |
| 編集前にソースを指定して関連テストを実行 | `npm run test:related -- app/src/media/media-seek.ts` |
| カバレッジを集計 | `npm run test:coverage` |

ローカルのポートを開かずにテストするには `--project offline`、Stream Deck・Chrome・iCUE の通信テストだけを実行するには `--project loopback` を指定します。UI 自体にはローカルサーバーが必要です。監視と UI は端末で `q` を押すと終了します。

```sh
npm run test:watch -- --project offline
npm test -- --project loopback
npm test -- tests/media/media-model.test.mjs
npm test -- -t "seek" tests/media/media-seek.test.mjs
```

関連テストの選択には Vite が追跡する依存関係を使います。動的なパスや新しいファイルを検出できない場合があるため、提出前は `npm run check:fast` で `offline` と `loopback` の両方を検証します。

カバレッジは `tests/.generated/coverage/index.html` と `tests/.generated/coverage/lcov.info` に出力します。対象は `app/src/**/*.ts` のうち生成コードと型宣言を除いたファイルです。別プロセスの SDK、ブラウザ内のスクリプト、Rust の実行分は含みません。V8 の計測を有効にすると Node.js の `vm` で動く iCUE テストの変数参照に差が出たため、Istanbul を使っています。

### ブラウザの E2E を選んで実行する

まず `npm run test:list -- --changed` で、未コミットの変更に関連するテストファイルを確認できます。一覧の表示には Chromium が不要です。実行する場合は、初回と Playwright 更新後に `npm run test:chrome:install` で Chromium を準備します。

| 目的 | コマンド |
|---|---|
| Chrome 拡張、iCUE、設定画面、シミュレーター、紹介サイトの E2E | `npm run test:e2e` |
| 通常のテストに続けて E2E も実行 | `npm run test:all` |
| 未コミットの変更に関連する E2E | `npm run test:e2e -- --changed` |
| 指定したソースに関連する通常テストと E2E | `npm run test:related -- --mode all app/chrome-extension/options.css` |
| 設定画面の E2E だけを監視 | `npm run test:watch -- --mode e2e tests/streamdeck/settings-e2e.mjs` |
| Vitest UI で全プロジェクトから選択 | `npm run test:ui -- --mode all --standalone` |

`--mode e2e` はブラウザテスト専用、`--mode all` は通常の 2 プロジェクトに `e2e` を加えます。E2E は Node.js から Playwright を操作し、最大 2 ファイルを並行実行します。Chrome 拡張には一時プロファイルを使い、紹介サイトはそのテストが選ばれたときだけ再生成します。素材の更新は [Chrome の画像生成手順](chrome-web-store.md) や `npm run icue:preview` から明示的に行います。

`test:all` の対象は Vitest のテストです。整合性・型検査を含む高速チェック、Rust、配布ファイル、実機は下記の手順で別に確認します。

### テストの配置

- 機能別のテストと専用の補助コードは、`src` に対応する `tests/chrome/`、`icue/`、`media/`、`native/`、`rendering/`、`streamdeck/` に置きます。ブラウザの E2E は同じフォルダーに `*-e2e.mjs` として置き、単体テストとは別に実行します。
- 複数機能にまたがる通信テストは `tests/integration/`、ビルド・配布やリポジトリの整合性テストは `tests/tooling/` に置きます。
- 共通の補助コードは `tests/support/`、固定のテストデータは `tests/fixtures/`、実行時の生成物は `tests/.generated/` にまとめます。
- Vitest からは `import {seekPosition} from "../../app/src/media/media-seek.ts"` のようにソースを直接読み込みます。依存の差し替えには `vi.mock`、テストごとに初期状態から読み直す場合は `vi.resetModules()` と `await import(...)` を使います。
- `vm` に渡すスクリプトは Vite の `?raw` で読み込みます。ブラウザ・子プロセス・ファイル操作だけで参照する入力は [Vitest 設定](../vitest.config.mjs) の `inputs` に、ローカルで待ち受ける単体テストは `loopback` に追加します。単独の Node.js 計測スクリプトから Vite の変換が必要な場合は [importSource](../scripts/import-source.mjs) を使えます。

## 実機なしで Stream Deck の通信を試す

編集中は `npm run dev` で [プラグイン本体と画面の変更を自動反映](simulator.md#保存した変更を自動反映する) できます。通常のブラウザ操作には `npm run streamdeck:simulate`、端末での自動操作には `npm run streamdeck:simulate -- --demo` を使います。機種の切り替え、通信ログの記録、表示データの再生成は [Stream Deck シミュレーター](simulator.md) を参照してください。

## セットアップと検証のトラブル対応

`npm run doctor` は Node.js・package.json に記載した直接依存（開発用を含む）・Git の不足を終了コード 1 で報告します。Rust の有無も表示します。Windows SDK、C++ リンカー、ブラウザの確認は、該当するビルドやテストを実行して行います。

| 症状 | 確認すること |
|---|---|
| Node.js のバージョンが [package.json](../package.json) の Volta 設定と異なる | リポジトリのルートで `volta which node` と `node --version` を実行します。必要に応じて `volta setup` を実行してターミナルを開き直します。 |
| `doctor` が Git を `MISSING` と表示する | Git をインストールし、ターミナルを開き直して `git --version` で PATH を確認します。 |
| `doctor` が依存を `MISSING` と表示する、またはモジュールを読み込めない | リポジトリのルートで `npm ci` を実行し、成功してからチェックを再実行します。 |
| テストで `listen EPERM` が出る | `npm test -- --project offline` で通信以外のテストを進めます。`127.0.0.1` の待ち受けを許可する環境で `npm run check:fast` を再実行し、未実施の検査があればプルリクエストに記録します。 |
| Playwright が Chromium を見つけられない | ブラウザテストを行う場合は `npm run test:chrome:install` で準備します。 |

## 変更に応じた追加検査

| 変更範囲 | 関連テスト・追加手順 |
|---|---|
| シミュレーター | `npm run test:streamdeck`、`npm run test:streamdeck:e2e`。[検証範囲と自動テスト](simulator.md#検証範囲と自動テスト) |
| 紹介サイト | `npm run test:website` で再生成とブラウザ検査。[編集元と配布方法](website.md#開発と配布) |
| アクション・対象選択 | `tests/streamdeck/plugin-routing.test.mjs`、`tests/media/media-model.test.mjs`、`tests/media/media-state.test.mjs` |
| シーク | `tests/media/media-seek.test.mjs`、`tests/streamdeck/plugin-routing.test.mjs` |
| 設定画面 | `tests/streamdeck/settings.test.mjs`、`tests/streamdeck/localization.test.mjs`。実ブラウザでの接続解除・再設定・日本語／英語レイアウトは `npm run test:settings:e2e`。ビルド済みの iCUE なし版は `node tests/streamdeck/settings-e2e.mjs --no-icue` |
| 描画・画像 | `tests/rendering/artwork.test.mjs`、`tests/rendering/control-display.test.mjs`、`tests/rendering/scrolling-text.test.mjs`。`npm run marketplace:build` 後に `npm run marketplace:check` |
| Chrome 通信・権限 | `tests/chrome/*.test.mjs`、`npm run chrome:security:check`。実ブラウザ確認は `npm run test:chrome:e2e` |
| Rust・ネイティブ通信 | `tests/native/native-client.test.mjs`、`npm run test:native`、`npm run build`、`npm run test:smoke` |
| 翻訳 | `npm run dev -- --language en` で保存時に表示を確認できます。変更後は `npm run locales:build`、`npm run locales:check`、`npm run test:related -- --mode all scripts/build-locales.mjs` |
| iCUE ウィジェット／内蔵・独立ブリッジ | `tests/icue/icue-widget.test.mjs`、`tests/icue/icue-server.test.mjs`、`tests/icue/icue-runtime.test.mjs`、`tests/icue/icue-integration.test.mjs`、`tests/streamdeck/plugin-routing.test.mjs`、`tests/streamdeck/settings.test.mjs`、`npm run icue:check`、`npm run test:icue:e2e`、`npm run icue:pack`、`npm run icue:bridge:pack`。ネイティブ変更時はRustテストとビルドも実施。実機確認は別途 iCUE / XENEON EDGE で実施 |
| 文書・コマンド・バージョン | `npm run consistency:check` |

### OS・ブラウザ固有の検査

- Node.js と `@types/node` はプラグイン実行環境の26系に合わせています。型検査は TypeScript 7、Chrome 拡張の静的検査は Node.js と Acorn を使用します。依存バージョンは `package-lock.json` で固定します。
- Chrome、iCUE、シミュレーター、紹介サイトのブラウザテストは Playwright の Chromium を共用します。初回と Playwright の更新後に `npm run test:chrome:install` を実行します。
- Rust があれば macOS でも `npm run test:native` で差分 JSON とメディアキーの対応表を検証できます。Windows API のテストと Windows 用ヘルパーのビルドは [Windows x64 ビルド](build.md#windows-x64-ビルド) の環境で実施してください。macOS の権限と検証は [macOS での利用と検証](macos.md) を参照してください。
- iCUE の高速チェックは JS 構文・公式 CLI によるソース検証・単体テストを含みます。Chromium と iCUE / XENEON EDGE 実機の検査はそれぞれ実施します。インポーターと CLI の権限表記の差は [Edge Media Deck](../app/icue-widget/README.md#icue-55293と公式cliの権限表記の差) にまとめています。

## Chrome 拡張の手動登録

インストール済みのプラグインでは、設定画面の「Chrome 連携を登録」を使えます。通常の導入・接続確認は [利用者向け FAQ](faq.ja.md#chrome-連携) を参照してください。

1. ソースから拡張を試す場合は `chrome://extensions` でデベロッパーモードを有効にし、`app/chrome-extension` フォルダーを「パッケージ化されていない拡張機能を読み込む」から開きます。
2. 拡張の「はじめての設定」で、実際に読み込んだ拡張の ID を確認します。ストア版と開発版の ID は異なる場合があります。
3. Windows で手動登録する場合は Node.js 26 以降を用意し、リポジトリのルートで次を実行します。引数には確認した拡張 ID を指定します。macOS では [macOS 用の登録コマンド](macos.md#chrome-連携の登録) を使います。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/register-chrome-native-host.ps1 -ExtensionId 確認した拡張ID
```

`-ExtensionId` は必須です。指定した ID ひとつを現在のユーザーの HKCU に登録します。必要に応じて `-NodePath C:\path\to\node.exe` で Node.js を指定できます。`-DetectOnly` で確認できるのは ID の形式です。拡張の提供元は事前に確認してください。

拡張を再読み込みし、拡張の設定で送信を有効にして保存します。拡張 ID を変更した場合は Chrome を完全に終了してから再起動します。その後、再生ページを再読み込みし、プラグイン設定でセッションを受信できることを確認します。登録の削除方法は [データとプライバシー](marketplace/privacy.md#stopping-use-and-deleting-local-data) を参照してください。

## 配布前

`npm run check` は高速チェック、ストア素材の検査、OS 別ビルド、パッケージ資産の検査を実行します。実機操作と公開前の確認記録は [ビルドと配布](build.md#配布前の確認) に沿って確認します。

実装の責務は [ソース構成](source-structure.md)、エージェント向けの編集先は [AGENTS.md](../AGENTS.md)、文書と生成物の編集元は [ドキュメント一覧](README.md#変更時に照合する編集元) を参照してください。
