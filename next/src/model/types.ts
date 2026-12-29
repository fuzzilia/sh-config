// キーマップ設定のデータモデル。保存 JSON の形でもあるので、変更時は store.ts の migrate を合わせて直す。

export type Mod = 'ctrl' | 'alt' | 'shift' | 'meta';
/** 接続先の OS。ios は iPadOS / iOS (修飾キーの表記は macOS と同じ) */
export type OsId = 'win' | 'mac' | 'ios';
export const OS_IDS: OsId[] = ['win', 'mac', 'ios'];
export type LayoutId = 'jis' | 'us';

/**
 * キーの組み合わせ。key は「論理キー名」(keys.ts の KeyName。例: 'C', '[', 'F5', 'Space')。
 * 修飾キーだけを押しっぱなしにする割り当て (Shift だけ等) は key を空文字にする。
 */
export interface Chord {
  mods: Mod[];
  key: string;
}

/**
 * 割り当て方。プロファイルを作るときに決め、そのプロファイルの割り当てはすべてこの方式になる。
 * - role: 「コピー = Ctrl+C」のようなショートカットを先に決めて、ボタンにはショートカットを割り当てる
 * - direct: ボタンにキーの組み合わせをそのまま割り当てる
 */
export type AssignMode = 'role' | 'direct';

/** ボタン等に割り当てる動作。未設定は undefined で表す。 */
export type Action =
  | {kind: 'role'; roleId: string} // 定義したショートカット (assign が role のプロファイルで使う)
  | {kind: 'chord'; chord: Chord} // キーそのもの (assign が direct のプロファイルで使う)
  | {kind: 'none'}; // 明示的に「何もしない」

/** ショートカット (Role): 「コピー = Ctrl+C」のような名前付きのキー定義 */
export interface Role {
  id: string;
  name: string;
  chord: Chord | null;
  /** 標準のショートカットから取り込んだ場合の出どころ */
  source?: {defId: string; entryId: string};
}

/**
 * 押しながら回したときの方向 (ジャイロのある機種だけ)。現行の書き込みデータの x / y / z 軸の正負に対応する:
 * x = ひねり (右ひねり +, 左ひねり -)、y = 前後転 (前転 +, 後転 -)、z = 水平回転 (反時計回り +, 時計回り -)
 */
export const TILT_DIRS = ['rollRight', 'rollLeft', 'pitchFwd', 'pitchBack', 'yawLeft', 'yawRight'] as const;
export type TiltDir = (typeof TILT_DIRS)[number];
export const TILT_AXES = ['x', 'y', 'z'] as const;
export type TiltAxis = (typeof TILT_AXES)[number];
/** 軸ごとの [正の向き, 負の向き] */
export const TILT_AXIS_DIRS: Record<TiltAxis, [TiltDir, TiltDir]> = {
  x: ['rollRight', 'rollLeft'],
  y: ['pitchFwd', 'pitchBack'],
  z: ['yawLeft', 'yawRight'],
};
/** 1 回転 (360°) を何回の入力に分けるか。現行 sh-config の初期値 */
export const DEFAULT_TILT_SPLIT = 32;
/** 現行の形式で指定できる分割数 (4 刻み、最大 252) */
export const TILT_SPLIT_CHOICES = Array.from({length: 63}, (_, i) => (i + 1) * 4);

/**
 * ボタンの操作。画面では 押下 / ジャイロ(連続) / ジャイロ(1回) と呼ぶ (resolve.ts の BUTTON_KIND_LABEL)。
 * 'tilt' が現行の「回転」、'gesture' が現行の「ジェスチャー」
 */
export type ButtonKind = 'press' | 'tilt' | 'gesture';

/**
 * ボタンの割り当て。現行の形式では、ボタンは「キー」か「モーション (回転 / ジェスチャー)」のどれか 1 つ。
 * tiltOn のボタンは押してもキーを出さず、押している間の回転 (tilt) だけを入力する。
 * gestureOn のボタンも押してもキーを出さず、押しながら最初に動かした向きのキー (gesture) を入力する。
 * tiltOn と gestureOn が両方 true になることはない (resolve.ts の withButtonKind で切り替える)。
 * 使っていない側の設定も、切り替えて戻せるように残す
 */
export interface ButtonBinding {
  press?: Action;
  /** 「押しながら回す」ボタンにする (ジャイロのある機種だけ) */
  tiltOn?: boolean;
  tilt?: Partial<Record<TiltDir, Action>>;
  /** 「ジェスチャー」ボタンにする (ジャイロのある機種だけ。対応したファームウェアが要る) */
  gestureOn?: boolean;
  /** ジェスチャーの向きごとの割り当て。向きは「押しながら回す」と同じ 6 つ */
  gesture?: Partial<Record<TiltDir, Action>>;
  /** 軸ごとの 1 回転あたりの入力回数 (未指定は DEFAULT_TILT_SPLIT) */
  tiltSplit?: Partial<Record<TiltAxis, number>>;
  /** 最初に動かした軸だけを使う (回転方向ロック) */
  tiltLock?: boolean;
}

