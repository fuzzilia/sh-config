// プロファイルから「実際に何が起きるか」を引くための読み取り専用ヘルパー

import {chordKey, chordToHid, formatChord, isValidChord, PROFILE_MOD_STYLE} from './keys';
import {findPreset, materializePreset, osPresetDefId, PRESETS, presetDefId, presetSupports} from './presets';
import {controlLabel, getDevice, type DeviceDef} from './devices';
import {
  BASE,
  layerCombos,
  makeLayerId,
  type Action,
  type ButtonBinding,
  type ButtonKind,
  type Chord,
  type LayerId,
  type Profile,
  type Role,
  type ShortcutDef,
  type ShortcutEntry,
  type StickBinding,
  type StickDir,
  type TiltDir,
  type TiltAxis,
  type StickMode,
  DEFAULT_STICK_SPLIT,
  DEFAULT_TILT_SPLIT,
  STICK_SPLIT_CHOICES,
  TILT_SPLIT_CHOICES,
  stickDirsFor,
} from './types';

/** 現行 sh-config の呼び方に合わせる */
export const TILT_LABEL: Record<TiltDir, string> = {
  rollRight: '右ひねり',
  rollLeft: '左ひねり',
  pitchFwd: '前転 (奥へ回す)',
  pitchBack: '後転 (手前へ回す)',
  yawLeft: '反時計回り (水平)',
  yawRight: '時計回り (水平)',
};
export const TILT_SHORT: Record<TiltDir, string> = {
  rollRight: '右ひねり',
  rollLeft: '左ひねり',
  pitchFwd: '前転',
  pitchBack: '後転',
  yawLeft: '反時計',
  yawRight: '時計',
};
export const TILT_AXIS_LABEL: Record<TiltAxis, string> = {
  x: 'ひねり',
  y: '前後転',
  z: '水平回転',
};
export const STICK_DIR_LABEL: Record<StickDir, string> = {
  up: '上',
  upRight: '右上',
  right: '右',
  downRight: '右下',
  down: '下',
  downLeft: '左下',
  left: '左',
  upLeft: '左上',
};
export const STICK_DIR_ARROW: Record<StickDir, string> = {
  up: '↑',
  upRight: '↗',
  right: '→',
  downRight: '↘',
  down: '↓',
  downLeft: '↙',
  left: '←',
  upLeft: '↖',
};
export const STICK_MODE_LABEL: Record<StickMode, string> = {
  direction: '4 方向',
  direction8: '8 方向',
  rotate: '回して連続入力',
};

export function stickSplit(s: StickBinding | undefined): number {
  const v = s?.split;
  return v !== undefined && STICK_SPLIT_CHOICES.includes(v) ? v : DEFAULT_STICK_SPLIT;
}

/**
 * ボタンの操作の、画面での呼び方。
 * 'tilt' は現行の「回転」(回した量に応じて繰り返し入力)、'gesture' は現行の「ジェスチャー」(最初に動かした向きを 1 回入力)
 */
export const BUTTON_KIND_LABEL: Record<ButtonKind, string> = {
  press: '押下',
  tilt: 'ジャイロ(連続)',
  gesture: 'ジャイロ(1回)',
};

/** ボタンのいまの操作。ジャイロの無い機種では常に「押下」 */
export function buttonKind(b: ButtonBinding | undefined, gyro = true): ButtonKind {
  if (!gyro || !b) return 'press';
  return b.gestureOn ? 'gesture' : b.tiltOn ? 'tilt' : 'press';
}

/** 操作を切り替えた割り当て。割り当ての中身は、どの操作のものも残す */
export function withButtonKind(b: ButtonBinding | undefined, kind: ButtonKind): ButtonBinding {
  return {...b, tiltOn: kind === 'tilt', gestureOn: kind === 'gesture'};
}

export function tiltSplit(b: ButtonBinding | undefined, axis: TiltAxis): number {
  const v = b?.tiltSplit?.[axis];
  return v !== undefined && TILT_SPLIT_CHOICES.includes(v) ? v : DEFAULT_TILT_SPLIT;
}

// ---- ショートカット定義 -----------------------------------------------------

export function resolveDef(defId: string, profile: Profile, userDefs: ShortcutDef[]): ShortcutDef | undefined {
  const preset = findPreset(defId);
  // 接続先の OS に無いアプリのプリセットは参照しない
  if (preset)
    return presetSupports(preset, profile.os) ? materializePreset(preset, profile.os, profile.layout) : undefined;
  return userDefs.find((d) => d.id === defId);
}

