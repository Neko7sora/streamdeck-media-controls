# リリース履歴

## 1.1.2

Windows x64 版と macOS 版（Apple Silicon／Intel）を公開しました。[Elgato Marketplace](https://marketplace.elgato.com/product/media-controls-c3009ed3-da9b-44ea-8edb-81db01b81ecc)

- 対応する Windows アプリと Chrome 拡張 1.1.2 で、キーや Now Playing + ダイヤルから再生速度を変更できます。「再生時間」キーを押すと等速に戻ります。
- 進捗バーをタップした直後や再生範囲の端で続けてシークしたときに、移動先がずれる問題を修正しました。
- 複数のメディアがある場合に再生中のものを優先し、曲の切り替えが画面に反映されるまでの時間を短縮しました。

### Chrome 拡張の配布状況

Chrome 拡張 1.1.2 を公開しました。再生速度の変更に対応し、サイトが Media Session の操作を再登録した際に曲送りの可否が正しく反映されるようになりました。

1.1.1 以降では、前の曲・次の曲の操作に対応するサイトで、Chrome の Media Session を通じて曲を切り替えられます。macOS での連携にはプラグインと拡張の両方で 1.1.0 以降が必要です。[Chrome Web Store](https://chromewebstore.google.com/detail/stream-deck-media-metadat/iagfcpchjohmpnnlcgppdcadehinhdpa)

## 1.1.1

Windows x64 版と macOS 版（Apple Silicon／Intel）を公開しました。[Elgato Marketplace](https://marketplace.elgato.com/product/media-controls-c3009ed3-da9b-44ea-8edb-81db01b81ecc)

- 再生時間を表示するキーと、指定した秒数だけ前後に移動するキーを追加しました。再生コントロールに表示する項目も個別に選べます。
- キーとダイヤルを交互に使ったときのシーク位置のずれ、長押しの取りこぼし、進捗バーの表示とタップ位置のずれを修正しました。
- macOS で再生状態の取得中に操作が遅れる問題と、一時停止中にシーク量がリセットされる問題を修正しました。

## 1.1.0

2026-12-09 に Windows x64 版と macOS 版（Apple Silicon／Intel）を公開しました。Stream Deck 7.1 以降が必要です。ストアでは「Version 1.1」と表示されます。[Elgato Marketplace](https://marketplace.elgato.com/product/media-controls-c3009ed3-da9b-44ea-8edb-81db01b81ecc)

- macOS 13 以降で Music／Spotify の再生操作、システム出力の音量調整、Chrome 連携に対応。アプリ別音量と Music／Spotify のアートワーク取得は macOS では利用できません。
- Chrome のピクチャーインピクチャーを「再生中」のキーとダイヤルに表示。ページ画像によるアートワークの補完と、同じ画像の高解像度版への差し替えに対応。
- Chrome 連携を Stream Deck の設定からオン・オフでき、拡張機能 ID の再登録にも対応。タブを閉じたときの重複通知を抑え、シーク先を再生範囲内に制限。
- ローカル Chrome ブリッジの HTTPS を、ML-DSA-65 証明書とハイブリッド鍵交換を使う方式に更新。

以前の版で Chrome 連携を使っていた場合は、プラグインを更新して「Chrome 連携を登録」を実行し、Chrome を完全に終了してから起動し直してください。[詳しい更新手順](faq.ja.md#q15-更新後に-chrome-連携が動かなくなりました)

Chrome 拡張 1.1.0 は公開済みです。掲載ページの更新日は 2026-12-09 です。macOS で使うには、Media Controls プラグイン 1.1.0 以降が必要です。[Chrome Web Store](https://chromewebstore.google.com/detail/stream-deck-media-metadat/iagfcpchjohmpnnlcgppdcadehinhdpa)

## 1.0.1

ストア掲載の更新日は Windows 版が 2026-11-03、Chrome 拡張が 2026-11-02 です。[Elgato Marketplace](https://marketplace.elgato.com/product/media-controls-c3009ed3-da9b-44ea-8edb-81db01b81ecc)・[Chrome Web Store](https://chromewebstore.google.com/detail/stream-deck-media-metadat/iagfcpchjohmpnnlcgppdcadehinhdpa)

- ダイヤルを連続して回した際、早送り・巻き戻しが1回分反映されない不具合を修正。
- Chrome 連携のローカル通信を、ユーザー専用証明書で接続先を検証する HTTPS に変更。
- npm の検査・パッケージ作成手順を修正し、公開前の確認が未完了の場合の案内を改善。

以前の HTTP 方式から更新する場合は、ローカル連携を再登録してください。[Chrome 連携の更新手順](faq.ja.md#q15-更新後に-chrome-連携が動かなくなりました)

## 1.0.0 (STABLE)

Media Controls の初回安定版です。Windows 11 以降（x64）と Stream Deck 7.1 以降に対応します。

- 再生／一時停止、停止、前へ／次への移動と、再生対象の選択。
- PC全体または選択したアプリの音量・ミュート操作。
- Now Playing のアートワーク、タイトル、アーティスト、アプリ／サイトアイコン、再生状態の表示。
- Stream Deck + の音量調整、シーク、再生位置・長さ・進捗表示、長押しによる再生対象の切替。
- 日本語・英語のインターフェース、日本語テキストの描画、滑らかな文字送り、アクションごとの表示カスタマイズ。
- 任意の Chrome 連携によるメディア情報の取得、対応する再生操作、接続状態と拡張バッジの表示。
- 状態更新と独立した操作経路、差分送信、画像キャッシュ、設定の変更通知。

### 導入と制限

Chrome 連携には、Chrome 111 以降、Chrome Web Store からの拡張機能のインストール、拡張機能 ID を指定したローカル連携登録、送信の有効化が必要です。ストア版の拡張 ID は `iagfcpchjohmpnnlcgppdcadehinhdpa` です。利用できる情報・操作は対象アプリやページに依存します。Chrome の「前へ」「次へ」の直接操作には対応していません。

Windows x64 のビルド・API 読み取り・自動テストの結果、実機・実サイトの確認記録、更新時の検査手順は [ガイドライン総合監査](guideline-audit.md) を参照してください。

現在の導入・操作手順は [よくある質問](faq.ja.md)、英語のリリースノートは [release-notes.en.txt](marketplace/release-notes.en.txt) を参照してください。

### 公開前の開発記録

製品のリリース履歴は 1.0.0 から始まります。Git 履歴や [監査記録](AUDIT.md)、[通信測定記録](COMMUNICATION.md) に残る 0.x.x は、公開前の開発用識別番号です。当時の測定値・検証結果は各開発時点の記録として保持します。

非公開 Rust クレートのパッケージ番号、依存ライブラリのバージョン、テスト用の固定データ、掲載素材の生成証跡は、それぞれの用途で管理します。
