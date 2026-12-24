# アプリの編集ガイド

Stream Deck プラグインの起動処理は [src/plugin.ts](src/plugin.ts) にあります。目的に合わせて次のフォルダを開いてください。

| 変更したいもの | 編集する場所 |
| --- | --- |
| キーとダイヤルの動作 | [src/streamdeck/](src/streamdeck/) |
| 設定画面、アイコン、プラグイン定義 | [src/plugin/](src/plugin/) |
| 日本語と英語の表示 | [locales/](locales/README.md) |
| Windows・macOS との連携 | [native/](native/) |
| Chrome 拡張機能 | [chrome-extension/](chrome-extension/) |
| iCUE ウィジェット | [icue-widget/](icue-widget/README.md) |

## 変更を確認する

[リポジトリのルート](../) で初回は `npm ci` を実行します。変更後は `npm run check:fast` でテストし、`npm run build` でプラグインを作成します。

生成先は `dist/dev.n7s.media-controls.sdPlugin/` です。詳しい手順は [ビルドと配布](../docs/build.md) を参照してください。
