// ボタンとスティックの「操作」(押下 / ジャイロ(連続) / ジャイロ(1回)、4 方向 / 8 方向 / 回す) の選択。
// 図のラベル・リストの行・詳細のポップアップで同じものを使う。説明は「?」のポップアップで読む。

import type {ButtonDef, StickDef} from '../model/devices';
import {GESTURE_MIN_FIRMWARE} from '../model/firmware';
import {BUTTON_KIND_LABEL, buttonKind, withButtonKind} from '../model/resolve';
import {setButtonBinding, setStickBinding} from '../model/store';
import type {ButtonKind, LayerId, StickBinding, StickMode} from '../model/types';
import {cx} from './bits';
import {HelpButton} from './Help';
import {useApp} from './context';

export const BUTTON_KINDS: {id: ButtonKind; label: string; body: string}[] = [
  {id: 'press', label: BUTTON_KIND_LABEL.press, body: '押している間、割り当てたキーを押し続けます。'},
  {
    id: 'tilt',
    label: BUTTON_KIND_LABEL.tilt,
    body: '押しただけでは何も入力しません。押しながらデバイスを回すと、回した量に応じてキーを繰り返し入力します。ジャイロ付きのデバイスだけで使えます。',
  },
  {
    id: 'gesture',
    label: BUTTON_KIND_LABEL.gesture,
    body: `押しただけでは何も入力しません。押しながらデバイスをひねる・傾けると、最初に動かした向きに割り当てたキーを入力します (1 回押すごとに 1 つ)。ジャイロ付きのデバイスで、ファームウェアが ${GESTURE_MIN_FIRMWARE} 以降のときに使えます。ファームウェアが対応しているかは、書き込むときに確かめます。`,
  },
];

export const STICK_KINDS: {id: StickMode; label: string; short: string; body: string}[] = [
  {
    id: 'direction',
    label: '4 方向に割り当て',
    short: '4 方向',
    body: '上下左右それぞれにキーを割り当てます。倒している間、キーを押し続けます。',
  },
  {
    id: 'direction8',
    label: '8 方向に割り当て',
    short: '8 方向',
    body: '斜めを含む 8 方向それぞれにキーを割り当てます。',
  },
  {
    id: 'rotate',
    label: '回して連続入力',
    short: '回す',
    body: '縁に沿ってぐるぐる回すと、回した量に応じてキーを繰り返し入力します。ブラシサイズやズーム向き。',
  },
];

/** ボタンの操作。ジャイロの無いデバイスでは「押下」しか無いので、何も出さない */
export function ButtonKindSelect({
  control,
  layerId,
  compact,
}: {
  control: ButtonDef;
  layerId: LayerId;
  /** 図のラベルの中に入れる小さい表示 */
  compact?: boolean;
}) {
  const {profile, device} = useApp();
  if (!device.gyro || profile.combos.includes(control.id)) return null;
  const own = profile.layers[layerId]?.buttons[control.id];
  const value = buttonKind(own);
  return (
    <span className={cx('kind-pick', compact && 'is-compact')}>
      <select
        className={cx('kind-select', compact && 'is-compact')}
        aria-label={`${control.label} の操作`}
        value={value}
        onChange={(e) => setButtonBinding(layerId, control.id, withButtonKind(own, e.target.value as ButtonKind))}
      >
        {BUTTON_KINDS.map((k) => (
          <option key={k.id} value={k.id}>
            {k.label}
          </option>
        ))}
      </select>
      <KindHelp only="button" small={compact} />
    </span>
  );
}

export function StickKindSelect({control, layerId, compact}: {control: StickDef; layerId: LayerId; compact?: boolean}) {
  const {profile} = useApp();
  const binding: StickBinding = profile.layers[layerId]?.sticks[control.id] ?? {mode: 'direction'};
  return (
    <span className={cx('kind-pick', compact && 'is-compact')}>
      <select
        className={cx('kind-select', compact && 'is-compact')}
        aria-label={`${control.label} の操作`}
        value={binding.mode}
        onChange={(e) => setStickBinding(layerId, control.id, {...binding, mode: e.target.value as StickMode})}
      >
        {STICK_KINDS.map((k) => (
          <option key={k.id} value={k.id}>
            {compact ? k.short : k.label}
          </option>
        ))}
      </select>
      <KindHelp only="stick" small={compact} />
    </span>
  );
}

/** 操作 (押下 / ジャイロ、4 方向 / 8 方向 / 回す) の説明を読む「?」ボタン。操作の選択欄の右に置く */
export function KindHelp({only, small}: {only?: 'button' | 'stick'; small?: boolean}) {
  const {device} = useApp();
  const showButton = only !== 'stick' && device.gyro;
  const showStick = only !== 'button' && device.controls.some((c) => c.type === 'stick');
  if (!showButton && !showStick) return null;

  return (
    <HelpButton
      label={only === 'stick' ? 'スティックの操作の説明' : only === 'button' ? 'ボタンの操作の説明' : '操作の説明'}
      small={small}
    >
      {showButton && (
        <section>
          <h3>ボタンの操作</h3>
          <dl>
            {BUTTON_KINDS.map((k) => (
              <div key={k.id}>
                <dt>{k.label}</dt>
                <dd>{k.body}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {showStick && (
        <section>
          <h3>スティックの操作</h3>
          <dl>
            {STICK_KINDS.map((k) => (
              <div key={k.id}>
                <dt>{k.label}</dt>
                <dd>{k.body}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </HelpButton>
  );
}
