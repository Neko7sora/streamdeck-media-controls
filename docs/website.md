# Media Controls 静的サイト

生成した `dist/astro-site/index.html` をブラウザで開くか、生成した `dist/astro-site/` の内容を静的ホスティングに配置します。サブディレクトリでも動きます。閲覧に Node.js、サーバー側のプログラム、WebSocket、実機は不要です。

Astro が紹介ページを静的 HTML として生成します。本文とインストール先のリンクは JavaScript を無効にしても利用できます。React Spectrum S2 を使った使い方・FAQ とシミュレーターの操作には JavaScript が必要です。ライブラリとスタイルは同梱され、外部フォントや CDN への接続はありません。インストール先の Elgato Marketplace や GitHub を開くにはインターネット接続が必要です。

36 キー、6 ダイヤル、タッチ画面には、シミュレーターのテスト用メディアを使用します。音声の再生や OS の操作は行いません。「操作ログ・設定を開く」でブラウザ内のイベントと各アクションの設定を確認できます。設定は再読み込みで初期化されます。3D 表示には WebGL 2 と DecompressionStream が必要です。

## 開発と配布

Node.js 26 以降でリポジトリのルートから初回は `npm ci`、続いて `npm run website` を実行します。次のファイルが生成されます。

- `dist/astro-site/` の中身をそのまま静的ホスティングに配置できます。
- `dist/media-controls.html` は単体でオフライン配布できます。
- `dist/astro-site/index.html` と `dist/astro-site/static/` はビルド後に直接開くための生成物です。

ページの編集元は `scripts/website/pages/index.astro`、背景は `scripts/website/Wave.astro`、スタイルは `scripts/website/site.css` です。React の操作部品は `scripts/website/app.jsx` にあります。ローカルファイルでも読み込めるように、Vite 8 と Rolldown で通常のスクリプトにまとめています。埋め込み時だけの表示は `scripts/website/compact.css` で調整します。

初回は `npm run test:chrome:install` で Chromium を準備します。`npm run test:website` で再生成し、JavaScript 無効時の表示、ファイルの直接表示、単体 HTML、サブディレクトリ配信を確認できます。単体 HTML だけを再検証するには `npm run test:website -- -t standalone` を使います。

ブラウザ版はプラグインのアクション、メディアモデル、シミュレーターのデバイス表示を共有し、SDK とネイティブ描画の代わりにメモリ内でのイベント処理と Canvas 描画を使います。実際の SDK との通信検証には [開発用シミュレーター](simulator.md) を使用します。

正面図と 3D モデルは Elgato の [Stream Deck + XL STP](https://marketplace.elgato.com/product/render-asset-stream-deck-xl-5abf3d29-22db-498b-8767-fdb149ec556a) から生成しました。

## Cloudflare Workers で公開する

初回はリポジトリのルートで `npm ci` と `npx cf@latest auth login` を実行します。公開のたびに次のコマンドでサイトとログイン先を確認します。

```sh
npm run test:website
npx cf@latest auth whoami
npx cf@latest deploy dist/astro-site --dry-run
```

公開先のアカウントと Worker 名（このリポジトリでは `streamdeck-media-controls`）を確認してから、`npx cf@latest deploy dist/astro-site` を実行します。同名の Worker がある場合は本番の配信内容が更新されます。公開対象は `dist/astro-site/` の中身だけです。

### Workers Builds による自動公開

Cloudflare で GitHub リポジトリを接続すると、Workers Builds が push を検知します。本番ブランチは `main`、ルートは `/`、ビルドは既定の `npm run build` です。Workers Builds が設定する `WORKERS_CI=1` のときだけ紹介サイトを生成します。Wrangler が `public/` を参照する場合に備え、Workers Builds では `dist/astro-site/` の内容を `public/` にもコピーします。通常のビルドではプラグインを生成します。

接続画面で Wrangler が表示された場合は、次のコマンドを指定します。公開先の Worker 名は `cloudflare.config.ts` で管理します。

- 本番では `npx --yes cf@latest deploy dist/astro-site` を実行します。
- プレビューでは `npx --yes cf@latest previews deploy dist/astro-site` を実行します。
