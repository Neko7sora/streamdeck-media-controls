# Stream Deck シミュレーター

Stream Deck + と Stream Deck + XL の操作をブラウザで試し、公式 SDK を使ったプラグインの WebSocket 通信を確認できます。テスト用データで画面操作だけを試す場合は、[紹介サイト](website.md) を生成して `dist/astro-site/index.html` をブラウザで直接開けます。

## 起動する

Node.js 26 以降と依存パッケージがあれば、Stream Deck アプリ、実機、ネイティブヘルパーのビルドは不要です。リポジトリのルートで実行します。依存を導入済みなら `npm ci` は省略できます。

```sh
npm ci
npm run streamdeck:simulate
```

## ブラウザで操作する

起動時に Node.js が `--allow-addons` や `--allow-net` の警告を出すことがあります。プラグインを動かす子プロセスで、画像処理用の sharp と SDK の WebSocket 通信を使うための指定です。

1. ターミナルに表示された `http://127.0.0.1:…/#…` を末尾まで含めてブラウザの 1 タブで開きます。ポートと接続用の値は起動ごとに変わります。
2. 上段の再生キーを押します。「通信ログ」に `keyDown` と `keyUp` が並び、プラグインから届く `setImage` と `setFeedback` で表示が変わります。矢印はホストからの送信が →、ホストでの受信が ← です。UI は設定画面との通信です。
3. 「シーク」と「音量」で下段の 2 キーを入れ替えます。ダイヤルは ± またはホイールで回し、クリックで押します。押しながらホイールを回すと `dialRotate` の `pressed` が `true` になります。キーボードでは Tab でダイヤルを選んで左右の矢印キーで回し、Enter で押せます。
4. 「アクション設定」で対象を選び、例えば `now-playing-dial` のシーク幅を変更します。キーやダイヤルを右クリックすると、その配置の設定を直接開けます。「切断」「再接続」で仮想デバイスを着脱しても、設定は配置ごとに保持されます。終了はターミナルで Ctrl+C です。終了すると設定は消えます。

### 機種とダイヤルの配置

左上の機種欄で **Stream Deck + XL** を選ぶと、仮想デバイスが切り替わります。9 列 × 4 段のうち右側の 6〜8 列に、上から 2 段目にシークと再生時間、3 段目に停止とミュート、4 段目に前・再生・次を配置しています。残りは空きキーです。ダイヤルは左から Radio、Player、Chat、Phone、システム音量、再生操作です。すべてシミュレーター内のデモで、実機のプロファイルは読み込みません。両機種の 3D 表示では、見る角度によってキーの液晶が縁に隠れる様子と、タッチ画面のガラス越しの視差を近似しています。

