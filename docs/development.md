# 開発と検証

作業環境の準備とプルリクエストの手順は [貢献ガイド](../CONTRIBUTING.md)、インストーラーの作成は [ビルドと配布](build.md) を参照してください。

## 日常の検証

`npm run check:fast` は整合性、翻訳生成物、Chrome・設定画面・シミュレーター・iCUE・macOS ヘルパーの JS 構文、iCUE 公式 CLI によるソース検証、TypeScript、全単体テストを順番に確認します。CI は高速チェックとストア素材の検査を実行してから、配布構成をビルド・検査します。依存が導入済みなら `node scripts/check-fast.mjs` でも直接実行できます。

`npm test` と `npm run test:unit` は `tests/**/*.test.mjs` を実行します。単一ファイルやテスト名で絞る場合は Node を直接使用します。

```sh
node --test tests/media/media-model.test.mjs
node --test --test-name-pattern="seek" tests/media/media-seek.test.mjs
```

### テストの配置

- 機能別のテストと専用の補助コードは、`src` に対応する `tests/chrome/`、`icue/`、`media/`、`native/`、`rendering/`、`streamdeck/` に置きます。ブラウザの E2E は同じフォルダーに `*-e2e.mjs` として置き、単体テストとは別に実行します。
- 複数機能にまたがる通信テストは `tests/integration/`、ビルド・配布やリポジトリの整合性テストは `tests/tooling/` に置きます。
- 共通の補助コードは `tests/support/`、固定のテストデータは `tests/fixtures/`、実行時の生成物は `tests/.generated/` にまとめます。

## 実機なしで Stream Deck の通信を試す

Node.js 26 以降と依存パッケージがあれば、Stream Deck アプリ、実機、ネイティブヘルパーのビルドは不要です。リポジトリのルートで実行します。依存を導入済みなら `npm ci` は省略できます。

```sh
npm ci
npm run streamdeck:simulate
```

起動時に Node.js が `--allow-addons` や `--allow-net` の警告を出すことがあります。プラグインを動かす子プロセスで、画像処理用の sharp と SDK の WebSocket 通信を使うための指定です。

1. ターミナルに表示された `http://127.0.0.1:…/#…` を末尾まで含めてブラウザの 1 タブで開きます。ポートと接続用の値は起動ごとに変わります。
2. 上段の再生キーを押します。「通信ログ」に `keyDown` と `keyUp` が並び、プラグインから届く `setImage` と `setFeedback` で表示が変わります。矢印はホストからの送信が →、ホストでの受信が ← です。UI は設定画面との通信です。
3. 「シーク」と「音量」で下段の 2 キーを入れ替えます。ダイヤルは ± またはホイールで回し、クリックで押します。押しながらホイールを回すと `dialRotate` の `pressed` が `true` になります。キーボードでは Tab でダイヤルを選んで左右の矢印キーで回し、Enter で押せます。
4. 「アクション設定」で対象を選び、例えば `now-playing-dial` のシーク幅を変更します。キーやダイヤルを右クリックすると、その配置の設定を直接開けます。「切断」「再接続」で仮想デバイスを着脱しても、設定は配置ごとに保持されます。終了はターミナルで Ctrl+C です。終了すると設定は消えます。

左上の機種欄で **Stream Deck + XL** を選ぶと、仮想デバイスが切り替わります。9 列 × 4 段のうち右側の 6〜8 列に、上から 2 段目にシークと再生時間、3 段目に停止とミュート、4 段目に前・再生・次を配置しています。残りは空きキーです。ダイヤルは左から Radio、Player、Chat、Phone、システム音量、再生操作です。すべてシミュレーター内のデモで、実機のプロファイルは読み込みません。両機種の 3D 表示では、見る角度によってキーの液晶が縁に隠れる様子と、タッチ画面のガラス越しの視差を近似しています。

