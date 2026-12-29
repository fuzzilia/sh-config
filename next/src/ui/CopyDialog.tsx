// ダイアログ「標準のショートカット定義からコピー」。
// 標準の OS・アプリの定義 (2 つ以上でもよい) から、利用者のショートカットをまとめて作る。
// 重なりの計算は model/copy.ts の planCopy に任せ、ここでは選択の状態だけを持つ。

import {useMemo, useState, type RefObject} from 'react';
import {copyItemId, defaultCopyOrder, existingKeys, insertIntoCopyOrder, planCopy} from '../model/copy';
import {chordKey, formatChord, isValidChord} from '../model/keys';
import {entrySource, libraryDefs} from '../model/resolve';
import {addRoles} from '../model/store';
import type {Role, ShortcutDef, ShortcutEntry} from '../model/types';
import {cx, Dialog, Icon, Keycaps} from './bits';
import {useApp} from './context';
import {KIND_LABEL} from './DefsView';

/** キーが決まっている項目だけ (キーが無い項目はコピーの対象にしない) */
function keyedEntries(def: ShortcutDef): ShortcutEntry[] {
  return def.entries.filter((e) => isValidChord(e.chord));
}

export function CopyDialog({
  onClose,
  returnFocus,
}: {
  onClose: () => void;
  /** 開いたボタンがコピーの後に消えるとき (空の一覧の中のボタンなど) のフォーカスの戻り先 */
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const {profile, state} = useApp();
  const library = useMemo(() => libraryDefs(profile, state.defs), [profile, state.defs]);
  const byId = useMemo(() => new Map(library.map((d) => [d.id, d])), [library]);
  const existing = useMemo(() => existingKeys(profile), [profile]);

  /** この定義でチェックできる項目 (定義済みのキーと同じものを除く) の id */
  const eligibleIds = (def: ShortcutDef) =>
    keyedEntries(def)
      .filter((e) => !existing.has(chordKey(e.chord!)))
      .map((e) => copyItemId(def, e));

  // チェックしたコピー元の id。並びがそのまま優先順位 (上ほど優先)
  const [order, setOrder] = useState<string[]>(() =>
    defaultCopyOrder(library.filter((d) => d.kind !== 'os' && profile.refDefIds.includes(d.id))).map((d) => d.id),
  );
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(order.flatMap((id) => (byId.get(id) ? eligibleIds(byId.get(id)!) : []))),
  );
  const [overrides, setOverrides] = useState<Map<string, string>>(() => new Map());
  const [query, setQuery] = useState('');

  const defs = useMemo(
    () => order.map((id) => byId.get(id)).filter((d): d is ShortcutDef => d !== undefined),
    [order, byId],
  );
  const plan = useMemo(() => planCopy(profile, defs, selected, overrides), [profile, defs, selected, overrides]);

  // 項目ごとの重なりの状態 (外れる項目に印を付けるため)
  const loser = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of plan.duplicates)
      for (const c of d.candidates) if (c !== d.winner) m.set(c.id, `${d.winner.def.name}: ${d.winner.entry.name}`);
    return m;
  }, [plan]);

  /** 選択を変える。チェックが外れた項目を指す選び直しは無かったことにする */
  const applySelection = (next: Set<string>) => {
    setSelected(next);
    setOverrides((prev) => {
      const kept = new Map([...prev].filter(([, id]) => next.has(id)));
      return kept.size === prev.size ? prev : kept;
    });
  };

  const toggleDef = (def: ShortcutDef) => {
    if (order.includes(def.id)) {
      setOrder(order.filter((id) => id !== def.id));
      const prefix = `${def.id}/`;
      applySelection(new Set([...selected].filter((id) => !id.startsWith(prefix))));
    } else {
      setOrder(insertIntoCopyOrder(order, def, (id) => byId.get(id)?.kind));
      setSelected(new Set([...selected, ...eligibleIds(def)]));
    }
  };

  const move = (at: number, step: -1 | 1) => {
    const next = [...order];
    [next[at], next[at + step]] = [next[at + step], next[at]];
    setOrder(next);
  };

  const setItems = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    applySelection(next);
  };

  const q = query.trim().toLowerCase();
  const matches = (e: ShortcutEntry) =>
    !q ||
    e.name.toLowerCase().includes(q) ||
    (e.category ?? '').toLowerCase().includes(q) ||
    formatChord(e.chord, profile.os).toLowerCase().includes(q);

  const commit = () => {
    const roles: Omit<Role, 'id'>[] = plan.picks.map((c) => ({
      name: c.entry.name,
      chord: c.entry.chord,
      source: entrySource(c.def, c.entry),
    }));
    // addRoles は 1 回の更新なので、「元に戻す」1 回で全部取り消せる
    addRoles(roles);
    onClose();
  };

  const n = plan.picks.length;
  const dupDropped = plan.duplicates.reduce((sum, d) => sum + d.candidates.length - 1, 0);
  const notes = [
    dupDropped > 0 && `重なりで ${dupDropped} 件`,
    plan.skippedExisting.length > 0 && `定義済みのキーで ${plan.skippedExisting.length} 件`,
  ].filter(Boolean);

  return (
    <Dialog
      title="OS/アプリのショートカット定義からコピー"
      onClose={onClose}
      returnFocus={returnFocus}
      wide
      footer={
        <>
          <span className="hint copy-count" role="status">
            <strong>{n} 件</strong>をコピーします
            {notes.length > 0 && <span className="faint"> ({notes.join('、')}を外します)</span>}
          </span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            やめる
          </button>
          <button type="button" className="btn btn-primary" disabled={n === 0} onClick={commit}>
            コピーする
          </button>
        </>
      }
    >
      <div className="copy">
        {/* (1) コピー元 */}
        <section className="copy-sec" aria-labelledby="copy-src-h">
          <h3 id="copy-src-h" className="copy-h">
            コピー元
          </h3>
          <ul className="copy-srcs">
            {library.map((def) => {
              const on = order.includes(def.id);
              return (
                <li key={def.id}>
                  <label className={cx('ref-item', on && 'is-on')}>
                    <input type="checkbox" checked={on} onChange={() => toggleDef(def)} />
                    <span className={cx('swatch', `swatch-${def.kind}`)} />
                    <span className="ref-name">{def.name}</span>
                    <span className="ref-count">
                      {KIND_LABEL[def.kind]} ・ {keyedEntries(def).length} 件
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {defs.length >= 2 && (
            <div className="copy-prio">
              <p className="hint" id="copy-prio-h">
                優先順位 (同じキーが重なったとき、上にある定義の項目を使います)
              </p>
              <ol className="copy-prio-list" aria-labelledby="copy-prio-h">
                {defs.map((def, i) => (
                  <li key={def.id} className="copy-prio-item">
                    <span className="copy-prio-num num">{i + 1}</span>
                    <span className={cx('swatch', `swatch-${def.kind}`)} />
                    <span className="copy-prio-name">{def.name}</span>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      disabled={i === 0}
                      aria-label={`${def.name} を上へ`}
                      onClick={() => move(i, -1)}
                    >
                      上へ
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      disabled={i === defs.length - 1}
                      aria-label={`${def.name} を下へ`}
                      onClick={() => move(i, 1)}
                    >
                      下へ
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>

        {/* (2) コピーする項目 */}
        <section className="copy-sec" aria-labelledby="copy-items-h">
          <div className="copy-sec-head">
            <h3 id="copy-items-h" className="copy-h">
              コピーする項目
            </h3>
            {defs.length > 0 && (
              <label className="search">
                <Icon name="search" size={14} />
                <input
                  className="input"
                  type="search"
                  aria-label="項目を探す"
                  placeholder="名前・分類・キーで探す"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )}
          </div>
          {defs.length === 0 ? (
            <p className="empty">コピー元の定義にチェックを入れてください。</p>
          ) : (
            defs.map((def) => {
              const all = keyedEntries(def);
              const shown = all.filter(matches);
              const shownIds = shown.filter((e) => !existing.has(chordKey(e.chord!))).map((e) => copyItemId(def, e));
              const count = eligibleIds(def).filter((id) => selected.has(id)).length;
              let lastCategory: string | undefined;
              return (
                <div key={def.id} className="copy-def">
                  <div className="copy-def-head">
                    <span className={cx('swatch', `swatch-${def.kind}`)} />
                    <h4 className="copy-def-name">{def.name}</h4>
                    <span className="ref-count">
                      {count} / {eligibleIds(def).length} 件を選択
                    </span>
                    <span className="copy-def-tools">
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={shownIds.length === 0}
                        aria-label={`${def.name} の${q ? '表示中の' : ''}項目をすべて選ぶ`}
                        onClick={() => setItems(shownIds, true)}
                      >
                        すべて選ぶ
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={shownIds.length === 0}
                        aria-label={`${def.name} の${q ? '表示中の' : ''}項目をすべて外す`}
                        onClick={() => setItems(shownIds, false)}
                      >
                        すべて外す
                      </button>
                    </span>
                  </div>
                  {shown.length === 0 ? (
                    <p className="empty">合う項目がありません</p>
                  ) : (
                    <ul className="adopt-list">
                      {shown.map((e) => {
                        const head = e.category !== lastCategory ? e.category : undefined;
                        lastCategory = e.category;
                        const id = copyItemId(def, e);
                        const done = existing.has(chordKey(e.chord!));
                        const lostTo = loser.get(id);
                        return (
                          <li key={e.id}>
                            {head && <p className="eyebrow adopt-cat">{head}</p>}
                            <label className={cx('adopt-item', done && 'is-done')}>
                              <input
                                type="checkbox"
                                disabled={done}
                                checked={!done && selected.has(id)}
                                onChange={(ev) => setItems([id], ev.target.checked)}
                              />
                              <span className="adopt-name">
                                {e.name}
                                {done && <span className="badge badge-src">定義済みのキー</span>}
                                {lostTo && (
                                  <span className="badge badge-warn" title={`重なったキーで「${lostTo}」を使います`}>
                                    重なりで外れる
                                  </span>
                                )}
                              </span>
                              <Keycaps chord={e.chord} os={profile.os} />
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })
          )}
        </section>

        {/* (3) 重なったキー */}
        <section className="copy-sec" aria-labelledby="copy-dup-h">
          <h3 id="copy-dup-h" className="copy-h">
            重なったキー <span className="num copy-h-count">{plan.duplicates.length} 件</span>
          </h3>
          {plan.duplicates.length === 0 ? (
            <p className="empty">重なっているキーはありません</p>
          ) : (
            <>
              <p className="hint">
                同じキーの項目は 1 件だけコピーします。選び直した行は、あとで優先順位を変えてもそのままです。
              </p>
              <ul className="copy-dups">
                {plan.duplicates.map((d) => {
                  const keyText = formatChord(d.chord, profile.os);
                  return (
                    <li key={d.key}>
                      <fieldset className={cx('copy-dup', d.overridden && 'is-overridden')}>
                        <legend className="copy-dup-key">
                          <span className="sr">{keyText}</span>
                          <span aria-hidden="true">
                            <Keycaps chord={d.chord} os={profile.os} />
                          </span>
                          {d.overridden && <span className="badge badge-src">選び直し済み</span>}
                        </legend>
                        <div className="copy-dup-opts">
                          {d.candidates.map((c) => (
                            <label key={c.id} className={cx('copy-dup-opt', c === d.winner && 'is-on')}>
                              <input
                                type="radio"
                                name={`copy-dup-${d.key}`}
                                value={c.id}
                                checked={c === d.winner}
                                onChange={() => setOverrides(new Map(overrides).set(d.key, c.id))}
                              />
                              <span>
                                {c.def.name}: {c.entry.name}
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      </div>
    </Dialog>
  );
}
