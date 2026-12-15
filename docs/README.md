# ドキュメント一覧

## 利用する

| やりたいこと | ガイド |
|---|---|
| 公開版をインストールする | [プロジェクト README](../README.md)、[Setup guide in English](marketplace/setup.md) |
| 実機なしで操作を試す | [紹介サイト](../website/index.html) をダウンロード後にブラウザで開く |
| 対象を選ぶ、ダイヤルを使う、表示を調整する | [よくある質問](faq.ja.md) |
| Chrome 連携を登録・再接続する | [Chrome 連携の設定](faq.ja.md#chrome-連携) |
| 取得できる情報と操作を調べる | [メディア情報と操作の仕様](media-reference.md) |
| 連携停止・登録解除・データ削除を行う | [データとプライバシー](marketplace/privacy.md) |
| macOS で導入する、対応機能を調べる | [macOS での利用と検証](macos.md) |
| 公開版の変更を確認する | [リリース履歴](version-history.md) |

## 開発する

| やりたいこと | ガイド |
|---|---|
| 開発環境を準備し、変更を提案する | [貢献ガイド](../CONTRIBUTING.md) |
| 編集先と実装の責務を調べる | [ソース構成](source-structure.md)、[AGENTS.md](../AGENTS.md) |
| 日常の検証と環境のトラブル対応 | [開発と検証](development.md) |
| 変更に応じたテストを選ぶ | [変更に応じた追加検査](development.md#変更に応じた追加検査) |
| 紹介サイトを編集・配布する | [静的サイトの開発と配布](../website/README.md#開発と配布) |
| 実機や Stream Deck アプリなしで WebSocket 通信を試す | [Stream Deck シミュレーター](simulator.md) |
| Windows / macOS のパッケージを作る | [ビルドと配布](build.md) |
| 通信方式・接続保護・復旧を調べる | [通信設計と最適化の記録](../COMMUNICATION.md) |
| 日本語・英語の表示を編集する | [翻訳ガイド](../locales/README.md) |

## 配布・掲載を更新する

| 対象 | 手順・資料 |
|---|---|
| 公開前の確認と記録 | [実機の受け入れ確認](build.md#実機の受け入れ確認)、[ガイドライン総合監査](guideline-audit.md)、[公開確認記録](release-review.json) |
| Elgato Marketplace | [プラグインの実装・画像・レイアウト](plugin-guidelines.md)、[掲載原稿・素材・更新手順](product-guidelines.md) |
| Chrome Web Store | [検査・素材生成・ZIP 作成](chrome-web-store.md)、[Program Policies との照合](chrome-program-policies.md)、[同梱コードと CSP の検査](chrome-extension-security.md) |
| Chrome Web Store の入力資料 | [掲載フィールドと素材](chrome-web-store/best-listing.md)、[データ分類と権限理由](chrome-web-store/privacy-fields.md)、[審査担当者用の操作手順](chrome-web-store/reviewer-instructions.md) |
| iCUE | [ウィジェットのパッケージ化と検証](../icue-widget/README.md#ビルドと導入)、[API 仕様と互換性](icue-widget-guidelines.md) |

[初期実装の監査記録](../AUDIT.md) と日付付きの測定・監査結果は、各時点の構成・検証結果を記録しています。更新版の受け入れや公開判断には、対象版に対して実施した確認を [公開確認記録](release-review.json) に記入します。記録に空欄がある場合は、該当項目の証拠が未記入です。

## 公式資料

### Stream Deck

- [Elgato Stream Deck SDK — ダイヤルとタッチストリップ](https://docs.elgato.com/streamdeck/sdk/guides/dials/)

### Windows メディアと音量

- [Microsoft Learn — GlobalSystemMediaTransportControlsSession](https://learn.microsoft.com/en-us/uwp/api/windows.media.control.globalsystemmediatransportcontrolssession)
- [Microsoft Learn — Core Audio の出力音量制御](https://learn.microsoft.com/en-us/windows/win32/coreaudio/endpoint-volume-controls)
- [Microsoft Learn — IAudioSessionControl2](https://learn.microsoft.com/en-us/windows/win32/api/audiopolicy/nn-audiopolicy-iaudiosessioncontrol2)

### Chrome 拡張と Media Session

- [Chrome for Developers — Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
- [Chrome for Developers — Content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)
- [Chrome for Developers — Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)
- [Chrome for Developers — オリジン間のネットワークリクエスト](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests)
- [MDN — MediaSession.setPositionState()](https://developer.mozilla.org/en-US/docs/Web/API/MediaSession/setPositionState)

### 画像処理ランタイム

- [sharp — インストールとパッケージング](https://sharp.pixelplumbing.com/install/)

## 変更時に照合する編集元

| 変更内容 | 編集元・確認先 |
|---|---|
| バージョン・必要環境・コマンド | [package.json](../package.json)、[プラグイン manifest](../dev.n7s.media-controls.sdPlugin/manifest.json)、[Chrome manifest](../chrome-extension/manifest.json)。公開版と開発版の違いを確認し、README・セットアップ・リリース履歴・掲載原稿に反映する |
| 依存関係 | [package-lock.json](../package-lock.json) と各 `Cargo.lock` |
| 翻訳 | [翻訳カタログ](../locales/README.md)。生成済み JS と `_locales` はカタログから再生成する |
| Marketplace の説明・素材 | [掲載原稿](marketplace/listing.en.json) と [生成スクリプト](../scripts/build-marketplace.mjs)。`npm run marketplace:build` の後に `npm run marketplace:check` を実行する |
| Chrome の説明・素材 | [英語原稿](chrome-web-store/listing.en.json)・[日本語原稿](chrome-web-store/listing.ja.json)。`npm run chrome:listing:build` で生成し、画像は [再生成と検査](chrome-web-store.md#再生成と検査) に従う |
| 通信・権限・データ用途 | 実装と両 manifest を確認し、通信設計・公開ポリシー・同梱説明の翻訳元・掲載原稿・Privacy practices を揃える |
| 公開前の確認記録 | [release-review.json](release-review.json)、[検査スクリプト](../scripts/check-release.mjs) |

文書を更新したら `npm run consistency:check` で相対リンク先と npm コマンド参照を確認します。このコマンドはバージョン・実行環境などのメタデータも検査します。見出しへのリンクと手順の内容は別途確認してください。