/** このプロファイルが参照している定義 (OS → アプリ → 独自の順) */
export function refDefs(profile: Profile, userDefs: ShortcutDef[]): ShortcutDef[] {
  const defs = profile.refDefIds
    .map((id) => resolveDef(id, profile, userDefs))
    .filter((d): d is ShortcutDef => d !== undefined);
  const order = {os: 0, app: 1, custom: 2};
  return [...defs].sort((a, b) => order[a.kind] - order[b.kind]);
}

/** ライブラリに並べる定義すべて。プリセットは接続先の OS で使えるものだけ出す */
export function libraryDefs(profile: Profile, userDefs: ShortcutDef[]): ShortcutDef[] {
  const presets = PRESETS.filter((p) => presetSupports(p, profile.os)).map((p) =>
    materializePreset(p, profile.os, profile.layout),
  );
  return [...presets, ...userDefs];
}

export function defaultRefDefIds(os: Profile['os'], appPresetId?: string): string[] {
  return [osPresetDefId(os), ...(appPresetId ? [presetDefId(appPresetId)] : [])];
}

export interface Usage {
  defId: string;
  defName: string;
  kind: ShortcutDef['kind'];
  entryId: string;
  entryName: string;
  soft?: boolean;
  /** ショートカットの取り込み元として記録する値 (entrySource) */
  origin: RoleSource;
}

type RoleSource = NonNullable<Role['source']>;

/**
 * ショートカットの取り込み元として記録する値。複製した定義の項目は、おおもとの定義の項目を指す。
 * こうしておくと、定義を複製して差し替えても、複製を消して元に戻しても、同じ項目として扱える。
 */
export function entrySource(def: ShortcutDef, entry: ShortcutEntry): RoleSource {
  return def.basedOn && entry.origin ? {defId: def.basedOn, entryId: entry.origin} : {defId: def.id, entryId: entry.id};
}

function sameSource(source: RoleSource, defId: string, entryId: string, origin: RoleSource): boolean {
  return (
    (source.defId === origin.defId && source.entryId === origin.entryId) ||
    (source.defId === defId && source.entryId === entryId)
  );
}

/** この標準のショートカットが、ショートカットの取り込み元かどうか */
export function isSourceOf(role: Role, u: Usage): boolean {
  return !!role.source && sameSource(role.source, u.defId, u.entryId, u.origin);
}

/** キーの組み合わせ → それを使っている標準のショートカット */
export function buildUsageIndex(defs: ShortcutDef[]): Map<string, Usage[]> {
  const index = new Map<string, Usage[]>();
  for (const def of defs) {
    for (const entry of def.entries) {
      if (!isValidChord(entry.chord)) continue;
      const key = chordKey(entry.chord);
      const list = index.get(key) ?? [];
      list.push({
        defId: def.id,
        defName: def.name,
        kind: def.kind,
        entryId: entry.id,
        entryName: entry.name,
        soft: entry.soft,
        origin: entrySource(def, entry),
      });
      index.set(key, list);
    }
  }
  return index;
}

/** ショートカットのキーと重なっている標準のショートカット (自分の取り込み元は除く) */
export function roleConflicts(role: Role, index: Map<string, Usage[]>): Usage[] {
  if (!isValidChord(role.chord)) return [];
  const list = index.get(chordKey(role.chord)) ?? [];
  return list.filter((u) => !isSourceOf(role, u));
}

/**
 * ショートカットの取り込み元が、いまも同じキーのまま参照できるか。
 * OS・配列を変えた / 元の定義を編集した / ショートカットのキーを変えた あとは、取り込み元とはみなさない。
 */
export function liveSource(role: Role, defs: ShortcutDef[]): {def: ShortcutDef; entryId: string} | undefined {
  return liveSources(role, defs)[0];
}

/** 元の定義とその複製を両方参照していると、取り込み元にあたる項目は複数ある */
function liveSources(role: Role, defs: ShortcutDef[]): {def: ShortcutDef; entryId: string}[] {
  const source = role.source;
  if (!source || !isValidChord(role.chord)) return [];
  const key = chordKey(role.chord);
  const out: {def: ShortcutDef; entryId: string}[] = [];
  for (const def of defs) {
    for (const entry of def.entries) {
      if (!sameSource(source, def.id, entry.id, entrySource(def, entry))) continue;
      if (isValidChord(entry.chord) && chordKey(entry.chord) === key) out.push({def, entryId: entry.id});
    }
  }
  return out;
}

