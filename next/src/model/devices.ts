// 対応デバイスの定義。絵 (SVG) もここのデータから描く。
// 機種・ボタンの名前と番号は現行の sh-config (fuzzilia/sh-config の src/models/keypads.ts) に合わせてある。
// number はファームウェアでのボタン番号、DeviceDef.keypadId は書き込みデータの keypad id。
// 絵のボタン配置は、v2 系は CAD モデルから読み取った実寸、v1 は模式図 (どちらも 2 面図)。
// 座標は body の左上を原点とする任意単位 (1 単位 ≒ 1px)。

export interface ButtonDef {
  type: 'button';
  /** sh-config のボタン名 (保存データのキーにもなる) */
  id: string;
  /** ファームウェアでのボタン番号 */
  number: number;
  /** 基板のシルク風の呼び名 (SW1 など) */
  label: string;
  /** 位置の説明 */
  hint: string;
  shape: 'round' | 'rect';
  x: number;
  y: number;
  /** round は直径、rect は幅・高さ */
  w: number;
  h: number;
  /** 割り当てのラベルの置き場所: 左 / 右 / 下 (本体の下に横に並べる。グリップは図から省く) / キーの上 */
  callout: 'L' | 'R' | 'B' | 'on';
  /**
   * 引き出し線をボタンの上から出す。横に別のボタンがあって、横から引くと線がそのボタンを通ってしまう入力に使う
   * (左右のラベルのときだけ)
   */
  lead?: 'top';
  /** 本体の背面側にある (本体より後ろに描く) */
  behind?: boolean;
}

export interface StickDef {
  type: 'stick';
  id: string;
  /** ファームウェアでのスティック番号 */
  number: number;
  label: string;
  hint: string;
  x: number;
  y: number;
  r: number;
  hasPress: boolean;
  callout: 'L' | 'R';
}

export type ControlDef = ButtonDef | StickDef;

/** 本体に付くマイコンのモジュール */
export interface ModuleDef {
  label: string;
  /** stock: 頒布時に付いている / swap: 利用者が自分で差し替えて付ける / fixed: 差し替えの無い機種 */
  origin: 'stock' | 'swap' | 'fixed';
  /** PC とのつなぎ方。RP2040 (XIAO RP2040) は無線が無いので USB だけ、nRF52 のファームウェアは Bluetooth の HID */
  link: 'USB' | 'Bluetooth';
}

export interface DeviceDef {
  /** sh-config の keypadName */
  id: string;
  /** 機種の世代。機種選択のまとまりに使う */
  family: 'v1' | 'v2';
  /** 左右のある機種での持ち手 */
  hand?: 'L' | 'R';
  /** この設定で動くモジュール。sh-config の機種名 (nRF52/RP2040 v2、nRF52 v2 ジャイロ有) に合わせてある */
  modules: ModuleDef[];
  /** 書き込みデータの keypad id */
  keypadId: number;
  /** 割り当てのできない (配線されていない) ボタンの番号。書き込みデータには空の割り当てとして入る */
  unusedButtonNumbers?: number[];
  name: string;
  tagline: string;
  /** over は本体の上に重ねて描く部品 (ボタンパッドなど) */
  /**
   * top: 2 面図のうち、ボタンの多い上面の図だけを描くときの情報。y はその図の始まる位置、path はその図だけの外形。
   * 機種を選ぶときなどの小さい図で使う
   */
  body: {
    w: number;
    h: number;
    path: string;
    over?: string;
    top: {y: number; path: string};
    /**
     * 入力の並ぶ部分の下へ伸びるグリップ。割り当ての図では、ここにラベルを重ねるので薄く描く。
     * `path` はグリップの外形、`rest` は `body.path` からグリップを除いた残り、`from` はグリップが下へ出てくる y
     */
    grip?: {path: string; rest: string; from: number};
  };
  controls: ControlDef[];
  gyro: boolean;
  transports: ('hid' | 'ble')[];
}

const round = (
  id: string,
  number: number,
  label: string,
  hint: string,
  x: number,
  y: number,
  d: number,
  callout: ButtonDef['callout'],
): ButtonDef => ({
  type: 'button',
  id,
  number,
  label,
  hint,
  shape: 'round',
  x,
  y,
  w: d,
  h: d,
  callout,
});

const stick = (number: number, x: number, y: number, callout: StickDef['callout']): StickDef => ({
  type: 'stick',
  id: '0',
  number,
  label: 'スティック',
  hint: '親指スティック',
  x,
  y,
  r: 42,
  hasPress: false,
  callout,
});

