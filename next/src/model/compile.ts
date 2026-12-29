// 編集中のプロファイルを、デバイスに書き込むデータに変換する。
//
// 書き込みデータは現行の sh-config / ファームウェアと同じ形式 (format version 1。
// fuzzilia/sh-config の devdocs/ConfigDataStructure.md と src/models/SHConfigEncoder.ts)。
// 未設定の入力と「何もしない」は空の割り当てとして入る (通常の割り当てを引き継がない。現行のファームウェアと同じ)。
// ショートカットの名前・OS・キー配列などはデバイスには入らない (キーコードだけ)。

import type {ButtonDef, DeviceDef, StickDef} from './devices';
import {chordToHid} from './keys';
import {
  actionProblem,
  activeGestures,
  activeTilts,
  buttonKind,
  effectiveButton,
  effectiveStick,
  layerName,
  resolveAction,
  STICK_DIR_LABEL,
  stickSplit,
  TILT_LABEL,
  tiltSplit,
} from './resolve';
import {
  makeLayerId,
  STICK_DIRS8,
  TILT_AXES,
  TILT_AXIS_DIRS,
  type Action,
  type LayerId,
  type Profile,
  type StickDir,
} from './types';

/** [修飾キーのビット (ctrl 1 / shift 2 / alt 4 / gui 8), HID Usage] */
type Key = [number, number];

type CompiledButton =
  | {type: 'key'; key: Key}
  | {type: 'gesture'; axes: Partial<Record<'x' | 'y' | 'z', {positive?: Key; negative?: Key}>>}
  | {
      type: 'rotate';
      lockAxis: boolean;
      axes: Partial<Record<'x' | 'y' | 'z', {split: number; positive?: Key; negative?: Key}>>;
    };
type CompiledStick =
  | {type: '4-button' | '8-button'; keys: Partial<Record<StickDir, Key>>}
  | {type: 'rotate'; split: number; clockwise?: Key; anticlockwise?: Key};

/** 書き込みデータを読みやすくしたもの (「データ」のダイアログで見せる) */
export interface CompiledKeymap {
  format: 'sh-config';
  version: 1;
  keypad: string;
  keypadId: number;
  /** 組み合わせボタン (ボタン番号の小さい順) */
  combinationButtons: string[];
  layers: {
    /** 押している組み合わせボタン (通常は空) */
    combination: string[];
    buttons: Record<string, CompiledButton>;
    sticks: Record<string, CompiledStick>;
  }[];
}

export interface CompileResult {
  keymap: CompiledKeymap;
  bytes: Uint8Array;
  /** 割り当ての数 */
  count: number;
  warnings: string[];
  /**
   * ジェスチャーとして書き込まれるボタン (「押し方 / ボタン」の形)。
   * ジェスチャーは対応したファームウェアが要るので、書き込む前にバージョンを確かめるのに使う
   */
  gestureButtons: string[];
  hash: string;
}

const ButtonBlock = {Empty: 0, Standard: 1, Gesture: 2, Rotation: 3} as const;
const StickBlock = {
  Empty: 0,
  Rotate: 1,
  FourButton: 2,
  EightButton: 3,
} as const;

/** 組み合わせボタンのビット (ボタン番号の小さい順に bit0, bit1, ...) → その押し方の LayerId */
export function layerIdForMask(profile: Profile, combinationButtons: ButtonDef[], mask: number): LayerId {
  const held = combinationButtons.filter((_, i) => mask & (1 << i)).map((b) => b.id);
  return makeLayerId(held, profile.combos);
}

