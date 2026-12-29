// キー名・配列・表示ラベル・HID Usage の対応表。
//
// Chord.key には「論理キー名」を保存する (例: '[' や 'A')。物理位置 (KeyboardEvent.code / HID Usage) への
// 変換は配列 (JIS / US) を通して行う。アプリのショートカットは刻印の文字で語られることが多く、
// JIS と US で同じ '[' でも物理キーが違うため。

import type {Chord, LayoutId, Mod, OsId} from './types';

export const MOD_ORDER: Mod[] = ['ctrl', 'alt', 'shift', 'meta'];

/**
 * 修飾キーの表記のしかた。OS ごとの表記か、Windows と Apple の表記の併記 (both)。
 * OS ごとの表記を使うのは、OS を選んで見るキー表と、OS ごとに用意した標準のショートカット定義だけ
 */
export type ModStyle = OsId | 'both';

const MOD_LABEL: Record<ModStyle, Record<Mod, string>> = {
  win: {ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Win'},
  mac: {ctrl: '⌃', alt: '⌥', shift: '⇧', meta: '⌘'},
  ios: {ctrl: '⌃', alt: '⌥', shift: '⇧', meta: '⌘'},
  both: {ctrl: 'Ctrl', alt: 'Alt/⌥', shift: 'Shift', meta: 'Win/⌘'},
};
const MOD_LONG: Record<ModStyle, Record<Mod, string>> = {
  win: {ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Win'},
  mac: {ctrl: 'Control', alt: 'Option', shift: 'Shift', meta: 'Command'},
  ios: {ctrl: 'Control', alt: 'Option', shift: 'Shift', meta: 'Command'},
  both: {ctrl: 'Ctrl', alt: 'Alt / Option', shift: 'Shift', meta: 'Win / Command'},
};
/** 表示順 (OS の慣習に合わせる) */
const MOD_DISPLAY_ORDER: Record<ModStyle, Mod[]> = {
  win: ['meta', 'ctrl', 'alt', 'shift'],
  mac: ['ctrl', 'alt', 'shift', 'meta'],
  ios: ['ctrl', 'alt', 'shift', 'meta'],
  both: ['ctrl', 'alt', 'shift', 'meta'],
};

/**
 * プロファイルの割り当てやショートカットを表示するときの修飾キーの表記。どの OS につなぐかに関わらず併記にする
 * (Windows で iPad 用の設定を作ることもあるため)
 */
export const PROFILE_MOD_STYLE: ModStyle = 'both';

export const OS_LABEL: Record<OsId, string> = {
  win: 'Windows',
  mac: 'macOS',
  ios: 'iPadOS / iOS',
};

/** Command / Option を使う OS か */
export function isAppleOs(os: OsId): boolean {
  return os !== 'win';
}

export function modLabel(mod: Mod, os: ModStyle, long = false): string {
  return (long ? MOD_LONG : MOD_LABEL)[os][mod];
}
export function displayMods(mods: Mod[], os: ModStyle): Mod[] {
  return MOD_DISPLAY_ORDER[os].filter((m) => mods.includes(m));
}
export function normalizeMods(mods: Mod[]): Mod[] {
  return MOD_ORDER.filter((m) => mods.includes(m));
}

// ---- 配列: KeyboardEvent.code → 論理キー名 ---------------------------------

const COMMON_CODES: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Escape: 'Esc',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  PrintScreen: 'PrintScreen',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Minus: '-',
  NumpadAdd: 'Num+',
  NumpadSubtract: 'Num-',
  NumpadMultiply: 'Num*',
  NumpadDivide: 'Num/',
  NumpadDecimal: 'Num.',
  NumpadEnter: 'NumEnter',
};
for (let i = 0; i < 26; i++) {
  const c = String.fromCharCode(65 + i);
  COMMON_CODES[`Key${c}`] = c;
}
for (let i = 0; i <= 9; i++) {
  COMMON_CODES[`Digit${i}`] = String(i);
  COMMON_CODES[`Numpad${i}`] = `Num${i}`;
}
for (let i = 1; i <= 12; i++) COMMON_CODES[`F${i}`] = `F${i}`;

const LAYOUT_CODES: Record<LayoutId, Record<string, string>> = {
  us: {
    ...COMMON_CODES,
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Quote: "'",
    Backquote: '`',
  },
  jis: {
    ...COMMON_CODES,
    Equal: '^',
    IntlYen: '¥',
    BracketLeft: '@',
    BracketRight: '[',
    Backslash: ']',
    Quote: ':',
    IntlRo: '\\',
  },
};

const NAME_TO_CODE: Record<LayoutId, Record<string, string>> = {
  us: {},
  jis: {},
};
for (const layout of ['us', 'jis'] as const) {
  for (const [code, name] of Object.entries(LAYOUT_CODES[layout])) NAME_TO_CODE[layout][name] = code;
}

export function keyNameFromCode(code: string, layout: LayoutId): string | undefined {
  return LAYOUT_CODES[layout][code];
}
export function codeFromKeyName(name: string, layout: LayoutId): string | undefined {
  return NAME_TO_CODE[layout][name];
}
export function keyExists(name: string, layout: LayoutId): boolean {
  return name === '' || name in NAME_TO_CODE[layout];
}

const MODIFIER_CODES: Record<string, Mod> = {
  ControlLeft: 'ctrl',
  ControlRight: 'ctrl',
  ShiftLeft: 'shift',
  ShiftRight: 'shift',
  AltLeft: 'alt',
  AltRight: 'alt',
  MetaLeft: 'meta',
  MetaRight: 'meta',
  OSLeft: 'meta',
  OSRight: 'meta',
};
export function modFromCode(code: string): Mod | undefined {
  return MODIFIER_CODES[code];
}

// ---- キーのグループ (キー表の行・選択リスト) --------------------------------

export interface KeyGroup {
  id: string;
  label: string;
  keys: string[];
}

const LETTERS = Array.from({length: 26}, (_, i) => String.fromCharCode(65 + i));
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const FKEYS = Array.from({length: 12}, (_, i) => `F${i + 1}`);
const SYMBOLS: Record<LayoutId, string[]> = {
  us: ['-', '=', '[', ']', '\\', ';', "'", ',', '.', '/', '`'],
  jis: ['-', '^', '¥', '@', '[', ';', ':', ']', ',', '.', '/', '\\'],
};
const EDIT_KEYS = [
  'Space',
  'Enter',
  'Tab',
  'Esc',
  'Backspace',
  'Delete',
  'Insert',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'PrintScreen',
];
const ARROWS = ['Up', 'Down', 'Left', 'Right'];
const NUMPAD = [...Array.from({length: 10}, (_, i) => `Num${i}`), 'Num.', 'Num+', 'Num-', 'Num*', 'Num/', 'NumEnter'];

export function keyGroups(layout: LayoutId): KeyGroup[] {
  return [
    {id: 'letters', label: '文字', keys: LETTERS},
    {id: 'digits', label: '数字', keys: DIGITS},
    {id: 'symbols', label: '記号', keys: SYMBOLS[layout]},
    {id: 'fkeys', label: 'F キー', keys: FKEYS},
    {id: 'edit', label: '編集・移動', keys: [...EDIT_KEYS, ...ARROWS]},
    {id: 'numpad', label: 'テンキー', keys: NUMPAD},
  ];
}

const KEY_LABEL: Record<string, string> = {
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→',
  PrintScreen: 'PrtSc',
  Backspace: 'BS',
  Delete: 'Del',
  Insert: 'Ins',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  NumEnter: 'Num Enter',
};
export function keyLabel(name: string): string {
  if (name in KEY_LABEL) return KEY_LABEL[name];
  if (/^Num.$/.test(name)) return `Num ${name.slice(3)}`;
  return name;
}

// ---- Chord のユーティリティ -------------------------------------------------

export function isValidChord(chord: Chord | null | undefined): chord is Chord {
  return !!chord && (chord.key !== '' || chord.mods.length > 0);
}

/** 同じ組み合わせかどうかを比べるための正規化キー */
export function chordKey(chord: Chord): string {
  return `${normalizeMods(chord.mods).join('+')}|${chord.key}`;
}

export function chordParts(chord: Chord, os: ModStyle): string[] {
  const parts = displayMods(chord.mods, os).map((m) => modLabel(m, os));
  if (chord.key) parts.push(keyLabel(chord.key));
  return parts;
}

export function formatChord(chord: Chord | null | undefined, os: ModStyle): string {
  if (!isValidChord(chord)) return '';
  return chordParts(chord, os).join(os !== 'both' && isAppleOs(os) ? ' ' : ' + ');
}

const TOKEN_MOD: Record<string, Mod> = {
  Ctrl: 'ctrl',
  Shift: 'shift',
  Alt: 'alt',
  Opt: 'alt',
  Win: 'meta',
  Cmd: 'meta',
};

/** プリセット記述用: 'Ctrl+Shift+Z' / 'Cmd+Num+' → Chord */
export function parseChord(text: string): Chord {
  const mods: Mod[] = [];
  let rest = text;
  for (;;) {
    const m = /^(Ctrl|Shift|Alt|Opt|Win|Cmd)(\+|$)/.exec(rest);
    if (!m) break;
    mods.push(TOKEN_MOD[m[1]]);
    rest = rest.slice(m[0].length);
  }
  return {mods: normalizeMods(mods), key: rest};
}

// ---- HID Usage (Keyboard/Keypad page 0x07) ----------------------------------

const HID_USAGE: Record<string, number> = {
  Enter: 0x28,
  Escape: 0x29,
  Backspace: 0x2a,
  Tab: 0x2b,
  Space: 0x2c,
  Minus: 0x2d,
  Equal: 0x2e,
  BracketLeft: 0x2f,
  BracketRight: 0x30,
  Backslash: 0x31,
  Semicolon: 0x33,
  Quote: 0x34,
  Backquote: 0x35,
  Comma: 0x36,
  Period: 0x37,
  Slash: 0x38,
  PrintScreen: 0x46,
  Insert: 0x49,
  Home: 0x4a,
  PageUp: 0x4b,
  Delete: 0x4c,
  End: 0x4d,
  PageDown: 0x4e,
  ArrowRight: 0x4f,
  ArrowLeft: 0x50,
  ArrowDown: 0x51,
  ArrowUp: 0x52,
  NumpadDivide: 0x54,
  NumpadMultiply: 0x55,
  NumpadSubtract: 0x56,
  NumpadAdd: 0x57,
  NumpadEnter: 0x58,
  Numpad0: 0x62,
  NumpadDecimal: 0x63,
  IntlRo: 0x87,
  IntlYen: 0x89,
};
for (let i = 0; i < 26; i++) HID_USAGE[`Key${String.fromCharCode(65 + i)}`] = 0x04 + i;
for (let i = 1; i <= 9; i++) {
  HID_USAGE[`Digit${i}`] = 0x1d + i;
  HID_USAGE[`Numpad${i}`] = 0x58 + i;
}
HID_USAGE.Digit0 = 0x27;
for (let i = 1; i <= 12; i++) HID_USAGE[`F${i}`] = 0x39 + i;

const HID_MOD_BIT: Record<Mod, number> = {
  ctrl: 0x01,
  shift: 0x02,
  alt: 0x04,
  meta: 0x08,
};

/** HID キーボードレポート用の [修飾ビット, Usage]。配列に無いキーは null */
export function chordToHid(chord: Chord, layout: LayoutId): {mods: number; usage: number} | null {
  let usage = 0;
  if (chord.key) {
    const code = codeFromKeyName(chord.key, layout);
    if (!code || !(code in HID_USAGE)) return null;
    usage = HID_USAGE[code];
  }
  const mods = chord.mods.reduce((bits, m) => bits | HID_MOD_BIT[m], 0);
  return {mods, usage};
}

export const LAYOUT_LABEL: Record<LayoutId, string> = {us: '英語 (US)', jis: '日本語 (JIS)'};

/** 設定ツールを開いている PC の配列。調べられたときだけ入る */
let detectedLayout: LayoutId | null = null;

/**
 * 設定ツールを開いている PC の配列を調べておく (Chrome / Edge の Keyboard Map API)。
 * 「@」の位置で見分ける。使えない環境 (ほかのブラウザ、埋め込み表示) では何もしない
 */
export function detectLayout() {
  try {
    const keyboard = (navigator as {keyboard?: {getLayoutMap?: () => Promise<Map<string, string>>}}).keyboard;
    void keyboard
      ?.getLayoutMap?.()
      .then((map) => {
        const key = map.get('BracketLeft');
        if (key === '@') detectedLayout = 'jis';
        else if (key === '[') detectedLayout = 'us';
      })
      .catch(() => undefined);
  } catch {
    // 調べられなければ、ブラウザの言語から推定する
  }
}

/**
 * 新しいプロファイルの配列の初期値。設定ツールを開いている PC の配列 (調べられなければブラウザの言語) から推定する。
 * 接続先が別の PC や iPad のときは合わないことがあるので、あとから変えられる
 */
export function guessLayout(): LayoutId {
  if (detectedLayout) return detectedLayout;
  try {
    return navigator.language.toLowerCase().startsWith('ja') ? 'jis' : 'us';
  } catch {
    return 'us';
  }
}
export function guessOs(): OsId {
  try {
    const ua = navigator.userAgent;
    // iPadOS の Safari は Mac を名乗るので、タッチ対応かどうかで見分ける
    if (/iPad|iPhone/i.test(ua) || (/mac/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    return /mac/i.test(ua) ? 'mac' : 'win';
  } catch {
    return 'win';
  }
}

/**
 * HID の [修飾ビット, Usage] からキーの組み合わせを作る (chordToHid の逆)。
 * usage 0 は修飾キーだけ。この配列で表せないキーは null
 */
export function hidToChord(mods: number, usage: number, layout: LayoutId): Chord | null {
  const chordMods = MOD_ORDER.filter((m) => mods & HID_MOD_BIT[m]);
  if (usage === 0) return chordMods.length > 0 ? {mods: chordMods, key: ''} : null;
  const code = Object.keys(HID_USAGE).find((c) => HID_USAGE[c] === usage);
  const name = code && keyNameFromCode(code, layout);
  return name ? {mods: chordMods, key: name} : null;
}
