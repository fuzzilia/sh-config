// プロファイル (デバイス 1 台分の設定) の切り替え・作成・設定

import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {ASSIGN_LABEL, ASSIGN_SHORT} from '../model/assign';
import {
  controlLabel,
  defaultCombos,
  DEVICES,
  getDevice,
  type ControlDef,
  type DeviceDef,
  type ModuleDef,
} from '../model/devices';
import {resolveAction, storedActions} from '../model/resolve';
import {OS_LABEL, PROFILE_MOD_STYLE} from '../model/keys';
import {addProfile, setProfileAssign, setProfileDevice} from '../model/store';
import {BASE, emptyLayer, OS_IDS, type AssignMode, type Chord, type OsId, type Profile} from '../model/types';
import {arrowNav, cx, Dialog, Keycaps} from './bits';
import {ComboPicker} from './ComboDialog';
import {useApp} from './context';

export const OS_OPTIONS: {value: OsId; label: string}[] = OS_IDS.map((os) => ({value: os, label: OS_LABEL[os]}));
/** デバイスの小さい図。2 面図のうち、ボタンの多い上面の図だけを描く */
export function DeviceThumb({device}: {device: DeviceDef}) {
  const pad = 30;
  const {top} = device.body;
  // 上面図より上にある部品 (別の面の図のボタン) は描かない
  const controls = device.controls.filter((c) => c.y >= top.y);
  return (
    <svg
      className="thumb"
      viewBox={`${-pad} ${top.y - pad} ${device.body.w + pad * 2} ${device.body.h - top.y + pad * 2}`}
      aria-hidden="true"
    >
      {controls.map(
        (c) =>
          c.type === 'button' &&
          c.behind && (
            <rect
              key={c.id}
              className="thumb-ctl"
              x={c.x - c.w / 2}
              y={c.y - c.h / 2}
              width={c.w}
              height={c.h}
              rx="10"
            />
          ),
      )}
      <path className="thumb-body" d={top.path} />
      {device.body.over && <path className="thumb-body" d={device.body.over} />}
      {controls.map((c) =>
        c.type === 'stick' ? (
          <circle key={c.id} className="thumb-ctl" cx={c.x} cy={c.y} r={c.r} />
        ) : c.behind ? null : c.shape === 'round' ? (
          <circle key={c.id} className="thumb-ctl" cx={c.x} cy={c.y} r={c.w / 2} />
        ) : (
          <rect key={c.id} className="thumb-ctl" x={c.x - c.w / 2} y={c.y - c.h / 2} width={c.w} height={c.h} rx="8" />
        ),
      )}
    </svg>
  );
}

const MODULE_ORIGIN: Record<ModuleDef['origin'], string> = {
  stock: '頒布時のまま',
  swap: '差し替え',
  fixed: '',
};

function ModuleChips({modules}: {modules: ModuleDef[]}) {
  return (
    <span className="mod-chips">
      {modules.map((m) => (
        <span key={m.label} className={cx('mod-chip', `mod-${m.origin}`)}>
          <b>{m.label}</b>
          {MODULE_ORIGIN[m.origin] && <small>{MODULE_ORIGIN[m.origin]}</small>}
          <span className="mod-link">{m.link} 接続</span>
        </span>
      ))}
    </span>
  );
}

