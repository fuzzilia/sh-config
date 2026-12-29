// アプリ全体の状態。イミュータブルに更新し、localStorage に保存する。Undo / Redo 付き。

import {useSyncExternalStore} from 'react';
import {defaultCombos, getDevice} from './devices';
import {osPresetDefId} from './presets';
import {mapActions, normalizeAssign, toDirect, toRoles} from './assign';
import {detectLayout, guessLayout, guessOs, isValidChord, MOD_ORDER, normalizeMods} from './keys';

// 新しいプロファイルの配列の初期値に使うので、開いた時点で調べ始めておく
detectLayout();
import {buildUsageIndex, defaultRefDefIds, hasButtonData, refDefs, resolveDef} from './resolve';
import {
  BASE,
  emptyLayer,
  layerCombos,
  makeLayerId,
  MAX_COMBOS,
  OS_IDS,
  newId,
  type AppState,
  type AssignMode,
  STICK_DIRS8,
  STICK_SPLIT_CHOICES,
  TILT_AXES,
  TILT_DIRS,
  TILT_SPLIT_CHOICES,
  type Action,
  type ButtonBinding,
  type Chord,
  type Mod,
  type LayerId,
  type LayerMap,
  type LayoutId,
  type OsId,
  type Profile,
  type Role,
  type ShortcutDef,
  type ShortcutEntry,
  type StickBinding,
} from './types';

// v2: 対応機種を現行 sh-config の実機に差し替えた (それ以前の試作の機種のデータは引き継がない)
const STORAGE_KEY = 'sh-config-next/state/v2';
const HISTORY_LIMIT = 80;

function load(): AppState {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = validateState(JSON.parse(raw));
      if (parsed) return parsed;
    }
  } catch {
    // 保存領域が使えない / 壊れている場合は空の状態から始める
  }
  if (raw) {
    // 読めなかったデータは、上書きされる前に別のキーへ退避しておく
    try {
      localStorage.setItem(`${STORAGE_KEY}/unreadable`, raw);
    } catch {
      // 退避できなくても続ける
    }
  }
  return emptyState();
}

/** プロファイルが 1 件も無い状態。初めて開いたときはここから始まる */
function emptyState(): AppState {
  return {version: 1, profiles: [], activeProfileId: '', defs: []};
}

// ---- 読み込んだ JSON の検査 ---------------------------------------------------
// 手で編集した JSON や古い版のデータでも落ちないよう、形の合わない部分は捨てて読む。

function cleanChord(data: unknown): Chord | null {
  if (!data || typeof data !== 'object') return null;
  const c = data as Partial<Chord>;
  if (typeof c.key !== 'string') return null;
  const mods = Array.isArray(c.mods) ? c.mods.filter((m): m is Mod => MOD_ORDER.includes(m as Mod)) : [];
  const chord = {mods: normalizeMods(mods), key: c.key};
  return isValidChord(chord) ? chord : null;
}

function cleanAction(data: unknown): Action | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const a = data as {kind?: unknown; roleId?: unknown; chord?: unknown};
  if (a.kind === 'none') return {kind: 'none'};
  if (a.kind === 'role' && typeof a.roleId === 'string') return {kind: 'role', roleId: a.roleId};
  if (a.kind === 'chord') {
    const chord = cleanChord(a.chord);
    return chord ? {kind: 'chord', chord} : undefined;
  }
  return undefined;
}

function cleanActions<K extends string>(data: unknown, keys: readonly K[]): Partial<Record<K, Action>> | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const out: Partial<Record<K, Action>> = {};
  for (const k of keys) {
    const a = cleanAction((data as Record<string, unknown>)[k]);
    if (a) out[k] = a;
  }
  return out;
}

function cleanButton(data: unknown, gyro: boolean): ButtonBinding | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const b = data as Partial<ButtonBinding>;
  const next: ButtonBinding = {press: cleanAction(b.press)};
  if (gyro) {
    next.tiltOn = b.tiltOn === true;
    next.tilt = cleanActions(b.tilt, TILT_DIRS);
    const split: ButtonBinding['tiltSplit'] = {};
    for (const axis of TILT_AXES) {
      const v = Number(b.tiltSplit?.[axis]);
      if (TILT_SPLIT_CHOICES.includes(v)) split[axis] = v;
    }
    if (Object.keys(split).length > 0) next.tiltSplit = split;
    if (b.tiltLock === true) next.tiltLock = true;
    next.gesture = cleanActions(b.gesture, TILT_DIRS);
    if (b.gestureOn === true) {
      next.gestureOn = true;
      next.tiltOn = false;
    }
  }
  return hasButtonData(next) ? next : undefined;
}

