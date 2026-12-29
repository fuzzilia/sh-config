// 標準のショートカット定義から、利用者のショートカットをまとめて作るときの計算 (画面に依存しない)。
// 2 つ以上の定義から同時にコピーでき、同じキーが重なったときは優先順位 (または利用者の選び直し) で 1 件に絞る。

import {chordKey, isValidChord} from './keys';
import type {Chord, Profile, ShortcutDef, ShortcutEntry} from './types';

export interface CopyCandidate {
  def: ShortcutDef;
  entry: ShortcutEntry;
  /** 'defId/entryId' */
  id: string;
  /** chordKey(entry.chord) */
  key: string;
}

export interface CopyDuplicate {
  key: string;
  chord: Chord;
  /** 優先順位の順 → 定義の中の順 */
  candidates: CopyCandidate[];
  winner: CopyCandidate;
  /** 利用者が選び直した行 */
  overridden: boolean;
}

export interface CopyPlan {
  /** 実際にコピーする項目 (キーごとに 1 件)。優先順位の順 → 定義の中の順 */
  picks: CopyCandidate[];
  duplicates: CopyDuplicate[];
  /** 定義済みのキーと同じなので外した項目 */
  skippedExisting: CopyCandidate[];
}

/** コピーの候補を表す id ('defId/entryId') */
export function copyItemId(def: ShortcutDef, entry: ShortcutEntry): string {
  return `${def.id}/${entry.id}`;
}

/** 利用者のショートカットですでに使っているキー (chordKey) */
export function existingKeys(profile: Profile): Set<string> {
  const keys = new Set<string>();
  for (const r of profile.roles) if (isValidChord(r.chord)) keys.add(chordKey(r.chord));
  return keys;
}

/**
 * @param defs      コピー元。優先順位の高い順
 * @param selected  チェックされている項目の id ('defId/entryId')
 * @param overrides キー (chordKey) → 利用者が選び直した項目の id
 */
export function planCopy(
  profile: Profile,
  defs: ShortcutDef[],
  selected: ReadonlySet<string>,
  overrides: ReadonlyMap<string, string>,
): CopyPlan {
  const existing = existingKeys(profile);
  const skippedExisting: CopyCandidate[] = [];
  // キー → 候補 (優先順位の順 → 定義の中の順)。Map は最初に出てきた順を保つ
  const byKey = new Map<string, CopyCandidate[]>();
  const ordered: CopyCandidate[] = [];

  for (const def of defs) {
    for (const entry of def.entries) {
      // キーが無効な項目は候補にしない
      if (!isValidChord(entry.chord)) continue;
      const c: CopyCandidate = {def, entry, id: copyItemId(def, entry), key: chordKey(entry.chord)};
      // 定義済みのキーと同じ項目はチェックできないので、選択の有無に関係なく外す
      if (existing.has(c.key)) {
        skippedExisting.push(c);
        continue;
      }
      if (!selected.has(c.id)) continue;
      ordered.push(c);
      const list = byKey.get(c.key);
      if (list) list.push(c);
      else byKey.set(c.key, [c]);
    }
  }

  const winners = new Map<string, CopyCandidate>();
  const duplicates: CopyDuplicate[] = [];
  for (const [key, candidates] of byKey) {
    // 選び直した項目が、いまもそのキーの候補にあるときだけ従う
    const chosen = overrides.get(key);
    const override = chosen !== undefined ? candidates.find((c) => c.id === chosen) : undefined;
    const winner = override ?? candidates[0];
    winners.set(key, winner);
    if (candidates.length > 1)
      duplicates.push({key, chord: candidates[0].entry.chord as Chord, candidates, winner, overridden: !!override});
  }

  const picks = ordered.filter((c) => winners.get(c.key) === c);
  return {picks, duplicates, skippedExisting};
}

const COPY_KIND_ORDER: Record<ShortcutDef['kind'], number> = {app: 0, custom: 1, os: 2};

/** 最初の優先順位: アプリ → 独自 → OS。同じ種類の中は渡された順 */
export function defaultCopyOrder(defs: ShortcutDef[]): ShortcutDef[] {
  // Array.prototype.sort は安定なので、同じ種類の中は渡された順のまま
  return [...defs].sort((a, b) => COPY_KIND_ORDER[a.kind] - COPY_KIND_ORDER[b.kind]);
}

/**
 * 優先順位の並び (order) に定義を 1 つ加える。その種類の並びの最後 (アプリ → 独自 → OS の区切りを保つ位置) に入れる。
 * 利用者が並べ替えて種類が混ざっているときは、同じ種類のうちいちばん下のものの直後に入れる。
 */
export function insertIntoCopyOrder(
  order: string[],
  def: ShortcutDef,
  kindOf: (defId: string) => ShortcutDef['kind'] | undefined,
): string[] {
  if (order.includes(def.id)) return order;
  let at = -1;
  order.forEach((id, i) => {
    if (kindOf(id) === def.kind) at = i;
  });
  if (at < 0) {
    // 同じ種類がまだ無ければ、自分より後の種類の先頭の手前に入れる
    const rank = COPY_KIND_ORDER[def.kind];
    const next = order.findIndex((id) => {
      const k = kindOf(id);
      return k !== undefined && COPY_KIND_ORDER[k] > rank;
    });
    at = next < 0 ? order.length - 1 : next - 1;
  }
  return [...order.slice(0, at + 1), def.id, ...order.slice(at + 1)];
}