/** 機種選択。v2、v1 の順に並べる。v2 は付いているモジュール (RP2040 / nRF52) ごとの行に分けて、どの設定を選べばよいか分かるようにする */
function DevicePicker({value, onChange}: {value: string | null; onChange: (id: string) => void}) {
  const card = (d: DeviceDef, title: string) => (
    <button
      key={d.id}
      type="button"
      role="radio"
      aria-checked={d.id === value}
      aria-label={d.name}
      className={cx('device-card', d.id === value && 'is-on')}
      onClick={() => onChange(d.id)}
    >
      <DeviceThumb device={d} />
      <b>{title}</b>
    </button>
  );
  const v1 = DEVICES.filter((d) => d.family === 'v1');
  const v2 = DEVICES.filter((d) => d.family === 'v2');
  // v2 を、対応するモジュールの組ごとの行にまとめる (ジャイロ無し / ジャイロ有)
  // 行の中は、左手用を左、右手用を右に置く
  const rows = [false, true]
    .map((gyro) =>
      v2.filter((d) => d.gyro === gyro).sort((x, y) => (x.hand === 'L' ? 0 : 1) - (y.hand === 'L' ? 0 : 1)),
    )
    .filter((r) => r.length > 0);
  return (
    <div className="device-picker" role="radiogroup" aria-label="デバイス" onKeyDown={arrowNav}>
      <section className="dev-group">
        <h3>SH-Controller v2</h3>
        <p className="dev-note">
          v2 はモジュールを差し替えられます。頒布時には <b>RP2040</b> のモジュール (XIAO RP2040) が付いていて、USB
          でつなぎます。Bluetooth でつなぐ <b>nRF52</b>{' '}
          のモジュールは、利用者が自分で差し替えて付けるものです。いま付いているモジュールの行から選んでください。
        </p>
        {rows.map((row) => (
          <div className="dev-row" key={row[0].id}>
            <div className="dev-row-head">
              <span className="dev-row-label">付いているモジュール</span>
              <ModuleChips modules={row[0].modules} />
              <small>
                {row[0].gyro
                  ? 'ジャイロ付きの nRF52 モジュール (XIAO nRF52840 Sense) に差し替えた場合です。'
                  : '頒布時のままの場合と、ジャイロの無い nRF52 モジュールに差し替えた場合です。どちらも同じ設定を使います。'}
              </small>
            </div>
            <div className="dev-cards">{row.map((d) => card(d, d.hand === 'L' ? '左手用' : '右手用'))}</div>
          </div>
        ))}
      </section>
      <section className="dev-group">
        <h3>SH-Controller v1</h3>
        <div className="dev-row">
          <div className="dev-row-head">
            <span className="dev-row-label">モジュール</span>
            <ModuleChips modules={v1[0].modules} />
            <small>モジュールの差し替えはありません。</small>
          </div>
          <div className="dev-cards">{v1.map((d) => card(d, d.name))}</div>
        </div>
      </section>
    </div>
  );
}

/** device: デバイスの変更 / assign: 割り当て方の変換 / create: 新しいプロファイルの作成 */
export type ProfileDialogMode = 'device' | 'assign' | 'create';

export function ProfileDialog({
  mode,
  onClose,
  onCreated,
}: {
  mode: ProfileDialogMode;
  onClose: () => void;
  /** 作成が済んだとき。省略時は onClose */
  onCreated?: () => void;
}) {
  if (mode === 'create') return <NewProfileWizard onClose={onClose} onCreated={onCreated ?? onClose} />;
  return (
    <Dialog
      title={mode === 'device' ? 'デバイスを変更' : '割り当て方を変更'}
      onClose={onClose}
      wide={mode === 'device'}
    >
      <ProfileSettings part={mode} onClose={onClose} />
    </Dialog>
  );
}

