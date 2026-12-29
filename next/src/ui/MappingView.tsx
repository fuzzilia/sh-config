// キー割り当ての画面: 組み合わせボタンの押し方の選択 + デバイスの図 (またはリスト)。
// 図でもリストでも、その場で割り当て、入りきらない設定はポップアップで編集する。
// ショートカットを割り当てるプロファイルでは、右ペインにショートカットの一覧を出し、そこからドラッグして割り当てる。
// 組み合わせボタンはここでは変えられず、「選び直す」のダイアログで決める

import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {controlLabel} from '../model/devices';
import {formatChord, PROFILE_MOD_STYLE} from '../model/keys';
import {layerAssignCount, layerExists, layerIds, layerName, roleUseCounts} from '../model/resolve';
import {BASE, layerCombos, type LayerId} from '../model/types';
import {arrowNav, cx, Icon, Keycaps, Segmented} from './bits';
import {ComboDialog} from './ComboDialog';
import {useApp} from './context';
import {DeviceCanvas} from './DeviceCanvas';
import {Inspector} from './Inspector';
import {KeyList} from './KeyList';
import {HelpButton} from './Help';
import {moveRole} from '../model/store';
import {roleDragProps, useRoleReorder} from './roleDnd';
import {RolesView} from './RolesView';

export interface MapUi {
  layerId: LayerId;
  selectedId: string | null;
}

/** 図とリストのどちらで割り当てるか。ブラウザに覚えておく (プロファイルのデータとは別。書き出しには含めない) */
type MapViewKind = 'figure' | 'list';
const VIEW_KEY = 'sh-config-next/ui/map-view';

function loadViewKind(): MapViewKind {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'figure';
  } catch {
    return 'figure';
  }
}

function saveViewKind(kind: MapViewKind) {
  try {
    localStorage.setItem(VIEW_KEY, kind);
  } catch {
    // 覚えておけなくても切り替えはできる
  }
}

/**
 * 押し方を表すアイコン。組み合わせボタンを常に同じ順 (組み合わせボタンにした順) で並べ、
 * 名前は常に出し、押しているものだけ下のランプを点ける。色は補助で、名前と位置だけでも読める
 */
function ComboIcon({layerId, size = 'md'}: {layerId: LayerId; size?: 'md' | 'lg'}) {
  const {profile, device} = useApp();
  const held = layerCombos(layerId);
  if (profile.combos.length === 0) return <span className="combo-none">通常</span>;
  return (
    <span className={cx('combo-icon', size === 'lg' && 'is-lg')} aria-hidden="true">
      {profile.combos.map((id, i) => (
        <span key={id} className={cx('combo-col', `layer-c${i}`, held.includes(id) && 'is-on')}>
          <b>{controlLabel(device, id)}</b>
          <i />
        </span>
      ))}
    </span>
  );
}

/** 選んでいる押し方の説明文 */
/** 図に入りきらない設定を、選んだ入力のラベルの横に出すポップアップ */
function DetailPopup({
  controlId,
  layerId,
  onClose,
  onOpenLayer,
}: {
  controlId: string;
  layerId: LayerId;
  onClose: () => void;
  onOpenLayer: (id: LayerId) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{left: number; top: number} | null>(null);

  useLayoutEffect(() => {
    const anchor = document.querySelector(`[data-callout="${CSS.escape(controlId)}"]`)?.getBoundingClientRect();
    const w = Math.min(400, window.innerWidth - 16);
    let left = (window.innerWidth - w) / 2;
    let top = 80;
    if (anchor) {
      // ラベルが左側なら右隣、右側なら左隣に出す
      left = anchor.left < window.innerWidth / 2 ? anchor.right + 10 : anchor.left - 10 - w;
      top = Math.min(anchor.top, window.innerHeight - 560);
    }
    setPos({
      left: Math.max(8, Math.min(left, window.innerWidth - w - 8)),
      top: Math.max(8, top),
    });
    ref.current?.focus();
  }, [controlId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target as HTMLElement | null)?.closest('[data-capturing]')) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="pop-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className="pop"
        role="dialog"
        aria-label="詳しい設定"
        tabIndex={-1}
        style={
          pos ? {left: pos.left, top: pos.top, maxHeight: window.innerHeight - pos.top - 8} : {visibility: 'hidden'}
        }
      >
        <button type="button" className="btn btn-ghost btn-icon pop-close" onClick={onClose} aria-label="閉じる">
          <Icon name="x" />
        </button>
        <Inspector controlId={controlId} layerId={layerId} onOpenLayer={onOpenLayer} bare />
      </div>
    </div>
  );
}

