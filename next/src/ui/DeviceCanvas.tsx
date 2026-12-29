// デバイスの絵。各ボタン・スティックから引き出し線を伸ばして、選んでいる押し方 (レイヤー) での割り当てを表示する。
// 編集画面では選択に、確認モードでは仮想デバイスの操作に使う。

import {useId, useMemo, useRef} from 'react';
import type {ButtonDef, ControlDef, DeviceDef, StickDef} from '../model/devices';
import {
  actionText,
  activeGestures,
  activeTilts,
  buttonKind,
  effectiveButton,
  effectiveStick,
  isButtonEmpty,
  layerClass,
  STICK_DIR_ARROW,
  TILT_SHORT,
} from '../model/resolve';
import {setButtonBinding, setStickBinding} from '../model/store';
import {
  BASE,
  layerCombos,
  STICK_DIRS8,
  type Action,
  type LayerId,
  type Profile,
  type StickBinding,
  type StickDir,
} from '../model/types';
import {cx} from './bits';
import {ChordLine} from './ChordInput';
import {ButtonKindSelect, StickKindSelect} from './KindSelect';
import {RoleDrop} from './roleDnd';

/** ラベルの幅。キーを直接割り当てるプロファイルでは、修飾キーとキーを 1 行に並べるので広くする */
const CALLOUT_W_ROLE = 216;
const CALLOUT_W_DIRECT = 264;
const GAP = 58;
const PAD_TOP = 46;
const PAD_BOTTOM = 28;
const ROW_H = 19;
/** 図の中で編集できるときの 1 行の高さ */
const EDIT_ROW_H = 25;

export interface DemoHandlers {
  onButton: (id: string, down: boolean) => void;
  onStick: (id: string, x: number, y: number) => void;
}

/** 図の中で直接書き換えられる入力。回す (ジャイロ) などは詳細のポップアップで編集する */
type Slot = {t: 'press'} | {t: 'dir'; dir: StickDir} | {t: 'cw'} | {t: 'ccw'} | {t: 'spress'};

/** 図の中での編集。onDetail は入りきらない設定のポップアップを開く */
export interface CanvasEdit {
  onDetail: (id: string) => void;
}

interface Row {
  slot?: Slot;
  action?: Action;
  tag?: string;
  text: string;
  sub?: string;
  kind: string;
}

function row(tag: string | undefined, action: Action | undefined, profile: Profile, slot?: Slot): Row {
  const t = actionText(action, profile);
  return {
    slot,
    action,
    tag,
    text: t.title,
    sub: t.sub,
    kind: t.problem ? 'problem' : t.kind,
  };
}

function calloutRows(
  control: ControlDef,
  profile: Profile,
  layerId: LayerId,
  gyro: boolean,
  editable: boolean,
): {rows: Row[]; inherited: boolean} {
  if (control.type === 'button') {
    if (profile.combos.includes(control.id)) {
      return {
        rows: [{text: '組み合わせボタン', kind: 'combo'}],
        inherited: false,
      };
    }
    const {binding, inherited} = effectiveButton(profile, layerId, control.id);
    const kind = buttonKind(binding, gyro);
    if (kind === 'gesture') {
      const gestures = activeGestures(binding);
      return {
        rows: [
          {
            tag: '1回',
            text:
              gestures.length > 0
                ? gestures.map(([dir, a]) => `${TILT_SHORT[dir]} ${actionText(a, profile).title}`).join(' / ')
                : '未設定',
            kind: gestures.length > 0 ? 'tilt' : 'unset',
          },
        ],
        inherited,
      };
    }
    if (kind === 'tilt') {
      const tilts = activeTilts(binding);
      return {
        rows: [
          {
            tag: '連続',
            text:
              tilts.length > 0
                ? tilts.map(([dir, a]) => `${TILT_SHORT[dir]} ${actionText(a, profile).title}`).join(' / ')
                : '未設定',
            kind: tilts.length > 0 ? 'tilt' : 'unset',
          },
        ],
        inherited,
      };
    }
    return {rows: [row(undefined, binding?.press, profile, {t: 'press'})], inherited};
  }
  const {binding: own, inherited} = effectiveStick(profile, layerId, control.id);
  // 編集できる図では、未設定でも 4 方向の欄を出してその場で割り当てられるようにする
  const binding: StickBinding | undefined = own ?? (editable ? {mode: 'direction'} : undefined);
  const rows: Row[] = [];
  if (!binding) rows.push({text: '未設定', kind: 'unset'});
  else if (binding.mode === 'rotate') {
    rows.push(row('↻', binding.cw, profile, {t: 'cw'}), row('↺', binding.ccw, profile, {t: 'ccw'}));
  } else {
    for (const dir of binding.mode === 'direction8' ? STICK_DIRS8 : (['up', 'down', 'left', 'right'] as const))
      rows.push(row(STICK_DIR_ARROW[dir], binding.dirs?.[dir], profile, {t: 'dir', dir}));
  }
  if (binding && control.hasPress) rows.push(row('押込', binding.press, profile, {t: 'spress'}));
  return {rows, inherited};
}

