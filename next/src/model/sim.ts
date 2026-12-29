// 確認モード用: デバイスの入力 (ボタン・スティック・回転) から、設定どおりに何が出力されるかを判定する。
// 現行のファームウェア (fuzzilia/sh-controller-xiao の SHController::tick) の判定をなぞっている。
//
// - 押している組み合わせボタンの集合が、いまの押し方 (レイヤー) になる。押し方は入力のたびに決め直し、
//   変わったら押しっぱなしのキーをいったん離してから、新しい押し方の割り当てを入力し直す。
//   未設定の入力は何も起こらない (通常の割り当てを引き継がない)
// - 通常のボタンは同時に 1 つだけ有効。押されているうち、割り当てのあるボタンで番号のいちばん小さいもの
// - ボタンが有効な間は、スティックは読まない
// - キーのボタンは押している間キーを押しっぱなし。「回す」ボタンは押しても何も出さず、
//   押した瞬間からの回転を、軸ごとに 360° / 分割数 進むたびに 1 回入力する。回転方向ロックがあれば最初に動いた軸だけ
// - 「ジェスチャー」ボタンも押しても何も出さず、押した瞬間からの回転がどれかの軸で GESTURE_THRESHOLD_DEG を
//   超えたら、その向きのキーを入力して、ボタンを離すまで押しっぱなしにする (1 回押すごとに 1 つだけ)。
//   現行のファームウェアはジェスチャーが未実装なので、sh-config の動作確認 (SHControllerManager) の判定をなぞった仮の動き
// - スティックの方向モードは、倒している間その方向のキーを押しっぱなし。回転モードは 360° / 分割数 ごとに 1 回入力

import type {ButtonDef, DeviceDef} from './devices';
import {chordToHid} from './keys';
import {
  activeGestures,
  activeLayerFor,
  activeTilts,
  BUTTON_KIND_LABEL,
  buttonKind,
  effectiveButton,
  effectiveStick,
  isButtonEmpty,
  layerName,
  resolveAction,
  STICK_DIR_LABEL,
  stickSplit,
  TILT_LABEL,
  tiltSplit,
} from './resolve';
import {
  STICK_DIRS8,
  TILT_AXES,
  TILT_AXIS_DIRS,
  type Action,
  type Chord,
  type LayerId,
  type Profile,
  type StickDir,
  type TiltAxis,
} from './types';

export type DeviceInput =
  | {type: 'button'; id: string; down: boolean}
  | {type: 'stick'; id: string; x: number; y: number} // -1..1、y は下が正
  | {type: 'stickPress'; id: string; down: boolean}
  | {type: 'tilt'; roll: number; pitch: number; yaw: number}; // 度。roll 右が正、pitch 奥が正、yaw 右が正

export interface OutputEvent {
  seq: number;
  time: number;
  /** 何をしたか (例: '上1 を押した') */
  source: string;
  layerId: LayerId;
  layerLabel: string;
  /** 'down' 押しっぱなし開始 / 'up' 離した / 'tap' 1 回入力 / 'none' 何も出力しない */
  phase: 'down' | 'up' | 'tap' | 'none';
  roleName?: string;
  chord: Chord | null;
  note?: string;
}

/** ファームウェアの中立範囲 (x² + y² <= 0.6) */
const STICK_CENTER_SQ = 0.6;

const FOUR: StickDir[] = ['up', 'right', 'down', 'left'];

interface Active {
  layerId: LayerId;
  /** 有効なボタン (無ければ undefined) */
  buttonId?: string;
}

interface Rotation {
  origin: Record<TiltAxis, number>;
  counts: Record<TiltAxis, number>;
  locked: TiltAxis | null;
}

/** ジェスチャーとみなす回転の大きさ (sh-config の動作確認と同じ 0.05 回転) */
const GESTURE_THRESHOLD_DEG = 18;

interface Gesture {
  origin: Record<TiltAxis, number>;
  /** 向きが決まったら、ボタンを離すまで判定しない */
  done: boolean;
}

interface StickState {
  holding: Chord | null;
  holdingDir: StickDir | null;
  lastAngle: number | null;
  acc: number;
  count: number;
}

