# Chrome Web Store の Privacy practices 入力原稿

2026-12-08 に、公開準備中の 1.1.0 の実装と Chrome の公式ガイドを照合した。拡張の公開版と更新候補の違いはリリース履歴を参照。公開者ダッシュボードとの照合は提出時に行う。[Chrome Web Store の掲載ページ](https://chromewebstore.google.com/detail/stream-deck-media-metadat/iagfcpchjohmpnnlcgppdcadehinhdpa)・[リリース履歴](../version-history.md)・[Privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)

## Single purpose description

Display browser media details and artwork on Stream Deck and control supported playback through the user's local Media Controls plugin on Windows or macOS. The extension requires the companion plugin and local bridge setup.

## Permissions justification

| Manifest の宣言 | 英語入力原稿 |
|---|---|
| `storage` | Save the user's sending preference and a randomly generated bridge ID in `chrome.storage.local`. The ID distinguishes local Chrome profiles when routing media updates and commands. Storage access is limited to trusted extension contexts. Live media and image caches are held in memory. |
| `nativeMessaging` | Connect to the user-registered `dev.n7s.media_controls` host to exchange media updates and supported playback commands with the Media Controls plugin on the same Windows PC or Mac. The per-user host registration allows only the extension ID the user selects. The host connects to the plugin over certificate-pinned HTTPS on the loopback interface. |
| `host_permissions` の `https://*/*` | Fetch artwork and site icons from HTTPS image URLs supplied by media pages or their image providers. Media publishers can use different hosts and CDNs. Requests omit credentials and referrers and reject redirects. The user must enable sending and save before image requests can start. |
| `content_scripts.matches` の `http://*/*` と `https://*/*` | Observe Media Session and accessible HTML media elements and deliver supported playback commands across media sites and their embedded frames. Media can be hosted on any site. Persistent access is needed to keep supported tabs and frames current, including when the tab is in the background. Users can restrict site access in Chrome. |

ダッシュボードにホスト権限の入力欄が一つだけ表示される場合は、画像取得とページ内の観測・操作の理由をその欄にまとめる。`activeTab` の一時アクセスではバックグラウンドのタブを含む継続観測を提供できない。拡張が宣言する API 権限は上記の `storage` と `nativeMessaging` の2つ。[Manifest](../../chrome-extension/manifest.json)・[Chrome の権限警告ガイド](https://developer.chrome.com/docs/extensions/develop/concepts/permission-warnings)

## Remote code

選択肢は **No, I am not using remote code.** 実行する JavaScript はすべて拡張に同梱する。外部から取得するアートワークとサイトアイコンは、形式とサイズを制限した画像データとして処理する。[拡張コードと CSP の検査](../chrome-extension-security.md)

## Data usage / Limited Use

端末内だけで処理する情報も開示の対象に含める。次の表をもとに、提出するバージョンとダッシュボードの各チェックボックスの定義を照合する。[User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)

| 申告時の確認項目 | 現行実装で扱うデータと用途 |
|---|---|
| **Web history** | メディアがあるときにタブのタイトルと対象フレームのページ URL をローカル連携先へ渡す。ページ URL はオリジンとパスに限定し、認証情報・クエリ・フラグメントを除く。Chrome の履歴 API は使わず、閲覧履歴を保存しない。 |
| **Website content** | Media Session のタイトル・アーティスト・アルバム・画像候補、サイトアイコン、再生状態やタイムライン、アクセス可能な HTML メディア要素の状態と操作可否を扱う。再生位置・シーク可能範囲・ピクチャーインピクチャー状態も含む。メディアなしの通知は対象を消去するために使い、ページ名・URL・ページ由来の任意フィールドを含めない。 |
| 設定・ローカル識別子 | `chrome.storage.local` に送信設定と Chrome プロファイルごとのランダムな連携 ID を保存する。Chrome Sync は使わない。タブ・フレーム・ドキュメント・メディア要素の ID は表示や操作の対象を照合するために使う。再生情報と画像はメモリで一時保持し、再生履歴を保存しない。連携 ID の扱いも、現行の申告分類の定義と照合する。 |
| 外部画像要求 | ページ指定のアートワークやサイトアイコンを HTTPS で取得する。再生対象の HTML メディア要素を特定でき、Open Graph のタイトルと URL がメディアとページに対応する場合に、Open Graph の画像も候補にする。Media Session のアートワークが未提供なら補完に使い、提供済みなら端末内で比較して同じ内容の高解像度画像だけを採用する。画像配信元には接続元 IP アドレスと要求した画像 URL が伝わり、画像 URL にはサイト指定のクエリが残ることがある。Cookie・認証情報・リファラーは送らず、リダイレクトを追わない。 |
| サポート | サポートで開発者が受け取るのは利用者が投稿した情報。投稿は任意で、内容は公開され、GitHub のプライバシーポリシーが適用される。[GitHub Issues](https://github.com/Neko7sora/streamdeck-media-controls/issues) |

送信は初期状態でオフ。拡張の設定でオンにして保存すると、メディア情報のローカル転送と外部画像取得が始まる。オフにして保存すると転送と画像取得が止まる。ページスクリプトによるメディア API の観測も止める場合は、Chrome でサイトアクセスを制限するか拡張を削除し、既存のタブを再読み込みするか Chrome を再起動する。[拡張の転送・画像取得処理](../../chrome-extension/background.js)・[ページ内の観測処理](../../chrome-extension/page-main.js)

メディアデータは、同じ端末での表示と対応する操作に使用する。タイトルや URL のパスにはサイトによって私的な情報が含まれ得る。開発者が運用するメディアデータの受信先はない。広告、分析、追跡、データ販売、信用判断・融資には使用しない。Media Bridge の Limited Use 表明は公開ポリシーと同梱ポリシーに掲載し、プロジェクトの README から公開ポリシーに直接リンクする。提出時は公開者がデータ分類と Limited Use 認証を確認する。[Limited Use の要件](https://developer.chrome.com/docs/webstore/program-policies/policies#limited-use)

## Privacy policy URL

公開ポリシー URL の候補は GitHub 上の「Media Controls: data and privacy」。提出時にログインせずに開けることと、公開内容が提出版のデータ取り扱いを反映していることを確かめる。ダッシュボードに設定した URL を日英の `listing.*.json` の `privacyPolicyUrl` と揃える。リポジトリ内の両欄は現在 `null`。[公開ポリシー URL の候補](https://github.com/Neko7sora/streamdeck-media-controls/blob/main/docs/marketplace/privacy.md)・[英語の掲載原稿](listing.en.json)・[日本語の掲載原稿](listing.ja.json)

同梱のポリシーはオフラインで閲覧できる。提出前に公開ポリシーと照合する。同梱ポリシーの保存場所と削除手順には Windows の記載があり、macOS のローカルファイルと登録の削除手順は公開ポリシーの原稿に記載されている。[同梱ポリシー](../../chrome-extension/privacy.html)・[同梱ポリシーの英語翻訳元](../../locales/en.json)・[公開ポリシーの削除手順](../marketplace/privacy.md#stopping-use-and-deleting-local-data)