// ---- SH-Controller nRF52 v1 -------------------------------------------------
//
// 図は 2 面図の模式図 (実寸ではない)。下が上から見た図、上が Z1〜Z3 の並ぶ面を前へ倒して開いた図。
// 配置は sh-config のボタン名 (上・左上…) から起こした。Z1〜Z3 は縦に 1 列で、
// Z1 を上から見た図に近い側 (デバイスの上側) に置いているのは仮決め

/** Z1〜Z3 の面の高さと、上から見た図までのずらし量 */
const V1_FACE_H = 150;
const V1_TOP = V1_FACE_H + 20;
/** 上面図の外形 */
const V1_TOP_PATH = `M40,${V1_TOP} H220 q40,0 40,40 v260 q0,40 -40,40 H40 q-40,0 -40,-40 v-260 q0,-40 40,-40 Z`;
const v1z = (id: string, number: number, label: string, hint: string, i: number, callout: 'L' | 'R') =>
  round(id, number, label, hint, 130, V1_FACE_H - 31 - i * 44, 38, callout);

const NRF52_V1: DeviceDef = {
  id: 'sh-controller-nrf52-v1',
  keypadId: 0x0002,
  name: 'SH-Controller nRF52 v1',
  family: 'v1',
  modules: [{label: 'nRF52', origin: 'fixed', link: 'Bluetooth'}],
  tagline: '7 ボタン + Z1〜Z3 + スティック',
  body: {
    w: 260,
    h: 340 + V1_TOP,
    path:
      `${V1_TOP_PATH} ` +
      `M30,0 H230 q30,0 30,30 V${V1_FACE_H - 30} q0,30 -30,30 H30 q-30,0 -30,-30 V30 q0,-30 30,-30 Z`,
    top: {y: V1_TOP, path: V1_TOP_PATH},
  },
  controls: [
    v1z('z3', 8, 'Z3', 'Z の面 3 番目', 2, 'L'),
    v1z('z2', 4, 'Z2', 'Z の面 2 番目', 1, 'R'),
    v1z('z1', 0, 'Z1', 'Z の面 1 番目', 0, 'L'),
    stick(0, 130, V1_TOP + 84, 'L'),
    round('up', 6, '上', '上', 130, V1_TOP + 168, 44, 'R'),
    round('upLeft', 10, '左上', '左上', 74, V1_TOP + 196, 44, 'L'),
    round('upRight', 1, '右上', '右上', 186, V1_TOP + 196, 44, 'R'),
    round('center', 2, '中央', '中央', 130, V1_TOP + 230, 44, 'L'),
    round('downLeft', 3, '左下', '左下', 74, V1_TOP + 264, 44, 'L'),
    round('downRight', 9, '右下', '右下', 186, V1_TOP + 264, 44, 'R'),
    round('down', 5, '下', '下', 130, V1_TOP + 296, 44, 'R'),
  ],
  unusedButtonNumbers: [7, 11],
  gyro: false,
  transports: ['hid', 'ble'],
};

// ---- SH-Controller nRF52 / RP2040 v2 ----------------------------------------
//
// 図は 2 面図。下が上から見た図 (前が上)、上がトリガーのボタン面を前へ倒して開いた図。
// SH Controller ver1.1 の CAD モデルの
// 上から見た外形と入力の位置を写している (誤差 ±1mm 程度)。
// 座標は「右が +、前が −」の mm (CAD の x = 前、y = 左 に対して ax = −y、ay = −x)。
// トリガーのボタン面は幅と位置を寸法から起こした近似。
//
// 仮に決めていること (CAD からは分からない):
// - CAD のモデルを左手用とみなし、右手用は上から見た図を左右反転して作る
// - トリガーの上段 2 個は左が L、右が R、下段 1 個が Z。右手用でも L・R は入れ替えない
// 確認済み: CAD の前側の列 (1R〜3R) が「上1〜上3」、グリップ側の列 (1L〜3L) が「下1〜下3」

const V2_SCALE = 3;
/** トリガーのボタン面の長さと、上から見た図との間隔 (mm) */
const V2_FACE = 38;
const V2_GAP = 8;
const V2_W = Math.round(85.1 * V2_SCALE);
const V2_TOP = (V2_FACE + V2_GAP) * V2_SCALE;
const V2_H = Math.round(V2_TOP + 126.5 * V2_SCALE);