function cleanStick(data: unknown, hasPress: boolean): StickBinding | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const st = data as Partial<StickBinding>;
  const split = Number(st.split);
  return {
    mode: st.mode === 'rotate' || st.mode === 'direction8' ? st.mode : 'direction',
    dirs: cleanActions(st.dirs, STICK_DIRS8),
    cw: cleanAction(st.cw),
    ccw: cleanAction(st.ccw),
    split: STICK_SPLIT_CHOICES.includes(split) ? split : undefined,
    // 押し込みの無いスティックに残っている古い割り当ては落とす
    press: hasPress ? cleanAction(st.press) : undefined,
  };
}

/** 読み込んだショートカット定義のうち、形の合うものだけを残す */
export function validateDefs(data: unknown): ShortcutDef[] {
  if (!Array.isArray(data)) return [];
  const defs: ShortcutDef[] = [];
  for (const d of data as Partial<ShortcutDef>[]) {
    if (!d || typeof d !== 'object' || typeof d.id !== 'string' || !Array.isArray(d.entries)) continue;
    defs.push({
      id: d.id,
      name: typeof d.name === 'string' ? d.name : '',
      kind: d.kind === 'os' || d.kind === 'app' ? d.kind : 'custom',
      basedOn: typeof d.basedOn === 'string' ? d.basedOn : undefined,
      sourceNote: typeof d.sourceNote === 'string' ? d.sourceNote : undefined,
      entries: d.entries
        .filter((e) => e && typeof e === 'object' && typeof e.id === 'string')
        .map((e) => ({
          id: e.id,
          name: typeof e.name === 'string' ? e.name : '',
          chord: cleanChord(e.chord),
          category: typeof e.category === 'string' ? e.category : undefined,
          ...(e.soft === true ? {soft: true} : {}),
          ...(typeof e.origin === 'string' ? {origin: e.origin} : {}),
        })),
    });
  }
  return defs;
}

/** 読み込んだ JSON が AppState として使えるか確かめる。使えなければ null */
export function validateState(data: unknown): AppState | null {
  if (!data || typeof data !== 'object') return null;
  const s = data as Partial<AppState>;
  if (s.version !== 1 || !Array.isArray(s.profiles)) return null;
  const defs = validateDefs(s.defs);
  const profiles = s.profiles.map((p) => validateProfile(p, defs));
  if (profiles.some((p) => p === null)) return null;
  const ok = profiles as Profile[];
  return {
    version: 1,
    profiles: ok,
    activeProfileId: ok.some((p) => p.id === s.activeProfileId) ? s.activeProfileId! : (ok[0]?.id ?? ''),
    defs,
  };
}

