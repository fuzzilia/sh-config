## 概要

このアプリケーションは、サークルfuzziliaがコミックマーケットにサークル参観する際に作成したデジタルお絵かき用キー入力デバイス、通称左手デバイスに設定を書き込むためのWebアプリケーションです。
github pagesにホスティングすることを想定しています。

## 開発

### 開発環境

以下のソフトウェアが必要です。

- nodejs
- yarn
- git

### 開発モードでの実行

```sh
git clone https://github.com/fuzzilia/sh-config.git
cd sh-config
yarn
yarn dev
```

### 新しいバージョンの設定画面

`next/` に、新しいバージョンの設定画面が入っています (従来の画面とは別のアプリで、yarn の workspace になっています)。
詳しくは [next/README.md](next/README.md) を見てください。

- 従来の画面: `https://fuzzilia.github.io/sh-config/` (`src/`、webpack)
- 新しいバージョン: `https://fuzzilia.github.io/sh-config/next/` (`next/`、Vite)

```sh
yarn dev:next   # 新しいバージョンの開発モード (port 8082)
yarn build      # 両方をビルドする (docs/ と docs/next/)
```

従来の画面の開発モード (`yarn dev`) で `/next/` を開くには、先に `yarn build:next` を実行しておきます。

### 公開

masterにマージすると、GitHub Actionsがテストとビルドを行い、GitHub Pagesに公開します。
リポジトリの Settings > Pages > Source を「GitHub Actions」にしておく必要があります。

## License

MIT
