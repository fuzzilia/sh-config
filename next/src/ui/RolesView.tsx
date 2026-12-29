// ショートカットの編集画面 (利用者のショートカット = Role を編集する)。割り当て画面の上に重ねて出す。リスト形式とキー表の 2 つの編集モードを持つ。

import {useMemo, useRef, useState} from 'react';
import {chordKey, isValidChord} from '../model/keys';
import {liveSource, roleConflicts, roleUseCounts, type Usage} from '../model/resolve';
import {addRole, deleteRole, moveRole, updateRole} from '../model/store';
import type {Role} from '../model/types';
import {cx, Icon, Segmented} from './bits';
import {ChordInput} from './ChordInput';
import {useApp} from './context';
import {CopyDialog} from './CopyDialog';
import {KeyMatrix} from './KeyMatrix';
import {roleDragProps, useRoleReorder} from './roleDnd';

type RolesMode = 'list' | 'matrix';

export function RolesView({onOpenDefs}: {onOpenDefs: () => void}) {
  const [mode, setMode] = useState<RolesMode>('list');
  const [adopting, setAdopting] = useState(false);
  // 空の一覧の中の「標準の定義からコピー」から開いたときは、コピーするとそのボタンが消えるので、上のボタンに戻す
  const copyButton = useRef<HTMLButtonElement>(null);

  return (
    <div className="roles is-list">
      <section className="roles-main">
        <header className="roles-head">
          <div className="roles-tools">
            <span className="view-switch">
              <span className="view-switch-label">表示</span>
              <Segmented<RolesMode>
                label="編集モード"
                view
                value={mode}
                onChange={setMode}
                options={[
                  {
                    value: 'list',
                    label: 'リストで編集',
                    title: '名前 = キー の一覧で編集',
                  },
                  {
                    value: 'matrix',
                    label: 'キー表で編集',
                    title: '空いているキーを探しながら編集',
                  },
                ]}
              />
            </span>
            <span className="roles-defs">
              <button type="button" className="btn" ref={copyButton} onClick={() => setAdopting(true)}>
                <Icon name="copy" size={14} /> OS/アプリの定義からコピー
              </button>
              <button type="button" className="btn btn-ghost" onClick={onOpenDefs}>
                OS/アプリの定義を修正…
              </button>
            </span>
          </div>
        </header>
        {mode === 'list' ? <RoleList onCopy={() => setAdopting(true)} /> : <KeyMatrix onOpenDefs={onOpenDefs} />}
      </section>

      {adopting && <CopyDialog onClose={() => setAdopting(false)} returnFocus={copyButton} />}
    </div>
  );
}

export function ConflictBadges({conflicts}: {conflicts: Usage[]}) {
  if (conflicts.length === 0) return null;
  return (
    <span className="badges">
      {conflicts.map((u) => (
        <span
          key={`${u.defId}/${u.entryId}`}
          className={cx('badge', u.soft ? 'badge-src' : `badge-${u.kind}`)}
          title={
            u.soft
              ? `${u.defName} でも一般に「${u.entryName}」として使われるキー`
              : `${u.defName} の「${u.entryName}」と同じキー`
          }
        >
          {!u.soft && <Icon name="warn" size={12} />}
          {u.defName}: {u.entryName}
        </span>
      ))}
    </span>
  );
}