export function MappingView({
  ui,
  setUi,
  onOpenDefs,
}: {
  ui: MapUi;
  setUi: (ui: MapUi) => void;
  /** 標準のショートカット定義の修正を開く */
  onOpenDefs: () => void;
}) {
  const {profile, device} = useApp();
  const [comboOpen, setComboOpen] = useState(false);
  // ショートカットの編集画面を重ねて出しているか
  const [rolesOpen, setRolesOpen] = useState(false);
  const hasRoles = profile.assign === 'role';
  const [viewKind, setViewKind] = useState<MapViewKind>(loadViewKind);
  const layerId = layerExists(profile, ui.layerId) ? ui.layerId : BASE;
  const selectedId = device.controls.some((c) => c.id === ui.selectedId) ? ui.selectedId : null;
  const ids = layerIds(profile);
  const counts = useMemo(
    () => new Map(layerIds(profile).map((id) => [id, layerAssignCount(profile, id, device)])),
    [profile, device],
  );

  useEffect(() => {
    if (layerId !== ui.layerId || selectedId !== ui.selectedId) setUi({layerId, selectedId});
  }, [layerId, selectedId, ui, setUi]);

  const changeViewKind = (kind: MapViewKind) => {
    setViewKind(kind);
    saveViewKind(kind);
    setUi({layerId, selectedId: null});
  };

  const openLayer = (id: LayerId) => {
    // 組み合わせボタン自身を選んだままその押し方に入ると編集対象が無いので、選択を外す
    setUi({layerId: id, selectedId: selectedId && layerCombos(id).includes(selectedId) ? null : selectedId});
  };

  // 組み合わせボタンは選べない (変えるときは「選び直す」から)
  const openDetail = (id: string) => {
    if (!profile.combos.includes(id)) setUi({layerId, selectedId: id});
  };
  const closeDetail = () => setUi({layerId, selectedId: null});
  const figure = viewKind === 'figure';

  return (
    <div className={cx('map', hasRoles && 'has-roles')}>
      <div className="map-main">
        <div className="layerbar">
          <span className="layerbar-label" id="layer-select-label">
            組み合わせボタンの押し方
          </span>
          <div className="layer-tabs">
            <div className="layer-tablist" role="radiogroup" aria-labelledby="layer-select-label" onKeyDown={arrowNav}>
              {ids.map((id) => {
                const n = counts.get(id) ?? 0;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={layerId === id}
                    aria-label={`${layerName(profile, id)}、割り当て ${n} 件`}
                    title={layerName(profile, id)}
                    className={cx('layer-tab', layerId === id && 'is-on')}
                    onClick={() => openLayer(id)}
                  >
                    <ComboIcon layerId={id} />
                    <span className={cx('layer-count', n === 0 && 'is-zero')}>{n}</span>
                  </button>
                );
              })}
            </div>
            <button type="button" className="btn btn-sm layer-reselect" onClick={() => setComboOpen(true)}>
              組み合わせボタンを選び直す…
            </button>
          </div>
        </div>

        <div className="assign">
          <div className="assign-head">
            <span className="layerbar-label">ボタンとスティックの割り当て</span>
            <span className="view-switch">
              <span className="view-switch-label">表示</span>
              <Segmented
                label="割り当ての表示"
                view
                value={viewKind}
                onChange={changeViewKind}
                options={[
                  {value: 'figure', label: '図で割り当て'},
                  {value: 'list', label: 'リストで割り当て'},
                ]}
              />
            </span>
            <span className="assign-help">
              使い方 <AssignHelp figure={figure} direct={!hasRoles} />
            </span>
          </div>
          {figure ? (
            <div className="sheet">
              <DeviceCanvas
                profile={profile}
                device={device}
                layerId={layerId}
                selectedId={selectedId}
                onSelect={openDetail}
                edit={{onDetail: openDetail}}
              />
            </div>
          ) : (
            <KeyList
              layerId={layerId}
              selectedId={selectedId}
              onSelect={openDetail}
              picking={false}
              onPick={() => {}}
            />
          )}
        </div>
      </div>
      {/* 図でもリストでも、入りきらない設定はポップアップで編集する (横に並べる編集欄は持たない) */}
      {selectedId && (
        <DetailPopup
          key={selectedId}
          controlId={selectedId}
          layerId={layerId}
          onClose={closeDetail}
          onOpenLayer={(id) => setUi({layerId: id, selectedId: null})}
        />
      )}
      {hasRoles && <RolePane onEdit={() => setRolesOpen(true)} />}
      {hasRoles && rolesOpen && <RolesDrawer onClose={() => setRolesOpen(false)} onOpenDefs={onOpenDefs} />}
      {comboOpen && <ComboDialog onClose={() => setComboOpen(false)} />}
    </div>
  );
}