export class Simulator {
  private pressed: string[] = [];
  private tilt = {roll: 0, pitch: 0, yaw: 0};
  private seq = 0;
  private active: Active | null = null;
  private holding: Chord | null = null;
  private rotation: Rotation | null = null;
  private gesture: Gesture | null = null;
  private sticks = new Map<string, StickState>();
  private stickPos = new Map<string, {x: number; y: number}>();

  constructor(
    private getProfile: () => Profile,
    private device: DeviceDef,
    private emit: (e: OutputEvent) => void,
  ) {}

  get activeLayer(): LayerId {
    return activeLayerFor(this.getProfile(), this.pressed);
  }

  /** いま押しっぱなしで出力されているキー */
  heldChords(): Chord[] {
    const list: Chord[] = [];
    if (this.holding) list.push(this.holding);
    for (const s of this.sticks.values()) if (s.holding) list.push(s.holding);
    return list;
  }

  pressedButtons(): Set<string> {
    return new Set(this.pressed);
  }

  reset() {
    this.pressed = [];
    this.tilt = {roll: 0, pitch: 0, yaw: 0};
    this.active = null;
    this.holding = null;
    this.rotation = null;
    this.gesture = null;
    this.sticks.clear();
    this.stickPos.clear();
  }

  input(ev: DeviceInput) {
    let source: string;
    switch (ev.type) {
      case 'button':
        if (ev.down) {
          if (this.pressed.includes(ev.id)) return;
          this.pressed.push(ev.id);
          const combo = this.getProfile().combos.includes(ev.id);
          source = `${this.label(ev.id)}${combo ? ' (組み合わせボタン)' : ''} を押した`;
        } else {
          if (!this.pressed.includes(ev.id)) return;
          this.pressed = this.pressed.filter((id) => id !== ev.id);
          source = `${this.label(ev.id)} を離した`;
        }
        break;
      case 'stick':
        this.stickPos.set(ev.id, {x: ev.x, y: ev.y});
        source = `${this.label(ev.id)} を動かした`;
        break;
      case 'stickPress':
        // いまの機種にスティックの押し込みは無い
        return;
      case 'tilt':
        this.tilt = {roll: ev.roll, pitch: ev.pitch, yaw: ev.yaw};
        source = '回した';
        break;
    }
    this.tick(source, ev);
  }

  private label(id: string): string {
    return this.device.controls.find((c) => c.id === id)?.label ?? id.toUpperCase();
  }

  private event(source: string, layerId: LayerId, phase: OutputEvent['phase'], chord: Chord | null, note?: string) {
    this.seq += 1;
    this.emit({
      seq: this.seq,
      time: Date.now(),
      source,
      layerId,
      layerLabel: layerName(this.getProfile(), layerId),
      phase,
      chord,
      note,
    });
  }

  /** 書き込みデータと同じ基準でキーを決める (配列に無いキーなどはデバイスに入らない) */
  private chordOf(action: Action | undefined): {
    chord: Chord | null;
    roleName?: string;
  } {
    const profile = this.getProfile();
    const r = resolveAction(action, profile);
    if (!r.chord || !chordToHid(r.chord, profile.layout)) return {chord: null};
    return {chord: r.chord, roleName: r.role?.name};
  }

  private out(source: string, layerId: LayerId, phase: 'down' | 'tap', action: Action | undefined): Chord | null {
    const {chord, roleName} = this.chordOf(action);
    if (!chord) return null;
    this.seq += 1;
    this.emit({
      seq: this.seq,
      time: Date.now(),
      source,
      layerId,
      layerLabel: layerName(this.getProfile(), layerId),
      phase,
      roleName,
      chord,
    });
    return chord;
  }

  private release(source: string, layerId: LayerId) {
    if (this.holding) this.event(source, layerId, 'up', this.holding);
    this.holding = null;
    for (const s of this.sticks.values()) {
      if (s.holding) this.event(source, layerId, 'up', s.holding);
      s.holding = null;
      s.holdingDir = null;
    }
  }

