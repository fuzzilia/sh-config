// 現行の sh-config (fuzzilia/sh-config) で保存した設定を、このツールのプロファイルとして取り込む。
//
// sh-config はブラウザの localStorage に、一覧を 'SH-Config-Indexes'、各設定を 'SH-Config-{id}' という名前で
// JSON 保存している (src/models/ConfigStorage.ts)。設定の形は src/models/SHConConfig.ts の SHConConfig。
//
// 未設定の入力は、現行と同じく「何も起こらない」のまま取り込む。

import {getDevice, DEVICES, type ButtonDef} from './devices';
import {hidToChord} from './keys';
import {
  BASE,
  emptyLayer,
  makeLayerId,
  newId,
  STICK_SPLIT_CHOICES,
  TILT_SPLIT_CHOICES,
  type Action,
  type ButtonBinding,
  type LayerId,
  type LayerMap,
  type LayoutId,
  type OsId,
  type Profile,
  type StickBinding,
  type StickDir,
  type TiltDir,
} from './types';
import {osPresetDefId} from './presets';

interface ShKey {
  key?: number;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  gui?: boolean;
}
interface ShPair {
  positive?: ShKey;
  negative?: ShKey;
}
type ShMotion =
  | {type: 'gesture'; rotate?: Record<string, ShPair | undefined>}
  | {
      type: 'rotate';
      locksAxis?: boolean;
      splitSize?: {x?: number; y?: number; z?: number};
      x?: ShPair;
      y?: ShPair;
      z?: ShPair;
    };
type ShButton = {type?: undefined; key?: ShKey} | {type: 'motion'; motion: ShMotion};
type ShStick =
  | {
      type: '4-button';
      upKey?: ShKey;
      rightKey?: ShKey;
      downKey?: ShKey;
      leftKey?: ShKey;
    }
  | {
      type: '8-button';
      upKey?: ShKey;
      upRightKey?: ShKey;
      rightKey?: ShKey;
      downRightKey?: ShKey;
      downKey?: ShKey;
      downLeftKey?: ShKey;
      leftKey?: ShKey;
      upLeftKey?: ShKey;
    }
  | {type: 'rotate'; splitSize?: number; key?: ShPair};

export interface ShConfig {
  keypadName: string;
  combinationButtonNames: string[];
  configsByCombination: Record<
    string,
    | {
        buttons?: Record<string, ShButton | undefined>;
        sticks?: Record<string, ShStick | undefined>;
      }
    | undefined
  >;
}

export interface ShConfigEntry {
  /** sh-config での設定の名前 */
  label: string;
  config: ShConfig;
}

export interface ImportResult {
  profile: Profile;
  /** 取り込めなかったもの・動作が変わりうるもの */
  notes: string[];
}

export function isShConfig(data: unknown): data is ShConfig {
  if (!data || typeof data !== 'object') return false;
  const c = data as Partial<ShConfig>;
  return (
    typeof c.keypadName === 'string' &&
    Array.isArray(c.combinationButtonNames) &&
    !!c.configsByCombination &&
    typeof c.configsByCombination === 'object'
  );
}

