# SH-Config 新バージョン (next)

SH-Controller の設定画面の新しいバージョンです。従来の画面 (リポジトリ直下の `src/`) とは別のアプリとして、このディレクトリに置いています。

- 公開先: `https://fuzzilia.github.io/sh-config/2.0/` (従来の画面は `https://fuzzilia.github.io/sh-config/`)
  - URL のパスはビルドの出力先 (`vite.config.ts` の `outDir`、`docs/2.0/`) で決まります。このディレクトリの名前 (`next/`) とは別です
- 従来の画面にはお知らせとリンクを出しています (`src/components/NewVersionNotice.tsx`)。この画面のヘッダーには従来の画面へ戻るリンクがあります
- 書き込むデータの形式は従来の画面と同じです。従来の画面でブラウザに保存した設定は、同じブラウザなら「データ」から取り込めます
- 保存先は、従来の画面とは別のキー (`sh-config-next/...`) の localStorage です

## コマンド

リポジトリ直下で実行します (yarn の workspace として入っています)。

- `yarn dev:next` — dev server (port 8082)
- `yarn build:next` — 型チェックをして `docs/2.0/` へビルド
- `yarn build` — 従来の画面と新しいバージョンの両方をビルド
- `yarn workspace sh-config-next prettier` — prettier

React 19 / TypeScript 5 / Vite を使います (従来の画面は React 18 / webpack のまま)。依存パッケージは `next/package.json` に分けてあります。

ビルド結果は、従来の画面と同じ「ふつうのスクリプト」1 ファイルにまとめています (`vite.config.ts`)。
アプリに同梱して http(s) 以外のスキームで開く場合でも読み込めるようにするためです。Web フォントも読み込まず、OS のフォントで表示するので、外部への通信はありません。

## 構成

- `src/model/` — データモデルとロジック (UI 非依存)
  - `types.ts` 保存形式 / `keys.ts` キー名・配列・HID Usage / `devices.ts` デバイス定義 (絵もここから描く)
  - `presets/` OS・アプリのショートカットのプリセット / `resolve.ts` 割り当ての解決・重なり検出
  - `copy.ts` 標準の定義からコピーするときの計算 (重なったキーを優先順位・選び直しで 1 件に絞る)
  - `sim.ts` 確認モードの判定 (現行ファームウェアの判定をなぞる) / `compile.ts` 書き込みデータ (現行 sh-config と同じ形式) への変換 / `store.ts` 状態・保存・Undo
  - `shconfig.ts` 現行 sh-config の保存データの取り込み / `firmware.ts` ファームウェアのバージョンと機能への対応 (ジェスチャー)
- `src/transport/` — WebHID / Web Bluetooth での接続と書き込み。手順は従来の画面 (`../src/models/KeyConfigHidService.ts`・`KeyConfigService.ts`) と同じ。仮想デバイス (書き込みの流れだけを試すもの) は `yarn dev:next` のときだけ出る
- `src/ui/` — 画面。`styles.css` の先頭にデザイントークン
  - `ProfilesView.tsx` 最初に出すプロファイル選択の画面 / `ProfileDialog.tsx` プロファイルの作成 (3 段階) と、デバイス・割り当て方の変更
  - `MappingView.tsx` 割り当て画面 (押し方の選択・図 / リストの切り替え・右ペインのショートカット一覧・重ねて出すショートカットの編集)
  - `KeyList.tsx` 割り当てのリスト表示 / `Inspector.tsx` 詳細のポップアップの中身 / `KindSelect.tsx` 操作の選択と「?」の説明 / `roleDnd.tsx` ショートカットのドラッグ&ドロップ
  - `ChordInput.tsx` キーの組み合わせの入力欄 (図・ショートカットの編集・詳細・リストで共通) / `chordCapture.ts` キー入力での割り当ての共通処理 / `ModToggles.tsx` 修飾キーを小さいキーで選ぶ部品
  - `RolesView.tsx` ショートカットの編集 (利用者のショートカット) / `CopyDialog.tsx` 標準の定義からコピーするダイアログ
  - `DevicePanel.tsx` 編集画面の上の帯 (プロファイルの段とデバイスの段) / `LayoutDialog.tsx` キー配列 (US / JIS) の変更 / `DeviceView.tsx` 接続と書き込みのポップアップ / `DefsView.tsx` 標準のショートカット定義のポップアップ
  - `bits.tsx` 共通部品 (`Dialog`・`MenuButton`・`Segmented` など)

## 設計上の判断

`docs/adr/` を参照。仮決めした動作は `0002-keymap-data-model.md` と、それを更新した `0003`・`0004` にまとめてある。画面構成と用語は `0005`。
画面の流れ (プロファイル選択から始める・明示的に保存する・ショートカットは右ペイン) は `0008` (`0005` の段の構成とタブを置き換えた)。
同時押しを最初からある押し方として扱うこと、画面で「レイヤー」と言わないこと、リストでの割り当ては `0006` (`0003` の一部を置き換えた)。
現行の sh-config / ファームウェアに合わせた機種・書き込み形式・操作は `0007` と `docs/spec-sh-config-compat.md`。
ジェスチャーの割り当てと、書き込むときのファームウェアのバージョンの確認は `0009`。
キー配列 (US / JIS) をプロファイルごとに選べるようにしたことは `0010`。
キーの入力欄を GUI 主体 (修飾キーの小さいキー + キーの選択 + キー入力への切り替え) にしたことと、修飾キーの小さい表記は `0011`。

## 経緯

別のリポジトリで UI の試作 (`lefthand-keymap`) として作った画面を、ここへ移したものです。
`docs/adr/` と `docs/spec-*.md` は試作のときの設計の記録で、試作の名前 (lefthand-keymap、artifact への公開など) がそのまま残っています。
