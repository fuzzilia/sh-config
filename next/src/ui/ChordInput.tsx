// キーの組み合わせを決める入力。修飾キーは小さいキーを押してオン / オフし、キーは選択欄から選ぶ (GUI での設定が主)。
// 右端のキーボードのボタンを押すと、実際にキーを押して設定する入力に切り替わる。
// 図のラベルの中 (小さい表示) と、ショートカットの編集・詳細のポップアップ・リスト (ふつうの表示) で同じ部品を使う。

import {useState} from 'react';
import {
  isValidChord,
  keyExists,
  keyGroups,
  keyLabel,
  LAYOUT_LABEL,
  normalizeMods,
  PROFILE_MOD_STYLE,
} from '../model/keys';
import {chordUsages, type Usage} from '../model/resolve';
import type {Chord, LayoutId, Mod} from '../model/types';
import {cx, Icon, Keycaps} from './bits';
import {useChordCapture} from './chordCapture';
import {useApp} from './context';
import {requestLayoutDialog} from './LayoutDialog';
import {ModToggles} from './ModToggles';

/** 修飾キーの小さいキー + キーの選択欄 + キー入力に切り替えるボタン の 1 行 */
export function ChordLine({
  chord,
  onChange,
  layout,
  label,
  compact = false,
  keep,
  clearText = 'キーを消す',
  onError,
  onCapturing,
  idPrefix,
}: {
  chord: Chord | null;
  onChange: (chord: Chord | null) => void;
  layout: LayoutId;
  /** 読み上げ用の、どの入力か */
  label: string;
  /** 図のラベルの中に入れる小さい表示 */
  compact?: boolean;
  /** キー以外の値 (「何もしない」など) が入っているときに、選択欄にそのまま出す文字 */
  keep?: string;
  /** 選択欄の末尾の「消す」の文字 */
  clearText?: string;
  onError?: (message: string) => void;
  /** キー入力の待ち受けを始めた / やめた */
  onCapturing?: (capturing: boolean) => void;
  idPrefix?: string;
}) {
  const capture = useChordCapture({layout, onChord: onChange, onError, onCapturing});
  const mods = chord?.mods ?? [];
  const key = chord?.key ?? '';
  const set = (next: Chord) => onChange(isValidChord(next) ? next : null);
  const toggleMod = (m: Mod) =>
    set({mods: normalizeMods(mods.includes(m) ? mods.filter((x) => x !== m) : [...mods, m]), key});
  const groups = keyGroups(layout);
  // 一覧に無いキーが入っているときも、選択欄に今の値を出す
  const listed = groups.some((g) => g.keys.includes(key));
  const missing = key !== '' && !keyExists(key, layout);
  const filled = isValidChord(chord) || keep !== undefined;
  return (
    <span
      className={cx(
        'chord-line',
        compact && 'is-compact',
        !filled && 'is-empty',
        missing && 'is-missing',
        capture.capturing && 'is-capturing',
      )}
    >
      {capture.capturing ? (
        <span className="chord-wait">
          {capture.pending.length > 0 && <Keycaps chord={{mods: capture.pending, key: ''}} os={PROFILE_MOD_STYLE} />}
          キーを押してください…
        </span>
      ) : (
        <>
          <ModToggles label={label} mods={mods} onToggle={toggleMod} />
          <select
            id={idPrefix && `${idPrefix}-key`}
            className="chord-keysel"
            aria-label={`${label} のキー`}
            title={missing ? `「${keyLabel(key)}」は、いまのキー配列に単独のキーとして存在しません` : undefined}
            value={keep !== undefined ? '__keep' : key}
            onChange={(e) => {
              const v = e.target.value;
              if (v === '__clear') onChange(null);
              else if (v !== '__keep') set({mods, key: v});
            }}
          >
            <option value="">{mods.length > 0 ? '(キーなし)' : '未設定'}</option>
            {keep !== undefined && <option value="__keep">{keep}</option>}
            {key !== '' && !listed && (
              <option value={key}>
                {keyLabel(key)}
                {missing ? ' (この配列に無いキー)' : ''}
              </option>
            )}
            {groups.map((g) => (
              <optgroup key={g.id} label={g.label}>
                {g.keys.map((k) => (
                  <option key={k} value={k}>
                    {keyLabel(k)}
                  </option>
                ))}
              </optgroup>
            ))}
            {filled && <option value="__clear">{clearText}</option>}
          </select>
        </>
      )}
      <button
        type="button"
        id={idPrefix && `${idPrefix}-capture`}
        className="chord-kbd"
        data-capturing={capture.capturing || undefined}
        aria-pressed={capture.capturing}
        aria-label={`${label} をキー入力で設定する`}
        title={
          capture.capturing
            ? 'キー入力をやめる (Esc)'
            : 'キー入力で設定する: 押してから、割り当てたいキーを実際に押します'
        }
        onClick={capture.toggle}
        {...capture.keyProps}
      >
        <Icon name="keyboard" size={compact ? 15 : 17} />
      </button>
    </span>
  );
}

export function ChordInput({
  chord,
  onChange,
  showUsage = false,
  ignoreUsage,
  idPrefix,
  label,
}: {
  chord: Chord | null;
  onChange: (chord: Chord | null) => void;
  /** 標準のショートカットとの重なりを下に表示する */
  showUsage?: boolean;
  /** 重なりとして数えないもの (取り込み元など) */
  ignoreUsage?: (u: Usage) => boolean;
  idPrefix: string;
  /** 読み上げ用の名前 (一覧の行など、同じ入力が並ぶときにどの入力か分かるようにする)。省略時は汎用の名前 */
  label?: string;
}) {
  const {profile, usage} = useApp();
  const {layout} = profile;
  const [error, setError] = useState('');
  const [capturing, setCapturing] = useState(false);
  const key = chord?.key ?? '';
  const usages = showUsage ? chordUsages(chord, usage).filter((u) => !ignoreUsage?.(u)) : [];
  const missing = chord && key && !keyExists(key, layout);

  return (
    <div className="chord">
      <ChordLine
        chord={chord}
        onChange={onChange}
        layout={layout}
        label={label ?? 'キー'}
        onError={setError}
        onCapturing={setCapturing}
        idPrefix={idPrefix}
      />
      {capturing && (
        <p className="hint">
          ブラウザや OS が先に処理するキー (Ctrl+W、Alt+Tab など) は押しても入力できません。その場合は Esc
          でやめて、修飾キーとキーを選んでください。
        </p>
      )}
      {error && <p className="hint hint-warn">{error}</p>}
      {missing && (
        <p className="hint hint-warn">
          「{keyLabel(key)}」は、いまのキー配列「{LAYOUT_LABEL[layout]}」に単独のキーとして存在しません。{' '}
          <button type="button" className="link-btn" onClick={requestLayoutDialog}>
            キー配列を変更…
          </button>
        </p>
      )}
      {usages.length > 0 && (
        <ul className="usage-list">
          {usages.map((u) => (
            <li key={`${u.defId}/${u.entryId}`} className={cx('usage', u.soft ? 'usage-soft' : `usage-${u.kind}`)}>
              <Icon name={u.soft ? 'link' : 'warn'} size={13} />
              <span>
                <b>{u.defName}</b> の「{u.entryName}」と同じキーです
                {u.soft && ' (多くのアプリで共通の操作)'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