type Pt = [number, number];

/** 上から見た図の (ax, ay) mm → 図の座標 */
const v2top = ([ax, ay]: Pt, mirror: boolean): Pt => {
  const x = (42.7 + ax) * V2_SCALE;
  return [mirror ? V2_W - x : x, V2_TOP + (55.9 + ay) * V2_SCALE];
};
/** トリガーのボタン面の (ax, t) mm → 図の座標。t はパッド側の縁からの距離。左右は反転しない */
const v2face = ([ax, t]: Pt): Pt => [(42.55 + ax) * V2_SCALE, (V2_FACE - t) * V2_SCALE];

function v2Controls(numbers: Record<string, number>, mirror: boolean): DeviceDef['controls'] {
  const side = (s: 'L' | 'R'): 'L' | 'R' => (mirror ? (s === 'L' ? 'R' : 'L') : s);
  // 引き出し線がほかのボタンを通らないよう、前の列は線を上から出し、グリップ側の列はラベルを下に置く
  const pad = (id: string, label: string, hint: string, at: Pt, s: 'L' | 'R' | 'B', lead?: 'top'): ButtonDef => {
    const [x, y] = v2top(at, mirror);
    return {
      ...round(id, numbers[id], label, hint, Math.round(x), Math.round(y), 30, s === 'B' ? 'B' : side(s)),
      ...(lead ? {lead} : {}),
    };
  };
  const trig = (id: string, label: string, hint: string, at: Pt, s: 'L' | 'R') => {
    const [x, y] = v2face(at);
    return round(id, numbers[id], label, hint, Math.round(x), Math.round(y), 30, s);
  };
  const [sx, sy] = v2top([25.4, -19.6], mirror);
  return [
    trig('z', 'Z', 'トリガー 下段', [0, 29], 'L'),
    trig('l', 'L', 'トリガー 上段 左', [-7.5, 13], 'L'),
    trig('r', 'R', 'トリガー 上段 右', [7.5, 13], 'R'),
    {...stick(0, Math.round(sx), Math.round(sy), side('R')), r: 30},
    pad('u1', '上1', '前の列 1 番目', [7.7, -31.3], 'R', 'top'),
    pad('u2', '上2', '前の列 2 番目', [-4.9, -34.4], 'R', 'top'),
    pad('u3', '上3', '前の列 3 番目', [-17.5, -37.5], 'L', 'top'),
    pad('l1', '下1', 'グリップ側の列 1 番目', [4.3, -17.7], 'B'),
    pad('l2', '下2', 'グリップ側の列 2 番目', [-8.3, -20.8], 'B'),
    pad('l3', '下3', 'グリップ側の列 3 番目', [-20.9, -24.0], 'B'),
    pad('4', '4', 'スティックと反対の端', [-29.9, -33.4], 'L'),
  ];
}

/** 多角形の頂点 (図の座標) → 角を丸めた SVG パス */
function roundedPath(pts: Pt[], radius: number): string {
  const n = pts.length;
  let d = '';
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[(i + n - 1) % n];
    const [cx, cy] = pts[i];
    const [nx, ny] = pts[(i + 1) % n];
    const l1 = Math.hypot(cx - px, cy - py);
    const l2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    const ax = cx + ((px - cx) / l1) * r;
    const ay = cy + ((py - cy) / l1) * r;
    const bx = cx + ((nx - cx) / l2) * r;
    const by = cy + ((ny - cy) / l2) * r;
    d += `${i === 0 ? 'M' : 'L'}${ax.toFixed(1)},${ay.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)} `;
  }
  return `${d}Z`;
}

function v2Body(mirror: boolean): DeviceDef['body'] {
  const top = (pts: Pt[], r: number) =>
    roundedPath(
      pts.map((p) => v2top(p, mirror)),
      r,
    );
  // グリップ (幅 30、後ろへ 75mm)。トリガーは上から見るとパッドの下に隠れる
  const grip = top(
    [
      [-15, -5.5],
      [15, -5.5],
      [15, 70.6],
      [-15, 70.6],
    ],
    14,
  );
  // トリガーのボタン面 (幅 34)
  const face = roundedPath(
    (
      [
        [-17, 0],
        [17, 0],
        [17, V2_FACE],
        [-17, V2_FACE],
      ] as Pt[]
    ).map(v2face),
    24,
  );
  // ボタンパッドの外形
  const padOutline = top(
    [
      [15, 0],
      [37.6, -6.3],
      [42.4, -25.7],
      [25.4, -41.9],
      [-1.1, -55.9],
      [-36.4, -48.5],
      [-42.7, -23.2],
      [-15, 0],
    ],
    8,
  );
  return {
    w: V2_W,
    h: V2_H,
    path: `${grip} ${face}`,
    over: padOutline,
    top: {y: V2_TOP, path: grip},
    grip: {path: grip, rest: face, from: v2top([0, 0], mirror)[1]},
  };
}