/** userDefs は、古いデータの直接割り当てをショートカットに直すときの名前付けに使う */
export function validateProfile(data: unknown, userDefs: ShortcutDef[] = []): Profile | null {
  if (!data || typeof data !== 'object') return null;
  const p = data as Partial<Profile>;
  if (typeof p.id !== 'string' || typeof p.name !== 'string' || typeof p.deviceId !== 'string') return null;
  if (!p.layers || typeof p.layers !== 'object' || !Array.isArray(p.roles)) return null;
  const device = getDevice(p.deviceId);
  const buttonIds = new Set(device.controls.filter((c) => c.type === 'button').map((c) => c.id));
  const combos = (Array.isArray(p.combos) ? p.combos : [])
    .filter((id, i, all) => typeof id === 'string' && buttonIds.has(id) && all.indexOf(id) === i)
    .slice(0, MAX_COMBOS);
  const layers: Record<LayerId, LayerMap> = {};
  for (const [id, layer] of Object.entries(p.layers)) {
    // 組み合わせボタンでなくなったボタンを含むレイヤーは捨て、並びを combos の順にそろえる
    const members = layerCombos(id);
    if (!layer || typeof layer !== 'object' || !members.every((m) => combos.includes(m))) continue;
    const buttons: Record<string, ButtonBinding> = {};
    for (const [buttonId, raw] of Object.entries(layer.buttons ?? {})) {
      if (!buttonIds.has(buttonId) || combos.includes(buttonId)) continue;
      const b = cleanButton(raw, device.gyro);
      if (b) buttons[buttonId] = b;
    }
    const sticks: Record<string, StickBinding> = {};
    for (const [stickId, raw] of Object.entries(layer.sticks ?? {})) {
      const control = device.controls.find((c) => c.id === stickId);
      if (control?.type !== 'stick') continue;
      const st = cleanStick(raw, control.hasPress);
      if (st) sticks[stickId] = st;
    }
    layers[makeLayerId(members, combos)] = {buttons, sticks};
  }
  for (const id of [BASE, ...combos]) if (!layers[id]) layers[id] = emptyLayer();
  const os: OsId = OS_IDS.includes(p.os as OsId) ? (p.os as OsId) : 'win';
  const roles: Role[] = [];
  for (const r of p.roles as Partial<Role>[]) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || roles.some((x) => x.id === r.id)) continue;
    const src = r.source;
    roles.push({
      id: r.id,
      name: typeof r.name === 'string' ? r.name : '',
      chord: cleanChord(r.chord),
      source:
        src && typeof src.defId === 'string' && typeof src.entryId === 'string'
          ? {defId: src.defId, entryId: src.entryId}
          : undefined,
    });
  }
  const profile: Profile = {
    id: p.id,
    name: p.name,
    deviceId: device.id,
    os,
    // キーボード配列を持たない古いデータは、現行の sh-config と同じ US として読む
    layout: p.layout === 'jis' ? 'jis' : 'us',
    // 割り当て方を持たない古いデータは、ショートカット (Role) があればショートカット定義方式とみなす
    assign: p.assign === 'role' || p.assign === 'direct' ? p.assign : roles.length > 0 ? 'role' : 'direct',
    refDefIds: Array.isArray(p.refDefIds) ? p.refDefIds.filter((id) => typeof id === 'string') : defaultRefDefIds(os),
    roles,
    combos,
    layers,
    ...(typeof p.createdAt === 'number' ? {createdAt: p.createdAt} : {}),
    ...(typeof p.updatedAt === 'number' ? {updatedAt: p.updatedAt} : {}),
  };
  return normalizeAssign(profile, buildUsageIndex(refDefs(profile, userDefs)));
}

let state: AppState = load();
let past: AppState[] = [];
let future: AppState[] = [];
let lastTag: string | undefined;
let lastTagAt = 0;
const listeners = new Set<() => void>();
let saveTimer: number | undefined;
let historyVersion = 0;

/**
 * 編集画面を開いている間は true。変更をすぐには保存せず、「保存」を押したときだけ保存する
 * (プロファイル選択の画面でのコピー・削除・読み込みは、これまでどおりすぐ保存する)
 */
let manualSave = false;
/** 最後に保存した状態。編集画面では、これと違えば未保存の変更がある */
let saved: AppState = state;

function writeStorage(s: AppState) {
  window.clearTimeout(saveTimer);
  saveTimer = undefined;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // 保存できなくても編集は続けられる
  }
}

function save() {
  saved = state;
  writeStorage(state);
}

function persist() {
  if (manualSave) return;
  saved = state;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(save, 250);
}

// 保存を待っている間に再読み込み・タブを閉じたときも、最後の変更を失わないようにする
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => {
    if (saveTimer !== undefined) save();
  });
  // 編集画面で保存していない変更があるときは、閉じる・再読み込みの前にブラウザの確認を出す
  window.addEventListener('beforeunload', (e) => {
    if (hasUnsavedEdits()) e.preventDefault();
  });
}

function emit() {
  historyVersion += 1;
  persist();
  listeners.forEach((l) => l());
}

/**
 * 編集画面に入る。ここから先の変更は「保存」を押すまで保存しない。
 * savedAs を渡すと、その状態を保存済みとして扱う (作ったばかりのプロファイルを、保存するまで未保存にするため)
 */
export function beginEdit(savedAs?: AppState) {
  manualSave = true;
  saved = savedAs ?? state;
  // 保存を待っていた変更があれば、ここで書いておく
  writeStorage(saved);
  past = [];
  future = [];
  lastTag = undefined;
  historyVersion += 1;
  listeners.forEach((l) => l());
}