初期機種の Stream Deck + のダイヤルとその真上のタッチ領域は一組です。[SDK のレイアウト](https://docs.elgato.com/streamdeck/sdk/guides/dials/) に合わせて、タッチ位置は各領域内の 200 × 100 の座標で送ります。初期配置は次のとおりです。

| 左から | 通信ログとアクション設定の表示 | 初期の操作対象 |
|---|---|---|
| 1 | `now-playing-dial` | 自動選択した曲。回すとシーク、押すと再生・一時停止 |
| 2 | `volume-dial` | システム音量。回すと音量変更、押すとミュート切り替え |
| 3 | `now-playing-dial #3` | テスト用の別セッション Radio の再生とシーク |
| 4 | `volume-dial #4` | テスト用アプリ Player の音量とミュート |

1 番と 3 番の画面では、下部のバーでシーク、長押しまたは Shift + クリックで再生対象を切り替えます。2 番と 4 番の画面をタップするとミュートを切り替えます。`#3` と `#4` は同じアクションの配置を区別するための表示です。プラグインには本来のアクション UUID と配置ごとに異なる `context` が届きます。

虫眼鏡ボタンで最後に選んだキーやダイヤルの周辺を拡大し、本体の余白をドラッグして表示範囲を移動できます。立方体ボタンで 3D 表示に切り替え、本体の余白をドラッグするか矢印キーで回転します。操作面が見える角度でキーやタッチ画面を試せます。Esc で正面全体に戻ります。WebGL 2 が使えない場合も正面表示と拡大表示で操作できます。

ログは直近 200 件です。「操作のみ」でキー・ダイヤル・タッチの入力に絞れます。送信・受信はホストとプラグインの通信、「設定画面」は UI との双方向の通信です。検索欄ではイベント名や対象名の一部を大文字・小文字を区別せずに検索できます。右端の数字は表示件数と保持件数です。フィルターを変えても履歴は残ります。行を選ぶと JSON を表示します。「コピー」で省略前のメッセージを取得できます。「一時停止」は画面へのログ追加だけを止めます。

**端末だけで試す場合**は `npm run streamdeck:simulate -- --demo` を使います。登録から再生・一時停止、音量変更、タッチシーク、設定変更、キーの入れ替え、切断までを自動実行し、プラグインの応答を確認して終了します。

起動からの通信を記録するには、次のように `--trace` を付けます。手動操作を記録する場合は `--demo` を外します。標準出力は 1 行 1 件の JSON で、`time` は Unix 時間のミリ秒、`direction` はホストから見た送受信方向、`message` は送受信した JSON です。画像データも含むためファイルサイズに注意してください。

```sh
node scripts/streamdeck-simulator/index.mjs --demo --trace > streamdeck.jsonl
```

[シミュレーター](../scripts/streamdeck-simulator/server.mjs) は [Plugin WebSocket API](https://docs.elgato.com/streamdeck/sdk/references/websocket/plugin/) と [Property Inspector WebSocket API](https://docs.elgato.com/streamdeck/sdk/references/websocket/ui/) のうち、このプラグインが使う登録・デバイス・アクション・設定・表示の通信を再現します。`src/plugin.ts` を一時ディレクトリにビルドし、公式 SDK を別プロセスで実行します。設定画面にはプラグインの `ui/settings.html` をそのまま読み込みます。

再生と音量にはテスト用データを使い、OS のメディアキーは送信しません。Chrome・iCUE のブリッジ起動や登録は無効です。実際の音声出力、OS 権限、ファームウェアの描画やタイミングは検証範囲外です。[実機の受け入れ確認](build.md#実機の受け入れ確認) は別に行ってください。

自動テストには以下のコマンドを使います。

| コマンド | 検証内容 |
|---|---|
| `npm run test:streamdeck` | ブラウザ不要。SDK 登録、全 12 アクションの表示、キー・ダイヤル・タッチ、設定、切断と再接続を検証します。`npm run check:fast` にも含まれます。 |
| `npm run test:streamdeck:e2e` | Chromium で正面・拡大・3D 表示、機種切り替え、4 / 6 ダイヤル、タッチ位置、設定画面、再接続、モバイル幅、WebGL 無効時の操作を確認します。初回は `npm run test:chrome:install` で準備します。 |

### Stream Deck + XL の表示データを再生成する場合

Elgato Marketplace の [Stream Deck + XL](https://marketplace.elgato.com/product/render-asset-stream-deck-xl-5abf3d29-22db-498b-8767-fdb149ec556a) の STEP から外装を抽出します。通常の起動には同梱の `xl.mesh.gz` と `xl.webp` を使います。再生成には Chromium と次の変換環境を使います。

```sh
npm run test:chrome:install
uv run --no-project --python 3.12 --with cadquery-ocp-novtk==8.0.1.1.0 scripts/streamdeck-simulator/build-xl.py /path/to/render-asset-stream-deck-xl-1.stp
node scripts/streamdeck-simulator/build-front.mjs --xl
```

### Stream Deck + の表示データを再生成する場合

元の STEP ファイル `stream-deck-stp-1.stp` は、Elgato Marketplace の [Stream Deck + STP](https://marketplace.elgato.com/product/render-asset-stream-deck-afa64cad-a62d-4962-be36-aa811310411c)（提供元 Elgato）から取得しました。

通常の起動やテストでは変換不要です。[正面図](../scripts/streamdeck-simulator/plus.webp) と [3D メッシュ](../scripts/streamdeck-simulator/plus.mesh.gz) は、`stream-deck-stp-1.stp` の筐体、スタンド、キーモジュールから生成しています。3D メッシュは立方体ボタンを押したときだけブラウザに読み込みます。元の STEP ファイルはリポジトリにもプラグインにも含めません。

元データが手元にある場合は、リポジトリのルートから次を実行します。[変換スクリプト](../scripts/streamdeck-simulator/build-model.mjs) は外装の面を番号で選ぶため、元データの SHA-256 と変換ライブラリのバージョンを照合します。別のモデルに変更する場合は、面の選択と[操作位置](../scripts/streamdeck-simulator/geometry.js)も見直してください。

```sh
npm install --prefix tests/.generated/step --no-save --ignore-scripts occt-import-js@0.0.23
npm run test:chrome:install
node scripts/streamdeck-simulator/build-model.mjs /path/to/stream-deck-stp-1.stp
```

## セットアップと検証のトラブル対応

`npm run doctor` は Node.js・package.json に記載した直接依存（開発用を含む）・Git の不足を終了コード 1 で報告します。Rust の有無も表示します。Windows SDK、C++ リンカー、ブラウザの確認は、該当するビルドやテストを実行して行います。

| 症状 | 確認すること |
|---|---|
| Node.js のバージョンが [package.json](../package.json) の Volta 設定と異なる | リポジトリのルートで `volta which node` と `node --version` を実行します。必要に応じて `volta setup` を実行してターミナルを開き直します。 |
| `doctor` が Git を `MISSING` と表示する | Git をインストールし、ターミナルを開き直して `git --version` で PATH を確認します。 |
| `doctor` が依存を `MISSING` と表示する、またはモジュールを読み込めない | リポジトリのルートで `npm ci` を実行し、成功してからチェックを再実行します。 |
| テストで `listen EPERM` が出る | Stream Deck・Chrome・iCUE の通信テストは `127.0.0.1` を使います。ローカル待ち受けを許可する環境で再実行します。環境を変更できない場合は、実行結果をプルリクエストに記録します。 |
| Playwright が Chromium を見つけられない | ブラウザテストを行う場合は `npm run test:chrome:install` で準備します。 |

## 変更に応じた追加検査

| 変更範囲 | 関連テスト・追加手順 |
|---|---|
| アクション・対象選択 | `tests/streamdeck/plugin-routing.test.mjs`、`tests/media/media-model.test.mjs`、`tests/media/media-state.test.mjs` |
| シーク | `tests/media/media-seek.test.mjs`、`tests/streamdeck/plugin-routing.test.mjs` |
| 設定画面 | `tests/streamdeck/settings.test.mjs`、`tests/streamdeck/localization.test.mjs`。実ブラウザでの接続解除・再設定・日本語／英語レイアウトは `node tests/streamdeck/settings-e2e.mjs`（初回は `npm run test:chrome:install`） |
| 描画・画像 | `tests/rendering/artwork.test.mjs`、`tests/rendering/control-display.test.mjs`、`tests/rendering/scrolling-text.test.mjs`。`npm run marketplace:build` 後に `npm run marketplace:check` |
| Chrome 通信・権限 | `tests/chrome/*.test.mjs`、`npm run chrome:security:check`。実ブラウザ確認は `npm run test:chrome:e2e` |
| Rust・ネイティブ通信 | `tests/native/native-client.test.mjs`、`npm run test:native`、`npm run build`、`npm run test:smoke` |
| 翻訳 | `npm run locales:build` 後に `npm run locales:check`、`tests/streamdeck/localization.test.mjs` |
| iCUE ウィジェット／内蔵・独立ブリッジ | `tests/icue/icue-widget.test.mjs`、`tests/icue/icue-server.test.mjs`、`tests/icue/icue-runtime.test.mjs`、`tests/icue/icue-integration.test.mjs`、`tests/streamdeck/plugin-routing.test.mjs`、`tests/streamdeck/settings.test.mjs`、`npm run icue:check`、`npm run test:icue:e2e`、`npm run icue:pack`、`npm run icue:bridge:pack`。ネイティブ変更時はRustテストとビルドも実施。実機確認は別途 iCUE / XENEON EDGE で実施 |
| 文書・コマンド・バージョン | `npm run consistency:check` |

### OS・ブラウザ固有の検査

- Node.js と `@types/node` はプラグイン実行環境の26系に合わせています。型検査は TypeScript 7、Chrome 拡張の静的検査は Node.js と Acorn を使用します。依存バージョンは `package-lock.json` で固定します。
- Chrome と iCUE のブラウザテストは Playwright の Chromium を共用します。初回と Playwright の更新後に `npm run test:chrome:install` を実行します。
- Rust があれば macOS でも `npm run test:native` で差分 JSON とメディアキーの対応表を検証できます。Windows API のテストと Windows 用ヘルパーのビルドは [Windows x64 ビルド](build.md#windows-x64-ビルド) の環境で実施してください。macOS の権限と検証は [macOS での利用と検証](macos.md) を参照してください。
- iCUE の高速チェックは JS 構文・公式 CLI によるソース検証・単体テストを含みます。Chromium と iCUE / XENEON EDGE 実機の検査はそれぞれ実施します。インポーターと CLI の権限表記の差は [Edge Media Deck](../icue-widget/README.md#icue-55293と公式cliの権限表記の差) にまとめています。

## Chrome 拡張の手動登録

インストール済みのプラグインでは、設定画面の「Chrome 連携を登録」を使えます。通常の導入・接続確認は [利用者向け FAQ](faq.ja.md#chrome-連携) を参照してください。

1. ソースから拡張を試す場合は `chrome://extensions` でデベロッパーモードを有効にし、`chrome-extension` フォルダーを「パッケージ化されていない拡張機能を読み込む」から開きます。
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