/** デバイスの変更と、割り当て方の変換。編集画面の上の帯にある小さい「変更…」から、どちらか片方を開く */
function ProfileSettings({part, onClose}: {part: 'device' | 'assign'; onClose: () => void}) {
  const {profile} = useApp();
  const [pendingDevice, setPendingDevice] = useState<string | null>(null);
  const otherAssign: AssignMode = profile.assign === 'role' ? 'direct' : 'role';
  // キーの決まっていないショートカットを割り当てた箇所。直接キー割り当てに変換すると引き継げない
  const keyless = [...storedActions(profile)].filter(
    (a) => a.kind === 'role' && !resolveAction(a, profile).chord,
  ).length;

  if (part === 'device') {
    return (
      <div className="prof-form">
        <DevicePicker
          value={pendingDevice ?? profile.deviceId}
          onChange={(id) => (id === profile.deviceId ? setPendingDevice(null) : setPendingDevice(id))}
        />
        {pendingDevice ? (
          <div className="confirm">
            <p>デバイスを変えると、新しいデバイスに無いボタンやスティックの割り当ては消えます。</p>
            <div className="row-end">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPendingDevice(null)}>
                やめる
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  setProfileDevice(pendingDevice);
                  onClose();
                }}
              >
                {getDevice(pendingDevice).name} に変える
              </button>
            </div>
          </div>
        ) : (
          <p className="hint">いまのデバイスは {getDevice(profile.deviceId).name} です。変える先を選んでください。</p>
        )}
      </div>
    );
  }

  return (
    <div className="prof-form">
      <div className="field">
        <span className="field-label">
          いまの割り当て方
          <small>プロファイルを作るときに決めた方式です。このプロファイルの割り当てはすべてこの方式になります</small>
        </span>
        <div className="assign-now">
          <b>{ASSIGN_LABEL[profile.assign]}</b>
        </div>
      </div>
      <div className="confirm">
        <p>
          <b>「{ASSIGN_LABEL[otherAssign]}」に変換します。</b>
        </p>
        <p>
          {otherAssign === 'direct'
            ? `定義したショートカット ${profile.roles.length} 件は消え、割り当て済みのボタンにはそれぞれのショートカットのキーがそのまま入ります。${
                keyless > 0 ? `キーが未設定のショートカットを割り当てた ${keyless} か所は、未設定に戻ります。` : ''
              }`
            : 'いま割り当ててあるキーごとにショートカットを作り、ボタンにはそのショートカットを割り当て直します。ショートカットの名前は、重なりを調べる OS/アプリのショートカットに同じキーがあればその名前、無ければキーの表記になります。'}
        </p>
        <div className="row-end">
          <button type="button" className="btn btn-sm btn-ghost" autoFocus onClick={onClose}>
            やめる
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              setProfileAssign(otherAssign);
              onClose();
            }}
          >
            変換する
          </button>
        </div>
      </div>
    </div>
  );
}

/** 説明に使うキー (Ctrl + 1 文字)。表記はプロファイルの表示と同じ併記 */
const demoChord = (key: string): Chord => ({mods: ['ctrl'], key});

/** 説明に使う、組み合わせボタンではないボタン */
function demoButton(device: DeviceDef): {id: string; label: string; hint: string} {
  const combos = defaultCombos(device);
  // 上面図のいちばん左上にあるボタンを使う (左上から引く引き出し線が、ほかのボタンに重ならないように)。
  // 「4」のような数字だけの名前は、説明の文で数と紛れるので避ける
  const c = device.controls
    .filter((x) => x.type === 'button' && !combos.includes(x.id) && x.y >= device.body.top.y && !/^\d+$/.test(x.label))
    .sort((p, q) => p.x + p.y - (q.x + q.y))[0];
  return {id: c?.id ?? '', label: c?.label ?? 'ボタン', hint: c?.hint ?? ''};
}

/** デバイスの図の一部。controlId のボタンのまわりだけを切り出し、左上 (欄の見出しの高さ) から引き出し線を引く */
function DeviceCrop({device, controlId}: {device: DeviceDef; controlId: string}) {
  const target = device.controls.find((c) => c.id === controlId);
  if (!target) return null;
  const {top} = device.body;
  const W = 230;
  const H = 150;
  // ボタンが右寄りの中ほどに来るように切り出す
  const x0 = target.x - W * 0.62;
  const y0 = target.y - H * 0.55;
  const r = target.type === 'stick' ? target.r : target.w / 2;
  return (
    <svg className="mock-device" viewBox={`${x0} ${y0} ${W} ${H}`}>
      <path className="md-body" d={top.path} />
      {device.body.over && <path className="md-body" d={device.body.over} />}
      {device.controls
        .filter((c) => c.y >= top.y)
        .map((c) =>
          c.type === 'stick' ? (
            <circle key={c.id} className="md-ctl" cx={c.x} cy={c.y} r={c.r} />
          ) : (
            <g key={c.id}>
              <circle className={cx('md-ctl', c.id === controlId && 'is-on')} cx={c.x} cy={c.y} r={c.w / 2} />
              <text className="md-label" x={c.x} y={c.y + 4.5} textAnchor="middle">
                {c.label}
              </text>
            </g>
          ),
        )}
      <path className="md-lead" d={`M${x0},${y0 + 22} L${target.x - r},${target.y}`} />
    </svg>
  );
}