/** 編集画面を抜ける。未保存の変更は、先に saveEdits か discardEdits で片付けておく */
export function endEdit() {
  manualSave = false;
  past = [];
  future = [];
  lastTag = undefined;
  historyVersion += 1;
  listeners.forEach((l) => l());
}

/** 編集画面の「保存」 */
export function saveEdits() {
  save();
  historyVersion += 1;
  listeners.forEach((l) => l());
}

/** 未保存の変更を捨てて、最後に保存した状態に戻す */
export function discardEdits() {
  state = saved;
  past = [];
  future = [];
  lastTag = undefined;
  historyVersion += 1;
  listeners.forEach((l) => l());
}

/** 編集画面で、保存していない変更があるか */
export function hasUnsavedEdits(): boolean {
  return manualSave && state !== saved;
}
/** 編集中のプロファイルが、まだ一度も保存されていない (作ったばかり) か */
export function isUnsavedNewProfile(): boolean {
  return manualSave && !saved.profiles.some((p) => p.id === state.activeProfileId);
}
export function useUnsavedEdits(): boolean {
  useSyncExternalStore(subscribe, () => historyVersion);
  return hasUnsavedEdits();
}

/** 中身の変わったプロファイルに更新日時を、新しく増えたプロファイルに作成日時を入れる */
function stampProfiles(prev: AppState, next: AppState, now: number): AppState {
  if (next.profiles === prev.profiles) return next;
  const before = new Map(prev.profiles.map((p) => [p.id, p]));
  let changed = false;
  const profiles = next.profiles.map((p) => {
    const old = before.get(p.id);
    if (old === p) return p;
    changed = true;
    return old ? {...p, updatedAt: now} : {...p, createdAt: p.createdAt ?? now, updatedAt: p.updatedAt ?? now};
  });
  return changed ? {...next, profiles} : next;
}

/**
 * tag を付けると、同じ tag の連続した更新 (文字入力など) を 1 つの Undo 単位にまとめる。
 * keepTimes: プロファイルの日時を書き換えない (読み込んだデータをそのまま入れるとき)
 */
export function update(fn: (s: AppState) => AppState, tag?: string, keepTimes = false) {
  const raw = fn(state);
  if (raw === state) return;
  const now = Date.now();
  const next = keepTimes ? raw : stampProfiles(state, raw, now);
  const coalesce = tag !== undefined && tag === lastTag && now - lastTagAt < 1500;
  if (!coalesce) {
    past.push(state);
    if (past.length > HISTORY_LIMIT) past.shift();
  }
  future = [];
  lastTag = tag;
  lastTagAt = now;
  state = next;
  emit();
}

export function undo() {
  const prev = past.pop();
  if (!prev) return;
  future.push(state);
  state = prev;
  lastTag = undefined;
  emit();
}
export function redo() {
  const next = future.pop();
  if (!next) return;
  past.push(state);
  state = next;
  lastTag = undefined;
  emit();
}

