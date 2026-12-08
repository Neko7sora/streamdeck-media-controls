# Stream Deck Media Controls

<a name="概要--overview"></a>

Stream Deck から Windows のメディア再生と音量を操作する無料プラグインです。Now Playing に曲名・アーティスト・アートワークを表示し、Stream Deck + のダイヤルで音量調整やシークができます。表示は日本語と英語に対応しています。

Control Windows media playback and volume from Stream Deck. See track details on your keys and use Stream Deck + dials for volume or seeking.

## インストール / Installation

1. [Elgato Marketplace](https://marketplace.elgato.com/product/media-controls-c3009ed3-da9b-44ea-8edb-81db01b81ecc) から Media Controls をインストールします。
2. Stream Deck アプリで Media Controls のアクションをキーまたはダイヤルに追加します。
3. メディアを再生します。必要に応じて、アクションの設定で再生対象や音量対象を選びます。

公開版の動作環境は Windows 11 以降（x64）と Stream Deck 7.1 以降です。ダイヤル操作には Stream Deck + が必要です。

Requires Windows 11 or later (x64) and Stream Deck 7.1 or later. Dial actions require Stream Deck +. [Setup guide in English](docs/marketplace/setup.md)

<a name="chrome-拡張任意オプトイン"></a>

## Chrome 連携と開発版

- Chrome の再生情報や対応する操作を追加するには、任意の [Chrome 拡張](https://chromewebstore.google.com/detail/stream-deck-media-metadat/iagfcpchjohmpnnlcgppdcadehinhdpa) を導入し、ローカル連携を登録します。[Chrome 連携の設定](docs/faq.ja.md#chrome-連携)
- 1.1.0 では macOS 13 以降への対応を予定しています。GitHub Actions の iCUE なし版で動作を確認できます。[macOS での利用と検証](docs/macos.md)
- CORSAIR XENEON EDGE 用の iCUE ウィジェットも用意しています。[Edge Media Deck](icue-widget/README.md)

## ガイドとサポート / Guides and support

- 操作・トラブル対応は [よくある質問](docs/faq.ja.md)、公開版の変更は [リリース履歴](docs/version-history.md) を参照してください。
- [開発・ビルド・貢献の手順](docs/README.md) · [公式資料](docs/README.md#公式資料)
- <a name="windows-x64-ビルド"></a>[Windows x64 ビルド](docs/build.md#windows-x64-ビルド) · <a name="github-actions-でビルド"></a>[GitHub Actions でビルド](docs/build.md#github-actions-でビルド) · <a name="実機の受け入れ確認"></a>[実機の受け入れ確認](docs/build.md#実機の受け入れ確認)
- [データとプライバシー / Privacy policy](docs/marketplace/privacy.md)
- [不具合報告・機能提案 / GitHub Issues](https://github.com/Neko7sora/streamdeck-media-controls/issues)

## ライセンス / License

[MIT](LICENSE-MIT) または [Apache-2.0](LICENSE-APACHE) のいずれかを選べます。同梱する依存コンポーネントのライセンスは [Third-party notices](dev.n7s.media-controls.sdPlugin/THIRD_PARTY_NOTICES.txt) を参照してください。