/** キー割り当ての画面の一部: ボタンの欄と、そこから引き出し線でつながるコントローラーの図 */
function MockAssign({
  device,
  button,
  children,
}: {
  device: DeviceDef;
  button: {id: string; label: string; hint: string};
  children: ReactNode;
}) {
  return (
    <span className="mock-assign">
      <MockCallout button={button} focus>
        {children}
      </MockCallout>
      <DeviceCrop device={device} controlId={button.id} />
    </span>
  );
}

/** 説明用の小さな画面の枠。title を渡すと、重ねて出す画面の見出しを付ける */
function MockWin({title, children}: {title?: string; children: ReactNode}) {
  return (
    <span className="mock-win">
      {title && <span className="mock-title">{title}</span>}
      <span className="mock-body">{children}</span>
    </span>
  );
}

/** 説明用の、図の中のボタンの欄 (キー割り当ての画面の引き出しラベルと同じ並び) */
function MockCallout({
  button,
  children,
  focus,
}: {
  button: {label: string; hint: string};
  children: ReactNode;
  /** 操作している欄として目立たせる */
  focus?: boolean;
}) {
  return (
    <span className={cx('mock-callout', focus && 'is-focus')}>
      <span className="mock-co-head">
        <b>{button.label}</b>
        <i>{button.hint}</i>
        <span className="mock-co-more">詳細</span>
      </span>
      {children}
    </span>
  );
}

function MockStep({n, children}: {n: number; children: ReactNode}) {
  return (
    <span className="mock-step">
      <span className="mock-n">{n}</span>
      <span>{children}</span>
    </span>
  );
}

/** 割り当て方ごとの、設定画面での操作の絵 */
function AssignMock({mode, device}: {mode: AssignMode; device: DeviceDef}) {
  const button = demoButton(device);
  if (mode === 'role') {
    const roles = [
      {name: 'コピー', chord: demoChord('C')},
      {name: '取り消し', chord: demoChord('Z')},
      {name: '貼り付け', chord: demoChord('V')},
    ];
    return (
      <span className="mock" aria-hidden="true">
        <MockStep n={1}>「ショートカットの編集」で、名前とキーの組を登録します</MockStep>
        <MockWin title="ショートカットの編集">
          {roles.map((r) => (
            <span key={r.name} className="mock-role">
              <b>{r.name}</b>
              <Keycaps chord={r.chord} os={PROFILE_MOD_STYLE} />
            </span>
          ))}
          <span className="mock-add">＋ ショートカットを追加</span>
        </MockWin>
        <MockStep n={2}>右の一覧から、ショートカットをボタンの欄へドラッグします</MockStep>
        <MockWin>
          <span className="mock-dnd">
            <MockAssign device={device} button={button}>
              <span className="mock-select is-focus">
                コピー <span className="mock-caret">▾</span>
              </span>
            </MockAssign>
            <span className="mock-rpane">
              <i>ショートカット</i>
              {roles.map((r, i) => (
                <span key={r.name} className={cx(i === 0 && 'is-on')}>
                  {r.name}
                </span>
              ))}
            </span>
            {/* 運んでいる途中の項目 */}
            <span className="mock-ghost">コピー</span>
          </span>
        </MockWin>
      </span>
    );
  }
  // 直接キー割り当ては、キー割り当ての画面での 1 回の操作だけ
  return (
    <span className="mock" aria-hidden="true">
      <MockStep n={1}>ボタンの欄を押してから、割り当てたいキーを押します</MockStep>
      <MockWin>
        <MockAssign device={device} button={button}>
          <span className="mock-key is-focus">
            <Keycaps chord={demoChord('C')} os={PROFILE_MOD_STYLE} />
          </span>
        </MockAssign>
      </MockWin>
    </span>
  );
}

