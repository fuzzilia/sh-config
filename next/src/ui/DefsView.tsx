// 標準のショートカット定義 (ライブラリ): OS・アプリのプリセットを見る / 複製して編集する / 独自の定義を作る
// 「標準のショートカット定義を修正」のポップアップの中身

import {useMemo, useState} from 'react';
import {formatChord} from '../model/keys';
import {adoptedEntries, entrySource, libraryDefs} from '../model/resolve';
import {addDefEntry, addRole, createDef, deleteDef, duplicateDef, toggleRefDef, updateDef} from '../model/store';
import type {ShortcutDef, ShortcutEntry} from '../model/types';
import {cx, Dialog, Icon, Keycaps} from './bits';
import {ChordInput} from './ChordInput';
import {useApp} from './context';

export const KIND_LABEL: Record<ShortcutDef['kind'], string> = {
  os: 'OS',
  app: 'アプリ',
  custom: '独自',
};

/** ポップアップ「標準のショートカット定義を修正」 */
export function DefsDialog({onClose}: {onClose: () => void}) {
  return (
    <Dialog title="OS/アプリのショートカット定義を修正" onClose={onClose} size="large">
      <DefsView />
    </Dialog>
  );
}

export function DefsView() {
  const {profile, state} = useApp();
  const library = useMemo(() => libraryDefs(profile, state.defs), [profile, state.defs]);
  const [selectedId, setSelectedId] = useState(
    library.find((d) => profile.refDefIds.includes(d.id) && d.kind !== 'os')?.id ?? library[0].id,
  );
  const def = library.find((d) => d.id === selectedId) ?? library[0];

  return (
    <div className="defs">
      <aside className="refs">
        <p className="eyebrow">ライブラリ</p>
        <h2>OS/アプリのショートカット定義</h2>
        <p className="hint">
          OS
          やアプリが最初から使っているショートカットの一覧です。プリセットはそのまま使うほか、複製して自分の環境に合わせて直せます。
        </p>
        <ul className="ref-list">
          {library.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                className={cx('ref-item ref-button', d.id === def.id && 'is-current')}
                onClick={() => setSelectedId(d.id)}
              >
                <span className={cx('swatch', `swatch-${d.kind}`)} />
                <span className="ref-name">{d.name}</span>
                {profile.refDefIds.includes(d.id) && <span className="badge badge-src">調べる対象</span>}
                <span className="ref-count">{d.readonly ? 'プリセット' : '編集可'}</span>
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="btn btn-sm btn-dashed"
          onClick={() => setSelectedId(createDef('独自のショートカット'))}
        >
          <Icon name="plus" size={14} /> 独自の定義を作る
        </button>
      </aside>
      <DefEditor key={def.id} def={def} onSelect={setSelectedId} />
    </div>
  );
}

function DefEditor({def, onSelect}: {def: ShortcutDef; onSelect: (id: string) => void}) {
  const {profile} = useApp();
  const [query, setQuery] = useState('');
  const [confirming, setConfirming] = useState(false);
  // いま「追加」で作った行。名前の欄にフォーカスを移すのはこの行だけにする
  const [fresh, setFresh] = useState<string | null>(null);
  const referenced = profile.refDefIds.includes(def.id);
  const adopted = useMemo(() => adoptedEntries(profile, [def]), [profile, def]);
  const entries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return def.entries;
    return def.entries.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        (e.category ?? '').toLowerCase().includes(q) ||
        formatChord(e.chord, profile.os).toLowerCase().includes(q),
    );
  }, [def.entries, query, profile.os]);

  const patchEntry = (id: string, patch: Partial<ShortcutEntry>, tag?: string) =>
    updateDef(
      def.id,
      (d) => ({
        ...d,
        entries: d.entries.map((e) => (e.id === id ? {...e, ...patch} : e)),
      }),
      tag,
    );

  return (
    <section className="roles-main">
      <header className="roles-head">
        <div>
          <p className="eyebrow">
            {KIND_LABEL[def.kind]}
            {def.readonly ? ' ・ プリセット (読み取り専用)' : ' ・ 編集できます'}
          </p>
          {def.readonly ? (
            <h2>{def.name}</h2>
          ) : (
            <input
              id="def-name"
              className="input input-title"
              aria-label="定義の名前"
              value={def.name}
              onChange={(e) => updateDef(def.id, (d) => ({...d, name: e.target.value}), 'def-name')}
            />
          )}
          {def.sourceNote && <p className="hint">{def.sourceNote}</p>}
        </div>
        <div className="roles-tools">
          <label className="check" htmlFor="def-ref">
            <input id="def-ref" type="checkbox" checked={referenced} onChange={() => toggleRefDef(def.id)} />
            このプロファイルで重なりを調べる
          </label>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const id = duplicateDef(def.id);
              if (id) onSelect(id);
            }}
          >
            <Icon name="copy" size={14} /> 複製して編集
          </button>
          {!def.readonly &&
            (confirming ? (
              <span className="inline-confirm">
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => {
                    deleteDef(def.id);
                    setConfirming(false);
                  }}
                >
                  この定義を消す
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>
                  やめる
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="定義を消す"
                onClick={() => setConfirming(true)}
              >
                <Icon name="trash" />
              </button>
            ))}
        </div>
      </header>

      <div className="defs-bar">
        <label className="search">
          <Icon name="search" size={14} />
          <input
            id="def-search"
            className="input"
            type="search"
            placeholder="名前・分類・キーで探す"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <span className="hint">
          {entries.length} / {def.entries.length} 件
        </span>
        {!def.readonly && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setFresh(addDefEntry(def.id, {name: '', chord: null, category: ''}))}
          >
            <Icon name="plus" size={14} /> ショートカットを追加
          </button>
        )}
      </div>

      {def.entries.length === 0 ? (
        <div className="empty-card">
          <p>まだショートカットがありません。</p>
          <p className="hint">
            アプリ側で自分用に設定したショートカットなどを登録しておくと、キーを決めるときに重なりを避けられます。
          </p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="rtable">
            <thead>
              <tr>
                <th className="col-cat">分類</th>
                <th className="col-name">名前</th>
                <th className="col-key">キー</th>
                <th className="col-act">
                  <span className="sr">操作</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  {def.readonly ? (
                    <>
                      <td className="col-cat faint">{e.category}</td>
                      <td className="col-name">{e.name}</td>
                      <td className="col-key">
                        <Keycaps chord={e.chord} os={profile.os} />
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="col-cat">
                        <input
                          className="input"
                          aria-label="分類"
                          placeholder="分類"
                          value={e.category ?? ''}
                          onChange={(ev) => patchEntry(e.id, {category: ev.target.value}, `def-cat-${e.id}`)}
                        />
                      </td>
                      <td className="col-name">
                        <input
                          className="input"
                          aria-label="名前"
                          placeholder="ショートカットの名前"
                          value={e.name}
                          autoFocus={e.id === fresh}
                          onChange={(ev) => patchEntry(e.id, {name: ev.target.value}, `def-name-${e.id}`)}
                        />
                      </td>
                      <td className="col-key">
                        <ChordInput
                          chord={e.chord}
                          onChange={(chord) => patchEntry(e.id, {chord})}
                          idPrefix={`def-${e.id}`}
                        />
                      </td>
                    </>
                  )}
                  <td className="col-act">
                    <span className="row-end">
                      {profile.assign !== 'role' ? null : adopted.has(`${def.id}/${e.id}`) ? (
                        <span className="badge badge-src">追加済み</span>
                      ) : (
                        e.chord && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              addRole({
                                name: e.name,
                                chord: e.chord,
                                source: entrySource(def, e),
                              })
                            }
                          >
                            ショートカット定義に追加
                          </button>
                        )
                      )}
                      {!def.readonly && (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost btn-icon"
                          aria-label={`${e.name || 'ショートカット'} を消す`}
                          onClick={() =>
                            updateDef(def.id, (d) => ({
                              ...d,
                              entries: d.entries.filter((x) => x.id !== e.id),
                            }))
                          }
                        >
                          <Icon name="trash" />
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