/** 4 方向モードの方向 (リスト・編集欄の並び) */
export const STICK_DIRS = ['up', 'left', 'right', 'down'] as const;
/** 8 方向モードの方向 (上から時計回り) */
export const STICK_DIRS8 = ['up', 'upRight', 'right', 'downRight', 'down', 'downLeft', 'left', 'upLeft'] as const;
export type StickDir = (typeof STICK_DIRS8)[number];
export type StickMode = 'direction' | 'direction8' | 'rotate';

export function stickDirsFor(mode: StickMode): readonly StickDir[] {
  return mode === 'direction8' ? STICK_DIRS8 : STICK_DIRS;
}

/** スティックの回転モードの分割数 (1 回転あたりの入力回数)。現行の形式では 4 の倍数で 4〜60 */
export const STICK_SPLIT_CHOICES = Array.from({length: 15}, (_, i) => (i + 1) * 4);
export const DEFAULT_STICK_SPLIT = 8;

export interface StickBinding {
  mode: StickMode;
  dirs?: Partial<Record<StickDir, Action>>;
  cw?: Action;
  ccw?: Action;
  /** 回転モードで 1 回転あたりに入力する回数 */
  split?: number;
  /** 押し込み (いまの機種には無い) */
  press?: Action;
}

export interface LayerMap {
  buttons: Record<string, ButtonBinding>;
  sticks: Record<string, StickBinding>;
}

/**
 * 'base'、または押している組み合わせボタンの control id を '+' でつないだもの。
 * 1 つだけ押しているレイヤーは 'sw7'、同時押しのレイヤーは 'sw7+sw8' (並びは Profile.combos の順)。
 */
export type LayerId = string;
export const BASE: LayerId = 'base';

/** レイヤーを有効にする組み合わせボタンの id (ベースは空) */
export function layerCombos(layerId: LayerId): string[] {
  return layerId === BASE ? [] : layerId.split('+');
}

/** 組み合わせボタンの集合からレイヤー id を作る。order は Profile.combos */
export function makeLayerId(comboIds: string[], order: string[]): LayerId {
  const members = order.filter((id) => comboIds.includes(id));
  return members.length > 0 ? members.join('+') : BASE;
}

export interface Profile {
  id: string;
  name: string;
  deviceId: string;
  os: OsId;
  layout: LayoutId;
  assign: AssignMode;
  /** 参照するショートカット定義 (プリセットは 'preset:xxx'、ユーザー定義はその id) */
  refDefIds: string[];
  /** assign が direct のときは空 */
  roles: Role[];
  /** 組み合わせボタン (最大 3)。control id */
  combos: string[];
  /**
   * 押し方ごとの割り当て。base と、組み合わせボタン 1 つずつのレイヤーは読み込み時に作る。
   * 同時押しのレイヤーは、最初に割り当てたときに作る (無いものは「何も割り当てていない」として読む。ADR 0006)
   */
  layers: Record<LayerId, LayerMap>;
  /** 作った日時と、最後に中身を変えた日時 (ミリ秒)。この項目ができる前のデータには無い */
  createdAt?: number;
  updatedAt?: number;
}

export interface ShortcutEntry {
  id: string;
  name: string;
  chord: Chord | null;
  category?: string;
  /** 予約ではなく慣習として使われているキー。重なっても警告にしない */
  soft?: boolean;
  /** 定義を複製して作った項目の、元の定義 (ShortcutDef.basedOn) での項目 id */
  origin?: string;
}

export interface ShortcutDef {
  id: string;
  name: string;
  kind: 'os' | 'app' | 'custom';
  /** 別の定義を複製して作った場合の、おおもとの定義 */
  basedOn?: string;
  /** 読み取り専用 (プリセットそのもの) */
  readonly?: boolean;
  entries: ShortcutEntry[];
  sourceNote?: string;
}

export interface AppState {
  version: 1;
  profiles: Profile[];
  activeProfileId: string;
  /** ユーザーが作った / プリセットを複製して編集したショートカット定義 */
  defs: ShortcutDef[];
}

export const MAX_COMBOS = 3;

export function emptyLayer(): LayerMap {
  return {buttons: {}, sticks: {}};
}

let seq = 0;
export function newId(prefix: string): string {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}${seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}
