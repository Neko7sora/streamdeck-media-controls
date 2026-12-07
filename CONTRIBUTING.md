# 貢献ガイド / Contributing

[English quick start](#english-quick-start)

不具合報告、機能提案、文書・翻訳・コードの変更を歓迎します。小さな修正は Issue を立てずにプルリクエストを送れます。機能や操作仕様を大きく変える場合は、困っていることと変更案を [GitHub Issues](https://github.com/Neko7sora/streamdeck-media-controls/issues) で先に共有してください。

## 最初のセットアップ

Git と Volta を用意してください。クローンしたリポジトリで `node` や `npm` を実行すると、Volta が [package.json](package.json) に固定した Node.js 26 を使用します。CI も同じバージョン設定を読み込みます。Windows x64 と macOS で、Stream Deck、iCUE、Rust、Playwright 用 Chromium を導入せずに下記の検証を実行できます。[Volta のインストール手順](https://docs.volta.sh/guide/getting-started)

1. GitHub でこのリポジトリをフォークします。
2. `YOUR-USERNAME` を自分の GitHub ユーザー名に置き換え、クローンして作業ブランチを作ります。

   ```sh
   git clone https://github.com/YOUR-USERNAME/streamdeck-media-controls.git
   cd streamdeck-media-controls
   git switch -c fix/my-change
   ```

3. 依存を導入し、変更を加える前にテストが通ることを確認します。

   ```sh
   node --version
   npm ci
   npm run doctor
   npm run check:fast
   ```

   最後に `[check:fast] Passed.` が表示されれば作業を始められます。エラーが出た場合は [セットアップと検証のトラブル対応](docs/development.md#セットアップと検証のトラブル対応) を参照してください。

## 変更するファイルと検証を選ぶ

| やりたいこと | 編集先と手元での確認 |
|---|---|
| 説明や手順を直す | [README](README.md) や [利用者向け FAQ](docs/faq.ja.md) を編集し、`npm run consistency:check` を実行します。 |
| 表示文言を直す | [翻訳元](locales/README.md) を編集し、`npm run locales:build` で再生成します。生成ファイルも変更に含めます。 |
| メディア選択ロジックを直す | [media-model.ts](src/media/media-model.ts) を編集し、`node --test tests/media-model.test.mjs` で確認します。 |

ほかの機能の編集先は [ソース構成](docs/source-structure.md)、Chrome、描画、iCUE、ネイティブなどの追加検証は [変更別の検査一覧](docs/development.md#変更に応じた追加検査) を参照してください。

## プルリクエストを送る

1. 変更した範囲のテストを実行し、コードやツールを変更した場合は `npm run check:fast` も実行します。文書のみなら `npm run consistency:check` を実行します。
2. `git diff` と `git status --short` で差分を確認し、変更と必要な生成物をコミットしてフォークへプッシュします。
3. フォークの作業ブランチから、このリポジトリの `main` へプルリクエストを開きます。変更理由、関連 Issue、実行した検証と結果を書きます。OS 固有の変更や未確認の実機操作があれば、確認できた環境と残る確認を記載してください。

## English quick start

Bug reports, feature proposals, documentation, translations, and code changes are welcome. Small fixes can go straight to a pull request. Discuss larger changes in [GitHub Issues](https://github.com/Neko7sora/streamdeck-media-controls/issues).

Install Git and Volta, fork the repository, clone your fork, and create a branch. Volta and CI use the Node.js version pinned in [package.json](package.json). Run these commands from the repository root on Windows x64 or macOS. [Volta installation guide](https://docs.volta.sh/guide/getting-started)

```sh
node --version
npm ci
npm run doctor
npm run check:fast
```

The fast check needs no Stream Deck, iCUE, Rust build, or Playwright browser download. For a documentation-only edit, run `npm run consistency:check`. For translations, edit the [source catalogs](locales/README.md), run `npm run locales:build`, and include the generated changes. Use the [source layout](docs/source-structure.md) to locate code and the [development guide](docs/development.md#変更に応じた追加検査) to select additional checks.

Push your branch to your fork and open a pull request against `main`. Explain the change and record what you tested, the results, and any checks you could not run. Issues and pull requests can be written in English or Japanese.
