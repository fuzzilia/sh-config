// 初回表示用のサンプル。CLIP STUDIO PAINT 向けに SH-Controller v2 (左手用 / ジャイロ有) を設定した例。

import {guessOs, keyExists, parseChord} from './keys';
import {materializePreset, presetDefId, PRESETS} from './presets';
import {defaultRefDefIds} from './resolve';
import {BASE, newId, type Action, type AppState, type LayoutId, type OsId, type Profile, type Role} from './types';

export function makeSampleProfile(os: OsId, layout: LayoutId): Profile {
  const preset = PRESETS.find((p) => p.id === 'clip-studio-paint')!;
  const def = materializePreset(preset, os, layout);
  const roles: Role[] = [];

  const fromApp = (id: string, name: string, entryName: string) => {
    const entry = def.entries.find((e) => e.name === entryName);
    if (!entry?.chord || !keyExists(entry.chord.key, layout)) return;
    roles.push({
      id,
      name,
      chord: entry.chord,
      source: {defId: def.id, entryId: entry.id},
    });
  };
  fromApp('r_undo', '元に戻す', '取り消し');
  fromApp('r_redo', 'やり直し', 'やり直し');
  fromApp('r_pen', 'ペン', 'ペン / 鉛筆');
  fromApp('r_eraser', '消しゴム', '消しゴム');
  fromApp('r_size_up', 'ブラシを太く', 'ブラシサイズを上げる');
  fromApp('r_size_down', 'ブラシを細く', 'ブラシサイズを下げる');
  fromApp('r_zoom_in', '拡大', 'ズームイン');
  fromApp('r_zoom_out', '縮小', 'ズームアウト');
  fromApp('r_rot_l', '左回転', '左回転');
  fromApp('r_rot_r', '右回転', '右回転');
  fromApp('r_fit', '全体表示', '全体表示');
  fromApp('r_save', '保存', '保存');
  fromApp('r_layer_new', '新規レイヤー', '新規ラスターレイヤー');
  fromApp('r_layer_up', '上のレイヤーへ', '上のレイヤーを選択');
  fromApp('r_layer_down', '下のレイヤーへ', '下のレイヤーを選択');
  // 押している間だけ効かせる使い方。修飾キーだけのショートカット (スポイト = Alt) も作れる
  fromApp('r_hand', '手のひら (押している間)', '押している間 手のひら');
  fromApp('r_pick', 'スポイト (押している間)', '押している間 スポイト');
  // アプリ側には既定キーが無い操作。空いているキーを決めて、アプリ側のショートカット設定にも同じキーを登録する想定
  roles.push({id: 'r_flip', name: '左右反転', chord: parseChord('F9')});

  const has = (id: string) => roles.some((r) => r.id === id);
  const role = (id: string): Action | undefined => (has(id) ? {kind: 'role', roleId: id} : undefined);
  return {
    id: newId('p'),
    name: 'イラスト作業 (CLIP STUDIO PAINT)',
    deviceId: 'sh-controller-nrf52-v2-sense-l',
    os,
    layout,
    assign: 'role',
    refDefIds: defaultRefDefIds(os, preset.id),
    roles,
    combos: ['r', 'l', 'z'],
    layers: {
      [BASE]: {
        buttons: {
          u1: {press: role('r_pen')},
          u2: {press: role('r_eraser')},
          u3: {press: role('r_save')},
          l1: {press: role('r_undo')},
          l2: {press: role('r_redo')},
          l3: {press: role('r_layer_new')},
          '4': {press: role('r_hand')},
        },
        sticks: {
          '0': {
            mode: 'rotate',
            cw: role('r_size_up'),
            ccw: role('r_size_down'),
            split: 12,
          },
        },
      },
      r: {
        buttons: {
          u1: {press: role('r_pick')},
          u3: {press: role('r_flip')},
          l1: {press: role('r_fit')},
          // 押しながら奥 / 手前に回してレイヤーを移る
          l3: {
            tiltOn: true,
            tilt: {
              pitchFwd: role('r_layer_up'),
              pitchBack: role('r_layer_down'),
            },
            tiltSplit: {y: 24},
          },
        },
        sticks: {
          '0': {
            mode: 'direction',
            dirs: {
              up: role('r_zoom_in'),
              down: role('r_zoom_out'),
              left: role('r_rot_l'),
              right: role('r_rot_r'),
            },
          },
        },
      },
    },
  };
}

export function makeInitialState(): AppState {
  const now = Date.now();
  const profile: Profile = {...makeSampleProfile(guessOs(), 'us'), createdAt: now, updatedAt: now};
  return {
    version: 1,
    profiles: [profile],
    activeProfileId: profile.id,
    defs: [],
  };
}

export {presetDefId};