/** 取り込み済みの項目 ('defId/entryId') の集合 */
export function adoptedEntries(profile: Profile, defs: ShortcutDef[]): Set<string> {
  const set = new Set<string>();
  for (const r of profile.roles) {
    for (const live of liveSources(r, defs)) set.add(`${live.def.id}/${live.entryId}`);
  }
  return set;
}

export function chordUsages(chord: Chord | null | undefined, index: Map<string, Usage[]>): Usage[] {
  if (!isValidChord(chord)) return [];
  return index.get(chordKey(chord)) ?? [];
}

// ---- 割り当ての解決 ---------------------------------------------------------

export function roleById(profile: Profile, roleId: string): Role | undefined {
  return profile.roles.find((r) => r.id === roleId);
}

export interface ResolvedAction {
  /** 実際に送られるキー。null は何も送らない */
  chord: Chord | null;
  role?: Role;
  /** ショートカットが消えている / キー未設定など、設定に不備がある */
  problem?: string;
}

export function resolveAction(action: Action | undefined, profile: Profile): ResolvedAction {
  if (!action || action.kind === 'none') return {chord: null};
  if (action.kind === 'chord') return {chord: isValidChord(action.chord) ? action.chord : null};
  const role = roleById(profile, action.roleId);
  if (!role) return {chord: null, problem: 'ショートカットが見つかりません'};
  if (!isValidChord(role.chord)) return {chord: null, role, problem: 'キーが未設定のショートカットです'};
  return {chord: role.chord, role};
}

export interface ActionText {
  /** 主表示 (ショートカット名 or キー) */
  title: string;
  /** ショートカットのときのキー表記 */
  sub?: string;
  kind: 'role' | 'chord' | 'none' | 'unset';
  problem?: string;
}

export function actionText(action: Action | undefined, profile: Profile): ActionText {
  if (!action) return {title: '未設定', kind: 'unset'};
  if (action.kind === 'none') return {title: '何もしない', kind: 'none'};
  const r = resolveAction(action, profile);
  if (action.kind === 'role') {
    return {
      title: r.role?.name || '(名前なし)',
      sub: r.chord ? formatChord(r.chord, PROFILE_MOD_STYLE) : undefined,
      kind: 'role',
      problem: r.problem,
    };
  }
  return {
    title: r.chord ? formatChord(r.chord, PROFILE_MOD_STYLE) : '未設定',
    kind: r.chord ? 'chord' : 'unset',
  };
}

/** 保存しておく内容があるか (オフにした傾きの割り当ても、オンに戻せるよう残す) */
export function hasButtonData(b: ButtonBinding | undefined): b is ButtonBinding {
  return (
    !!b &&
    (!!b.press ||
      !!b.tiltOn ||
      !!b.gestureOn ||
      Object.values(b.tilt ?? {}).some(Boolean) ||
      Object.values(b.gesture ?? {}).some(Boolean))
  );
}

export function isButtonEmpty(b: ButtonBinding | undefined): boolean {
  if (!b) return true;
  // 「回す」ボタンは押しても何も出ないので、回す割り当てが無ければ空
  if (b.gestureOn) return !(b.gesture && Object.values(b.gesture).some(Boolean));
  if (b.tiltOn) return !(b.tilt && Object.values(b.tilt).some(Boolean));
  return !b.press;
}

/** いまの使い方 (mode) で効く割り当てが 1 つも無いか。もう一方の使い方に残っている割り当ては数えない */
export function isStickEmpty(s: StickBinding | undefined): boolean {
  if (!s) return true;
  if (s.press) return false;
  if (s.mode === 'rotate') return !(s.cw || s.ccw);
  return !stickDirsFor(s.mode).some((d) => s.dirs?.[d]);
}

/**
 * 押し方 (レイヤー) での割り当て。その押し方に自分で置いたものだけが効き、未設定の入力は何も起こらない
 * (通常の割り当てを引き継がない。現行のファームウェアと同じ)。
 * inherited は常に false (以前は通常からの引き継ぎを表していた)
 */
