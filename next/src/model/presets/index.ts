import {isValidChord, keyExists, parseChord} from '../keys';
import type {LayoutId, OsId, ShortcutDef} from '../types';
import {BLENDER} from './blender';
import {CLIP_STUDIO} from './clipstudio';
import {IPADOS, MACOS, WINDOWS} from './os';
import {PHOTOSHOP} from './photoshop';
import {PREMIERE} from './premiere';
import {PROCREATE} from './procreate';
import type {Preset} from './types';

export const PRESETS: Preset[] = [WINDOWS, MACOS, IPADOS, CLIP_STUDIO, PROCREATE, PHOTOSHOP, BLENDER, PREMIERE];

export const PRESET_PREFIX = 'preset:';
export const presetDefId = (presetId: string) => `${PRESET_PREFIX}${presetId}`;
const OS_PRESET: Record<OsId, Preset> = {win: WINDOWS, mac: MACOS, ios: IPADOS};
export const osPresetDefId = (os: OsId) => presetDefId(OS_PRESET[os].id);

/** その OS で使えるプリセットか */
export const presetSupports = (preset: Preset, os: OsId) => preset.platforms.includes(os);

/** プリセットを、対象 OS・配列向けの読み取り専用ショートカット定義にする */
export function materializePreset(preset: Preset, os: OsId, layout: LayoutId): ShortcutDef {
  const entries = preset.entries.flatMap((e, i) => {
    // iPadOS / iOS のキーは、個別の指定が無ければ macOS と同じ
    const pick = (o: OsId) => (layout === 'jis' ? e.jis?.[o] : undefined) ?? e[o];
    const text = presetSupports(preset, os) ? (pick(os) ?? (os === 'ios' ? pick('mac') : undefined)) : undefined;
    if (text === undefined) return [];
    const chord = parseChord(text);
    // その配列に無いキー (US 配列での '^' など) の項目は載せない
    if (!keyExists(chord.key, layout)) return [];
    return [
      {
        id: String(i),
        name: e.name,
        category: e.category,
        chord: isValidChord(chord) ? chord : null,
        ...(e.soft ? {soft: true} : {}),
      },
    ];
  });
  // 項目の id は元の並び順の番号のまま、表示は分類ごとにまとめる (分類の順は最初に出てきた順)
  const order = [...new Set(entries.map((e) => e.category))];
  entries.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  return {
    id: presetDefId(preset.id),
    name: preset.name,
    kind: preset.kind,
    readonly: true,
    entries,
    sourceNote: `${preset.note}。試作段階のため公式一覧との照合は一部のみで、未確認の項目を含みます。`,
  };
}

export function findPreset(defId: string): Preset | undefined {
  if (!defId.startsWith(PRESET_PREFIX)) return undefined;
  const id = defId.slice(PRESET_PREFIX.length);
  return PRESETS.find((p) => p.id === id);
}