/** この画面と同じオリジンに sh-config の保存データがあれば読む */
export function readShConfigStorage(storage: Storage | undefined = globalThis.localStorage): ShConfigEntry[] {
  if (!storage) return [];
  try {
    const indexes = JSON.parse(storage.getItem('SH-Config-Indexes') ?? '[]') as {id: number; label: string}[];
    const out: ShConfigEntry[] = [];
    for (const index of Array.isArray(indexes) ? indexes : []) {
      const raw = storage.getItem(`SH-Config-${index.id}`);
      if (!raw) continue;
      const config: unknown = JSON.parse(raw);
      if (isShConfig(config)) out.push({label: String(index.label ?? ''), config});
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * 貼り付けた / ファイルで読んだ JSON から設定を取り出す。
 * 設定 1 つ (SHConConfig)、その配列、localStorage の中身をまとめたもの ({'SH-Config-Indexes': ..., 'SH-Config-1': ...}) を受け付ける
 */
export function parseShConfigJson(data: unknown): ShConfigEntry[] {
  if (isShConfig(data)) return [{label: '', config: data}];
  if (Array.isArray(data)) return data.filter(isShConfig).map((config) => ({label: '', config}));
  if (data && typeof data === 'object' && 'SH-Config-Indexes' in data) {
    const record = data as Record<string, unknown>;
    const fake = {
      getItem: (k: string) => {
        const v = record[k];
        return v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v);
      },
    } as Storage;
    return readShConfigStorage(fake);
  }
  return [];
}

const STICK4: [keyof Extract<ShStick, {type: '4-button'}>, StickDir][] = [
  ['upKey', 'up'],
  ['rightKey', 'right'],
  ['downKey', 'down'],
  ['leftKey', 'left'],
];
const STICK8: [string, StickDir][] = [
  ['upKey', 'up'],
  ['upRightKey', 'upRight'],
  ['rightKey', 'right'],
  ['downRightKey', 'downRight'],
  ['downKey', 'down'],
  ['downLeftKey', 'downLeft'],
  ['leftKey', 'left'],
  ['upLeftKey', 'upLeft'],
];
const AXIS_DIRS: Record<'x' | 'y' | 'z', [TiltDir, TiltDir]> = {
  x: ['rollRight', 'rollLeft'],
  y: ['pitchFwd', 'pitchBack'],
  z: ['yawLeft', 'yawRight'],
};

export function importShConfig(entry: ShConfigEntry, os: OsId, layout: LayoutId): ImportResult {
  const {config} = entry;
  const notes: string[] = [];
  const device = DEVICES.find((d) => d.id === config.keypadName);
  if (!device) throw new Error(`対応していない機種です: ${config.keypadName}`);
  const buttons = device.controls.filter((c): c is ButtonDef => c.type === 'button');
  const buttonIds = new Set(buttons.map((b) => b.id));
  const names = config.combinationButtonNames.filter((n) => buttonIds.has(n)).slice(0, 3);
  const combos = names;

  // 現行の sh-config は、組み合わせボタンを選んだ順とボタン番号の順が違うと、
  // 1 つ押しの割り当てを別の組み合わせボタンの欄に書き込んでしまう (SHConfigEncoder の既知の食い違い)
  const byNumber = [...names].sort((a, b) => getButton(a).number - getButton(b).number);
  if (byNumber.some((n, i) => n !== names[i])) {
    notes.push(
      '組み合わせボタンの並びがボタン番号の順と違います。現行の SH-Config で書き込んだデバイスでは、押し方の割り当てが入れ替わって動いていた可能性があります。ここでは画面に表示されていたとおりに取り込みます。',
    );
  }
  function getButton(id: string): ButtonDef {
    return buttons.find((b) => b.id === id)!;
  }

  let keyDropped = 0;
  const chord = (k: ShKey | undefined): Action | undefined => {
    if (!k) return undefined;
    const mods = (k.ctrl ? 1 : 0) | (k.shift ? 2 : 0) | (k.alt ? 4 : 0) | (k.gui ? 8 : 0);
    const usage = k.key ?? 0;
    if (!mods && !usage) return undefined;
    const c = hidToChord(mods, usage, layout);
    if (!c) {
      keyDropped += 1;
      return undefined;
    }
    return {kind: 'chord', chord: c};
  };

  const layers: Record<LayerId, LayerMap> = {};
  for (const [comboKey, layerConfig] of Object.entries(config.configsByCombination)) {
    if (!layerConfig) continue;
    // 'r-l-' のように、combinationButtonNames の順にボタン名 (押していないものは空) を '-' でつないだもの
    const parts = comboKey.split('-');
    const held = config.combinationButtonNames.filter((n, i) => parts[i] === n && combos.includes(n));
    const layerId = makeLayerId(held, combos);
    const layer: LayerMap = emptyLayer();

    for (const [id, b] of Object.entries(layerConfig.buttons ?? {})) {
      if (!b || !buttonIds.has(id) || combos.includes(id)) continue;
      if (b.type === 'motion') {
        const m = b.motion;
        if (!device.gyro) continue;
        if (m.type === 'gesture') {
          const binding: ButtonBinding = {gestureOn: true, gesture: {}};
          for (const axis of ['x', 'y', 'z'] as const) {
            const pos = chord(m.rotate?.[axis]?.positive);
            const neg = chord(m.rotate?.[axis]?.negative);
            if (pos) binding.gesture![AXIS_DIRS[axis][0]] = pos;
            if (neg) binding.gesture![AXIS_DIRS[axis][1]] = neg;
          }
          layer.buttons[id] = binding;
          continue;
        }
        const binding: ButtonBinding = {
          tiltOn: true,
          tilt: {},
          tiltSplit: {},
          tiltLock: m.locksAxis === true,
        };
        for (const axis of ['x', 'y', 'z'] as const) {
          const split = m.splitSize?.[axis] ?? 0;
          const pos = chord(m[axis]?.positive);
          const neg = chord(m[axis]?.negative);
          if (!split || (!pos && !neg)) continue;
          binding.tilt![AXIS_DIRS[axis][0]] = pos;
          binding.tilt![AXIS_DIRS[axis][1]] = neg;
          if (TILT_SPLIT_CHOICES.includes(split)) binding.tiltSplit![axis] = split;
        }
        layer.buttons[id] = binding;
      } else {
        const press = chord(b.key);
        if (press) layer.buttons[id] = {press};
      }
    }

    for (const [id, s] of Object.entries(layerConfig.sticks ?? {})) {
      if (!s || !device.controls.some((c) => c.type === 'stick' && c.id === id)) continue;
      let binding: StickBinding;
      if (s.type === 'rotate') {
        const split = s.splitSize ?? 0;
        binding = {
          mode: 'rotate',
          cw: chord(s.key?.positive),
          ccw: chord(s.key?.negative),
          split: STICK_SPLIT_CHOICES.includes(split) ? split : undefined,
        };
      } else {
        const eight = s.type === '8-button';
        const dirs: Partial<Record<StickDir, Action>> = {};
        for (const [prop, dir] of eight ? STICK8 : STICK4) {
          const a = chord((s as unknown as Record<string, ShKey | undefined>)[prop]);
          if (a) dirs[dir] = a;
        }
        binding = {mode: eight ? 'direction8' : 'direction', dirs};
      }
      layer.sticks[id] = binding;
    }
    layers[layerId] = layer;
  }
  if (!layers[BASE]) layers[BASE] = emptyLayer();

  for (const id of combos) if (!layers[id]) layers[id] = emptyLayer();

  if (keyDropped > 0) {
    notes.push(
      `${layout === 'jis' ? 'JIS' : 'US'} 配列で表せないキーが ${keyDropped} 件あったため、その割り当ては取り込んでいません。`,
    );
  }

  const profile: Profile = {
    id: newId('p'),
    name: entry.label ? `${entry.label} (SH-Config から)` : `SH-Config から (${getDevice(device.id).name})`,
    deviceId: device.id,
    os,
    layout,
    assign: 'direct',
    refDefIds: [osPresetDefId(os)],
    roles: [],
    combos,
    layers,
  };
  return {profile, notes};
}
