// データの書き出し / 読み込み (JSON)

import {useEffect, useMemo, useRef, useState} from 'react';
import {
  DEFAULT_PROFILE_NAME,
  importProfile,
  replaceState,
  clearAll,
  validateDefs,
  validateProfile,
  validateState,
} from '../model/store';
import {importShConfig, parseShConfigJson, readShConfigStorage, type ShConfigEntry} from '../model/shconfig';
import type {ShortcutDef} from '../model/types';
import {cx, Dialog, Icon, Segmented} from './bits';
import {useApp} from './context';

type Scope = 'profile' | 'all';

interface Downloads {
  save(req: {filename: string; data: string}): Promise<unknown>;
}
interface ClaudeRuntime {
  use(name: string): Promise<unknown>;
}

function claudeRuntime(): ClaudeRuntime | undefined {
  return (window as unknown as {claude?: ClaudeRuntime}).claude;
}

export type DataMode = {tab: 'export'; scope: Scope} | {tab: 'import'};

/** プロファイル選択の画面から開く。書き出しの「1 件だけ」は、一覧で選んだプロファイル (開いている扱いのもの) */
export function DataDialog({onClose, mode}: {onClose: () => void; mode: DataMode}) {
  const {state, profile} = useApp();
  const [tab, setTab] = useState<'export' | 'import'>(mode.tab);
  const [pickedScope, setScope] = useState<Scope>(mode.tab === 'export' ? mode.scope : 'all');
  // プロファイルが 1 件も無いときは「1 件だけ」を選べない
  const none = state.profiles.length === 0;
  const scope: Scope = none ? 'all' : pickedScope;
  const [notice, setNotice] = useState('');
  const [downloads, setDownloads] = useState<Downloads | null>(null);
  const embedded = !!claudeRuntime()?.use;

  useEffect(() => {
    let alive = true;
    claudeRuntime()
      ?.use('downloads')
      .then((d) => alive && setDownloads((d as Downloads | null) ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const json = useMemo(() => {
    if (scope === 'all') return JSON.stringify({format: 'lefthand-keymap/state', ...state}, null, 2);
    const defs = state.defs.filter((d) => profile.refDefIds.includes(d.id));
    return JSON.stringify({format: 'lefthand-keymap/profile', version: 1, profile, defs}, null, 2);
  }, [scope, state, profile]);

  const filename = scope === 'all' ? 'sh-config-all.json' : 'sh-config-profile.json';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json);
      setNotice('クリップボードにコピーしました。');
    } catch {
      setNotice('コピーできませんでした。下の欄を選択して手動でコピーしてください。');
    }
  };

  const save = async () => {
    try {
      if (downloads) {
        await downloads.save({filename, data: json});
      } else {
        const url = URL.createObjectURL(new Blob([json], {type: 'application/json'}));
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setNotice(`${filename} を保存しました。`);
    } catch (err) {
      const code = (err as {code?: string})?.code;
      setNotice(code === 'declined' ? '保存をやめました。' : '保存できませんでした。「コピー」を使ってください。');
    }
  };

  return (
    <Dialog title="データ" onClose={onClose} wide>
      <div className="data">
        <Segmented
          label="操作"
          value={tab}
          onChange={(t) => {
            setTab(t);
            setNotice('');
          }}
          options={[
            {value: 'export', label: '書き出す'},
            {value: 'import', label: '読み込む'},
          ]}
        />
        {tab === 'export' ? (
          <>
            <p className="hint">
              プロファイルはこのブラウザに保存されています。別の PC に移す・控えを取るときは JSON で書き出します。
            </p>
            <div className="data-bar">
              <Segmented<Scope>
                size="sm"
                label="書き出す範囲"
                value={scope}
                onChange={setScope}
                options={[
                  ...(none
                    ? []
                    : [{value: 'profile' as const, label: `「${profile.name || DEFAULT_PROFILE_NAME}」だけ`}]),
                  {value: 'all', label: 'すべてのプロファイル'},
                ]}
              />
              <span className="grow" />
              <button type="button" className="btn" onClick={() => void copy()}>
                <Icon name="copy" size={14} /> コピー
              </button>
              {(!embedded || downloads) && (
                <button type="button" className="btn btn-primary" onClick={() => void save()}>
                  <Icon name="download" size={14} /> ファイルに保存
                </button>
              )}
            </div>
            <textarea
              id="data-export"
              className="code"
              readOnly
              value={json}
              aria-label="書き出す JSON"
              onFocus={(e) => e.currentTarget.select()}
            />
          </>
        ) : (
          <ImportPane onDone={setNotice} />
        )}
        {notice && (
          <p className="hint" role="status">
            {notice}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function ImportPane({onDone}: {onDone: (message: string) => void}) {
  const {profile: current} = useApp();
  const [text, setText] = useState('');
  const [shNotes, setShNotes] = useState<string[]>([]);
  const stored = useMemo(() => readShConfigStorage(), []);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState<'replace' | 'reset' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => {
    if (!text.trim()) return null;
    try {
      return JSON.parse(text) as {
        format?: string;
        profile?: unknown;
        defs?: ShortcutDef[];
      };
    } catch {
      return undefined;
    }
  }, [text]);
  const shEntries = useMemo(() => (parsed ? parseShConfigJson(parsed) : []), [parsed]);
  const kind =
    parsed?.format === 'lefthand-keymap/profile'
      ? 'profile'
      : parsed?.format === 'lefthand-keymap/state'
        ? 'state'
        : shEntries.length > 0
          ? 'shconfig'
          : null;

  /** 現行の SH-Config の設定を、いまのプロファイルの OS・キー配列でプロファイルとして追加する */
  const importSh = (entries: ShConfigEntry[]) => {
    const notes: string[] = [];
    const names: string[] = [];
    for (const entry of entries) {
      try {
        const r = importShConfig(entry, current.os, current.layout);
        importProfile(r.profile);
        names.push(r.profile.name);
        notes.push(...r.notes.map((n) => `${r.profile.name}: ${n}`));
      } catch (err) {
        notes.push(`${entry.label || '名前なし'}: ${(err as Error).message}`);
      }
    }
    setShNotes(notes);
    onDone(
      names.length > 0
        ? `SH-Config の設定 ${names.length} 件をプロファイルとして追加しました。`
        : '追加できる設定がありませんでした。',
    );
  };

  const runUnchecked = () => {
    setError('');
    if (!parsed) return setError('JSON として読めませんでした。');
    if (kind === 'profile') {
      const defs = validateDefs(parsed.defs);
      const profile = validateProfile(parsed.profile, defs);
      if (!profile) return setError('プロファイルの形式が正しくありません。');
      importProfile(profile, defs);
      setText('');
      return onDone(`プロファイル「${profile.name}」を追加しました。`);
    }
    if (kind === 'state') {
      if (confirming !== 'replace') return setConfirming('replace');
      const next = validateState(parsed);
      if (!next) return setError('データの形式が正しくありません。');
      replaceState(next);
      setConfirming(null);
      setText('');
      return onDone('すべてのデータを置き換えました。一覧の上の「元に戻す」で取り消せます。');
    }
    if (kind === 'shconfig') {
      importSh(shEntries);
      setText('');
      return;
    }
    setError('このツールで書き出した JSON (プロファイルまたはすべて) か、SH-Config の設定ではないようです。');
  };
  const run = () => {
    try {
      runUnchecked();
    } catch {
      // 検査をすり抜けた形の崩れたデータ。何も取り込まずに知らせる
      setError('データの形式が正しくありません。');
    }
  };

  return (
    <>
      <p className="hint">
        このツールで書き出した JSON
        を貼り付けるか、ファイルを選びます。プロファイルは追加され、「すべて」のデータは全体を置き換えます。 現行の
        SH-Config の設定 (保存データの JSON) も、プロファイルとして追加できます。
      </p>
      {stored.length > 0 && (
        <div className="data-bar">
          <span className="hint">このブラウザに SH-Config で保存した設定が {stored.length} 件あります。</span>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => importSh(stored)}>
            SH-Config の設定を取り込む
          </button>
        </div>
      )}
      <div className="data-bar">
        <input
          ref={fileRef}
          id="data-file"
          type="file"
          accept="application/json,.json"
          className="sr"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) setText(await file.text());
            e.target.value = '';
          }}
        />
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" size={14} /> ファイルを選ぶ
        </button>
        <span className="grow" />
        <span className="hint">
          {kind === 'profile'
            ? 'プロファイル 1 件'
            : kind === 'state'
              ? 'すべてのデータ'
              : kind === 'shconfig'
                ? `SH-Config の設定 ${shEntries.length} 件`
                : ''}
        </span>
        <button
          type="button"
          className={cx('btn', confirming === 'replace' ? 'btn-danger' : 'btn-primary')}
          disabled={!text.trim()}
          onClick={run}
        >
          {confirming === 'replace' ? '現在のデータを置き換える' : '読み込む'}
        </button>
      </div>
      <textarea
        id="data-import"
        className="code"
        placeholder="ここに JSON を貼り付け"
        aria-label="読み込む JSON"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setConfirming(null);
          setError('');
        }}
      />
      {error && (
        <p className="hint hint-warn" role="alert">
          {error}
        </p>
      )}
      {shNotes.length > 0 && (
        <ul className="hint hint-warn">
          {shNotes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      <div className="data-reset">
        {confirming === 'reset' ? (
          <span className="inline-confirm">
            <small>すべてのプロファイルと、編集したショートカットの定義が消えます。</small>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                clearAll();
                setConfirming(null);
                onDone('すべて消しました。一覧の上の「元に戻す」で取り消せます。');
              }}
            >
              すべて消す
            </button>
            <button type="button" className="btn btn-sm btn-ghost" autoFocus onClick={() => setConfirming(null)}>
              やめる
            </button>
          </span>
        ) : (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirming('reset')}>
            すべてのプロファイルを消す…
          </button>
        )}
      </div>
    </>
  );
}