function RoleList({onCopy}: {onCopy: () => void}) {
  const {profile, usage, refs} = useApp();
  const uses = useMemo(() => roleUseCounts(profile), [profile]);
  // いま効いていない設定 (オフにした傾き、使っていない側のスティック設定) も含めた数。消すとそこも未設定に戻る
  const storedUses = useMemo(() => roleUseCounts(profile, true), [profile]);
  const dupes = useMemo(() => {
    const seen = new Map<string, number>();
    for (const r of profile.roles)
      if (isValidChord(r.chord)) seen.set(chordKey(r.chord), (seen.get(chordKey(r.chord)) ?? 0) + 1);
    return seen;
  }, [profile.roles]);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  // いま「追加」で作った行。名前の欄にフォーカスを移すのはこの行だけにする
  // (空の行が残っているだけで画面を開くたびにそこまでスクロールしてしまうのを防ぐ)
  const [fresh, setFresh] = useState<string | null>(null);
  const add = () => setFresh(addRole({name: '', chord: null}));
  const order = profile.roles.map((r) => r.id);
  const reorder = useRoleReorder(order, moveRole);
  // 矢印キーで 1 つ上 / 下へ。動かしたあとも、つまみにフォーカスを残す
  const step = (id: string, delta: -1 | 1) => {
    const i = order.indexOf(id);
    const j = i + delta;
    if (j < 0 || j >= order.length) return;
    moveRole(id, delta < 0 ? order[j] : (order[j + 1] ?? null));
    requestAnimationFrame(() => document.getElementById(`role-grip-${id}`)?.focus());
  };

  if (profile.roles.length === 0) {
    return (
      <div className="empty-card">
        <p>ショートカットがまだありません。</p>
        <p className="hint">
          OS
          やアプリが標準で使っているショートカットの定義からコピーして作り始められます。複数の定義からまとめてコピーでき、同じキーが重なったときはどちらを使うかを選べます。1
          つずつ作るときは「ショートカットを追加」を押します。
        </p>
        <div className="empty-actions">
          <button type="button" className="btn btn-primary" onClick={onCopy}>
            <Icon name="copy" size={14} /> OS/アプリの定義からコピー
          </button>
          <button type="button" className="btn" onClick={add}>
            <Icon name="plus" size={14} /> ショートカットを追加
          </button>
        </div>
      </div>
    );
  }

  // 取り込み元と同じキーのままのときだけ「〜の標準」と表示する
  const sourceName = (r: Role) => liveSource(r, refs)?.def.name;

  return (
    <div className="table-wrap">
      <table className="rtable">
        <thead>
          <tr>
            <th className="col-grip">
              <span className="sr">並べ替え</span>
            </th>
            <th className="col-name">名前</th>
            <th className="col-key">キー</th>
            <th>状態</th>
            <th className="col-num">割り当て先</th>
            <th className="col-act">
              <span className="sr">操作</span>
            </th>
          </tr>
        </thead>
        <tbody {...reorder.list}>
          {profile.roles.map((r) => {
            const conflicts = roleConflicts(r, usage);
            const dup = isValidChord(r.chord) && (dupes.get(chordKey(r.chord)) ?? 0) > 1;
            const n = uses.get(r.id) ?? 0;
            const stored = storedUses.get(r.id) ?? 0;
            const src = sourceName(r);
            return (
              <tr key={r.id} id={`role-row-${r.id}`} {...reorder.item(r.id)}>
                <td className="col-grip">
                  {/* 行全体をドラッグできるようにすると名前の欄で文字を選べなくなるので、つまみだけをドラッグの始点にする */}
                  <span
                    id={`role-grip-${r.id}`}
                    className="row-grip"
                    role="button"
                    tabIndex={0}
                    title="ドラッグして並べ替え (上下の矢印キーでも動かせます)"
                    aria-label={`${r.name || 'ショートカット'} を並べ替える。上下の矢印キーで動かす`}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                      e.preventDefault();
                      step(r.id, e.key === 'ArrowUp' ? -1 : 1);
                    }}
                    {...roleDragProps(r.id, () => document.getElementById(`role-row-${r.id}`))}
                  >
                    ⠿
                  </span>
                </td>
                <td className="col-name">
                  <input
                    id={`role-name-${r.id}`}
                    className="input"
                    aria-label="ショートカットの名前"
                    placeholder="ショートカットの名前"
                    value={r.name}
                    autoFocus={r.id === fresh}
                    onChange={(e) => updateRole(r.id, {name: e.target.value}, `role-name-${r.id}`)}
                  />
                </td>
                <td className="col-key">
                  <ChordInput
                    chord={r.chord}
                    onChange={(chord) => updateRole(r.id, {chord, source: undefined})}
                    idPrefix={`role-${r.id}`}
                  />
                </td>
                <td>
                  <div className="status">
                    {!isValidChord(r.chord) && <span className="badge badge-warn">キー未設定</span>}
                    {dup && <span className="badge badge-warn">別のショートカットと同じキー</span>}
                    <ConflictBadges conflicts={conflicts} />
                    {src && conflicts.length === 0 && <span className="badge badge-src">{src} の標準</span>}
                    {isValidChord(r.chord) && !dup && conflicts.every((u) => u.soft) && !src && (
                      <span className="badge badge-ok">
                        <Icon name="check" size={12} /> 重なりなし
                      </span>
                    )}
                  </div>
                </td>
                <td className="col-num">{n > 0 ? `${n} か所` : <span className="faint">なし</span>}</td>
                <td className="col-act">
                  {pendingDelete === r.id ? (
                    <span className="inline-confirm">
                      <small>
                        {stored > n ? `いま使っていない設定を含め ${stored} か所` : `${stored} か所`}
                        が未設定に戻ります
                      </small>
                      <button type="button" className="btn btn-sm btn-danger" onClick={() => deleteRole(r.id)}>
                        消す
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPendingDelete(null)}>
                        やめる
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-icon"
                      aria-label={`${r.name || 'ショートカット'} を消す`}
                      onClick={() => (stored > 0 ? setPendingDelete(r.id) : deleteRole(r.id))}
                    >
                      <Icon name="trash" />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* 追加は表の下。新しい行は表の最後に入るので、押した場所のすぐ上に出る */}
      <button type="button" className="rtable-add" onClick={add}>
        <Icon name="plus" size={14} /> ショートカットを追加
      </button>
    </div>
  );
}