  /** ボタンが割り当てを持つか (書き込みデータで空のブロックにならないか) */
  private buttonHasOutput(layerId: LayerId, id: string): boolean {
    const profile = this.getProfile();
    const {binding} = effectiveButton(profile, layerId, id);
    if (isButtonEmpty(binding)) return false;
    const kind = buttonKind(binding, this.device.gyro);
    if (kind === 'gesture') return activeGestures(binding).some(([, a]) => !!this.chordOf(a).chord);
    if (kind === 'tilt') return activeTilts(binding).some(([, a]) => !!this.chordOf(a).chord);
    return !!this.chordOf(binding?.press).chord;
  }

  private tick(source: string, ev: DeviceInput) {
    const profile = this.getProfile();
    const layerId = this.activeLayer;
    const standard = this.device.controls
      .filter((c): c is ButtonDef => c.type === 'button' && !profile.combos.includes(c.id))
      .sort((a, b) => a.number - b.number);
    const button = standard.find((b) => this.pressed.includes(b.id) && this.buttonHasOutput(layerId, b.id));
    const next: Active = {layerId, buttonId: button?.id};
    const changed = !this.active || this.active.layerId !== next.layerId || this.active.buttonId !== next.buttonId;
    if (changed) {
      this.release(source, this.active?.layerId ?? layerId);
      this.rotation = null;
      this.gesture = null;
      for (const s of this.sticks.values()) {
        s.lastAngle = null;
        s.acc = 0;
        s.count = 0;
      }
    }
    this.active = next;

    if (button) {
      const {binding} = effectiveButton(profile, layerId, button.id);
      const kind = buttonKind(binding, this.device.gyro);
      if (kind === 'gesture') {
        if (changed) {
          this.gesture = {origin: this.axes(), done: false};
          this.event(
            source,
            layerId,
            'none',
            null,
            `${button.label} は「${BUTTON_KIND_LABEL.gesture}」のボタンです。動かすと入力します`,
          );
          return;
        }
        this.processGesture(button, layerId, binding?.gesture);
        return;
      }
      if (kind === 'tilt' && binding) {
        if (changed) {
          this.rotation = {
            origin: this.axes(),
            counts: {x: 0, y: 0, z: 0},
            locked: null,
          };
          this.event(
            source,
            layerId,
            'none',
            null,
            `${button.label} は「${BUTTON_KIND_LABEL.tilt}」のボタンです。回すと入力します`,
          );
          return;
        }
        this.processRotation(
          button,
          binding.tiltLock === true,
          layerId,
          (axis) => tiltSplit(binding, axis),
          binding.tilt,
        );
        return;
      }
      if (changed) this.holding = this.out(`${source} (${button.label})`, layerId, 'down', binding?.press);
      return;
    }

    if (changed && ev.type === 'button' && ev.down) {
      const combo = profile.combos.includes(ev.id);
      this.event(
        source,
        layerId,
        'none',
        null,
        combo ? '組み合わせボタンを押しただけなので、キーは出力しません' : 'この押し方では割り当てがありません',
      );
    }

    for (const control of this.device.controls) {
      if (control.type !== 'stick') continue;
      this.processStick(control.id, layerId);
    }
  }

  /** いまの姿勢を書き込みデータの軸 (x: ひねり、y: 前後転、z: 水平回転。正の向きは TILT_AXIS_DIRS の先頭) で */
  private axes(): Record<TiltAxis, number> {
    return {x: this.tilt.roll, y: this.tilt.pitch, z: -this.tilt.yaw};
  }

  private processGesture(button: ButtonDef, layerId: LayerId, gesture: Partial<Record<string, Action>> | undefined) {
    const g = this.gesture;
    if (!g || g.done) return;
    const now = this.axes();
    // いちばん大きく動いた軸で向きを決める。割り当ての無い向きでも、そこで判定は終わる
    const axis = [...TILT_AXES].sort((a, b) => Math.abs(now[b] - g.origin[b]) - Math.abs(now[a] - g.origin[a]))[0];
    const diff = now[axis] - g.origin[axis];
    if (Math.abs(diff) < GESTURE_THRESHOLD_DEG) return;
    g.done = true;
    const [pos, neg] = TILT_AXIS_DIRS[axis];
    const dir = diff > 0 ? pos : neg;
    this.holding = this.out(`${button.label} を押しながら${TILT_LABEL[dir]}`, layerId, 'down', gesture?.[dir]);
  }

