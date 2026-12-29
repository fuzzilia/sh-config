// キー割り当てのリスト表示: デバイスの入力を定義の順に並べ、その場で割り当てを変えられる表。
// 図の代わりに出す。右の編集欄 (Inspector) と同じ store の操作を使うので、どちらで変えてももう片方にすぐ反映される。

import type {ButtonDef, ControlDef, StickDef} from '../model/devices';
import {formatChord, PROFILE_MOD_STYLE} from '../model/keys';
import {
  actionProblem,
  actionText,
  effectiveButton,
  isButtonEmpty,
  layerName,
  STICK_DIR_LABEL,
  stickSplit,
  TILT_LABEL,
  withButtonKind,
  buttonKind,
  BUTTON_KIND_LABEL,
} from '../model/resolve';
import {setButtonBinding, setStickBinding} from '../model/store';
import {
  BASE,
  stickDirsFor,
  TILT_DIRS,
  type Action,
  type ButtonBinding,
  type LayerId,
  type Profile,
  type StickBinding,
} from '../model/types';
import {cx} from './bits';
import {ChordInput} from './ChordInput';
import {useApp} from './context';
import {ButtonKindSelect, StickKindSelect} from './KindSelect';
import {RoleDrop} from './roleDnd';

/** リストの 1 行 */
interface Row {
  key: string;
  /** 「操作」の欄 */
  op: string;
  /** 割り当て。undefined は未設定 */
  action: Action | undefined;
  /** その場で変えるとき。無ければ表示だけ */
  onChange?: (action: Action | undefined) => void;
  /** 通常から引き継いだ内容を薄く出している行 */
  inherited?: boolean;
  /** 未設定に戻したとき、この入力が通常と同じ動作になるか (未設定の選択肢の呼び名に使う) */
  unsetInherits?: boolean;
  /** 割り当ての欄の代わりに出す文 */
  note?: string;
  /** 「状態」の欄に出す文 (通常と同じ、など) */
  status?: string;
  /** 見出しの行 (スティックの名前と使い方) */
  heading?: boolean;
  combo?: boolean;
}

const stickModeLabel = (b: StickBinding | undefined) =>
  b?.mode === 'rotate'
    ? `回して連続入力 (1 周 ${stickSplit(b)} 回)`
    : b?.mode === 'direction8'
      ? '8 方向に割り当て'
      : '4 方向に割り当て';

function buttonRows(control: ButtonDef, profile: Profile, layerId: LayerId, gyro: boolean): Row[] {
  if (profile.combos.includes(control.id)) {
    return [
      {
        key: 'combo',
        op: '',
        action: undefined,
        note: '組み合わせボタン',
        combo: true,
      },
    ];
  }
  const own = profile.layers[layerId]?.buttons[control.id];
  const nonBase = layerId !== BASE;
  // 傾けて入力を入れただけでまだ何も置いていないときも、右の編集欄と同じく傾きの行を出して編集できるようにする
  const {binding, inherited} = effectiveButton(profile, layerId, control.id);
  const kind = buttonKind(binding, gyro);
  // 未設定に戻すと、ほかに何も無ければ通常を引き継ぐ (Inspector で「割り当てを消す」と同じ結果)
  const inheritsWithout = (next: ButtonBinding) => nonBase && isButtonEmpty(next);
  const write = (next: ButtonBinding) => setButtonBinding(layerId, control.id, next);
  if (kind === 'gesture') {
    const rows: Row[] = [
      {
        key: 'gesture-head',
        op: BUTTON_KIND_LABEL.gesture,
        action: undefined,
        heading: true,
        note: '押しただけでは何も入力しません。押しながら最初に動かした向きのキーを入力します',
      },
    ];
    for (const dir of TILT_DIRS) {
      rows.push({
        key: `g-${dir}`,
        op: TILT_LABEL[dir],
        action: binding?.gesture?.[dir],
        inherited,
        onChange: (a) => write({...withButtonKind(own, 'gesture'), gesture: {...own?.gesture, [dir]: a}}),
        unsetInherits: inheritsWithout({...own, gesture: {...own?.gesture, [dir]: undefined}}),
      });
    }
    return rows;
  }
  if (kind === 'tilt') {
    const rows: Row[] = [
      {
        key: 'tilt-head',
        op: BUTTON_KIND_LABEL.tilt,
        action: undefined,
        heading: true,
        note: '押しただけでは何も入力しません。回す量や回転方向ロックは「詳細」で変えられます',
        status: inherited ? '通常と同じ' : undefined,
      },
    ];
    for (const dir of TILT_DIRS) {
      rows.push({
        key: dir,
        op: TILT_LABEL[dir],
        action: binding?.tilt?.[dir],
        inherited,
        // 通常の割り当てを引き継いでいる行は、その場では変えられない
        onChange: inherited
          ? undefined
          : (a) => write({...withButtonKind(own, 'tilt'), tilt: {...own?.tilt, [dir]: a}}),
        unsetInherits: inheritsWithout({
          ...own,
          tilt: {...own?.tilt, [dir]: undefined},
        }),
        status: inherited ? '通常と同じ' : undefined,
      });
    }
    return rows;
  }
  return [
    {
      key: 'press',
      op: '押したとき',
      action: inherited ? binding?.press : own?.press,
      inherited,
      // 引き継いでいるときも、その場で選ぶとこの押し方専用の割り当てになる
      onChange: (press) => write({...withButtonKind(own, 'press'), press}),
      unsetInherits: inheritsWithout({...withButtonKind(own, 'press'), press: undefined}),
      status: inherited ? '通常と同じ' : undefined,
    },
  ];
}

