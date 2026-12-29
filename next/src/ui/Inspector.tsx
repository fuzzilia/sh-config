// 図で選んだボタン / スティックの割り当てを編集するパネル

import {useState} from 'react';
import type {ButtonDef, StickDef} from '../model/devices';
import {
  buttonKind,
  isButtonEmpty,
  isStickEmpty,
  layerClass,
  layerName,
  STICK_DIR_ARROW,
  STICK_DIR_LABEL,
  stickSplit,
  TILT_AXIS_LABEL,
  TILT_LABEL,
  tiltSplit,
  withButtonKind,
} from '../model/resolve';
import {setButtonBinding, setStickBinding} from '../model/store';
import {
  BASE,
  type Action,
  type ButtonBinding,
  type ButtonKind,
  type LayerId,
  stickDirsFor,
  STICK_SPLIT_CHOICES,
  TILT_AXES,
  TILT_AXIS_DIRS,
  TILT_SPLIT_CHOICES,
  type StickBinding,
  type TiltDir,
} from '../model/types';
import {ActionEditor, ActionField} from './ActionEditor';
import {ActionSummary, cx, Icon, Segmented} from './bits';
import {BUTTON_KINDS, KindHelp, STICK_KINDS} from './KindSelect';
import {useApp} from './context';
import {GESTURE_MIN_FIRMWARE} from '../model/firmware';

export function Inspector({
  controlId,
  layerId,
  onOpenLayer,
  bare = false,
}: {
  controlId: string | null;
  layerId: LayerId;
  onOpenLayer: (layerId: LayerId) => void;
  /** ポップアップの中に置くとき。何も選んでいなければ何も出さない */
  bare?: boolean;
}) {
  const {profile, device} = useApp();
  const control = device.controls.find((c) => c.id === controlId);

  if (!control) {
    if (bare) return null;
    return (
      <aside className="insp">
        <div className="insp-empty">
          <p className="eyebrow">割り当て</p>
          <p>図かリストでボタンかスティックを選ぶと、ここで割り当てを編集できます。</p>
        </div>
      </aside>
    );
  }

  return (
    <aside className="insp" aria-label={`${control.label} の割り当て`}>
      <header className="insp-head">
        <span className="ref-badge">{control.label}</span>
        <div>
          <h2>{control.hint}</h2>
          <p className={cx('layer-tag', layerClass(profile, layerId))}>
            <Icon name="layers" size={13} /> {layerName(profile, layerId)}
          </p>
        </div>
      </header>
      {control.type === 'stick' ? (
        <StickInspector key={`${control.id}/${layerId}`} control={control} layerId={layerId} />
      ) : profile.combos.includes(control.id) ? (
        <ComboInfo key={control.id} control={control} onOpenLayer={onOpenLayer} />
      ) : (
        <ButtonInspector key={`${control.id}/${layerId}`} control={control} layerId={layerId} />
      )}
    </aside>
  );
}

function ComboInfo({control, onOpenLayer}: {control: ButtonDef; onOpenLayer: (layerId: LayerId) => void}) {
  const {profile} = useApp();
  const idx = profile.combos.indexOf(control.id);
  return (
    <section className="insp-sec">
      <p className={cx('combo-note', `layer-c${idx}`)}>
        <b>{control.label} は組み合わせボタンです。</b>
        単体で押しても何も入力しません。押している間だけ、ほかのボタンとスティックが「
        {control.label} を押しながら」の割り当てに切り替わります。
      </p>
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={() => onOpenLayer(control.id)}>
          「{control.label} を押しながら」の割り当てを編集する
        </button>
      </div>
      <p className="hint">組み合わせボタンを変えるときは「組み合わせボタンを選び直す」を使います。</p>
    </section>
  );
}

/** 通常以外の押し方で未設定のときの案内。通常に割り当てがあれば、それをコピーして始められる */
function UnsetNote({what, onCopyBase}: {what: string; onCopyBase?: () => void}) {
  return (
    <div className="inherit-note">
      <div>この押し方では未設定です。{what}何も起こりません。</div>
      {onCopyBase && (
        <button type="button" className="btn btn-sm btn-ghost" onClick={onCopyBase}>
          通常の設定をコピー
        </button>
      )}
    </div>
  );
}

