import {defineConfig, type Plugin} from 'vite';
import react from '@vitejs/plugin-react';

/**
 * ビルドした index.html の読み込みを、従来の画面と同じ「ふつうのスクリプト」にする。
 * ES モジュール (type="module" と crossorigin) のままだと、http(s) 以外の読み込み方
 * (アプリに同梱して独自のスキームで開く場合など) で読み込めないことがあるため。
 */
function classicScript(): Plugin {
  return {
    name: 'classic-script',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html) {
      return html
        .replace(/<script type="module" crossorigin src=/g, '<script defer src=')
        .replace(/<link rel="stylesheet" crossorigin href=/g, '<link rel="stylesheet" href=');
    },
  };
}

// 新しいバージョンの設定画面。従来の画面 (リポジトリ直下の webpack のビルド) と同じ docs/ の下の next/ に出力する。
// 公開先は https://fuzzilia.github.io/sh-config/next/ になる。
export default defineConfig({
  // どのパスに置いても (アプリに同梱したときも) 動くように、相対パスで読み込む
  base: './',
  plugins: [react(), classicScript()],
  server: {
    port: 8082,
  },
  build: {
    outDir: '../docs/next',
    emptyOutDir: true,
    modulePreload: false,
    // スタイルもスクリプトに含めて 1 ファイルにしているので、大きさの警告のしきい値を上げておく
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        // 1 つのファイルにまとめた、モジュールでないスクリプトとして出力する
        format: 'iife',
      },
    },
  },
});
