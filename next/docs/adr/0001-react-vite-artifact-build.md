# 0001: React + Vite で作り、ビルド成果物を artifact として公開する

## 背景

左手デバイスのキーマップ設定ツールの UI を試作する。UI の確認は claude.ai の artifact 上で行いたい。
最終的には WebHID / Web Bluetooth でデバイスに書き込むため、サーバーを持たないブラウザ完結のアプリにしたい。

## 決定

- UI は React 19 + TypeScript、ビルドは Vite。状態管理ライブラリは入れず、`useSyncExternalStore` の小さなストア (`src/model/store.ts`) で持つ
- CSS はフレームワークを使わず `src/styles.css` 1 枚。色・書体はトークン (CSS 変数) で定義し、ライト / ダーク両対応
- `vite build` の出力を `base: './'`・ハッシュ無しの固定ファイル名 (`assets/app.js`, `assets/app.css`) にして、
  `dist/` の 3 ファイルをそのまま artifact に公開する。再公開は同じパスの上書きで済む
- 保存は `localStorage`、書き出しは JSON (コピー / artifact の downloads capability / ローカルでは `<a download>`)

## 結果

- サーバー不要で、artifact でもローカル (`pnpm dev`) でも同じものが動く
- artifact の表示枠 (sandbox iframe) では WebHID / Web Bluetooth が許可されないため、実機接続は直接開いたページでしか試せない。
  その代わりに「仮想デバイス」を用意し、artifact 上でも書き込みと確認モードの流れを確認できるようにした
- 採用しなかった案: 単一 HTML へのインライン化 (vite-plugin-singlefile)。複数ファイルで公開できるので不要と判断

## 後日の変更

- Web フォント (Google Fonts の Zen Kaku Gothic New と Martian Mono) の読み込みをやめ、OS のフォントで表示するようにした。
  開くたびに外部への通信が発生すること、オフラインやアプリへの同梱では見た目が変わることを避けるため
- 最初から入っているサンプルのプロファイルをやめ、プロファイルが 1 件も無い状態から始めるようにした
  (プロファイル選択の画面に「プロファイルがまだありません」と出る)。最後の 1 件も削除できる
