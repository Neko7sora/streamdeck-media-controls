# ビルドと配布

Windows x64 や macOS でプラグインをビルドし、動作確認用のパッケージを作る手順です。ソース編集を始める場合は [貢献ガイド](../CONTRIBUTING.md)、macOS 固有の要件・導入方法は [macOS 開発版](macos.md) を参照してください。

## Windows x64 ビルド

Windows 11 以降（x64）、Node.js 26 以降、Rust の MSVC ツールチェーン、Visual Studio C++ Build Tools と Windows SDK を用意します。ローカル導入には Stream Deck 7.1 以降が必要です。

x64 の **Developer PowerShell for Visual Studio** でリポジトリを開き、次を実行します。

```powershell
npm ci
node scripts/doctor.mjs
npm run check
npm run test:native
npm run test:smoke
npm run validate
npm run pack:review
```

- `check` は高速チェック、ストア素材の検査、Rust のリリースビルド、パッケージ資産の検査を実行します。
- `test:native` は Rust テストを実行します。ローカル実行ファイルの Shell アイコン読み取りも含みます。
- `test:smoke` は Windows API の読み取り、存在しない対象への操作拒否、正常終了を確認します。再生や音量は変更しません。
- `validate` は Elgato CLI で検証します。スキーマを取得できない場合は検証・パッケージ作成が失敗します。
- `pack:review` で作成した `dist/no-icue/dev.n7s.media-controls.streamDeckPlugin` を開くと、その OS・アーキテクチャ向けの iCUE なし版を導入できます。

`link.exe not found` が出た場合は、C++ ビルドツールの導入と x64 開発用シェルを確認してください。GSMTC が `0x80070005` を返す場合は、通常の対話 Windows ユーザー環境でスモークテストを再実行してください。

ローカルで繰り返し動作確認する場合は `npm run link` でビルド済みプラグインをリンクし、`npm run restart` で再起動できます。ビルドは `package-lock.json` と各 `Cargo.lock` を使用します。`.sdPlugin/node_modules` にはホスト向けの sharp が入ります。配布物には `bin`、`native`、画像ランタイムと依存のライセンス一覧を含めます。

## GitHub Actions でビルド

[Build Windows and macOS](../.github/workflows/build.yml) は push・プルリクエスト・手動実行に対応しています。手動では GitHub の **Actions → Build Windows and macOS → Run workflow** を選びます。

1. ワークフロー全体が成功した実行を開きます。
2. **Artifacts** から通常版の `media-controls-windows-macos-<コミットSHA>` または iCUE 連携を除いた版の `media-controls-windows-macos-no-icue-<コミットSHA>` をダウンロードします。保存期間はどちらも14日です。
3. ZIP 内の `dev.n7s.media-controls.streamDeckPlugin` を展開し、対象の Windows または Mac で開きます。

CI は Windows x64、macOS Apple Silicon（arm64）、macOS Intel（x64）で両方の構成を検査・ビルドします。`scripts/assemble-universal.mjs` は共通ファイルの一致と各環境のヘルパー・sharp・ライセンス一覧を確認し、構成ごとに単一パッケージ用のディレクトリへ統合します。Elgato CLI による検証後にパッケージを作成し、3環境で展開・画像描画を検査します。CI の成果物は動作確認用です。実機操作、Windows API のスモークテスト、Chrome の実ブラウザテストは別途実施します。

統合済みの iCUE なしディレクトリを手動で検証する場合は、以下のコマンドの `<パス>` を統合先に置き換えます。

```text
node scripts/check-package.mjs --universal --no-icue --plugin <パス>
node scripts/validate-plugin.mjs <パス>
```

## iCUE 連携を除いたビルド

Windows x64 または macOS で実行します。iCUE ブリッジ・設定・翻訳・トークン処理を省いた構成で、Stream Deck のアクションと Chrome 連携を利用できます。

```sh
npm ci
npm run pack:review
```

成果物は `dist/no-icue` に生成されます。同じプラグイン UUID を使うため、Stream Deck に導入すると通常版を置き換えます。

## 配布前の確認

1. [変更に応じた追加検査](development.md#変更に応じた追加検査) と実機の受け入れ確認を実施します。
2. [ガイドライン総合監査](guideline-audit.md#残る確認と証拠の記録) に沿って、対象の環境・結果・確認者・日付を [release-review.json](release-review.json) に記録します。
3. 同じコミットの成功した CI 実行から `media-controls-windows-macos-no-icue-<コミットSHA>` を取得します。ZIP 内の `.streamDeckPlugin` を展開し、`dev.n7s.media-controls.sdPlugin` ディレクトリを `dist/release/` に配置します。
4. `npm run pack` を実行します。確認記録、現在の manifest、iCUE の除外、3環境分の資産、Elgato CLI 検証を通過すると、`dist/release/dev.n7s.media-controls.streamDeckPlugin` が生成されます。配置したパッケージだけを確認するには `npm run release:package:check` を使います。`Review evidence required` が出た場合は、出力に示された確認を実施して根拠を記録してください。

Marketplace への提出には [英語リリースノート](marketplace/release-notes.en.txt) と [掲載原稿・素材](product-guidelines.md) を使います。Chrome 拡張の提出準備は [Chrome Web Store の手順](chrome-web-store.md)、iCUE のパッケージ化・実機確認は [Edge Media Deck](../icue-widget/README.md) を参照してください。これらのパッケージ作成コマンドはローカルに成果物を生成します。

### 実機の受け入れ確認

Stream Deck / Stream Deck +、Windows メディアアプリ2種類以上、Chrome の複数タブで確認します。macOS の確認項目は [macOS 開発版](macos.md#検証) を参照してください。

1. 拡張なしでタイトル・画像・位置を表示し、対応する Windows セッションを操作できることを確認します。
2. 拡張ありで同じメディアの情報を補完し、異なるメディアや曖昧な候補を混ぜないことを確認します。
3. 曲の前後移動、停止、再生速度変更、アートワークの変更・欠損・縦長画像、ライブ配信が表示に反映されることを確認します。
4. 再生対象と音量対象を別々に設定し、表示した対象が操作されること、利用できない操作でアラートが出ることを確認します。日本語・英語の表示も確認します。
5. Stream Deck + の押下・回転・進捗領域のタップ・長押しを試し、シークできない範囲で拒否されることを確認します。
6. タブの移動・終了、拡張のサービスワーカー停止、プラグイン再起動、ホストの未登録・切断、音声デバイス切替時の表示と復旧を確認します。