function AssignPicker({
  value,
  onChange,
  device,
}: {
  /** null は、まだ選んでいない */
  value: AssignMode | null;
  onChange: (v: AssignMode) => void;
  device: DeviceDef;
}) {
  // 操作が 1 回で済む直接キー割り当てを先に、2 段階のショートカット定義をあとに並べる (段階の数は絵の数で見せる)
  const cards: {id: AssignMode; fits: string; body: string}[] = [
    {
      id: 'direct',
      fits: 'すぐ試したい場合向け',
      body: 'ボタンごとにキーを持ちます。同じキーを置いたボタンも、変えるときは 1 つずつ直します。',
    },
    {
      id: 'role',
      fits: 'よく考えて管理したい場合向け',
      body: '同じショートカットを置いたボタンは、定義のキーを 1 か所直せばすべてに反映されます。OS・アプリの標準のショートカットとの重なりも一覧で確かめられます。',
    },
  ];
  return (
    <div className="assign-picker" role="radiogroup" aria-label="割り当て方" onKeyDown={arrowNav}>
      {cards.map((c) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={value === c.id}
          className={cx('mode-card', value === c.id && 'is-on')}
          onClick={() => onChange(c.id)}
        >
          <span className="mode-radio" aria-hidden="true" />
          <span className="mode-title">{ASSIGN_LABEL[c.id]}</span>
          <span className="mode-for">{c.fits}</span>
          <span className="mode-fig">
            <AssignMock mode={c.id} device={device} />
          </span>
          <span className="mode-body">{c.body}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * 組み合わせボタンの説明の絵。デバイスのボタンを、割り当てたキーに見立てた色付きの札で描く。
 * held に組み合わせボタンを渡すと、そのボタンを押した姿にし、ほかのボタンとスティックをまとめて別の色・別の文字にする。
 * 何を割り当てたかまでは読ませない (実際の設定画面にも合わせない)。まとめて切り替わることだけを見せる
 */
function ComboFig({
  device,
  combos,
  plain,
  held,
}: {
  device: DeviceDef;
  combos: string[];
  /** 組み合わせボタンを使わない場合の絵。combos のボタンも、ふつうのボタンとして描く */
  plain?: boolean;
  held?: string;
}) {
  const pad = 14;
  const ext = (c: ControlDef) => (c.type === 'stick' ? c.r : Math.max(c.w, c.h) / 2);
  const top = Math.min(...device.controls.map((c) => c.y - ext(c))) - pad;
  const bottom = Math.max(...device.controls.map((c) => c.y + ext(c))) + pad;
  const heldIdx = held ? combos.indexOf(held) : -1;
  // 札の文字。押していないときは A から、押している間は別の文字にする
  const keys = held ? 'NPQRSTUVWXYZ' : 'ABCDEFGHJKLM';
  // 札の文字は位置の順に振る。使わない場合の絵でも同じボタンが同じ文字になるよう、組み合わせボタンの分はあとに回す
  const buttons = device.controls.filter((c) => c.type === 'button');
  const byPos = (a: ControlDef, b: ControlDef) => a.y - b.y || a.x - b.x;
  const order = [
    ...buttons.filter((c) => !combos.includes(c.id)).sort(byPos),
    ...buttons.filter((c) => combos.includes(c.id)).sort(byPos),
  ].map((c) => c.id);
  return (
    <svg
      className={cx('cfig', heldIdx >= 0 && `is-held layer-c${heldIdx}`)}
      viewBox={`-4 ${top} ${device.body.w + 8} ${bottom - top}`}
      aria-hidden="true"
    >
      <path className="md-body" d={device.body.path} />
      {device.body.over && <path className="md-body" d={device.body.over} />}
      {device.controls.map((c) => {
        if (c.type === 'stick') return <circle key={c.id} className="cfig-key cfig-stick" cx={c.x} cy={c.y} r={c.r} />;
        const ci = combos.indexOf(c.id);
        const r = c.w / 2;
        if (ci >= 0 && !plain) {
          const on = c.id === held;
          return (
            <g key={c.id} className={cx('cfig-combo', `layer-c${ci}`, on && 'is-on')}>
              {on && <circle className="cfig-ring" cx={c.x} cy={c.y} r={r + 7} />}
              <circle className="cfig-combo-body" cx={c.x} cy={c.y} r={r} />
              <text x={c.x} y={c.y + 5} textAnchor="middle">
                {c.label}
              </text>
            </g>
          );
        }
        const ch = keys[order.indexOf(c.id) % keys.length];
        return (
          <g key={c.id}>
            <rect className="cfig-key" x={c.x - r} y={c.y - r} width={r * 2} height={r * 2} rx="7" />
            <text className="cfig-key-text" x={c.x} y={c.y + 5} textAnchor="middle">
              {ch}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** 組み合わせボタンを使うかどうか。使わない場合と使う場合を、それぞれの選択肢の中に同じ大きさの絵で出す */
function ComboUsePicker({
  device,
  value,
  onChange,
}: {
  device: DeviceDef;
  /** null は、まだ選んでいない */
  value: boolean | null;
  onChange: (use: boolean) => void;
}) {
  const combos = defaultCombos(device);
  const held = combos[0];
  const heldName = controlLabel(device, held);
  const card = (use: boolean, title: string, tag: string, figs: ReactNode, body: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={value === use}
      className={cx('mode-card', value === use && 'is-on')}
      onClick={() => onChange(use)}
    >
      <span className="mode-radio" aria-hidden="true" />
      <span className="mode-title">{title}</span>
      <span className="mode-for">{tag}</span>
      <span className="mode-fig cfigs">{figs}</span>
      <span className="mode-body">{body}</span>
    </button>
  );
  return (
    <div className="combo-use">
      <p>
        組み合わせボタンは、<b>押している間だけ、ほかのボタンとスティックの割り当てをまとめて切り替える</b>
        ボタンです。
      </p>
      <div className="assign-picker" role="radiogroup" aria-label="組み合わせボタンを使うか" onKeyDown={arrowNav}>
        {card(
          false,
          '使わない',
          '1 ボタンに 1 キーのみ割り当て',
          <span className="cfig-cell">
            <span className="cfig-cap">いつも同じ割り当て</span>
            <ComboFig device={device} combos={combos} plain />
          </span>,
          '押し方を覚える必要がありません。割り当てたいキーがボタンの数より少なければ、こちらで足ります。',
        )}
        {card(
          true,
          '使う',
          '同時押しで複数パターンを割り当て',
          <>
            <span className="cfig-cell">
              <span className="cfig-cap">押していないとき</span>
              <ComboFig device={device} combos={combos} />
            </span>
            <span className="cfig-cell layer-c0">
              <span className="cfig-cap is-held">
                <b>{heldName}</b> を押している間
              </span>
              <ComboFig device={device} combos={combos} held={held} />
            </span>
          </>,
          'ボタンの数より多くのキーを割り当てたいときにおすすめです。組み合わせボタンにしたボタンは、単体では何も入力しなくなります。',
        )}
      </div>
      <p className="hint">あとから「組み合わせボタンを選び直す」で変えられますが、そのとき一部の割り当ては消えます。</p>
    </div>
  );
}

type WizardStep = 'device' | 'assign' | 'combo-use' | 'combo-pick';

const WIZARD_TITLE: Record<WizardStep, string> = {
  device: '新しいプロファイル 1/3: デバイスを選ぶ',
  assign: '新しいプロファイル 2/3: 割り当て方を選ぶ',
  'combo-use': '新しいプロファイル 3/3: 組み合わせボタンを使うか決める',
  'combo-pick': '新しいプロファイル 3/3: 組み合わせボタンにするボタンを選ぶ',
};

/**
 * 新しいプロファイルを作る。デバイス・割り当て方・組み合わせボタンを、1 つずつ別のダイアログで聞く。
 * 名前は編集画面で、OS はショートカット定義の画面で決める
 */
function NewProfileWizard({onClose, onCreated}: {onClose: () => void; onCreated: () => void}) {
  const {profile} = useApp();
  const [step, setStep] = useState<WizardStep>('device');
  // デバイスは、最初は何も選んでいない状態から選ばせる
  const [deviceId, setDeviceId] = useState<string | null>(null);
  // 割り当て方も、最初は何も選んでいない状態から選ばせる
  const [assign, setAssign] = useState<AssignMode | null>(null);
  const device = deviceId ? getDevice(deviceId) : null;
  // 組み合わせボタンを使うかどうかも、最初は何も選んでいない状態から選ばせる
  const [useCombos, setUseCombos] = useState<boolean | null>(null);
  const [combos, setCombos] = useState<string[]>([]);
  // 図に出すための、割り当てが空のプロファイル
  const blank: Profile | null = useMemo(
    () =>
      deviceId
        ? {
            id: 'new',
            name: '',
            deviceId,
            os: profile.os,
            layout: 'us',
            assign: assign ?? 'role',
            refDefIds: [],
            roles: [],
            combos: [],
            layers: {[BASE]: emptyLayer()},
          }
        : null,
    [deviceId, assign, profile.os],
  );

  // 次のダイアログに替わったら、先頭から読めるようにフォーカスとスクロールを戻す
  const bodyRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef(true);
  useEffect(() => {
    if (firstRef.current) {
      firstRef.current = false;
      return;
    }
    const dlg = bodyRef.current?.closest<HTMLElement>('[role="dialog"]');
    dlg?.focus();
    const scroller = bodyRef.current?.parentElement;
    if (scroller) scroller.scrollTop = 0;
  }, [step]);

  const create = (withCombos: boolean) => {
    if (!deviceId || !assign) return;
    addProfile({deviceId, assign, combos: withCombos ? combos : []});
    onCreated();
  };
  const back: Record<WizardStep, WizardStep | null> = {
    device: null,
    assign: 'device',
    'combo-use': 'assign',
    'combo-pick': 'combo-use',
  };
  const prev = back[step];
  // ここまでに選んだもの
  const chosen = [
    step !== 'device' && device?.name,
    (step === 'combo-use' || step === 'combo-pick') && assign && ASSIGN_SHORT[assign],
  ].filter(Boolean);
  const primary =
    step === 'device'
      ? {label: '次へ: 割り当て方', run: () => setStep('assign'), disabled: !device}
      : step === 'assign'
        ? {label: '次へ: 組み合わせボタン', run: () => setStep('combo-use'), disabled: !assign}
        : step === 'combo-use'
          ? useCombos === false
            ? {label: 'このプロファイルを作る', run: () => create(false), disabled: false}
            : {label: '次へ: ボタンを選ぶ', run: () => setStep('combo-pick'), disabled: useCombos === null}
          : {label: 'このプロファイルを作る', run: () => create(true), disabled: combos.length === 0};
  const hint =
    step === 'device' && !device
      ? 'デバイスを選んでください。'
      : step === 'assign' && !assign
        ? '割り当て方を選んでください。'
        : step === 'combo-use' && useCombos === null
          ? '使うかどうかを選んでください。'
          : step === 'combo-pick' && combos.length === 0
            ? 'ボタンを 1 つ以上選んでください。'
            : chosen.length > 0
              ? `ここまでの選択: ${chosen.join(' ・ ')}`
              : '';

  return (
    <Dialog
      title={WIZARD_TITLE[step]}
      wide
      onClose={onClose}
      footer={
        <>
          <span className="hint">{hint}</span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            やめる
          </button>
          {prev && (
            <button type="button" className="btn" onClick={() => setStep(prev)}>
              戻る
            </button>
          )}
          <button type="button" className="btn btn-primary" disabled={primary.disabled} onClick={primary.run}>
            {primary.label}
          </button>
        </>
      }
    >
      <div className="prof-form wizard" ref={bodyRef} data-step={step}>
        {step === 'device' && (
          <DevicePicker
            value={deviceId}
            onChange={(id) => {
              setDeviceId(id);
              // デバイスを変えたら、そのデバイスの初期の組み合わせボタンに戻す
              setCombos(defaultCombos(getDevice(id)));
            }}
          />
        )}
        {step === 'assign' && device && (
          <>
            <p className="wizard-lead">
              ボタンに何を置くかの方式です。このプロファイル全体に効きます。あとから、編集画面の上にある割り当て方の「変更…」で変換もできます。
            </p>
            <AssignPicker value={assign} onChange={setAssign} device={device} />
          </>
        )}
        {step === 'combo-use' && device && assign && (
          <ComboUsePicker device={device} value={useCombos} onChange={setUseCombos} />
        )}
        {step === 'combo-pick' && device && blank && (
          <ComboPicker profile={blank} device={device} value={combos} onChange={setCombos} />
        )}
      </div>
    </Dialog>
  );
}