/** 割り当て画面の使い方 (画面の操作のしかた) を読む「?」ボタン */
function AssignHelp({figure, direct}: {figure: boolean; direct: boolean}) {
  const place = figure ? 'ラベル' : '行';
  return (
    <HelpButton label="画面の使い方">
      <section>
        <h3>{figure ? '図で割り当てる' : 'リストで割り当てる'}</h3>
        <ul>
          <li>上の「組み合わせボタンの押し方」で、どの押し方のときの割り当てを編集するかを選びます。</li>
          {direct ? (
            <>
              <li>
                {place}の小さいキー (Ctrl / Alt / Shift / Win) を押して修飾キーをオン /
                オフし、右の選択欄でキーを選びます。
              </li>
              <li>
                キーボードのボタンを押すと、実際にキーを押して割り当てられます。やめるときは Esc
                か、もう一度ボタンを押します。
              </li>
              <li>消すときは、キーの選択欄の末尾の「割り当てを消す」を選びます。</li>
            </>
          ) : (
            <>
              <li>{place}の選択欄で、割り当てるショートカットを選びます。</li>
              <li>
                右の一覧のショートカットを、{figure ? 'ラベルや図のボタン' : '行'}へドラッグしても割り当てられます。
              </li>
              <li>
                ショートカットの追加・キーの変更・並べ替えは、右の一覧の「編集…」から行います。選択欄の末尾の「新しく作る・詳しく設定…」でも作れます。
              </li>
            </>
          )}
          <li>
            「詳細」では、{direct ? '' : 'ショートカットを探して選ぶ・新しく作るほか、'}
            ジャイロの向きごとの割り当てなど、{place}に入りきらない設定ができます。
          </li>
          <li>押下 / ジャイロ、4 方向 / 8 方向 / 回す などの操作の種類は、選択欄の右の「?」で説明を読めます。</li>
        </ul>
      </section>
      <section>
        <h3>保存と書き込み</h3>
        <ul>
          <li>変更は「ブラウザに保存」を押すまで保存されません。「元に戻す」「やり直す」も使えます。</li>
          <li>デバイスに反映するには、接続してから「デバイスに書き込む」を押します。</li>
        </ul>
      </section>
    </HelpButton>
  );
}

/**
 * 右ペインのショートカット一覧。項目をボタンの欄 (図のラベル・図のボタン・リストの行) へドラッグして割り当てる。
 * 一覧の中身を変えるときは「編集…」から編集画面を開く
 */
