// 割り当て方 (ショートカットを定義して割り当て / 直接キー割り当て) はプロファイルごとに 1 つ。
// ここでは、プロファイル内のすべての割り当てをその方式にそろえる変換を扱う。

import {chordKey, formatChord, isValidChord, PROFILE_MOD_STYLE} from './keys';
import {hasButtonData, type Usage} from './resolve';
import {
  newId,
  type Action,
  type AssignMode,
  type ButtonBinding,
  type Chord,
  type LayerId,
  type LayerMap,
  type Profile,
  type Role,
  type StickBinding,
} from './types';

export const ASSIGN_LABEL: Record<AssignMode, string> = {
  role: 'ショートカットを定義して割り当て',
  direct: '直接キー割り当て',
};

/** 長くて入らない場所での短い表記 */
export const ASSIGN_SHORT: Record<AssignMode, string> = {
  role: 'ショートカット定義',
  direct: '直接キー割り当て',
};

/** プロファイル内のすべての割り当てを置き換える。undefined を返すと未設定になる */
export function mapActions(profile: Profile, fn: (action: Action) => Action | undefined): Profile {
  const map = (a: Action | undefined) => (a ? fn(a) : undefined);
  const mapRecord = <K extends string>(rec: Partial<Record<K, Action>> | undefined) => {
    if (!rec) return undefined;
    const out: Partial<Record<K, Action>> = {};
    for (const [k, a] of Object.entries(rec) as [K, Action | undefined][]) {
      const next = map(a);
      if (next) out[k] = next;
    }
    return out;
  };
  const layers: Record<LayerId, LayerMap> = {};
  for (const [layerId, layer] of Object.entries(profile.layers)) {
    const buttons: Record<string, ButtonBinding> = {};
    for (const [id, b] of Object.entries(layer.buttons)) {
      const next: ButtonBinding = {...b, press: map(b.press), tilt: mapRecord(b.tilt), gesture: mapRecord(b.gesture)};
      if (hasButtonData(next)) buttons[id] = next;
    }
    const sticks: Record<string, StickBinding> = {};
    for (const [id, st] of Object.entries(layer.sticks)) {
      sticks[id] = {...st, press: map(st.press), cw: map(st.cw), ccw: map(st.ccw), dirs: mapRecord(st.dirs)};
    }
    layers[layerId] = {buttons, sticks};
  }
  return {...profile, layers};
}

/** ショートカットで割り当てたものを、そのショートカットのキーの直接割り当てに置き換える。ショートカットの定義は消える */
export function toDirect(profile: Profile): Profile {
  const next = mapActions(profile, (a) => {
    if (a.kind !== 'role') return a;
    const role = profile.roles.find((r) => r.id === a.roleId);
    return isValidChord(role?.chord) ? {kind: 'chord', chord: role.chord} : undefined;
  });
  return {...next, assign: 'direct', roles: []};
}

/**
 * 直接割り当てたキーをショートカットに置き換える。同じキーのショートカットがあればそれを使い、無ければ作る。
 * 名前は、参照中のショートカットに同じキーがあればその名前、無ければキーの表記にする。
 */
export function toRoles(profile: Profile, usage?: Map<string, Usage[]>): Profile {
  const roles: Role[] = [...profile.roles];
  const byChord = new Map<string, string>();
  for (const r of roles)
    if (isValidChord(r.chord) && !byChord.has(chordKey(r.chord))) byChord.set(chordKey(r.chord), r.id);

  const roleFor = (chord: Chord): string => {
    const key = chordKey(chord);
    const known = byChord.get(key);
    if (known) return known;
    const hits = usage?.get(key) ?? [];
    const hit = hits.find((u) => u.kind !== 'os') ?? hits[0];
    const role: Role = {
      id: newId('r'),
      name: hit?.entryName ?? formatChord(chord, PROFILE_MOD_STYLE),
      chord,
      source: hit?.origin,
    };
    roles.push(role);
    byChord.set(key, role.id);
    return role.id;
  };

  const next = mapActions(profile, (a) => {
    if (a.kind !== 'chord') return a;
    return isValidChord(a.chord) ? {kind: 'role', roleId: roleFor(a.chord)} : undefined;
  });
  return {...next, assign: 'role', roles};
}

/** 方式に合わない割り当てが混ざっていたら (古い保存データなど) そろえる */
export function normalizeAssign(profile: Profile, usage?: Map<string, Usage[]>): Profile {
  return profile.assign === 'role' ? toRoles(profile, usage) : toDirect(profile);
}
