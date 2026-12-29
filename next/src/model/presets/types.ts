import type {OsId} from '../types';

export interface PresetEntry {
  category: string;
  name: string;
  /** 'Ctrl+Shift+Z' 形式 (keys.ts の parseChord)。その OS に無いものは省略 */
  win?: string;
  mac?: string;
  /** iPadOS / iOS。省略すると mac と同じ (プリセットが ios に対応している場合) */
  ios?: string;
  /** JIS 配列で刻印が変わるものだけ上書きする */
  jis?: {win?: string; mac?: string; ios?: string};
  /** OS が予約しているキーではなく、多くのアプリが同じ意味で使う慣習 (コピー = Ctrl+C など) */
  soft?: boolean;
}

export interface Preset {
  id: string;
  name: string;
  kind: 'os' | 'app';
  /** このプリセットが使える OS。OS プリセットはその OS 1 つ */
  platforms: OsId[];
  /** 出どころ・注意書き */
  note: string;
  entries: PresetEntry[];
}

/** Windows の表記から macOS の表記を機械的に作る (Ctrl→Cmd, Alt→Opt) */
export function toMac(win: string): string {
  return win
    .replace(/\bCtrl\+/g, 'Cmd+')
    .replace(/\bAlt\+/g, 'Opt+')
    .replace(/^Alt$/, 'Opt')
    .replace(/^Ctrl$/, 'Cmd');
}

/** アプリ用: mac を省略すると Ctrl→Cmd / Alt→Opt に読み替える。mac に null を渡すと mac 側は無し */
export function entry(
  category: string,
  name: string,
  win: string,
  mac?: string | null,
  jis?: PresetEntry['jis'],
): PresetEntry {
  const e: PresetEntry = {category, name, win};
  if (mac !== null) e.mac = mac ?? toMac(win);
  if (jis) e.jis = jis;
  return e;
}
