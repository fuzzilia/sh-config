// キー配列 (US / JIS) を変えるダイアログ。プロファイルごとの設定で、上の帯のプロファイルの段から開く。
// 配列に無いキーの警告 (ChordInput) からも開けるよう、開く合図は requestLayoutDialog で送る

import {useMemo, useState} from 'react';
import {keyExists, keyLabel, LAYOUT_LABEL} from '../model/keys';
import {storedActions} from '../model/resolve';
import {setProfileLayout} from '../model/store';
import type {LayoutId, Profile} from '../model/types';
import {cx, Dialog} from './bits';
import {useApp} from './context';

const listeners = new Set<() => void>();
/** キー配列のダイアログを開く (App が受け取る) */
export function requestLayoutDialog() {
  listeners.forEach((l) => l());
}
export function onLayoutDialogRequest(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

const LAYOUTS: {id: LayoutId; keys: string[]}[] = [
  {id: 'us', keys: ['[', ']', '\\', "'", '=', '`']},
  {id: 'jis', keys: ['@', '[', ']', ':', '^', '¥']},
];

/** その配列に無いキーを使っている割り当て (ショートカットと、ボタンに直接置いたキー) */
function missingKeys(profile: Profile, layout: LayoutId): {keys: string[]; count: number} {
  const keys = new Set<string>();
  let count = 0;
  const check = (key: string | undefined) => {
    if (!key || keyExists(key, layout)) return;
    keys.add(key);
    count += 1;
  };
  for (const r of profile.roles) check(r.chord?.key);
  for (const a of storedActions(profile)) if (a.kind === 'chord') check(a.chord.key);
  return {keys: [...keys], count};
}

export function LayoutDialog({onClose}: {onClose: () => void}) {
  const {profile} = useApp();
  const [layout, setLayout] = useState<LayoutId>(profile.layout);
  const missing = useMemo(() => missingKeys(profile, layout), [profile, layout]);
  const changed = layout !== profile.layout;

  return (
    <Dialog
      title="キー配列を変更"
      onClose={onClose}
      footer={
        <>
          <span className="grow" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            やめる
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!changed}
            onClick={() => {
              setProfileLayout(layout);
              onClose();
            }}
          >
            変更する
          </button>
        </>
      }
    >
      <div className="layout-dlg">
        <p>
          接続先の PC が、このデバイスをどちらの配列のキーボードとして読むかに合わせます。
          デバイスが送るのはキーの位置だけで、どの文字になるかは PC 側の設定で決まります。
        </p>
        <div className="layout-cards" role="radiogroup" aria-label="キー配列">
          {LAYOUTS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={layout === l.id}
              className={cx('layout-card', layout === l.id && 'is-on')}
              onClick={() => setLayout(l.id)}
            >
              <b>{LAYOUT_LABEL[l.id]}</b>
              {profile.layout === l.id && <small>いまの設定</small>}
              <span className="layout-keys" aria-label="この配列の記号のキーの例">
                {l.keys.map((k) => (
                  <kbd key={k}>{keyLabel(k)}</kbd>
                ))}
              </span>
            </button>
          ))}
        </div>
        <details className="layout-how">
          <summary>PC がどちらで読むかの決まり方</summary>
          <dl>
            <div>
              <dt>Windows</dt>
              <dd>PC 全体のキーボードの設定 (日本語キーボードか英語キーボードか) と同じになります。</dd>
            </div>
            <div>
              <dt>macOS</dt>
              <dd>キーボードごとの「キーボードの種類」(JIS / ANSI) で決まります。</dd>
            </div>
            <div>
              <dt>iPadOS</dt>
              <dd>外付けキーボードの設定で決まります。</dd>
            </div>
          </dl>
        </details>
        {changed && (
          <div className={cx('layout-impact', missing.count > 0 && 'is-warn')} role="status">
            {missing.count > 0 ? (
              <>
                <p>
                  {LAYOUT_LABEL[layout]} に単独のキーとして無いキーを使っている割り当てが {missing.count} 件あります:{' '}
                  {missing.keys.map((k) => (
                    <kbd key={k}>{keyLabel(k)}</kbd>
                  ))}
                </p>
                <p>これらは書き込まれなくなります。変更したあと、キーを選び直してください。</p>
              </>
            ) : (
              <p>いまの割り当てに、{LAYOUT_LABEL[layout]} で使えなくなるキーはありません。</p>
            )}
            <p>
              割り当ては文字で覚えています。「[」のように両方の配列にあるキーは、変更後もその配列の「[」のキーとして書き込みます。
            </p>
          </div>
        )}
      </div>
    </Dialog>
  );
}