/** 履歴を消す。画面を移ったときに呼んで、「元に戻す」が効く範囲をその画面での操作に限る */
export function clearHistory() {
  if (past.length === 0 && future.length === 0) return;
  past = [];
  future = [];
  lastTag = undefined;
  historyVersion += 1;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function getState(): AppState {
  return state;
}
export function useAppState(): AppState {
  return useSyncExternalStore(subscribe, getState);
}
export function useHistory(): {canUndo: boolean; canRedo: boolean} {
  useSyncExternalStore(subscribe, () => historyVersion);
  return {canUndo: past.length > 0, canRedo: future.length > 0};
}
/**
 * プロファイルが 1 件も無いときに、開いているプロファイルの代わりに返すもの。
 * 画面の部品が「開いているプロファイル」を常に読めるようにするためで、一覧には出ず、保存も編集もされない
 */
const NO_PROFILE: Profile = {
  id: '',
  name: '',
  deviceId: getDevice('').id,
  os: guessOs(),
  layout: 'us',
  assign: 'direct',
  refDefIds: [],
  roles: [],
  combos: [],
  layers: {[BASE]: emptyLayer()},
};

export function activeProfile(s: AppState): Profile {
  return s.profiles.find((p) => p.id === s.activeProfileId) ?? s.profiles[0] ?? NO_PROFILE;
}

// ---- プロファイル -----------------------------------------------------------

function mapProfile(s: AppState, fn: (p: Profile) => Profile): AppState {
  if (s.profiles.length === 0) return s;
  const current = activeProfile(s);
  const next = fn(current);
  if (next === current) return s;
  return {
    ...s,
    profiles: s.profiles.map((p) => (p.id === current.id ? next : p)),
  };
}
export function updateProfile(fn: (p: Profile) => Profile, tag?: string) {
  update((s) => mapProfile(s, fn), tag);
}

/** 開くプロファイルを変える。編集ではないので「元に戻す」の履歴には入れない */
export function selectProfile(id: string) {
  if (state.activeProfileId === id || !state.profiles.some((p) => p.id === id)) return;
  state = {...state, activeProfileId: id};
  lastTag = undefined;
  emit();
}

/** 名前を付けていないプロファイルの名前 */
export const DEFAULT_PROFILE_NAME = '新しいプロファイル';

/** まだ使われていない初期名。重なるときは「新しいプロファイル 1」「… 2」と番号を付ける */
export function defaultProfileName(profiles: Profile[], exceptId?: string): string {
  const used = new Set(profiles.filter((p) => p.id !== exceptId).map((p) => p.name.trim()));
  if (!used.has(DEFAULT_PROFILE_NAME)) return DEFAULT_PROFILE_NAME;
  for (let n = 1; ; n++) {
    const name = `${DEFAULT_PROFILE_NAME} ${n}`;
    if (!used.has(name)) return name;
  }
}

/** 組み合わせボタンの並びをボタン番号の順にそろえ、デバイスに無いものと 4 つ目以降を落とす */
function normalizeCombos(deviceId: string, ids: string[]): string[] {
  const device = getDevice(deviceId);
  const num = (id: string) => device.controls.find((c) => c.id === id)?.number ?? 0;
  return [...new Set(ids)]
    .filter((id) => device.controls.some((c) => c.type === 'button' && c.id === id))
    .sort((x, y) => num(x) - num(y))
    .slice(0, MAX_COMBOS);
}

/**
 * プロファイルを作る。作るときに決めるのはデバイス・割り当て方・組み合わせボタンだけ。
 * 名前は初期名 (あとで編集画面で変える)、OS は動かしている環境から推測 (キー表の画面で変える)、
 * キーボード配列は現行の sh-config と同じ US に固定する
 */
export function addProfile(opts: {deviceId: string; assign: AssignMode; combos?: string[]}) {
  const os = guessOs();
  update((s) => {
    const profile: Profile = {
      id: newId('p'),
      name: defaultProfileName(s.profiles),
      deviceId: opts.deviceId,
      os,
      layout: guessLayout(),
      assign: opts.assign,
      refDefIds: [osPresetDefId(os)],
      roles: [],
      combos: normalizeCombos(opts.deviceId, opts.combos ?? defaultCombos(getDevice(opts.deviceId))),
      layers: {[BASE]: emptyLayer()},
    };
    return {...s, profiles: [...s.profiles, profile], activeProfileId: profile.id};
  });
}

/** プロファイルを複製する。複製は元のすぐ下に並べる。開いているプロファイルは変えない */
export function duplicateProfile(id: string) {
  update((s) => {
    const at = s.profiles.findIndex((p) => p.id === id);
    if (at < 0) return s;
    const src = s.profiles[at];
    const used = new Set(s.profiles.map((p) => p.name.trim()));
    const base = `${src.name.trim() || DEFAULT_PROFILE_NAME} のコピー`;
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base} ${n}`;
    // 日時は複製した時点のものにする (update が入れる)
    const copy: Profile = {...structuredClone(src), id: newId('p'), name, createdAt: undefined, updatedAt: undefined};
    return {...s, profiles: [...s.profiles.slice(0, at + 1), copy, ...s.profiles.slice(at + 1)]};
  });
}

export function deleteProfile(id: string) {
  update((s) => {
    // 最後の 1 件も消せる (0 件になったら、プロファイル選択の画面に「まだありません」と出る)
    const profiles = s.profiles.filter((p) => p.id !== id);
    if (profiles.length === s.profiles.length) return s;
    return {
      ...s,
      profiles,
      activeProfileId: s.activeProfileId === id ? (profiles[0]?.id ?? '') : s.activeProfileId,
    };
  });
}

export function renameProfile(name: string) {
  updateProfile((p) => ({...p, name}), 'profile-name');
}

export function setProfileLayout(layout: LayoutId) {
  updateProfile((p) => ({...p, layout}));
}

/**
 * OS を変えると、参照している OS 定義も差し替える。ショートカット・割り当て済みのキーは変換せずそのまま残す。
 * 新しい OS に無いアプリのプリセットは、参照の一覧には残すが使われない (OS を戻すとまた効く)
 */
export function setProfileOs(os: OsId) {
  update((s) =>
    mapProfile(s, (p) => {
      if (p.os === os) return p;
      const oldOs = osPresetDefId(p.os);
      const newOs = osPresetDefId(os);
      const basedOn = (id: string) => s.defs.find((d) => d.id === id)?.basedOn;
      // 新しい OS の定義を複製して編集したものを参照しているなら、そちらを使う (元の定義と二重に参照しない)
      const hasNewCopy = p.refDefIds.some((id) => basedOn(id) === newOs);
      let refDefIds = p.refDefIds.flatMap((id) => (id === oldOs ? (hasNewCopy ? [] : [newOs]) : [id]));
      // 元の OS の定義を複製して編集したものだけを参照していた場合も、新しい OS の定義を参照に加える
      const usedOldCopy = refDefIds.some((id) => basedOn(id) === oldOs);
      if (usedOldCopy && !hasNewCopy && !refDefIds.includes(newOs)) refDefIds = [newOs, ...refDefIds];
      return {...p, os, refDefIds};
    }),
  );
}

/**
 * 割り当て方を切り替える。いまの割り当ては新しい方式に置き換える。
 * ショートカット → 直接: ショートカットのキーをそのままボタンに入れ、ショートカットの定義は消す。
 * 直接 → ショートカット: 使っているキーごとにショートカットを作る。
 */
export function setProfileAssign(assign: AssignMode) {
  update((s) =>
    mapProfile(s, (p) => {
      if (p.assign === assign) return p;
      return assign === 'direct' ? toDirect(p) : toRoles(p, buildUsageIndex(refDefs(p, s.defs)));
    }),
  );
}

/** デバイスを変える。新しいデバイスに無いボタンの割り当ては捨てる */
export function setProfileDevice(deviceId: string) {
  updateProfile((p) => {
    if (p.deviceId === deviceId) return p;
    const device = getDevice(deviceId);
    const buttonIds = new Set(device.controls.filter((c) => c.type === 'button').map((c) => c.id));
    const stickIds = new Set(device.controls.filter((c) => c.type === 'stick').map((c) => c.id));
    const combos = p.combos.filter((id) => buttonIds.has(id));
    const layers: Record<LayerId, LayerMap> = {};
    for (const [layerId, layer] of Object.entries(p.layers)) {
      if (!layerCombos(layerId).every((m) => combos.includes(m))) continue;
      layers[layerId] = {
        buttons: Object.fromEntries(
          Object.entries(layer.buttons)
            .filter(([id]) => buttonIds.has(id) && !combos.includes(id))
            .map(([id, b]) => [id, device.gyro ? b : {press: b.press}]),
        ),
        sticks: Object.fromEntries(
          Object.entries(layer.sticks)
            .filter(([id]) => stickIds.has(id))
            .map(([id, st]) => {
              const control = device.controls.find((c) => c.id === id);
              return [id, control?.type === 'stick' && control.hasPress ? st : {...st, press: undefined}];
            }),
        ),
      };
    }
    return {...p, deviceId: device.id, combos, layers};
  });
}

// ---- 割り当て ---------------------------------------------------------------

/**
 * 押し方 (レイヤー) の割り当てを書き換える。同時押しの押し方は profile.layers に無いことがあり、
 * 最初に何かを置いたときに作る (消すだけの操作では作らない)。組み合わせボタンでないボタンを含む id は無視する
 */
function withLayer(p: Profile, layerId: LayerId, fn: (l: LayerMap) => LayerMap): Profile {
  const members = layerCombos(layerId);
  if (!members.every((m) => p.combos.includes(m))) return p;
  const id = makeLayerId(members, p.combos);
  const current = p.layers[id];
  const next = fn(current ?? emptyLayer());
  if (!current && Object.keys(next.buttons).length === 0 && Object.keys(next.sticks).length === 0) return p;
  return {...p, layers: {...p.layers, [id]: next}};
}

export function setButtonBinding(
  layerId: LayerId,
  controlId: string,
  binding: ButtonBinding | undefined,
  tag?: string,
) {
  updateProfile(
    (p) =>
      withLayer(p, layerId, (layer) => {
        const buttons = {...layer.buttons};
        if (hasButtonData(binding)) buttons[controlId] = binding;
        else delete buttons[controlId];
        return {...layer, buttons};
      }),
    tag,
  );
}

export function setStickBinding(layerId: LayerId, controlId: string, binding: StickBinding | undefined, tag?: string) {
  updateProfile(
    (p) =>
      withLayer(p, layerId, (layer) => {
        const sticks = {...layer.sticks};
        if (!binding) delete sticks[controlId];
        else sticks[controlId] = binding;
        return {...layer, sticks};
      }),
    tag,
  );
}

/** ボタンを組み合わせボタンにする。そのボタン自身の割り当ては、すべての押し方 (レイヤー) から消える */
export function addCombo(controlId: string) {
  updateProfile((p) => {
    if (p.combos.includes(controlId) || p.combos.length >= MAX_COMBOS) return p;
    const layers: Record<LayerId, LayerMap> = {};
    for (const [id, layer] of Object.entries(p.layers)) {
      const buttons = {...layer.buttons};
      delete buttons[controlId];
      layers[id] = {...layer, buttons};
    }
    layers[controlId] = emptyLayer();
    return {...p, combos: [...p.combos, controlId], layers};
  });
}

/** 組み合わせボタンをやめる。そのボタンを含む押し方 (同時押しを含む) の割り当てもすべて消える */
export function removeCombo(controlId: string) {
  updateProfile((p) => {
    if (!p.combos.includes(controlId)) return p;
    const layers = Object.fromEntries(
      Object.entries(p.layers).filter(([layerId]) => !layerCombos(layerId).includes(controlId)),
    );
    return {...p, combos: p.combos.filter((c) => c !== controlId), layers};
  });
}

/**
 * 組み合わせボタンをまとめて選び直す。並びはボタン番号の順にそろえる。
 * 外したボタンを含む押し方の割り当てと、新しく選んだボタン自身の割り当ては消える
 */
export function setCombos(next: string[]) {
  updateProfile((p) => {
    const combos = normalizeCombos(p.deviceId, next);
    if (combos.length === p.combos.length && combos.every((id, i) => id === p.combos[i])) return p;
    const layers: Record<LayerId, LayerMap> = {};
    for (const [id, layer] of Object.entries(p.layers)) {
      const members = layerCombos(id);
      if (!members.every((m) => combos.includes(m))) continue;
      const buttons = Object.fromEntries(Object.entries(layer.buttons).filter(([b]) => !combos.includes(b)));
      layers[makeLayerId(members, combos)] = {...layer, buttons};
    }
    for (const id of [BASE, ...combos]) if (!layers[id]) layers[id] = emptyLayer();
    return {...p, combos, layers};
  });
}

// ---- ショートカット (Role) ---------------------------------------------------------

export function addRole(role: Omit<Role, 'id'>): string {
  const id = newId('r');
  updateProfile((p) => (p.assign === 'role' ? {...p, roles: [...p.roles, {...role, id}]} : p));
  return id;
}

export function addRoles(roles: Omit<Role, 'id'>[]) {
  if (roles.length === 0) return;
  updateProfile((p) =>
    p.assign === 'role'
      ? {
          ...p,
          roles: [...p.roles, ...roles.map((r) => ({...r, id: newId('r')}))],
        }
      : p,
  );
}

export function updateRole(roleId: string, patch: Partial<Omit<Role, 'id'>>, tag?: string) {
  updateProfile(
    (p) => ({
      ...p,
      roles: p.roles.map((r) => (r.id === roleId ? {...r, ...patch} : r)),
    }),
    tag,
  );
}

/**
 * ショートカットの並びを変える。roleId を beforeId の前へ動かす (beforeId が null なら最後へ)。
 * 並びは、編集画面のリスト・右ペインの一覧・割り当ての選択肢で共通
 */
export function moveRole(roleId: string, beforeId: string | null) {
  updateProfile((p) => {
    const role = p.roles.find((r) => r.id === roleId);
    if (!role || roleId === beforeId) return p;
    const rest = p.roles.filter((r) => r.id !== roleId);
    const at = beforeId === null ? rest.length : rest.findIndex((r) => r.id === beforeId);
    if (at < 0) return p;
    const roles = [...rest.slice(0, at), role, ...rest.slice(at)];
    // 同じ場所に落としたときは、何も変えない (「元に戻す」の履歴にも入れない)
    return roles.every((r, i) => r === p.roles[i]) ? p : {...p, roles};
  });
}

/** ショートカットを消す。割り当て済みの箇所は未設定に戻る */
export function deleteRole(roleId: string) {
  updateProfile((p) => ({
    ...mapActions(p, (a) => (a.kind === 'role' && a.roleId === roleId ? undefined : a)),
    roles: p.roles.filter((r) => r.id !== roleId),
  }));
}

// ---- ショートカット定義 -----------------------------------------------------

export function toggleRefDef(defId: string) {
  updateProfile((p) => ({
    ...p,
    refDefIds: p.refDefIds.includes(defId) ? p.refDefIds.filter((id) => id !== defId) : [...p.refDefIds, defId],
  }));
}

export function createDef(name: string): string {
  const def: ShortcutDef = {
    id: newId('d'),
    name: name || '新しい定義',
    kind: 'custom',
    entries: [],
  };
  update((s) =>
    mapProfile({...s, defs: [...s.defs, def]}, (p) => ({
      ...p,
      refDefIds: [...p.refDefIds, def.id],
    })),
  );
  return def.id;
}

/** プリセット (または別の定義) を複製して編集できる定義を作り、参照を差し替える */
export function duplicateDef(defId: string): string | undefined {
  const s = getState();
  const profile = activeProfile(s);
  const src = resolveDef(defId, profile, s.defs);
  if (!src) return undefined;
  const copy: ShortcutDef = {
    id: newId('d'),
    name: `${src.name} (編集版)`,
    kind: src.kind === 'os' ? 'os' : src.kind,
    // 複製の複製でも、おおもとの定義を指す
    basedOn: src.basedOn ?? defId,
    // 項目ごとに元の項目 id を残す。元の定義から取り込んだショートカットが、複製の同じ項目と「重なり」にならないようにする
    // (ショートカットの取り込み元は付け替えない。複製を消して元の定義に戻しても、そのまま通じる)
    entries: src.entries.map((e) => ({
      ...e,
      id: newId('e'),
      origin: e.origin ?? e.id,
    })),
    sourceNote: src.sourceNote,
  };
  update((st) =>
    mapProfile({...st, defs: [...st.defs, copy]}, (p) => ({
      ...p,
      refDefIds: p.refDefIds.includes(defId)
        ? p.refDefIds.map((id) => (id === defId ? copy.id : id))
        : [...p.refDefIds, copy.id],
    })),
  );
  return copy.id;
}

export function updateDef(defId: string, fn: (d: ShortcutDef) => ShortcutDef, tag?: string) {
  update((s) => ({...s, defs: s.defs.map((d) => (d.id === defId ? fn(d) : d))}), tag);
}

export function addDefEntry(defId: string, entry: Omit<ShortcutEntry, 'id'>): string {
  const id = newId('e');
  updateDef(defId, (d) => ({
    ...d,
    entries: [...d.entries, {...entry, id}],
  }));
  return id;
}

export function deleteDef(defId: string) {
  update((s) => ({
    ...s,
    defs: s.defs.filter((d) => d.id !== defId),
    profiles: s.profiles.map((p) =>
      p.refDefIds.includes(defId) ? {...p, refDefIds: p.refDefIds.filter((id) => id !== defId)} : p,
    ),
  }));
}

// ---- 読み込み / 初期化 ------------------------------------------------------

export function replaceState(next: AppState) {
  update(() => next, undefined, true);
}

export function importProfile(profile: Profile, defs: ShortcutDef[] = []) {
  update((s) => {
    const copy = {...profile, id: newId('p')};
    const known = new Set(s.defs.map((d) => d.id));
    return {
      ...s,
      profiles: [...s.profiles, copy],
      activeProfileId: copy.id,
      defs: [...s.defs, ...defs.filter((d) => !known.has(d.id))],
    };
  });
}

/** すべてのプロファイルと定義を消して、初めて開いたときの状態に戻す */
export function clearAll() {
  update(() => emptyState());
}