function ButtonInspector({control, layerId}: {control: ButtonDef; layerId: LayerId}) {
  const {profile, device} = useApp();
  const own = profile.layers[layerId]?.buttons[control.id];
  const base = profile.layers[BASE]?.buttons[control.id];
  const [openTilt, setOpenTilt] = useState<TiltDir | null>(null);
  const prefix = `b-${layerId}-${control.id}`;

  const write = (next: ButtonBinding, tag?: string) => setButtonBinding(layerId, control.id, next, tag);
  const setPress = (press: Action | undefined) => write({...own, press});
  const setTilt = (dir: TiltDir, action: Action | undefined) =>
    write({...withButtonKind(own, 'tilt'), tilt: {...own?.tilt, [dir]: action}});
  const setGesture = (dir: TiltDir, action: Action | undefined) =>
    write({...withButtonKind(own, 'gesture'), gesture: {...own?.gesture, [dir]: action}});
  const kind = buttonKind(own, device.gyro);

  return (
    <>
      {layerId !== BASE && isButtonEmpty(own) && (
        <UnsetNote
          what="押しても"
          onCopyBase={
            isButtonEmpty(base) ? undefined : () => setButtonBinding(layerId, control.id, structuredClone(base))
          }
        />
      )}

      {device.gyro && (
        <section className="insp-sec">
          <h3 className="sec-title">
            操作 <KindHelp only="button" />
          </h3>
          <Segmented
            label="ボタンの操作"
            value={kind}
            onChange={(v) => write(withButtonKind(own, v as ButtonKind))}
            options={BUTTON_KINDS.map((k) => ({value: k.id, label: k.label}))}
          />
        </section>
      )}

      {kind === 'press' ? (
        <section className="insp-sec">
          <h3 className="sec-title">
            押したとき
            <ActionSummary action={own?.press} profile={profile} />
          </h3>
          <ActionEditor action={own?.press} onChange={setPress} idPrefix={prefix} />
        </section>
      ) : kind === 'gesture' ? (
        <section className="insp-sec">
          <h3 className="sec-title">動かす向きごとの割り当て</h3>
          <div className="tilt-groups">
            {TILT_AXES.map((axis) => (
              <div className="tilt-group" key={axis}>
                <p className="eyebrow">{TILT_AXIS_LABEL[axis]}</p>
                {TILT_AXIS_DIRS[axis].map((dir) => (
                  <ActionField
                    key={dir}
                    label={<TiltIcon dir={dir} />}
                    sub={TILT_LABEL[dir]}
                    action={own?.gesture?.[dir]}
                    onChange={(a) => setGesture(dir, a)}
                    open={openTilt === dir}
                    onToggle={() => setOpenTilt(openTilt === dir ? null : dir)}
                    idPrefix={`${prefix}-g-${dir}`}
                  />
                ))}
              </div>
            ))}
          </div>
          <p className="hint">
            押しながら最初に動かした向きのキーを入力します。ファームウェアが {GESTURE_MIN_FIRMWARE}{' '}
            以降のデバイスで使えます。対応しているかは、書き込むときに確かめます。
          </p>
        </section>
      ) : (
        <section className="insp-sec">
          <h3 className="sec-title">回す向きごとの割り当て</h3>
          <div className="tilt-groups">
            {TILT_AXES.map((axis) => {
              const split = tiltSplit(own, axis);
              return (
                <div className="tilt-group" key={axis}>
                  <p className="eyebrow">{TILT_AXIS_LABEL[axis]}</p>
                  {TILT_AXIS_DIRS[axis].map((dir) => (
                    <ActionField
                      key={dir}
                      label={<TiltIcon dir={dir} />}
                      sub={TILT_LABEL[dir]}
                      action={own?.tilt?.[dir]}
                      onChange={(a) => setTilt(dir, a)}
                      open={openTilt === dir}
                      onToggle={() => setOpenTilt(openTilt === dir ? null : dir)}
                      idPrefix={`${prefix}-${dir}`}
                    />
                  ))}
                  <label className="field" htmlFor={`${prefix}-split-${axis}`}>
                    <span className="field-label">
                      1 回転あたりの入力回数
                      <small>{Math.round((360 / split) * 10) / 10}° ごとに 1 回</small>
                    </span>
                    <select
                      id={`${prefix}-split-${axis}`}
                      className="select"
                      value={split}
                      onChange={(e) =>
                        write({
                          ...own,
                          tiltSplit: {
                            ...own?.tiltSplit,
                            [axis]: Number(e.target.value),
                          },
                        })
                      }
                    >
                      {TILT_SPLIT_CHOICES.map((n) => (
                        <option key={n} value={n}>
                          {n} 回
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              );
            })}
          </div>
          <label className="switch-row" htmlFor={`${prefix}-lock`}>
            <span>
              <span className="sec-title">回転方向ロック</span>
              <small>押している間は、最初に回した向き (軸) だけを入力します。</small>
            </span>
            <input
              id={`${prefix}-lock`}
              type="checkbox"
              className="switch"
              checked={!!own?.tiltLock}
              onChange={(e) => write({...own, tiltLock: e.target.checked})}
            />
          </label>
        </section>
      )}
    </>
  );
}

const TILT_GLYPH: Record<TiltDir, string> = {
  rollRight: '⟳',
  rollLeft: '⟲',
  pitchFwd: '↑',
  pitchBack: '↓',
  yawLeft: '↺',
  yawRight: '↻',
};
function TiltIcon({dir}: {dir: TiltDir}) {
  return <span className="glyph">{TILT_GLYPH[dir]}</span>;
}

function StickInspector({control, layerId}: {control: StickDef; layerId: LayerId}) {
  const {profile} = useApp();
  const own = profile.layers[layerId]?.sticks[control.id];
  const base = profile.layers[BASE]?.sticks[control.id];
  const [open, setOpen] = useState<string | null>(null);
  const prefix = `s-${layerId}-${control.id}`;
  const toggle = (key: string) => setOpen(open === key ? null : key);

  const binding: StickBinding = own ?? {mode: 'direction'};
  const write = (next: StickBinding, tag?: string) => setStickBinding(layerId, control.id, next, tag);
  const split = stickSplit(binding);

  return (
    <>
      {layerId !== BASE && isStickEmpty(own) && (
        <UnsetNote
          what="動かしても"
          onCopyBase={
            isStickEmpty(base) ? undefined : () => setStickBinding(layerId, control.id, structuredClone(base))
          }
        />
      )}
      <section className="insp-sec">
        <h3 className="sec-title">
          操作 <KindHelp only="stick" />
        </h3>
        <Segmented
          label="スティックの操作"
          value={binding.mode}
          onChange={(mode) => write({...binding, mode})}
          options={STICK_KINDS.map((k) => ({value: k.id, label: k.label}))}
        />
      </section>

      {binding.mode !== 'rotate' ? (
        <section className="insp-sec">
          <h3 className="sec-title">方向ごとの割り当て</h3>
          <div className="stack">
            {stickDirsFor(binding.mode).map((dir) => (
              <ActionField
                key={dir}
                label={<span className="glyph">{STICK_DIR_ARROW[dir]}</span>}
                sub={`${STICK_DIR_LABEL[dir]}に倒す`}
                action={binding.dirs?.[dir]}
                onChange={(a) => write({...binding, dirs: {...binding.dirs, [dir]: a}})}
                open={open === dir}
                onToggle={() => toggle(dir)}
                idPrefix={`${prefix}-${dir}`}
              />
            ))}
          </div>
        </section>
      ) : (
        <section className="insp-sec">
          <h3 className="sec-title">回す向きごとの割り当て</h3>
          <div className="stack">
            <ActionField
              label={<span className="glyph">↻</span>}
              sub="右回り"
              action={binding.cw}
              onChange={(a) => write({...binding, cw: a})}
              open={open === 'cw'}
              onToggle={() => toggle('cw')}
              idPrefix={`${prefix}-cw`}
            />
            <ActionField
              label={<span className="glyph">↺</span>}
              sub="左回り"
              action={binding.ccw}
              onChange={(a) => write({...binding, ccw: a})}
              open={open === 'ccw'}
              onToggle={() => toggle('ccw')}
              idPrefix={`${prefix}-ccw`}
            />
          </div>
          <label className="field" htmlFor={`${prefix}-split`}>
            <span className="field-label">
              1 周あたりの入力回数
              <small>{Math.round((360 / split) * 10) / 10}° ごとに 1 回</small>
            </span>
            <select
              id={`${prefix}-split`}
              className="select"
              value={split}
              onChange={(e) => write({...binding, split: Number(e.target.value)})}
            >
              {STICK_SPLIT_CHOICES.map((n) => (
                <option key={n} value={n}>
                  {n} 回
                </option>
              ))}
            </select>
          </label>
        </section>
      )}

      {control.hasPress && (
        <section className="insp-sec">
          <h3 className="sec-title">押し込み</h3>
          <ActionField
            label={<span className="glyph">●</span>}
            sub="スティックを押し込む"
            action={binding.press}
            onChange={(a) => write({...binding, press: a})}
            open={open === 'press'}
            onToggle={() => toggle('press')}
            idPrefix={`${prefix}-press`}
          />
        </section>
      )}
    </>
  );
}
