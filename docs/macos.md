# macOS での利用と検証

Media Controls 1.1.0 は macOS 13 以降（Apple Silicon／Intel）と Stream Deck 7.1 以降に対応します。プラグインをインストールし、Stream Deck アプリで Media Controls のアクションをキーまたはダイヤルに追加してください。[Elgato Marketplace](https://marketplace.elgato.com/product/media-controls-c3009ed3-da9b-44ea-8edb-81db01b81ecc)

## 対応範囲

| 機能 | macOS |
|---|---|
| Music / Spotify | 起動中アプリの曲名・アーティスト・アルバム・再生状態・位置・長さ |
| 個別再生操作 | 再生／一時停止、前／次、シーク。停止は Music のみ |
| Chrome | 任意の拡張によるページ別情報・画像・再生操作。認証済みのローカル HTTPS 通信を使用 |
| 音量・ミュート | システム出力のみ。アプリ別音量は非対応 |
| グローバルキーモード | 前へ／次へ、音量・ミュート。前へ／次へは macOS が再生対象を選びます。初回は「システム設定」→「プライバシーとセキュリティ」→「アクセシビリティ」で許可し、もう一度キーを押してください |
| Music / Spotify のアートワーク・アプリアイコン | 未取得。欠損として扱う |
| 他のネイティブアプリ・Safari | 非対応。OS 全体の Now Playing 列挙は行わない |

アプリを自動起動しません。Music / Spotify で再生を開始してください。macOS が許可を求めたら「オートメーション」で対象アプリの操作を許可します。拒否した場合はシステム設定 → プライバシーとセキュリティ → オートメーションで確認してください。Stream Deck からの権限要求の表示・許可主体は実機確認が必要です。

操作対象は表示時のアプリ・プロセスID・曲IDです。曲の変更、アプリの終了・再起動、期限切れを検出した操作は拒否します。別アプリへのグローバル再生操作には切り替えません。取得できない情報は不明のまま表示します。

## ビルドとローカル導入

プラグインは Stream Deck 同梱の Node.js 26 で動作します。ソースからのビルドには Node.js 26 以降を使います。

[ローカル確認用インストーラーの作成手順](build.md#ローカル確認用インストーラー)に沿ってビルドし、生成されたインストーラーを開きます。

Rust / Xcode のコンパイルは不要です。macOS 標準の `/usr/bin/osascript` で JavaScript for Automation を実行します。画像処理の sharp はビルドした Mac のアーキテクチャ向けに同梱されます。Mac の依存ライセンス一覧は `THIRD_PARTY_NOTICES.macos.txt` に生成し、既存の Windows 用一覧も保持します。

動作確認用のインストーラーは GitHub Actions からも入手できます。Windows x64・Apple Silicon・Intel の資産を同梱し、Mac の依存ライセンス一覧は `THIRD_PARTY_NOTICES.macos-arm64.txt` と `THIRD_PARTY_NOTICES.macos-x64.txt` に分けて収録します。[GitHub Actions でビルド](build.md#github-actions-でビルド)

## Chrome 連携の登録

macOS で Chrome を連携するには、Chrome Web Store から拡張 1.1.0 以降をインストールし、Stream Deck のアクション設定で登録します。[Chrome Web Store](https://chromewebstore.google.com/detail/stream-deck-media-metadat/iagfcpchjohmpnnlcgppdcadehinhdpa) · [Chrome 連携の設定](faq.ja.md#chrome-連携)

登録先は `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/dev.n7s.media_controls.json`、許可する拡張は入力した ID ひとつだけです。プラグインまたは Stream Deck の場所を移動した場合は再登録してください。

ソースから手動登録する場合は、Node.js 26 以降を使ってリポジトリのルートで実行します。`<確認した拡張機能ID>` は確認した ID に置き換えてください。

```sh
node scripts/register-chrome-native-host-macos.mjs '<確認した拡張機能ID>'
```

認証トークン・ローカル証明書・登録済みホストは `~/Library/Application Support/StreamDeckMediaControls` に保存します。ディレクトリは本人のみアクセス可能とし、秘密ファイルは `0600` に制限します。Chrome ブリッジはユーザー専用の ML-DSA-65 証明書を使用します。登録解除とファイルの削除は [データとプライバシー](marketplace/privacy.md#stopping-use-and-deleting-local-data) を参照してください。

## 検証

```sh
node --test tests/native/macos-media.test.mjs tests/native/macos-registration.test.mjs
```

ビルドしたパッケージのスモーク検査は [ローカル確認用インストーラー](build.md#ローカル確認用インストーラー) の `test:smoke` コマンドを実行します。

自動テストは状態取得、対象変更・アプリ再起動・期限切れの拒否、範囲外シーク、拡張 ID の制限、シェルのパス引用、TLS 証明書とファイル権限を確認します。スモーク検査は読み取りと存在しない対象への操作拒否のみで、再生や音量を変更しません。

Music / Spotify の実再生・シーク、Chrome 拡張との往復、Stream Deck / Stream Deck + の表示・操作、Intel Mac は別途実機で確認してください。Windows の既存監査記録を macOS の検証証跡として扱いません。

実装の参考: [Apple の Mac Automation Scripting Guide](https://developer.apple.com/library/archive/documentation/LanguagesUtilities/Conceptual/MacAutomationScriptingGuide/)、[Chrome Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)。アプリ固有のコマンドは各アプリのスクリプティング辞書に依存します。