const V2_L_NUMBERS = {
  u1: 4,
  l1: 3,
  u2: 6,
  l2: 5,
  u3: 8,
  l3: 7,
  '4': 9,
  r: 0,
  l: 1,
  z: 2,
};
const V2_R_NUMBERS = {
  u1: 3,
  l1: 4,
  u2: 5,
  l2: 6,
  u3: 7,
  l3: 8,
  '4': 9,
  r: 0,
  l: 1,
  z: 2,
};

// v2 は頒布時には RP2040 のモジュールが付いていて、nRF52 のモジュールには利用者が自分で差し替える。
// ジャイロ有は、ジャイロ付きの nRF52 モジュール (XIAO nRF52840 Sense) に差し替えた場合の設定
const V2_MODULES: ModuleDef[] = [
  {label: 'RP2040', origin: 'stock', link: 'USB'},
  {label: 'nRF52', origin: 'swap', link: 'Bluetooth'},
];
const V2_SENSE_MODULES: ModuleDef[] = [{label: 'nRF52 (ジャイロ付き)', origin: 'swap', link: 'Bluetooth'}];

const V2_L: DeviceDef = {
  id: 'sh-controller-nrf52-v2-l',
  keypadId: 0x0004,
  family: 'v2',
  hand: 'L',
  modules: V2_MODULES,
  name: 'SH-Controller v2 (左手用)',
  tagline: '6 ボタン + 4 + R・L・Z + スティック',
  body: v2Body(false),
  controls: v2Controls(V2_L_NUMBERS, false),
  gyro: false,
  transports: ['hid', 'ble'],
};

const V2_R: DeviceDef = {
  id: 'sh-controller-nrf52-v2-r',
  keypadId: 0x0003,
  family: 'v2',
  hand: 'R',
  modules: V2_MODULES,
  name: 'SH-Controller v2 (右手用)',
  tagline: '6 ボタン + 4 + R・L・Z + スティック',
  body: v2Body(true),
  controls: v2Controls(V2_R_NUMBERS, true),
  gyro: false,
  transports: ['hid', 'ble'],
};

const V2_SENSE_L: DeviceDef = {
  ...V2_L,
  id: 'sh-controller-nrf52-v2-sense-l',
  keypadId: 0x0006,
  name: 'SH-Controller v2 (左手用 / ジャイロ有)',
  modules: V2_SENSE_MODULES,
  tagline: '6 ボタン + 4 + R・L・Z + スティック + ジャイロ',
  gyro: true,
};

const V2_SENSE_R: DeviceDef = {
  ...V2_R,
  id: 'sh-controller-nrf52-v2-sense-r',
  keypadId: 0x0005,
  name: 'SH-Controller v2 (右手用 / ジャイロ有)',
  modules: V2_SENSE_MODULES,
  tagline: '6 ボタン + 4 + R・L・Z + スティック + ジャイロ',
  gyro: true,
};

/** 並びは sh-config の機種選択と同じ */
export const DEVICES: DeviceDef[] = [NRF52_V1, V2_R, V2_L, V2_SENSE_R, V2_SENSE_L];

/** 新しく作るプロファイルの組み合わせボタン (sh-config の初期値と同じ) */
export function defaultCombos(device: DeviceDef): string[] {
  return device.id === NRF52_V1.id ? ['z1', 'z2', 'z3'] : ['r', 'l', 'z'];
}

export function getDevice(id: string): DeviceDef {
  return DEVICES.find((d) => d.id === id) ?? DEVICES[0];
}

export function controlLabel(device: DeviceDef, id: string): string {
  return device.controls.find((c) => c.id === id)?.label ?? id.toUpperCase();
}

export function deviceSpec(device: DeviceDef): string {
  const sw = device.controls.filter((c) => c.type === 'button').length;
  const js = device.controls.filter((c) => c.type === 'stick').length;
  return [`ボタン×${sw}`, js ? `スティック×${js}` : '', device.gyro ? 'ジャイロ' : ''].filter(Boolean).join('  ');
}