初期機種の Stream Deck + のダイヤルとその真上のタッチ領域は一組です。[SDK のレイアウト](https://docs.elgato.com/streamdeck/sdk/guides/dials/) に合わせて、タッチ位置は各領域内の 200 × 100 の座標で送ります。初期配置は次のとおりです。

| 左から | 通信ログとアクション設定の表示 | 初期の操作対象 |
|---|---|---|
| 1 | `now-playing-dial` | 自動選択した曲。回すとシーク、押すと再生・一時停止 |
| 2 | `volume-dial` | システム音量。回すと音量変更、押すとミュート切り替え |
| 3 | `now-playing-dial #3` | テスト用の別セッション Radio の再生とシーク |
| 4 | `volume-dial #4` | テスト用アプリ Player の音量とミュート |

1 番と 3 番の画面では、下部のバーでシーク、長押しまたは Shift + クリックで再生対象を切り替えます。2 番と 4 番の画面をタップするとミュートを切り替えます。`#3` と `#4` は同じアクションの配置を区別するための表示です。プラグインには本来のアクション UUID と配置ごとに異なる `context` が届きます。

### 表示と通信ログ

虫眼鏡ボタンで最後に選んだキーやダイヤルの周辺を拡大し、本体の余白をドラッグして表示範囲を移動できます。立方体ボタンで 3D 表示に切り替え、本体の余白をドラッグするか矢印キーで回転します。操作面が見える角度でキーやタッチ画面を試せます。Esc で正面全体に戻ります。WebGL 2 が使えない場合も正面表示と拡大表示で操作できます。

ログは直近 200 件です。「操作のみ」でキー・ダイヤル・タッチの入力に絞れます。送信・受信はホストとプラグインの通信、「設定画面」は UI との双方向の通信です。検索欄ではイベント名や対象名の一部を大文字・小文字を区別せずに検索できます。右端の数字は表示件数と保持件数です。フィルターを変えても履歴は残ります。行を選ぶと JSON を表示します。「コピー」で省略前のメッセージを取得できます。「一時停止」は画面へのログ追加だけを止めます。

## 端末での自動操作と通信記録

端末だけで試す場合は `npm run streamdeck:simulate -- --demo` を使います。登録から再生・一時停止、音量変更、タッチシーク、設定変更、キーの入れ替え、切断までを自動実行し、プラグインの応答を確認して終了します。

起動からの通信を記録するには、次のように `--trace` を付けます。手動操作を記録する場合は `--demo` を外します。標準出力は 1 行 1 件の JSON で、`time` は Unix 時間のミリ秒、`direction` はホストから見た送受信方向、`message` は送受信した JSON です。画像データも含むためファイルサイズに注意してください。

```sh
node scripts/streamdeck-simulator/index.mjs --demo --trace > streamdeck.jsonl
```

## 検証範囲と自動テスト

[シミュレーター](../scripts/streamdeck-simulator/server.mjs) は [Plugin WebSocket API](https://docs.elgato.com/streamdeck/sdk/references/websocket/plugin/) と [Property Inspector WebSocket API](https://docs.elgato.com/streamdeck/sdk/references/websocket/ui/) のうち、このプラグインが使う登録・デバイス・アクション・設定・表示の通信を再現します。`app/src/plugin.ts` を一時ディレクトリにビルドし、公式 SDK を別プロセスで実行します。設定画面にはプラグインの `ui/settings.html` をそのまま読み込みます。

再生と音量にはテスト用データを使い、OS のメディアキーは送信しません。Chrome・iCUE のブリッジ起動や登録は無効です。実際の音声出力、OS 権限、ファームウェアの描画やタイミングは検証範囲外です。[実機の受け入れ確認](build.md#実機の受け入れ確認) は別に行ってください。

自動テストには以下のコマンドを使います。

| コマンド | 検証内容 |
|---|---|
| `npm run test:streamdeck` | ブラウザ不要。SDK 登録、全 12 アクションの表示、キー・ダイヤル・タッチ、設定、切断と再接続を検証します。`npm run check:fast` にも含まれます。 |
| `npm run test:streamdeck:e2e` | Chromium で正面・拡大・3D 表示、機種切り替え、4 / 6 ダイヤル、タッチ位置、設定画面、再接続、モバイル幅、WebGL 無効時の操作を確認します。初回は `npm run test:chrome:install` で準備します。 |

## 表示データの再生成

### Stream Deck + XL

Elgato Marketplace の [Stream Deck + XL](https://marketplace.elgato.com/product/render-asset-stream-deck-xl-5abf3d29-22db-498b-8767-fdb149ec556a) の STEP から外装を抽出します。通常の起動には同梱の `xl.mesh.gz` と `xl.webp` を使います。再生成には Chromium と次の変換環境を使います。

```sh
npm run test:chrome:install
uv run --no-project --python 3.12 --with cadquery-ocp-novtk==8.0.1.1.0 scripts/streamdeck-simulator/build-xl.py /path/to/render-asset-stream-deck-xl-1.stp
node scripts/streamdeck-simulator/build-front.mjs --xl
```

### Stream Deck +

元の STEP ファイル `stream-deck-stp-1.stp` は、Elgato Marketplace の [Stream Deck + STP](https://marketplace.elgato.com/product/render-asset-stream-deck-afa64cad-a62d-4962-be36-aa811310411c)（提供元 Elgato）から取得しました。

通常の起動やテストでは変換不要です。[正面図](../scripts/streamdeck-simulator/plus.webp) と [3D メッシュ](../scripts/streamdeck-simulator/plus.mesh.gz) は、`stream-deck-stp-1.stp` の筐体、スタンド、キーモジュールから生成しています。3D メッシュは立方体ボタンを押したときだけブラウザに読み込みます。元の STEP ファイルはリポジトリにもプラグインにも含めません。

元データが手元にある場合は、リポジトリのルートから次を実行します。[変換スクリプト](../scripts/streamdeck-simulator/build-model.mjs) は外装の面を番号で選ぶため、元データの SHA-256 と変換ライブラリのバージョンを照合します。別のモデルに変更する場合は、面の選択と[操作位置](../scripts/streamdeck-simulator/geometry.js)も見直してください。

```sh
npm install --prefix tests/.generated/step --no-save --ignore-scripts occt-import-js@0.0.23
npm run test:chrome:install
node scripts/streamdeck-simulator/build-model.mjs /path/to/stream-deck-stp-1.stp
```