export function effectiveButton(
  profile: Profile,
  layerId: LayerId,
  controlId: string,
): {binding: ButtonBinding | undefined; inherited: boolean} {
  return {binding: profile.layers[layerId]?.buttons[controlId], inherited: false};
}

export function effectiveStick(
  profile: Profile,
  layerId: LayerId,
  controlId: string,
): {binding: StickBinding | undefined; inherited: boolean} {
  return {binding: profile.layers[layerId]?.sticks[controlId], inherited: false};
}

export function activeTilts(b: ButtonBinding | undefined): [TiltDir, Action][] {
  if (!b?.tiltOn || b.gestureOn || !b.tilt) return [];
  return (Object.entries(b.tilt) as [TiltDir, Action | undefined][]).filter((e): e is [TiltDir, Action] => !!e[1]);
}

/** ジェスチャーのボタンで、割り当てのある向き */
export function activeGestures(b: ButtonBinding | undefined): [TiltDir, Action][] {
  if (!b?.gestureOn || !b.gesture) return [];
  return (Object.entries(b.gesture) as [TiltDir, Action | undefined][]).filter((e): e is [TiltDir, Action] => !!e[1]);
}

/**
 * 傾きの割り当てのうち、実際にデバイスへ書き込まれるもの (キーが決まっていて、選択中の配列にあるもの)。
 * 確認モードの判定は、書き込みデータ (compile.ts) と同じこの基準で行う
 */
export function writableTilts(b: ButtonBinding | undefined, profile: Profile): [TiltDir, Action][] {
  return activeTilts(b).filter(([, a]) => {
    const chord = resolveAction(a, profile).chord;
    return !!chord && !!chordToHid(chord, profile.layout);
  });
}

/** プロファイル内で実際に効いている Action を列挙する (オフにした傾き、使っていない側のスティック設定は除く) */
export function* allActions(profile: Profile): Generator<Action> {
  for (const layer of Object.values(profile.layers)) {
    for (const b of Object.values(layer.buttons)) {
      if (b.gestureOn) for (const [, a] of activeGestures(b)) yield a;
      else if (b.tiltOn) for (const [, a] of activeTilts(b)) yield a;
      else if (b.press) yield b.press;
    }
    for (const s of Object.values(layer.sticks)) {
      const active = s.mode === 'rotate' ? [s.cw, s.ccw] : stickDirsFor(s.mode).map((d) => s.dirs?.[d]);
      for (const a of [s.press, ...active]) if (a) yield a;
    }
  }
}

/**
 * 保存されている Action すべて (オフにした傾き、使っていない側のスティック設定も含む)。
 * ショートカットを消す・割り当て方を変換するときに書き換わる範囲 (assign.ts の mapActions) と同じ
 */
export function* storedActions(profile: Profile): Generator<Action> {
  for (const layer of Object.values(profile.layers)) {
    for (const b of Object.values(layer.buttons)) {
      for (const a of [b.press, ...Object.values(b.tilt ?? {}), ...Object.values(b.gesture ?? {})]) if (a) yield a;
    }
    for (const s of Object.values(layer.sticks)) {
      for (const a of [s.press, s.cw, s.ccw, ...Object.values(s.dirs ?? {})]) if (a) yield a;
    }
  }
}

/** ショートカットごとの割り当て箇所の数。stored を付けると、いま効いていない設定も数える */
export function roleUseCounts(profile: Profile, stored = false): Map<string, number> {
  const counts = new Map<string, number>();
  for (const a of stored ? storedActions(profile) : allActions(profile)) {
    if (a.kind === 'role') counts.set(a.roleId, (counts.get(a.roleId) ?? 0) + 1);
  }
  return counts;
}

/** 押し方の画面での名前。通常 (組み合わせボタンを押していない) / 「SW7 を押しながら」/「SW7 + SW8 を押しながら」 */
export function layerName(profile: Profile, layerId: LayerId): string {
  if (layerId === BASE) return '通常';
  const device = getDevice(profile.deviceId);
  return `${layerCombos(layerId)
    .map((id) => controlLabel(device, id))
    .join(' + ')} を押しながら`;
}

/** 押し方の識別色用の CSS クラス。通常は空、1 つ押しは layer-c0..2、同時押しは layer-multi */
export function layerClass(profile: Profile, layerId: LayerId): string {
  const members = layerCombos(layerId);
  if (members.length === 0) return '';
  if (members.length > 1) return 'layer-multi';
  const idx = profile.combos.indexOf(members[0]);
  return idx >= 0 ? `layer-c${idx}` : '';
}