interface Placed {
  control: ControlDef;
  side: 'L' | 'R' | 'B';
  left: number;
  top: number;
  height: number;
  rows: Row[];
  inherited: boolean;
  /** ラベルの高さの中心を合わせたい位置 */
  want: number;
  /** 引き出し線の折れ点 (ラベル側から入力側へ)。最後の点が入力の縁 */
  line: [number, number][];
}

/** ラベルどうしの間隔 */
const STACK_GAP = 8;
/** 引き出し線を通す段の間隔 */
const LANE = 12;
/** 下に並べたラベルの下に、消えていくグリップを見せる長さ */
const GRIP_TAIL = 44;

/**
 * 縦に並べるラベルの位置を決める。それぞれの中心を want に合わせたいが、重ならないようにずらす。
 * 重なるものはひとかたまりにして、かたまり全体のずれが上下に均等になる位置に置く
 * (下にだけ押し出すと、後ろのラベルほど入力から離れて線が斜めに長くなる)
 */
function stack(items: Placed[], limit = Infinity) {
  items.sort((a, b) => a.want - b.want);
  type Block = {items: Placed[]; top: number};
  const blocks: Block[] = [];
  const settle = (b: Block) => {
    // 各ラベルが「かたまりの先頭をここに置いてほしい」と思う位置の平均
    let offset = 0;
    let sum = 0;
    for (const it of b.items) {
      sum += it.want - it.height / 2 - offset;
      offset += it.height + STACK_GAP;
    }
    b.top = sum / b.items.length;
  };
  const size = (b: Block) => b.items.reduce((h, it) => h + it.height + STACK_GAP, 0);
  for (const it of items) {
    const block: Block = {items: [it], top: it.want - it.height / 2};
    blocks.push(block);
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1];
      const prev = blocks[blocks.length - 2];
      if (prev.top + size(prev) <= last.top) break;
      prev.items.push(...last.items);
      blocks.pop();
      settle(prev);
    }
  }
  // 図の上にはみ出さないようにしながら、上から順に置く
  let cursor = 6;
  for (const b of blocks) {
    let top = Math.max(cursor, b.top);
    for (const it of b.items) {
      it.top = top;
      top += it.height + STACK_GAP;
    }
    cursor = top;
  }
  // 下の限り (下に並べるラベルの上) を越えた分は、上へ詰める。上にも入りきらなければ、上から詰め直して下へはみ出させる
  let lim = limit;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.top + it.height > lim) it.top = lim - it.height;
    lim = it.top - STACK_GAP;
  }
  let top = 6;
  for (const it of items) {
    if (it.top < top) it.top = top;
    top = it.top + it.height + STACK_GAP;
  }
  return top - STACK_GAP;
}

