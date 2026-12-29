// キー表: 縦にキー、横に修飾キーの組み合わせを並べた表。
// 参照中の OS・アプリの標準のショートカットを薄く表示し、空いているマスに名前を入れるとショートカットになる。

import {useMemo, useState} from 'react';
import {chordKey, isAppleOs, isValidChord, keyGroups, keyLabel, modLabel, normalizeMods} from '../model/keys';
import {isSourceOf, libraryDefs, roleUseCounts, type Usage} from '../model/resolve';
import {addRole, deleteRole, setProfileOs, toggleRefDef, updateRole} from '../model/store';
import type {Chord, Mod, OsId, Role} from '../model/types';
import {arrowNav, cx, Icon, Keycaps, MenuButton, Segmented} from './bits';
import {useApp} from './context';
import {HelpButton} from './Help';
import {OS_OPTIONS} from './ProfileDialog';

function modColumns(os: OsId, withExtra: boolean): Mod[][] {
  const main: Mod = isAppleOs(os) ? 'meta' : 'ctrl';
  const extra: Mod = isAppleOs(os) ? 'ctrl' : 'meta';
  const base: Mod[][] = [
    [],
    ['shift'],
    [main],
    [main, 'shift'],
    ['alt'],
    ['alt', 'shift'],
    [main, 'alt'],
    [main, 'alt', 'shift'],
  ];
  const cols = withExtra ? [...base, ...base.map((c) => [extra, ...c])] : base;
  return cols.map(normalizeMods);
}

