# Stream Deck Media Controls

<a name="概要--overview"></a>

Stream Deck から Windows と macOS のメディア再生と音量を操作する無料プラグインです。Play / Pause キーに取得できる曲名・アーティスト・アートワークを表示し、Stream Deck + のダイヤルで音量調整やシークができます。表示は日本語と英語に対応しています。

Control media playback and volume from Stream Deck on Windows and macOS. See available track details on your keys and use Stream Deck + dials for volume or seeking.

## インストール / Installation

1. [Elgato Marketplace](https://marketplace.elgato.com/product/media-controls-c3009ed3-da9b-44ea-8edb-81db01b81ecc) から Media Controls をインストールします。
2. Stream Deck アプリで Media Controls のアクションをキーまたはダイヤルに追加します。
3. メディアを再生します。必要に応じて、アクションの設定で再生対象や音量対象を選びます。

[v1.1.2](docs/version-history.md#112) では、対応する Windows アプリと Chrome 拡張 1.1.2 で、キーや Now Playing + ダイヤルから再生速度を変更できます。「再生時間」キーを押すと等速に戻ります。

v1.1.2 は Windows 11 以降（x64）と macOS 13 以降（Apple Silicon／Intel）に対応します。Stream Deck 7.1 以降が必要です。ダイヤル操作には Stream Deck + が必要です。macOS での再生操作は Music と Spotify、音量操作はシステム出力に対応します。[macOS での利用と検証](docs/macos.md)

Requires Windows 11 or later (x64) or macOS 13 or later (Apple silicon or Intel), and Stream Deck 7.1 or later. Dial actions require Stream Deck +. [Setup guide in English](docs/marketplace/setup.md)

<a name="chrome-拡張任意オプトイン"></a>

<a name="chrome-連携と開発版"></a>

## Chrome 連携

Chrome の再生情報や対応する操作を追加するには、任意の拡張を導入し、ローカル連携を登録します。[Chrome Web Store](https://chromewebstore.google.com/detail/stream-deck-media-metadat/iagfcpchjohmpnnlcgppdcadehinhdpa) · [Chrome 連携の設定](docs/faq.ja.md#chrome-連携)

## 初めてソースを読む方へ

アプリ本体のコードは [app/](app/README.md) にまとめています。使うだけなら、上のインストール手順で完了です。開発を始める方は [環境の準備](docs/CONTRIBUTING.md) から進めてください。

| やりたいこと | 開く場所 |
| --- | --- |
| キーやダイヤルの動作を調べる | [app/src/streamdeck/](app/src/streamdeck/) |
| 設定画面や表示文を変える | [設定画面](app/src/plugin/ui/)・[翻訳](app/locales/README.md) |
| Chrome や iCUE との連携を調べる | [app/chrome-extension/](app/chrome-extension/)・[app/icue-widget/](app/icue-widget/) |
| 変更をテストする | [検証手順](docs/development.md)・[tests/](tests/) |
| 配布ファイルを作る | [ビルド手順](docs/build.md) |

通常版は `npm run build` で `dist/dev.n7s.media-controls.sdPlugin/` に生成されます。プラグイン定義や画像は [app/src/plugin/](app/src/plugin/) で編集します。

ビルド結果は `dist/`、npm がインストールしたライブラリは `node_modules/` に入ります。この2つは直接編集する必要がありません。

## ガイドとサポート / Guides and support

- 操作・トラブル対応は [よくある質問](docs/faq.ja.md)、公開版の変更は [リリース履歴](docs/version-history.md) を参照してください。
- [紹介サイトの生成と配布](docs/website.md) を参照し、生成した `dist/astro-site/index.html` をブラウザで開けます。
- [開発用シミュレーター](docs/simulator.md) では、Stream Deck + と Stream Deck + XL のキーやダイヤルをブラウザで操作し、WebSocket 通信を確認できます。
- [開発・ビルド・貢献の手順](docs/README.md) · [公式資料](docs/README.md#公式資料)
- <a name="windows-x64-ビルド"></a>[Windows x64 ビルド](docs/build.md#windows-x64-ビルド) · <a name="github-actions-でビルド"></a>[GitHub Actions でビルド](docs/build.md#github-actions-でビルド) · <a name="実機の受け入れ確認"></a>[実機の受け入れ確認](docs/build.md#実機の受け入れ確認)
- [データとプライバシー / Privacy policy](docs/marketplace/privacy.md)
- [不具合報告・機能提案 / GitHub Issues](https://github.com/Neko7sora/streamdeck-media-controls/issues)

## ライセンス / License

[MIT](LICENSE-MIT) または [Apache-2.0](LICENSE-APACHE) のいずれかを選べます。同梱する依存コンポーネントのライセンスは [Third-party notices](docs/licenses/THIRD_PARTY_NOTICES.txt) を参照してください。