export function DeviceCanvas({
  profile,
  device,
  layerId,
  selectedId,
  onSelect,
  picking = false,
  edit,
  demo,
  pressed,
  stickPos,
}: {
  /** 渡すと、引き出し線の先のラベルの中で割り当てを書き換えられる */
  edit?: CanvasEdit;
  profile: Profile;
  device: DeviceDef;
  layerId: LayerId;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** 組み合わせボタンにするボタンを選んでいる最中 */
  picking?: boolean;
  demo?: DemoHandlers;
  pressed?: Set<string>;
  stickPos?: Record<string, {x: number; y: number}>;
}) {
  const CALLOUT_W = profile.assign === 'direct' ? CALLOUT_W_DIRECT : CALLOUT_W_ROLE;
  // 編集できる図では、スティックの方向も 1 行に 1 つずつ並べる
  // (2 つずつ並べると、ショートカットの名前が数文字しか見えず、キーの入力欄も入らない)
  const pairDirs = !edit;
  const layout = useMemo(() => {
    const hasL = device.controls.some((c) => c.callout === 'L');
    const hasR = device.controls.some((c) => c.callout === 'R');
    const below = device.controls.filter((c) => c.callout === 'B');
    const bx = hasL ? CALLOUT_W + GAP : 28;
    const by = PAD_TOP;
    let width = bx + device.body.w + (hasR ? GAP + CALLOUT_W : 28);
    // 入力の半径。スティックは、まわりの矢印の分も線をよける
    const half = (c: ControlDef) => (c.type === 'stick' ? c.r : c.w / 2);
    const reach = (c: ControlDef) => (c.type === 'stick' ? c.r + 10 : c.w / 2);
    const minLeft = Math.min(...device.controls.map((c) => c.x - reach(c)));
    const maxRight = Math.max(...device.controls.map((c) => c.x + reach(c)));
    const maxBottom = Math.max(...device.controls.map((c) => c.y + reach(c)));
    const headH = edit ? 36 : 30;
    const make = (control: ControlDef, side: Placed['side']): Placed => {
      const {rows, inherited} = calloutRows(control, profile, layerId, device.gyro, !!edit);
      // スティックの方向は 2 つずつ 1 行にまとめて表示する
      const lines = pairDirs && control.type === 'stick' && rows.length >= 4 ? Math.ceil(rows.length / 2) : rows.length;
      return {
        control,
        side,
        rows,
        inherited,
        height: headH + lines * (edit ? EDIT_ROW_H : ROW_H),
        left: 0,
        top: 0,
        want: by + control.y,
        line: [],
      };
    };

    const placed: Placed[] = [];
    // 下にラベルを置く機種では、ラベルを入力の並ぶ部分のすぐ下 (グリップの上) に重ねる。
    // グリップは薄く描き、ラベルの下で消えていくようにして、図の高さを抑える
    const grip = below.length > 0 ? device.body.grip : undefined;
    const gripY = below.length === 0 ? null : grip ? by + grip.from : by + maxBottom + 6;
    let height = gripY === null ? by + device.body.h + PAD_BOTTOM : 0;
    let fade: [number, number] | null = null;

    // ---- 下に並べるラベル (横の位置と、線を通す段) ----
    const row = below.map((c) => make(c, 'B')).sort((a, b) => a.control.x - b.control.x);
    const rowW = row.length * CALLOUT_W + Math.max(0, row.length - 1) * 10;
    width = Math.max(width, rowW);
    const rowLeft = Math.max(0, Math.min(width - rowW, bx + device.body.w / 2 - rowW / 2));
    row.forEach((it, i) => (it.left = rowLeft + i * (CALLOUT_W + 10)));
    // 線は、入力から真下に下り、段で横に走り、ラベルの上へ下りる。
    // 遠いラベルへ行く線ほど上の段を通すと、線どうしが交わらない
    const rowCx = (it: Placed) => it.left + CALLOUT_W / 2;
    const rowTx = (it: Placed) => bx + it.control.x;
    const rowLane = new Map<Placed, number>();
    const toLeft = row.filter((it) => rowCx(it) < rowTx(it)).sort((a, b) => rowCx(a) - rowCx(b));
    const toRight = row.filter((it) => rowCx(it) >= rowTx(it)).sort((a, b) => rowCx(b) - rowCx(a));
    toLeft.forEach((it, k) => rowLane.set(it, k));
    toRight.forEach((it, k) => rowLane.set(it, k));
    const laneSpan = (Math.max(toLeft.length, toRight.length, 1) - 1) * LANE;
    let laneTop = (gripY ?? 0) + 12;

    // ---- 左右に並べるラベル ----
    for (const side of ['L', 'R'] as const) {
      const items = device.controls.filter((c) => c.callout === side).map((c) => make(c, side));
      const left = side === 'L' ? 0 : width - CALLOUT_W;
      // 線を上から出す入力は、入力の上に段を取って、そこから横へ出す。
      // ラベルから遠い入力ほど上の段を通すと、線どうしが交わらない
      const tops = items
        .filter((it) => it.control.type === 'button' && it.control.lead === 'top')
        .sort((a, b) => (side === 'L' ? a.control.x - b.control.x : b.control.x - a.control.x));
      const firstLane = by + Math.min(...tops.map((it) => it.control.y - half(it.control))) - LANE;
      const laneOf = new Map<Placed, number>();
      tops.forEach((it, k) => {
        laneOf.set(it, firstLane - k * LANE);
        it.want = firstLane - k * LANE;
      });
      // 下に並べるラベルと横の位置が重なる側は、下へ行く線の段より上に収める。収まらなければ、段と下のラベルのほうを下げる
      const overRow = row.length > 0 && left < rowLeft + rowW && left + CALLOUT_W > rowLeft;
      const bottom = stack(items, overRow ? laneTop - 8 : Infinity);
      if (overRow) laneTop = Math.max(laneTop, bottom + 8);
      height = Math.max(height, bottom + 10);
      for (const it of items) {
        it.left = left;
        const c = it.control;
        const ex = side === 'L' ? CALLOUT_W : width - CALLOUT_W;
        const ey = it.top + headH / 2;
        const elbow = ex + (side === 'L' ? 18 : -18);
        const lane = laneOf.get(it);
        if (lane !== undefined) {
          it.line = [
            [ex, ey],
            [elbow, ey],
            [bx + c.x, lane],
            [bx + c.x, by + c.y - half(c)],
          ];
        } else {
          // 横から引く線は、入力の並びの外から水平に入れる (斜めに入れると、手前の入力を通ることがある)
          const land = side === 'L' ? bx + minLeft - 12 : bx + maxRight + 12;
          it.line = [
            [ex, ey],
            [elbow, ey],
            [land, by + c.y],
            [bx + c.x + (side === 'L' ? -half(c) : half(c)), by + c.y],
          ];
        }
      }
      placed.push(...items);
    }
    // ---- 下に並べるラベル (縦の位置と線) ----
    if (row.length > 0) {
      const rowTop = laneTop + laneSpan + 16;
      for (const it of row) {
        it.top = rowTop;
        const y = laneTop + (rowLane.get(it) ?? 0) * LANE;
        it.line = [
          [rowCx(it), rowTop],
          [rowCx(it), y],
          [rowTx(it), y],
          [rowTx(it), by + it.control.y + half(it.control)],
        ];
      }
      const rowBottom = rowTop + Math.max(...row.map((it) => it.height));
      height = Math.max(height, rowBottom + (grip ? GRIP_TAIL : 10));
      fade = [rowBottom, rowBottom + GRIP_TAIL];
      placed.push(...row);
    }
    return {bx, by, width, height, placed, grip, fade};
  }, [device, profile, layerId, edit, CALLOUT_W, pairDirs]);

  const {bx, by, width, height, placed, grip, fade} = layout;
  const fadeId = useId();
  const triggers = layerCombos(layerId);
  const interactive = !!onSelect || !!demo;

  const select = (id: string) => onSelect?.(id);
  const canPick = (c: ControlDef) => c.type === 'button' && !profile.combos.includes(c.id);

  const buttonProps = (c: ButtonDef) => {
    if (demo) {
      return {
        onPointerDown: (e: React.PointerEvent) => {
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          demo.onButton(c.id, true);
        },
        onPointerUp: () => demo.onButton(c.id, false),
        onPointerCancel: () => demo.onButton(c.id, false),
        // キーボードでも押せるようにする (Enter / Space を押している間 = ボタンを押している間)
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (!e.repeat) demo.onButton(c.id, true);
        },
        onKeyUp: (e: React.KeyboardEvent) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          demo.onButton(c.id, false);
        },
        // キーを押したままフォーカスが移ると keyup が届かないので、ここで離す
        onBlur: () => demo.onButton(c.id, false),
      };
    }
    return {
      onClick: () => (!picking || canPick(c)) && select(c.id),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          select(c.id);
        }
      },
    };
  };

  const renderButton = (c: ButtonDef) => {
    const isCombo = profile.combos.includes(c.id);
    const comboIdx = profile.combos.indexOf(c.id);
    const {binding, inherited} = effectiveButton(profile, layerId, c.id);
    const empty = !isCombo && isButtonEmpty(binding);
    const cls = cx(
      'ctl',
      'ctl-button',
      isCombo && `ctl-combo layer-c${comboIdx}`,
      isCombo && triggers.includes(c.id) && 'is-trigger',
      empty && 'is-empty',
      inherited && 'is-inherited',
      selectedId === c.id && 'is-selected',
      pressed?.has(c.id) && 'is-pressed',
      picking && (canPick(c) ? 'is-pickable' : 'is-dimmed'),
    );
    const x = bx + c.x - c.w / 2;
    const y = by + c.y - c.h / 2;
    const text = actionText(binding?.press, profile);
    // 図のボタンそのものにも、右の一覧からショートカットを落とせる (押したときの割り当てになる)
    const onRole =
      edit && profile.assign === 'role' && !isCombo && buttonKind(binding, device.gyro) === 'press'
        ? (roleId: string) => writeSlot(profile, layerId, c, {t: 'press'}, {kind: 'role', roleId})
        : undefined;
    return (
      <RoleDrop
        tag="g"
        onRole={onRole}
        key={c.id}
        className={cls}
        tabIndex={interactive ? 0 : undefined}
        role={interactive ? 'button' : undefined}
        aria-label={`${c.label} ${c.hint}`}
        aria-pressed={demo ? pressed?.has(c.id) : selectedId === c.id}
        {...buttonProps(c)}
      >
        {c.shape === 'round' ? (
          <circle className="ctl-shape" cx={bx + c.x} cy={by + c.y} r={c.w / 2} />
        ) : (
          <rect className="ctl-shape" x={x} y={y} width={c.w} height={c.h} rx={c.behind ? 12 : 9} />
        )}
        {c.callout === 'on' ? (
          <>
            <text className="ctl-ref ctl-ref-corner" x={x + 7} y={y + 13}>
              {c.label}
            </text>
            <foreignObject x={x + 4} y={y + 16} width={c.w - 8} height={c.h - 20}>
              <div className={cx('onkey', `onkey-${isCombo ? 'combo' : text.kind}`)}>
                {isCombo ? '組み合わせ' : text.kind === 'unset' ? '' : text.title}
              </div>
            </foreignObject>
          </>
        ) : (
          <text
            className="ctl-ref"
            x={bx + c.x}
            y={by + c.y + (c.behind ? -4 : 0)}
            dominantBaseline="central"
            textAnchor="middle"
          >
            {c.label}
          </text>
        )}
      </RoleDrop>
    );
  };

  const renderStick = (c: StickDef) => {
    const {binding, inherited} = effectiveStick(profile, layerId, c.id);
    const pos = stickPos?.[c.id] ?? {x: 0, y: 0};
    const cxp = bx + c.x;
    const cyp = by + c.y;
    const travel = c.r * 0.36;
    return (
      <StickControl
        key={c.id}
        control={c}
        cx={cxp}
        cy={cyp}
        knobX={cxp + pos.x * travel}
        knobY={cyp + pos.y * travel}
        mode={binding?.mode === 'rotate' ? 'rotate' : binding ? 'direction' : undefined}
        className={cx(
          'ctl',
          'ctl-stick',
          !binding && 'is-empty',
          inherited && 'is-inherited',
          selectedId === c.id && 'is-selected',
          picking && 'is-dimmed',
          (pos.x !== 0 || pos.y !== 0 || pressed?.has(c.id)) && 'is-pressed',
        )}
        interactive={interactive}
        selected={selectedId === c.id}
        onSelect={() => !picking && select(c.id)}
        demo={demo}
      />
    );
  };

  return (
    <div className="canvas-scroll">
      <svg
        className={cx('canvas', layerClass(profile, layerId), demo && 'is-demo')}
        viewBox={`0 0 ${width} ${height}`}
        style={{maxWidth: width, minWidth: Math.min(width, 620)}}
        role="group"
        aria-label={`${device.name} の図`}
      >
        {device.controls.filter((c): c is ButtonDef => c.type === 'button' && !!c.behind).map(renderButton)}
        {grip && fade ? (
          <>
            {/* ラベルを重ねるグリップは薄く描き、ラベルの下で消えていくようにする */}
            <defs>
              <linearGradient id={`${fadeId}g`} gradientUnits="userSpaceOnUse" x1="0" y1={fade[0]} x2="0" y2={fade[1]}>
                <stop offset="0" stopColor="#fff" />
                <stop offset="1" stopColor="#000" />
              </linearGradient>
              <mask id={`${fadeId}m`} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height}>
                <rect x="0" y="0" width={width} height={height} fill={`url(#${fadeId}g)`} />
              </mask>
            </defs>
            <g mask={`url(#${fadeId}m)`}>
              <path className="body body-grip" d={grip.path} transform={`translate(${bx} ${by})`} />
            </g>
            <path className="body" d={grip.rest} transform={`translate(${bx} ${by})`} />
          </>
        ) : (
          <path className="body" d={device.body.path} transform={`translate(${bx} ${by})`} />
        )}
        {device.body.over && <path className="body" d={device.body.over} transform={`translate(${bx} ${by})`} />}
        {device.gyro && !fade && (
          <g className="imu" transform={`translate(${bx + device.body.w / 2} ${by + device.body.h - 22})`}>
            <rect x="-15" y="-8" width="30" height="16" rx="3" />
            <text textAnchor="middle" dominantBaseline="central">
              IMU
            </text>
          </g>
        )}
        {/* 引き出し線。本体の外形より上、ボタンより下に描いて、ボタンの縁まで届かせる */}
        {placed.map((p) => {
          const [tx, ty] = p.line[p.line.length - 1];
          return (
            <g key={p.control.id} className={cx('leader', selectedId === p.control.id && 'is-selected')}>
              <polyline points={p.line.map((pt) => pt.join(',')).join(' ')} />
              <circle cx={tx} cy={ty} r="2.6" />
            </g>
          );
        })}

        {device.controls.map((c) => (c.type === 'stick' ? renderStick(c) : c.behind ? null : renderButton(c)))}

        {/* 引き出し線の先のラベル */}
        {placed.map((p) => {
          const c = p.control;
          const isCombo = c.type === 'button' && profile.combos.includes(c.id);
          const merged = pairDirs && c.type === 'stick' && p.rows.length >= 4;
          const editable = !!edit && !isCombo;
          const cls = cx(
            'callout',
            `callout-${p.side}`,
            editable && 'is-edit',
            selectedId === c.id && 'is-selected',
            p.inherited && 'is-inherited',
            isCombo && `is-combo layer-c${profile.combos.indexOf(c.id)}`,
            picking && (canPick(c) ? 'is-pickable' : 'is-dimmed'),
          );
          // ショートカットを割り当てるプロファイルでは、右の一覧から欄へ落として割り当てられる
          const dropRole = (slot: Slot) =>
            editable && profile.assign === 'role'
              ? (roleId: string) => writeSlot(profile, layerId, c, slot, {kind: 'role', roleId})
              : undefined;
          // 欄が 1 つだけの入力 (ふつうのボタン) は、ラベルのどこに落としてもその欄に入る
          const only = p.rows.length === 1 ? p.rows[0].slot : undefined;
          const cell = (r: Row, i: number) =>
            editable && r.slot && profile.assign === 'direct' ? (
              <DirectRowEdit
                key={i}
                r={r}
                profile={profile}
                label={`${c.label} ${r.tag ?? ''}`.trim()}
                onChange={(action) => writeSlot(profile, layerId, c, r.slot!, action)}
              />
            ) : editable && r.slot ? (
              <RowEdit
                key={i}
                r={r}
                profile={profile}
                label={`${c.label} ${r.tag ?? ''}`}
                onChange={(action) => writeSlot(profile, layerId, c, r.slot!, action)}
                onDetail={() => edit.onDetail(c.id)}
                onRole={dropRole(r.slot)}
              />
            ) : editable ? (
              <button key={i} type="button" className="rt-open" onClick={() => edit.onDetail(c.id)}>
                <RowText r={r} />
              </button>
            ) : (
              <RowText key={i} r={r} />
            );
          const pairs: Row[][] = [];
          if (merged) for (let i = 0; i < p.rows.length; i += 2) pairs.push(p.rows.slice(i, i + 2));
          const body = (
            <>
              <span className="callout-head">
                <b>{c.label}</b>
                {p.inherited && layerId !== BASE && <i>通常と同じ</i>}
                {editable &&
                  (c.type === 'stick' ? (
                    <StickKindSelect control={c} layerId={layerId} compact />
                  ) : (
                    <ButtonKindSelect control={c} layerId={layerId} compact />
                  ))}
                {editable && (
                  <button
                    type="button"
                    className="callout-more"
                    aria-label={`${c.label} の詳しい設定`}
                    onClick={() => edit.onDetail(c.id)}
                  >
                    詳細
                  </button>
                )}
              </span>
              {merged
                ? pairs.map((pair, i) => (
                    <span className="callout-row callout-pair" key={i}>
                      {pair.map((r, j) => cell(r, j))}
                    </span>
                  ))
                : p.rows.map((r, i) => (
                    <span className="callout-row" key={i}>
                      {cell(r, 0)}
                    </span>
                  ))}
            </>
          );
          return (
            <foreignObject key={c.id} x={p.left} y={p.top} width={CALLOUT_W} height={p.height}>
              {edit ? (
                <RoleDrop className={cls} data-callout={c.id} onRole={only && dropRole(only)}>
                  {body}
                </RoleDrop>
              ) : (
                <button
                  type="button"
                  tabIndex={-1}
                  className={cls}
                  data-callout={c.id}
                  onClick={() => !demo && (!picking || canPick(c)) && select(c.id)}
                >
                  {body}
                </button>
              )}
            </foreignObject>
          );
        })}
      </svg>
    </div>
  );
}