export function KeyMatrix({onOpenDefs}: {onOpenDefs: () => void}) {
  const {profile, state, usage, refs} = useApp();
  // 重なりを調べる候補 (この OS で選べる OS・アプリの定義)
  const library = useMemo(() => libraryDefs(profile, state.defs), [profile, state.defs]);
  const addable = library.filter((d) => !profile.refDefIds.includes(d.id));
  const {os, layout} = profile;
  const [group, setGroup] = useState('all');
  const [withExtra, setWithExtra] = useState(false);
  const [sel, setSel] = useState<Chord | null>(null);
  const [editing, setEditing] = useState<{key: string; text: string} | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  // 消す前の確認には、いま効いていない設定 (オフにした傾きなど) も数える
  const uses = useMemo(() => roleUseCounts(profile, true), [profile]);

  const groups = useMemo(() => keyGroups(layout), [layout]);
  const cols = useMemo(() => modColumns(os, withExtra), [os, withExtra]);
  const rolesByChord = useMemo(() => {
    const map = new Map<string, Role[]>();
    for (const r of profile.roles) {
      if (!isValidChord(r.chord)) continue;
      const k = chordKey(r.chord);
      map.set(k, [...(map.get(k) ?? []), r]);
    }
    return map;
  }, [profile.roles]);

  const shown = group === 'all' ? groups : groups.filter((g) => g.id === group);
  const extraLabel = modLabel(isAppleOs(os) ? 'ctrl' : 'meta', os, true);

  const commit = (chord: Chord) => {
    if (!editing) return;
    const text = editing.text.trim();
    const existing = rolesByChord.get(chordKey(chord))?.[0];
    if (existing) {
      if (text && text !== existing.name) updateRole(existing.id, {name: text});
    } else if (text) {
      addRole({name: text, chord});
    }
    setEditing(null);
  };

  const renderCell = (chord: Chord) => {
    const k = chordKey(chord);
    const roles = rolesByChord.get(k);
    const usages = usage.get(k);
    const role = roles?.[0];
    const clash = !!role && (usages ?? []).some((u) => !u.soft && !isSourceOf(role, u));
    const isEditing = editing?.key === k;
    return (
      <td
        key={k}
        className={cx(
          'mx-cell',
          selKey === k && 'is-sel',
          role && 'has-role',
          !role && usages && `has-${usages[0].kind}`,
        )}
      >
        {isEditing ? (
          <input
            className="mx-input"
            aria-label={`${keyLabel(chord.key) || '修飾キーのみ'} のショートカット名`}
            autoFocus
            placeholder="ショートカットの名前"
            value={editing.text}
            onChange={(e) => setEditing({key: k, text: e.target.value})}
            onBlur={() => commit(chord)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit(chord);
              if (e.key === 'Escape') {
                e.stopPropagation();
                setEditing(null);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="mx-btn"
            title={[
              ...(roles ?? []).map((r) => `ショートカット: ${r.name}`),
              ...(usages ?? []).map((u) => `${u.defName}: ${u.entryName}`),
            ].join('\n')}
            onClick={() => {
              setSel(chord);
              setPendingDelete(null);
              setEditing({key: k, text: role?.name ?? ''});
            }}
          >
            {role && (
              <span className="mx-role">
                {clash && <Icon name="warn" size={11} />}
                {role.name || '(名前なし)'}
              </span>
            )}
            {usages && (
              <span className={cx('mx-used', `mx-used-${usages[0].kind}`)}>
                {usages[0].entryName}
                {usages.length > 1 && ` +${usages.length - 1}`}
              </span>
            )}
            {!role && !usages && <span className="mx-plus">+</span>}
          </button>
        )}
      </td>
    );
  };

  const selKey = sel ? chordKey(sel) : null;
  const selRoles = selKey ? (rolesByChord.get(selKey) ?? []) : [];
  const selUsages = selKey ? (usage.get(selKey) ?? []) : [];

  return (
    <div className="mx">
      {/* OS と、重なりを調べる OS/アプリのショートカットは、キー表で見るときだけ意味があるので、ここで選ぶ */}
      <div className="mx-bar">
        <span className="mx-field">
          <span className="mx-field-label">接続先の OS</span>
          <Segmented label="接続先の OS" size="sm" value={os} onChange={setProfileOs} options={OS_OPTIONS} />
        </span>
        <div className="mx-refs">
          <span className="mx-field-label">重なりを調べる OS/アプリのショートカット</span>
          {refs.map((d) => (
            <span key={d.id} className={cx('lgx', 'lgx-chip', `lgx-${d.kind}`)}>
              {d.name}
              <button
                type="button"
                className="lgx-x"
                aria-label={`${d.name} を外す`}
                title="重なりを調べる対象から外す"
                onClick={() => toggleRefDef(d.id)}
              >
                <Icon name="x" size={11} />
              </button>
            </span>
          ))}
          {refs.length === 0 && <span className="faint">なし</span>}
          <MenuButton
            className="btn btn-sm"
            menuLabel="重なりを調べる OS/アプリのショートカットを追加"
            entries={[
              ...addable.map((d) => ({
                id: d.id,
                label: d.name,
                sub: `${d.entries.length} 件`,
                onSelect: () => toggleRefDef(d.id),
              })),
              ...(addable.length > 0 ? [{kind: 'separator' as const, id: 'sep'}] : []),
              {id: 'defs', label: 'OS/アプリの定義を修正…', subtle: true, onSelect: onOpenDefs},
            ]}
          >
            <Icon name="plus" size={13} /> 追加
          </MenuButton>
        </div>
      </div>
      <div className="mx-bar">
        <div className="chips" role="radiogroup" aria-label="表示するキーの種類" onKeyDown={arrowNav}>
          {[{id: 'all', label: 'すべて'}, ...groups].map((g) => (
            <button
              key={g.id}
              type="button"
              role="radio"
              aria-checked={group === g.id}
              className={cx('chip', group === g.id && 'is-on')}
              onClick={() => setGroup(g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>
        <label className="check" htmlFor="mx-extra">
          <input id="mx-extra" type="checkbox" checked={withExtra} onChange={(e) => setWithExtra(e.target.checked)} />
          {extraLabel} を含む列も表示
        </label>
        <span className="mx-help">
          キー表の使い方{' '}
          <HelpButton label="キー表の使い方">
            <section>
              <dl>
                <div>
                  <dt>マスを選ぶ</dt>
                  <dd>そのキーの使われ方を、表の上に表示します。</dd>
                </div>
                <div>
                  <dt>色の付いたマス</dt>
                  <dd>定義したショートカットです。</dd>
                </div>
                <div>
                  <dt>薄い文字</dt>
                  <dd>
                    重なりを調べる OS/アプリのショートカットです。接続先の OS
                    を変えると、修飾キーの並びと表記、選べる定義が変わります。設定済みのキーは変換されません。
                  </dd>
                </div>
                <div>
                  <dt>空いているマス</dt>
                  <dd>クリックして名前を入力すると、新しいショートカットになります。</dd>
                </div>
              </dl>
            </section>
          </HelpButton>
        </span>
      </div>

      <div className="mx-detail" aria-live="polite">
        {sel ? (
          <>
            <Keycaps chord={sel} os={os} />
            <div className="mx-detail-body">
              {selRoles.length === 0 && selUsages.length === 0 && (
                <span className="badge badge-ok">
                  <Icon name="check" size={12} /> 空いています。マスに名前を入力するとショートカットになります
                </span>
              )}
              {selRoles.map((r) => (
                <span key={r.id} className="mx-detail-item">
                  <span className="lgx lgx-role">{r.name || '(名前なし)'}</span>
                  {pendingDelete === r.id ? (
                    <span className="inline-confirm">
                      <small>{uses.get(r.id)} か所が未設定に戻ります</small>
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
                      className="btn btn-sm btn-ghost"
                      onClick={() => ((uses.get(r.id) ?? 0) > 0 ? setPendingDelete(r.id) : deleteRole(r.id))}
                    >
                      このショートカットを消す
                    </button>
                  )}
                </span>
              ))}
              {selUsages.map((u) => (
                <UsageItem key={`${u.defId}/${u.entryId}`} u={u} chord={sel} roles={selRoles} />
              ))}
            </div>
          </>
        ) : (
          <span className="faint">マスを選んでいません</span>
        )}
      </div>

      <div className="mx-scroll">
        <table className="mx-table">
          <thead>
            <tr>
              <th className="mx-corner">キー</th>
              {cols.map((mods) => (
                <th key={mods.join('+') || 'none'}>
                  {mods.length === 0 ? (
                    <span className="faint">単独</span>
                  ) : (
                    <Keycaps chord={{mods, key: ''}} os={os} />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          {group === 'all' && (
            <tbody>
              <tr className="mx-group">
                <th colSpan={cols.length + 1}>修飾キーだけ (押している間だけ効かせる使い方)</th>
              </tr>
              <tr>
                <th className="mx-key">
                  <span className="faint">のみ</span>
                </th>
                {cols.map((mods) =>
                  mods.length === 0 ? <td key="none" className="mx-cell mx-cell-off" /> : renderCell({mods, key: ''}),
                )}
              </tr>
            </tbody>
          )}
          {shown.map((g) => (
            <tbody key={g.id}>
              <tr className="mx-group">
                <th colSpan={cols.length + 1}>{g.label}</th>
              </tr>
              {g.keys.map((key) => (
                <tr key={key}>
                  <th className="mx-key">
                    <kbd className="kc">{keyLabel(key)}</kbd>
                  </th>
                  {cols.map((mods) => renderCell({mods, key}))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

function UsageItem({u, chord, roles}: {u: Usage; chord: Chord; roles: Role[]}) {
  const adopted = roles.some((r) => isSourceOf(r, u));
  return (
    <span className="mx-detail-item">
      <span className={cx('lgx', `lgx-${u.kind}`)}>{u.defName}</span>
      <span>{u.entryName}</span>
      {adopted ? (
        <span className="badge badge-src">追加済み</span>
      ) : (
        <button
          type="button"
          className="btn btn-sm"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() =>
            addRole({
              name: u.entryName,
              chord,
              source: u.origin,
            })
          }
        >
          ショートカット定義に追加
        </button>
      )}
    </span>
  );
}