function RolePane({onEdit}: {onEdit: () => void}) {
  const {profile} = useApp();
  const [query, setQuery] = useState('');
  const counts = useMemo(() => roleUseCounts(profile), [profile]);
  const q = query.trim().toLowerCase();
  const reorder = useRoleReorder(
    profile.roles.map((r) => r.id),
    moveRole,
  );
  const roles = profile.roles.filter(
    (r) =>
      q === '' ||
      r.name.toLowerCase().includes(q) ||
      (r.chord ? formatChord(r.chord, PROFILE_MOD_STYLE).toLowerCase().includes(q) : false),
  );
  return (
    <aside className="rpane" aria-label="ショートカット">
      <header className="rpane-head">
        <h2>ショートカット</h2>
        <button type="button" className="btn btn-sm" onClick={onEdit}>
          <Icon name="edit" size={13} /> 編集…
        </button>
      </header>
      {profile.roles.length === 0 ? (
        <div className="rpane-empty">
          <p>まだショートカットがありません。「編集…」から、名前とキーの組を作ってください。</p>
          <button type="button" className="btn btn-primary" onClick={onEdit}>
            ショートカットを作る…
          </button>
        </div>
      ) : (
        <>
          <p className="hint">ボタンの欄へドラッグして割り当てます。一覧の中へドラッグすると並べ替えます。</p>
          <input
            type="search"
            className="input rpane-search"
            placeholder="名前・キーで絞り込む"
            aria-label="ショートカットを絞り込む"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul className="rpane-list" {...reorder.list}>
            {roles.map((r) => {
              const n = counts.get(r.id) ?? 0;
              const drop = reorder.item(r.id);
              return (
                <li
                  key={r.id}
                  title="ボタンの欄へドラッグして割り当て。一覧の中へドラッグして並べ替え"
                  {...roleDragProps(r.id)}
                  {...drop}
                  className={cx('rchip', !r.chord && 'is-keyless', drop.className)}
                >
                  <span className="rchip-grip" aria-hidden="true">
                    ⠿
                  </span>
                  <span className="rchip-name">{r.name || '(名前なし)'}</span>
                  {r.chord ? (
                    <Keycaps chord={r.chord} os={PROFILE_MOD_STYLE} />
                  ) : (
                    <span className="rchip-nokey">キー未設定</span>
                  )}
                  <span className={cx('rchip-count', n === 0 && 'is-zero')} title={`割り当て ${n} か所`}>
                    {n}
                  </span>
                </li>
              );
            })}
            {roles.length === 0 && <li className="rpane-none">当てはまるショートカットがありません。</li>}
          </ul>
        </>
      )}
    </aside>
  );
}

/**
 * ショートカットの編集画面。右からすべり込んで、組み合わせボタンと割り当ての領域だけに重なる
 * (上のプロファイルとデバイスの帯には重ならない)
 */
function RolesDrawer({onClose, onOpenDefs}: {onClose: () => void; onOpenDefs: () => void}) {
  const ref = useRef<HTMLElement>(null);
  // 開いたときに 1 回だけフォーカスを移す (描画のたびに移すと、中の入力欄からフォーカスを奪ってしまう)
  useEffect(() => ref.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // キーの入力中と、上にダイアログが開いている間は閉じない
      if ((e.target as HTMLElement | null)?.closest('[data-capturing]') || document.querySelector('.dlg-backdrop'))
        return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section ref={ref} className="drawer" role="dialog" aria-label="ショートカットの編集" tabIndex={-1}>
        <header className="drawer-head">
          <h2>ショートカットの編集</h2>
          <button type="button" className="btn" onClick={onClose}>
            <Icon name="x" size={14} /> 閉じて割り当てに戻る
          </button>
        </header>
        <div className="drawer-body">
          <RolesView onOpenDefs={onOpenDefs} />
        </div>
      </section>
    </div>
  );
}