/** 図の中の 1 つの入力を書き換える */
function writeSlot(profile: Profile, layerId: LayerId, control: ControlDef, slot: Slot, action: Action | undefined) {
  if (control.type === 'button') {
    const own = profile.layers[layerId]?.buttons[control.id];
    setButtonBinding(layerId, control.id, {...own, press: action});
    return;
  }
  const b: StickBinding = profile.layers[layerId]?.sticks[control.id] ?? {mode: 'direction'};
  if (slot.t === 'dir') setStickBinding(layerId, control.id, {...b, dirs: {...b.dirs, [slot.dir]: action}});
  else if (slot.t === 'cw') setStickBinding(layerId, control.id, {...b, cw: action});
  else if (slot.t === 'ccw') setStickBinding(layerId, control.id, {...b, ccw: action});
  else setStickBinding(layerId, control.id, {...b, press: action});
}

/** ラベルの中の編集欄 (ショートカットを割り当てるプロファイル)。ショートカットを選択欄から選ぶ */
function RowEdit({
  r,
  profile,
  label,
  onChange,
  onDetail,
  onRole,
}: {
  r: Row;
  profile: Profile;
  label: string;
  onChange: (action: Action | undefined) => void;
  onDetail: () => void;
  /** 右の一覧からショートカットを落とされたとき */
  onRole?: (roleId: string) => void;
}) {
  const a = r.action;
  const known = a?.kind === 'role' && profile.roles.some((x) => x.id === a.roleId);
  const value = known && a?.kind === 'role' ? a.roleId : a ? '__keep' : '';
  return (
    <RoleDrop tag="label" className={cx('rt rt-edit', `rt-${r.kind}`)} onRole={onRole}>
      {r.tag && <em>{r.tag}</em>}
      <select
        aria-label={`${label} の割り当て`}
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          if (v === '__detail') onDetail();
          else if (v === '') onChange(undefined);
          else if (v !== '__keep') onChange({kind: 'role', roleId: v});
        }}
      >
        <option value="">未設定</option>
        {value === '__keep' && <option value="__keep">{r.text}</option>}
        {profile.roles.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name || '(名前なし)'}
          </option>
        ))}
        <option value="__detail">新しく作る・詳しく設定…</option>
      </select>
    </RoleDrop>
  );
}

