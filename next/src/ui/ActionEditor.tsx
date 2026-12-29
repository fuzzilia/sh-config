// 1 つの入力 (ボタンを押す・スティックを倒す・傾ける…) に何を割り当てるかを決める編集部品。
// ショートカットを選ぶか、キーを直接入れるかは、プロファイルの割り当て方 (profile.assign) で決まる。

import {useMemo, useState} from 'react';
import {formatChord, PROFILE_MOD_STYLE} from '../model/keys';
import {addRole} from '../model/store';
import type {Action, Chord} from '../model/types';
import {ActionSummary, cx, Icon, Keycaps} from './bits';
import {ChordInput} from './ChordInput';
import {useApp} from './context';

export function ActionEditor({
  action,
  onChange,
  idPrefix,
  unsetLabel = '割り当てを消す',
}: {
  action: Action | undefined;
  onChange: (action: Action | undefined) => void;
  idPrefix: string;
  unsetLabel?: string;
}) {
  const {profile} = useApp();

  return (
    <div className="ae">
      {profile.assign === 'role' ? (
        <RolePicker
          selectedId={action?.kind === 'role' ? action.roleId : undefined}
          onSelect={(roleId) => onChange({kind: 'role', roleId})}
          idPrefix={idPrefix}
        />
      ) : (
        <ChordInput
          chord={action?.kind === 'chord' ? action.chord : null}
          onChange={(chord) => onChange(chord ? {kind: 'chord', chord} : undefined)}
          showUsage
          idPrefix={`${idPrefix}-direct`}
        />
      )}

      <div className="ae-foot">
        <button type="button" className="btn btn-sm btn-ghost" disabled={!action} onClick={() => onChange(undefined)}>
          {unsetLabel}
        </button>
      </div>
    </div>
  );
}

function RolePicker({
  selectedId,
  onSelect,
  idPrefix,
}: {
  selectedId: string | undefined;
  onSelect: (roleId: string) => void;
  idPrefix: string;
}) {
  const {profile} = useApp();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [chord, setChord] = useState<Chord | null>(null);

  const roles = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return profile.roles;
    return profile.roles.filter(
      (r) => r.name.toLowerCase().includes(q) || formatChord(r.chord, PROFILE_MOD_STYLE).toLowerCase().includes(q),
    );
  }, [profile.roles, query]);

  const create = () => {
    if (!name.trim()) return;
    const id = addRole({name: name.trim(), chord});
    onSelect(id);
    setCreating(false);
    setName('');
    setChord(null);
  };

  return (
    <div className="rp">
      {profile.roles.length > 6 && (
        <label className="search">
          <Icon name="search" size={14} />
          <input
            id={`${idPrefix}-role-search`}
            className="input"
            type="search"
            placeholder="ショートカットを探す (名前・キー)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      {profile.roles.length === 0 ? (
        <p className="empty">
          ショートカットがまだありません。下のボタンから作るか、右の一覧の「編集…」から、OS/アプリの定義をまとめてコピーできます。
        </p>
      ) : (
        <ul className="rp-list" aria-label="ショートカット">
          {roles.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                aria-pressed={r.id === selectedId}
                className={cx('rp-item', r.id === selectedId && 'is-on')}
                onClick={() => onSelect(r.id)}
              >
                <span className="rp-name">{r.name || '(名前なし)'}</span>
                {r.chord ? (
                  <Keycaps chord={r.chord} os={PROFILE_MOD_STYLE} dim />
                ) : (
                  <span className="as-warn">キー未設定</span>
                )}
              </button>
            </li>
          ))}
          {roles.length === 0 && <li className="empty">「{query}」に合うショートカットはありません</li>}
        </ul>
      )}
      {creating ? (
        <div className="rp-new">
          <label className="field">
            <span className="field-label">ショートカットの名前</span>
            <input
              id={`${idPrefix}-new-role-name`}
              className="input"
              autoFocus
              placeholder="例: 選択範囲を反転"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && create()}
            />
          </label>
          <div className="field">
            <span className="field-label">キー</span>
            <ChordInput chord={chord} onChange={setChord} showUsage idPrefix={`${idPrefix}-new-role`} />
          </div>
          <div className="row-end">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCreating(false)}>
              やめる
            </button>
            <button type="button" className="btn btn-sm btn-primary" disabled={!name.trim()} onClick={create}>
              作って割り当てる
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-sm btn-dashed" onClick={() => setCreating(true)}>
          <Icon name="plus" size={14} /> 新しいショートカットを作る
        </button>
      )}
    </div>
  );
}

/** ラベル + 現在の割り当て。クリックで編集欄が開く */
export function ActionField({
  label,
  sub,
  action,
  onChange,
  open,
  onToggle,
  idPrefix,
}: {
  label: React.ReactNode;
  sub?: string;
  action: Action | undefined;
  onChange: (action: Action | undefined) => void;
  open: boolean;
  onToggle: () => void;
  idPrefix: string;
}) {
  const {profile} = useApp();
  return (
    <div className={cx('af', open && 'is-open')}>
      <button type="button" className="af-head" aria-expanded={open} onClick={onToggle}>
        <span className="af-label">
          {label}
          {sub && <small>{sub}</small>}
        </span>
        <ActionSummary action={action} profile={profile} />
        <Icon name="chevron" size={12} />
      </button>
      {open && (
        <div className="af-body">
          <ActionEditor action={action} onChange={onChange} idPrefix={idPrefix} />
        </div>
      )}
    </div>
  );
}