export function compileProfile(profile: Profile, device: DeviceDef): CompileResult {
  const warnings: string[] = [];
  const gestureButtons: string[] = [];
  let count = 0;

  const key = (action: Action | undefined, where: string, own: boolean): Key | undefined => {
    if (!action || action.kind === 'none') return undefined;
    const problem = actionProblem(action, profile);
    const r = resolveAction(action, profile);
    const hid = r.chord && chordToHid(r.chord, profile.layout);
    if (problem || !hid) {
      if (own) warnings.push(`${where}: ${problem ?? 'キーが未設定です'}`);
      return undefined;
    }
    if (own) count += 1;
    return [hid.mods, hid.usage];
  };

  const buttons = device.controls
    .filter((c): c is ButtonDef => c.type === 'button')
    .sort((a, b) => a.number - b.number);
  const sticks = device.controls.filter((c): c is StickDef => c.type === 'stick').sort((a, b) => a.number - b.number);
  const combinationButtons = buttons.filter((b) => profile.combos.includes(b.id)).slice(0, 3);
  // 割り当てのできないボタンも、ファームウェアのボタン番号の並びに入る (常に空)
  const standardNumbers = [
    ...buttons.filter((b) => !profile.combos.includes(b.id)).map((b) => b.number),
    ...(device.unusedButtonNumbers ?? []),
  ].sort((a, b) => a - b);
  const buttonByNumber = new Map(buttons.map((b) => [b.number, b]));

  const keymap: CompiledKeymap = {
    format: 'sh-config',
    version: 1,
    keypad: device.id,
    keypadId: device.keypadId,
    combinationButtons: combinationButtons.map((b) => b.label),
    layers: [],
  };

  const w = new Writer();
  w.u16(1);
  w.u16(device.keypadId);
  for (let i = 0; i < 3; i++) w.u8(combinationButtons[i]?.number ?? 0xff);

  for (let mask = 0; mask < 1 << combinationButtons.length; mask++) {
    const layerId = layerIdForMask(profile, combinationButtons, mask);
    const lname = layerName(profile, layerId);
    const layer: CompiledKeymap['layers'][number] = {
      combination: combinationButtons.filter((_, i) => mask & (1 << i)).map((b) => b.label),
      buttons: {},
      sticks: {},
    };

    // ---- ボタン
    const buttonBlocks: (CompiledButton | undefined)[] = standardNumbers.map((number) => {
      const control = buttonByNumber.get(number);
      if (!control) return undefined;
      const where = `${lname} / ${control.label}`;
      const {binding, inherited} = effectiveButton(profile, layerId, control.id);
      const own = !inherited;
      const kind = buttonKind(binding, device.gyro);
      if (kind === 'gesture') {
        const axes: Extract<CompiledButton, {type: 'gesture'}>['axes'] = {};
        const gestures = new Map(activeGestures(binding));
        for (const axis of TILT_AXES) {
          const [posDir, negDir] = TILT_AXIS_DIRS[axis];
          const positive = key(gestures.get(posDir), `${where} ${TILT_LABEL[posDir]}`, own);
          const negative = key(gestures.get(negDir), `${where} ${TILT_LABEL[negDir]}`, own);
          if (positive || negative) axes[axis] = {positive, negative};
        }
        if (Object.keys(axes).length === 0) return undefined;
        gestureButtons.push(where);
        return {type: 'gesture', axes};
      }
      if (kind === 'tilt' && binding) {
        const axes: Extract<CompiledButton, {type: 'rotate'}>['axes'] = {};
        const tilts = new Map(activeTilts(binding));
        for (const axis of TILT_AXES) {
          const [posDir, negDir] = TILT_AXIS_DIRS[axis];
          const positive = key(tilts.get(posDir), `${where} ${TILT_LABEL[posDir]}`, own);
          const negative = key(tilts.get(negDir), `${where} ${TILT_LABEL[negDir]}`, own);
          if (positive || negative)
            axes[axis] = {
              split: tiltSplit(binding, axis),
              positive,
              negative,
            };
        }
        if (Object.keys(axes).length === 0) return undefined;
        return {type: 'rotate', lockAxis: !!binding.tiltLock, axes};
      }
      const k = key(binding?.press, where, own);
      return k ? {type: 'key', key: k} : undefined;
    });

    // ---- スティック
    const stickBlocks: (CompiledStick | undefined)[] = sticks.map((control) => {
      const where = `${lname} / ${control.label}`;
      const {binding, inherited} = effectiveStick(profile, layerId, control.id);
      if (!binding) return undefined;
      const own = !inherited;
      if (binding.mode === 'rotate') {
        const clockwise = key(binding.cw, `${where} 右回り`, own);
        const anticlockwise = key(binding.ccw, `${where} 左回り`, own);
        if (!clockwise && !anticlockwise) return undefined;
        return {
          type: 'rotate',
          split: stickSplit(binding),
          clockwise,
          anticlockwise,
        };
      }
      const eight = binding.mode === 'direction8';
      const dirs = eight ? STICK_DIRS8 : (['up', 'right', 'down', 'left'] as const);
      const keys: Partial<Record<StickDir, Key>> = {};
      for (const dir of dirs) {
        const k = key(binding.dirs?.[dir], `${where} ${STICK_DIR_LABEL[dir]}`, own);
        if (k) keys[dir] = k;
      }
      if (Object.keys(keys).length === 0) return undefined;
      return {type: eight ? '8-button' : '4-button', keys};
    });

    const hasButtons = buttonBlocks.some(Boolean);
    const hasSticks = stickBlocks.some(Boolean);
    w.u8((hasButtons ? 0x01 : 0) | (hasSticks ? 0x02 : 0));

    if (hasButtons) {
      let empty = 0;
      const flushEmpty = () => {
        while (empty > 0) {
          const n = Math.min(empty, 16);
          w.u8(ButtonBlock.Empty | ((n - 1) << 4));
          empty -= n;
        }
      };
      buttonBlocks.forEach((block, i) => {
        if (!block) {
          empty += 1;
          return;
        }
        flushEmpty();
        const control = buttonByNumber.get(standardNumbers[i])!;
        layer.buttons[control.label] = block;
        if (block.type === 'key') {
          w.u8(ButtonBlock.Standard | (block.key[0] << 4));
          w.u8(block.key[1]);
        } else if (block.type === 'gesture') {
          // 上位 4 ビットは、割り当てのある軸 (x: 1, y: 2, z: 4)。その軸の分だけ ± のキーが続く
          const active = TILT_AXES.reduce((bits, axis, j) => bits | (block.axes[axis] ? 1 << j : 0), 0);
          w.u8(ButtonBlock.Gesture | (active << 4));
          for (const axis of TILT_AXES) {
            const a = block.axes[axis];
            if (a) writePair(w, a.positive, a.negative);
          }
        } else {
          w.u8(ButtonBlock.Rotation | ((block.lockAxis ? 1 : 0) << 4));
          for (const axis of TILT_AXES) w.u8(block.axes[axis]?.split ?? 0);
          for (const axis of TILT_AXES) {
            const a = block.axes[axis];
            if (a) writePair(w, a.positive, a.negative);
          }
        }
      });
      flushEmpty();
    }

    if (hasSticks) {
      stickBlocks.forEach((block, i) => {
        if (!block) {
          w.u8(StickBlock.Empty);
          return;
        }
        layer.sticks[sticks[i].label] = block;
        if (block.type === 'rotate') {
          w.u8(StickBlock.Rotate | ((block.split >> 2) << 4));
          writePair(w, block.clockwise, block.anticlockwise);
        } else if (block.type === '4-button') {
          const k = block.keys;
          w.u8(StickBlock.FourButton);
          w.u8(mods(k.up) | (mods(k.right) << 4));
          w.u8(mods(k.down) | (mods(k.left) << 4));
          for (const d of ['up', 'right', 'down', 'left'] as const) w.u8(k[d]?.[1] ?? 0);
        } else {
          const k = block.keys;
          w.u8(StickBlock.EightButton);
          for (let j = 0; j < 8; j += 2) w.u8(mods(k[STICK_DIRS8[j]]) | (mods(k[STICK_DIRS8[j + 1]]) << 4));
          for (const d of STICK_DIRS8) w.u8(k[d]?.[1] ?? 0);
        }
      });
    }
    keymap.layers.push(layer);
  }

  const bytes = w.bytes();
  return {keymap, bytes, count, warnings, gestureButtons, hash: hashBytes(bytes)};
}

function mods(k: Key | undefined): number {
  return k ? k[0] & 0x0f : 0;
}

function writePair(w: Writer, positive: Key | undefined, negative: Key | undefined) {
  w.u8(mods(positive) | (mods(negative) << 4));
  w.u8(positive?.[1] ?? 0);
  w.u8(negative?.[1] ?? 0);
}

class Writer {
  private out: number[] = [];
  u8(v: number) {
    this.out.push(v & 0xff);
  }
  /** リトルエンディアン */
  u16(v: number) {
    this.out.push(v & 0xff, (v >> 8) & 0xff);
  }
  bytes(): Uint8Array {
    return Uint8Array.from(this.out);
  }
}

function hashBytes(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