/**
 * ラベルの中の編集欄 (キーを直接割り当てるプロファイル)。
 * 修飾キーは小さいキーを押してオン / オフし、キーは選択欄から選ぶ。
 * 右端のキーボードのボタンを押すと、実際にキーを押して割り当てる入力に切り替わる
 */
function DirectRowEdit({
  r,
  profile,
  label,
  onChange,
}: {
  r: Row;
  profile: Profile;
  label: string;
  onChange: (action: Action | undefined) => void;
}) {
  const a = r.action;
  return (
    <span className="rt rt-direct">
      {r.tag && <em>{r.tag}</em>}
      <ChordLine
        compact
        chord={a?.kind === 'chord' ? a.chord : null}
        onChange={(chord) => onChange(chord ? {kind: 'chord', chord} : undefined)}
        layout={profile.layout}
        label={label}
        // キー以外 (「何もしない」など) が入っているときは、選択欄にそのまま出しておく
        keep={a && a.kind !== 'chord' ? r.text : undefined}
        clearText="割り当てを消す"
      />
    </span>
  );
}

function RowText({r}: {r: Row}) {
  return (
    <span className={cx('rt', `rt-${r.kind}`)}>
      {r.tag && <em>{r.tag}</em>}
      <span className="rt-main">{r.text}</span>
      {r.sub && <span className="rt-sub">{r.sub}</span>}
    </span>
  );
}

