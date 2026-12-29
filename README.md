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

### 公開

masterにマージすると、GitHub Actionsがテストとビルドを行い、GitHub Pagesに公開します。
リポジトリの Settings > Pages > Source を「GitHub Actions」にしておく必要があります。

## License

MIT