/** 組み合わせボタンの空でない組み合わせすべて。少ない順、同数なら組み合わせボタンにした順 */
function comboSubsets(combos: string[]): string[][] {
  const out: string[][] = [];
  // mask の小さい順に作ると、同数の中では combos の先頭に近いものから並ぶ ({0,1} → {0,2} → {1,2})
  for (let mask = 1; mask < 1 << combos.length; mask++) out.push(combos.filter((_, i) => mask & (1 << i)));
  return out.sort((a, b) => a.length - b.length);
}

/**
 * このプロファイルの押し方 (レイヤー) すべて。通常 → 1 つ押し → 2 つ同時 → 3 つ同時 の順。
 * 同時押しは利用者が作らなくても常にある (ADR 0006)。profile.layers に無いものは「何も割り当てていない」として読む
 */
export function layerIds(profile: Profile): LayerId[] {
  return [BASE, ...comboSubsets(profile.combos).map((s) => makeLayerId(s, profile.combos))];
}

export function layerExists(profile: Profile, layerId: LayerId): boolean {
  return layerIds(profile).includes(layerId);
}

/**
 * 押されている組み合わせボタンから、有効になる押し方を決める。押しているボタンの集合そのものがいまの押し方になる
 * (その組み合わせに割り当てが無くても、別の押し方の割り当ては使わない。未設定の入力は何も起こらない)
 */
export function activeLayerFor(profile: Profile, held: string[]): LayerId {
  return makeLayerId(
    held.filter((id) => profile.combos.includes(id)),
    profile.combos,
  );
}

/** 「何もしない」以外の、ショートカットかキーが置いてある割り当てか */
function isPlaced(action: Action | undefined): boolean {
  return !!action && action.kind !== 'none';
}

/**
 * その押し方に自分で置いた割り当ての数 (押し方の選択に出す数)。
 * 数えるもの: ボタンの「押したとき」、有効な傾きの各方向、スティックのいま使っているモードの各方向 / 右回り・左回り
 * (押し込みのあるスティックなら押し込みも)。そのうちショートカットかキーが置いてあるもの。
 * 数えないもの: 「何もしない」、オフにした傾き、使っていない側のスティック設定、
 * デバイスに無い入力・組み合わせボタン自身
 */
export function layerAssignCount(profile: Profile, layerId: LayerId, device: DeviceDef): number {
  const layer = profile.layers[layerId];
  if (!layer) return 0;
  let n = 0;
  for (const control of device.controls) {
    if (control.type === 'button') {
      if (profile.combos.includes(control.id)) continue;
      const b = layer.buttons[control.id];
      if (!b) continue;
      const kind = buttonKind(b, device.gyro);
      if (kind === 'gesture') {
        for (const [, a] of activeGestures(b)) if (isPlaced(a)) n += 1;
      } else if (kind === 'tilt') {
        for (const [, a] of activeTilts(b)) if (isPlaced(a)) n += 1;
      } else if (isPlaced(b.press)) n += 1;
    } else {
      const s = layer.sticks[control.id];
      if (!s) continue;
      const active = s.mode === 'rotate' ? [s.cw, s.ccw] : stickDirsFor(s.mode).map((d) => s.dirs?.[d]);
      for (const a of active) if (isPlaced(a)) n += 1;
      if (control.hasPress && isPlaced(s.press)) n += 1;
    }
  }
  return n;
}

/**
 * 割り当ての不備。書き込まれない理由を返す (ショートカットが消えている、キーが決まっていない、選択中の配列に無いキー)。
 * 書き込みの警告 (compile.ts) とリストの状態の欄で同じ判定を使う。未設定と「何もしない」は不備ではない
 */
export function actionProblem(action: Action | undefined, profile: Profile): string | undefined {
  if (!action || action.kind === 'none') return undefined;
  const r = resolveAction(action, profile);
  if (!r.chord) return r.problem ?? 'キーが未設定です';
  if (!chordToHid(r.chord, profile.layout))
    return `「${formatChord(r.chord, PROFILE_MOD_STYLE)}」は選択中のキーボード配列に無いキーなので、書き込まれません`;
  return undefined;
}