function stickRows(control: StickDef, profile: Profile, layerId: LayerId): Row[] {
  const own = profile.layers[layerId]?.sticks[control.id];
  const binding: StickBinding = own ?? {mode: 'direction'};
  const write = (next: StickBinding) => setStickBinding(layerId, control.id, next);
  const row = (key: string, op: string, action: Action | undefined, next: (a: Action | undefined) => StickBinding) => ({
    key,
    op,
    action,
    onChange: (a: Action | undefined) => write(next(a)),
  });
  const rows: Row[] = [
    {
      key: 'head',
      op: stickModeLabel(binding),
      action: undefined,
      heading: true,
    },
  ];
  if (binding.mode === 'rotate') {
    rows.push(
      row('cw', '右回り', binding.cw, (cw) => ({...binding, cw})),
      row('ccw', '左回り', binding.ccw, (ccw) => ({...binding, ccw})),
    );
  } else {
    for (const dir of stickDirsFor(binding.mode)) {
      rows.push(
        row(dir, `${STICK_DIR_LABEL[dir]}に倒す`, binding.dirs?.[dir], (a) => ({
          ...binding,
          dirs: {...binding.dirs, [dir]: a},
        })),
      );
    }
  }
  if (control.hasPress)
    rows.push(
      row('press', '押し込む', binding.press, (press) => ({
        ...binding,
        press,
      })),
    );
  return rows;
}

export function KeyList({
  layerId,
  selectedId,
  onSelect,
  picking,
  onPick,
}: {
  layerId: LayerId;
  /** 詳しい設定のポップアップを開いている入力 */
  selectedId: string | null;
  /** 行に入りきらない設定のポップアップを開く */
  onSelect: (id: string) => void;
  /** 組み合わせボタンにするボタンを選んでいる最中 */
  picking: boolean;
  onPick: (id: string) => void;
}) {
  const {profile, device} = useApp();

  return (
    <div className="table-wrap klist-wrap">
      <table className={cx('rtable klist', picking && 'is-picking')}>
        <caption className="klist-cap">「{layerName(profile, layerId)}」の割り当て</caption>
        <thead>
          <tr>
            <th scope="col" className="kl-in">
              入力
            </th>
            <th scope="col" className="kl-op">
              操作
            </th>
            <th scope="col" className="kl-val">
              割り当て
            </th>
            <th scope="col" className="kl-st">
              状態
            </th>
          </tr>
        </thead>
        {device.controls.map((control) => (
          <ControlRows
            key={control.id}
            control={control}
            layerId={layerId}
            selected={selectedId === control.id}
            onSelect={() => !picking && onSelect(control.id)}
            picking={picking}
            onPick={() => onPick(control.id)}
          />
        ))}
      </table>
    </div>
  );
}