function StickControl({
  control,
  cx: x,
  cy: y,
  knobX,
  knobY,
  mode,
  className,
  interactive,
  selected,
  onSelect,
  demo,
}: {
  control: StickDef;
  cx: number;
  cy: number;
  knobX: number;
  knobY: number;
  mode: 'direction' | 'rotate' | undefined;
  className: string;
  interactive: boolean;
  selected: boolean;
  onSelect: () => void;
  demo?: DemoHandlers;
}) {
  const dragging = useRef(false);
  const r = control.r;

  const move = (e: React.PointerEvent<SVGGElement>) => {
    if (!demo || !dragging.current) return;
    const svg = e.currentTarget.ownerSVGElement;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    let dx = (pt.x - x) / (r * 0.8);
    let dy = (pt.y - y) / (r * 0.8);
    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
    }
    demo.onStick(control.id, dx, dy);
  };
  const release = () => {
    if (!demo || !dragging.current) return;
    dragging.current = false;
    demo.onStick(control.id, 0, 0);
  };

  const handlers = demo
    ? {
        onPointerDown: (e: React.PointerEvent<SVGGElement>) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragging.current = true;
          move(e);
        },
        onPointerMove: move,
        onPointerUp: release,
        onPointerCancel: release,
      }
    : {
        onClick: onSelect,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect();
          }
        },
      };

  const a = r + 9;
  return (
    <g
      className={className}
      tabIndex={interactive ? 0 : undefined}
      role={interactive ? 'button' : undefined}
      aria-label={`${control.label} ${control.hint}`}
      aria-pressed={demo ? undefined : selected}
      {...handlers}
    >
      <circle className="ctl-shape" cx={x} cy={y} r={r} />
      {mode === 'rotate' ? (
        <g className="stick-marks">
          <path d={`M${x - a * 0.7},${y - a * 0.71} A${a},${a} 0 0 1 ${x + a * 0.7},${y - a * 0.71}`} />
          <path d={`M${x + a * 0.7},${y - a * 0.71} l-7,-1.5 M${x + a * 0.7},${y - a * 0.71} l-2.5,-7`} />
          <path d={`M${x + a * 0.7},${y + a * 0.71} A${a},${a} 0 0 1 ${x - a * 0.7},${y + a * 0.71}`} />
          <path d={`M${x - a * 0.7},${y + a * 0.71} l7,1.5 M${x - a * 0.7},${y + a * 0.71} l2.5,7`} />
        </g>
      ) : (
        <g className="stick-marks stick-marks-dir">
          <path d={`M${x},${y - r + 5} l-5,7 h10z`} />
          <path d={`M${x},${y + r - 5} l-5,-7 h10z`} />
          <path d={`M${x - r + 5},${y} l7,-5 v10z`} />
          <path d={`M${x + r - 5},${y} l-7,-5 v10z`} />
        </g>
      )}
      <circle className="stick-knob" cx={knobX} cy={knobY} r={r * 0.56} />
      <text
        className="ctl-ref"
        x={knobX}
        y={knobY}
        dominantBaseline="central"
        textAnchor="middle"
        // 長い名前 (「スティック」など) はノブに収まるよう縮める
        textLength={control.label.length > 3 ? r * 0.95 : undefined}
        lengthAdjust="spacingAndGlyphs"
      >
        {control.label}
      </text>
    </g>
  );
}