  private processRotation(
    button: ButtonDef,
    lock: boolean,
    layerId: LayerId,
    split: (axis: TiltAxis) => number,
    tilt: Partial<Record<string, Action>> | undefined,
  ) {
    const r = this.rotation;
    if (!r) return;
    const now = this.axes();
    const diffs: Record<TiltAxis, number> = {x: 0, y: 0, z: 0};
    for (const axis of TILT_AXES) {
      const [pos, neg] = TILT_AXIS_DIRS[axis];
      // 割り当てのない軸は書き込みデータに入らない (分割数 0)
      if (!this.chordOf(tilt?.[pos]).chord && !this.chordOf(tilt?.[neg]).chord) continue;
      if (r.locked && r.locked !== axis) continue;
      const step = 360 / split(axis);
      const count = Math.trunc((now[axis] - r.origin[axis]) / step);
      diffs[axis] = count - r.counts[axis];
      r.counts[axis] = count;
    }
    if (lock && !r.locked) {
      const moved = TILT_AXES.filter((a) => r.counts[a] !== 0).sort(
        (a, b) => Math.abs(r.counts[b]) - Math.abs(r.counts[a]),
      );
      if (moved.length > 0) {
        r.locked = moved[0];
        for (const a of TILT_AXES) if (a !== r.locked) diffs[a] = 0;
      }
    }
    for (const axis of TILT_AXES) {
      const [pos, neg] = TILT_AXIS_DIRS[axis];
      const d = diffs[axis];
      const dir = d > 0 ? pos : neg;
      for (let i = 0; i < Math.abs(d); i++) {
        this.out(`${button.label} を押しながら${TILT_LABEL[dir]}`, layerId, 'tap', tilt?.[dir]);
      }
    }
  }

  private processStick(id: string, layerId: LayerId) {
    const profile = this.getProfile();
    let s = this.sticks.get(id);
    if (!s) {
      s = {
        holding: null,
        holdingDir: null,
        lastAngle: null,
        acc: 0,
        count: 0,
      };
      this.sticks.set(id, s);
    }
    const {binding} = effectiveStick(profile, layerId, id);
    const pos = this.stickPos.get(id) ?? {x: 0, y: 0};
    const center = pos.x * pos.x + pos.y * pos.y <= STICK_CENTER_SQ;
    if (!binding) return;

    if (binding.mode === 'rotate') {
      if (center) {
        s.lastAngle = null;
        s.acc = 0;
        s.count = 0;
        return;
      }
      // 上を 0、時計回りを正とした角度 (度)
      const angle = (Math.atan2(pos.x, -pos.y) * 180) / Math.PI;
      if (s.lastAngle !== null) {
        let delta = angle - s.lastAngle;
        if (delta > 180) delta -= 360;
        if (delta < -180) delta += 360;
        s.acc += delta;
        const split = stickSplit(binding);
        const count = Math.trunc((s.acc * split) / 360);
        const d = count - s.count;
        s.count = count;
        for (let i = 0; i < Math.abs(d); i++) {
          this.out(
            `${this.label(id)} を${d > 0 ? '右' : '左'}に回した`,
            layerId,
            'tap',
            d > 0 ? binding.cw : binding.ccw,
          );
        }
      }
      s.lastAngle = angle;
      return;
    }

    if (center) {
      if (s.holding) this.event(`${this.label(id)} を戻した`, layerId, 'up', s.holding);
      s.holding = null;
      s.holdingDir = null;
      return;
    }
    const dirs = binding.mode === 'direction8' ? STICK_DIRS8 : FOUR;
    const angle01 = (((Math.atan2(pos.x, -pos.y) / (2 * Math.PI)) % 1) + 1) % 1;
    const dir = dirs[Math.round(angle01 * dirs.length) % dirs.length];
    if (dir === s.holdingDir) return;
    const {chord} = this.chordOf(binding.dirs?.[dir]);
    // ファームウェアは、割り当てのない方向に倒したときは前のキーを押したままにする
    if (!chord) return;
    if (s.holding) this.event(`${this.label(id)} の向きを変えた`, layerId, 'up', s.holding);
    s.holding = this.out(`${this.label(id)} を${STICK_DIR_LABEL[dir]}に倒した`, layerId, 'down', binding.dirs?.[dir]);
    s.holdingDir = dir;
  }
}