function ControlRows({
  control,
  layerId,
  selected,
  onSelect,
  picking,
  onPick,
}: {
  control: ControlDef;
  layerId: LayerId;
  selected: boolean;
  onSelect: () => void;
  picking: boolean;
  onPick: () => void;
}) {
  const {profile, device} = useApp();
  const rows =
    control.type === 'button'
      ? buttonRows(control, profile, layerId, device.gyro)
      : stickRows(control, profile, layerId);
  const isCombo = control.type === 'button' && profile.combos.includes(control.id);
  const pickable = picking && control.type === 'button' && !isCombo;
  const comboIdx = profile.combos.indexOf(control.id);

  return (
    <tbody className={cx('kl-group', selected && 'is-selected', isCombo && `layer-c${comboIdx}`)}>
      {rows.map((r, i) => {
        const idPrefix = `kl-${layerId}-${control.id}-${r.key}`;
        const name = `${control.label} ${control.hint}`;
        const problem = r.inherited ? undefined : actionProblem(r.action, profile);
        return (
          <tr
            key={r.key}
            aria-selected={selected}
            className={cx('kl-row', i === 0 && 'is-first', r.heading && 'is-heading', r.inherited && 'is-inherited')}
          >
            <th scope="row" className="kl-in">
              {i === 0 ? (
                <span className="kl-name">
                  <b className="kl-ref">{control.label}</b>
                  <small>{control.hint}</small>
                  {pickable && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary kl-pick"
                      aria-label={`${control.label} を組み合わせボタンにする`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onPick();
                      }}
                    >
                      このボタンにする
                    </button>
                  )}
                </span>
              ) : (
                // 2 行目以降は名前を繰り返さない (見た目だけ。読み上げではどの入力の行か分かるようにする)
                <span className="sr">{name}</span>
              )}
            </th>
            <td className="kl-op">
              {/* 最初の行では、操作 (押下 / ジャイロ(連続)、4 方向 / 回す など) をその場で選べる */}
              {i === 0 && control.type === 'stick' ? (
                <span className="kl-kind">
                  <StickKindSelect control={control} layerId={layerId} />
                  {r.op.includes('(') && <small>{r.op.slice(r.op.indexOf('(') + 1, -1)}</small>}
                </span>
              ) : i === 0 && control.type === 'button' && device.gyro && !isCombo ? (
                <ButtonKindSelect control={control} layerId={layerId} />
              ) : (
                r.op
              )}
            </td>
            <RoleDrop
              tag="td"
              className="kl-val"
              // ショートカットを割り当てるプロファイルでは、右の一覧から落として割り当てられる
              onRole={
                profile.assign === 'role' && r.onChange && !r.combo && !r.note && !r.heading
                  ? (roleId) => r.onChange!({kind: 'role', roleId})
                  : undefined
              }
            >
              {r.combo ? (
                <span className="kl-combo">組み合わせボタン</span>
              ) : r.note ? (
                <span className="faint kl-note">{r.note}</span>
              ) : r.heading ? null : r.onChange ? (
                <InlineEditor row={r} label={`${name} ${r.op} の割り当て`} idPrefix={idPrefix} />
              ) : (
                <ActionPlain action={r.action} inherited={r.inherited} />
              )}
            </RoleDrop>
            <td className="kl-st">
              <div className="status">
                {r.status && <span className="badge badge-inherit">{r.status}</span>}
                {problem && <span className="badge badge-warn">{problem}</span>}
                {/* 行に入りきらない設定 (長押し・連打など) はポップアップで。組み合わせボタンには無い */}
                {i === 0 && !isCombo && !picking && (
                  <button
                    type="button"
                    className="callout-more kl-more"
                    data-callout={control.id}
                    aria-label={`${control.label} の詳しい設定`}
                    onClick={onSelect}
                  >
                    詳細
                  </button>
                )}
              </div>
            </td>
          </tr>
        );
      })}
    </tbody>
  );
}

/** その場では変えられない行の割り当て (通常から引き継いだ内容など) */
function ActionPlain({action, inherited}: {action: Action | undefined; inherited?: boolean}) {
  const {profile} = useApp();
  const t = actionText(action, profile);
  return (
    <span className={cx('kl-plain', inherited && 'is-inherited')}>
      {t.title}
      {t.sub && <small> {t.sub}</small>}
    </span>
  );
}

/** 行の中での編集。ショートカット定義のプロファイルではプルダウン、直接キー割り当てではキーの入力欄 */
function InlineEditor({row, label, idPrefix}: {row: Row; label: string; idPrefix: string}) {
  const {profile} = useApp();
  const action = row.inherited ? undefined : row.action;
  const onChange = row.onChange!;
  const unsetLabel = '未設定';
  // 引き継いでいる内容は、未設定の選択肢の中に薄く出す
  const inheritedText = row.inherited && row.action ? summary(row.action, profile) : undefined;

  if (profile.assign === 'role') {
    const value = !action
      ? ''
      : action.kind === 'none'
        ? 'none'
        : action.kind === 'role'
          ? `role:${action.roleId}`
          : '';
    const known = action?.kind !== 'role' || profile.roles.some((r) => r.id === action.roleId);
    return (
      <select
        id={`${idPrefix}-select`}
        className={cx('input kl-select', !action && 'is-unset', row.inherited && 'is-inherited')}
        aria-label={label}
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          onChange(v === '' ? undefined : v === 'none' ? {kind: 'none'} : {kind: 'role', roleId: v.slice(5)});
        }}
      >
        <option value="">{inheritedText ? `${unsetLabel}: ${inheritedText}` : unsetLabel}</option>
        {action?.kind === 'none' && <option value="none">何もしない</option>}
        {!known && action?.kind === 'role' && (
          <option value={`role:${action.roleId}`}>(見つからないショートカット)</option>
        )}
        {profile.roles.length > 0 && (
          <optgroup label="ショートカット">
            {profile.roles.map((r) => (
              <option key={r.id} value={`role:${r.id}`}>
                {r.name || '(名前なし)'} ― {r.chord ? formatChord(r.chord, PROFILE_MOD_STYLE) : 'キー未設定'}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    );
  }

  return (
    <div className="kl-direct">
      {inheritedText && <span className="kl-plain is-inherited">通常: {inheritedText}</span>}
      <div className="kl-direct-row">
        <ChordInput
          chord={action?.kind === 'chord' ? action.chord : null}
          onChange={(chord) => onChange(chord ? {kind: 'chord', chord} : undefined)}
          idPrefix={idPrefix}
          label={label}
        />
      </div>
    </div>
  );
}

function summary(action: Action, profile: Profile): string {
  const t = actionText(action, profile);
  return t.sub ? `${t.title} (${t.sub})` : t.title;
}
