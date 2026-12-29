// 小さな共通部品

import {useEffect, useRef, useState, type ReactNode, type RefObject} from 'react';
import {chordParts, isValidChord, PROFILE_MOD_STYLE, type ModStyle} from '../model/keys';
import {actionText} from '../model/resolve';
import type {Action, Chord, Profile} from '../model/types';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * role="radiogroup" / "tablist" の入れ物に付ける。矢印キーで隣の選択肢へ移って選ぶ。
 * (選択肢は button のままなので Tab でも 1 つずつたどれる)
 */
export function arrowNav(e: React.KeyboardEvent<HTMLElement>) {
  const step =
    e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  // Alt + ← (ブラウザの「戻る」) などは横取りしない
  if (!step || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"], [role="tab"]')].filter(
    (el) => !el.hasAttribute('disabled'),
  );
  const at = items.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  const next = items[(at + step + items.length) % items.length];
  next.focus();
  next.click();
}

/** キーキャップ風のキー表記 */
export function Keycaps({chord, os, dim}: {chord: Chord | null | undefined; os: ModStyle; dim?: boolean}) {
  if (!isValidChord(chord)) return null;
  return (
    <span className={cx('kcs', dim && 'kcs-dim')}>
      {chordParts(chord, os).map((part, i) => (
        <kbd className="kc" key={i}>
          {part}
        </kbd>
      ))}
    </span>
  );
}

/** 割り当ての要約: ショートカット名 + キー / キー / 未設定 */
export function ActionSummary({action, profile}: {action: Action | undefined; profile: Profile}) {
  const text = actionText(action, profile);
  if (text.kind === 'unset') return <span className="as as-unset">未設定</span>;
  if (text.kind === 'none') return <span className="as as-unset">何もしない</span>;
  if (action?.kind === 'role') {
    const role = profile.roles.find((r) => r.id === action.roleId);
    return (
      <span className={cx('as', text.problem && 'as-problem')}>
        <span className="as-role">{text.title}</span>
        {role?.chord ? (
          <Keycaps chord={role.chord} os={PROFILE_MOD_STYLE} dim />
        ) : (
          <span className="as-warn">キー未設定</span>
        )}
      </span>
    );
  }
  return (
    <span className="as">
      <Keycaps chord={action?.kind === 'chord' ? action.chord : null} os={PROFILE_MOD_STYLE} />
    </span>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  size,
  view,
}: {
  value: T;
  options: {value: T; label: ReactNode; title?: string}[];
  onChange: (v: T) => void;
  label: string;
  size?: 'sm';
  /** 表示の切り替え (図 / リスト など)。見落とさないよう、選んでいる側を塗って目立たせる */
  view?: boolean;
}) {
  return (
    <div
      className={cx('seg', size === 'sm' && 'seg-sm', view && 'seg-view')}
      role="radiogroup"
      aria-label={label}
      onKeyDown={arrowNav}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          className={cx('seg-item', o.value === value && 'is-on')}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Dialog({
  title,
  onClose,
  children,
  wide,
  size,
  footer,
  returnFocus,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  /** large: 画面いっぱいに近い大きさ (書き込みと動作確認・標準のショートカット定義) */
  size?: 'large';
  footer?: ReactNode;
  /** 閉じたとき、開いたときのボタンが画面から消えていたらフォーカスを返す先 */
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // onClose は毎回新しい関数で渡されるので、ref 経由で呼ぶ (フォーカスを取り直さないため)
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const returnFocusRef = useRef(returnFocus);
  returnFocusRef.current = returnFocus;
  // 開いたときのボタンは描画の時点で覚えておく (中の autoFocus が先にフォーカスを移すため)
  const openerRef = useRef<HTMLElement | null | undefined>(undefined);
  if (openerRef.current === undefined) openerRef.current = document.activeElement as HTMLElement | null;
  useEffect(() => {
    const opener = openerRef.current;
    const box = ref.current;
    // 中の autoFocus の欄にフォーカスがあれば、そのままにする
    if (!box?.contains(document.activeElement)) box?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target as HTMLElement | null)?.closest('[data-capturing]')) {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !box) return;
      // Tab での移動をダイアログの中に閉じ込める
      const items = [
        ...box.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return e.preventDefault();
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!box.contains(active) || active === box) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      // 開いたときのボタンにフォーカスを返す。消えていれば (閉じたことで表示が変わったなど) 代わりの場所へ
      if (opener?.isConnected) opener.focus();
      else returnFocusRef.current?.current?.focus();
    };
  }, []);
  return (
    <div
      className="dlg-backdrop"
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return;
        // 既定の動作のままだと、開いたときのボタンに返したフォーカスがすぐ外れる
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className={cx('dlg', wide && 'dlg-wide', size === 'large' && 'dlg-large')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={ref}
      >
        <header className="dlg-head">
          <h2>{title}</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="閉じる">
            <Icon name="x" />
          </button>
        </header>
        <div className="dlg-body">{children}</div>
        {footer && <footer className="dlg-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export type MenuEntry =
  | {
      kind?: 'item';
      id: string;
      label: ReactNode;
      sub?: ReactNode;
      /** 指定すると menuitemradio になる (選ばれているものに印) */
      checked?: boolean;
      /** 控えめな見た目 (小さめ・薄めの文字) */
      subtle?: boolean;
      onSelect: () => void;
    }
  | {kind: 'separator'; id: string};

/**
 * ボタン + その場に開くメニュー (WAI-ARIA のメニューボタン)。
 * ↑↓ (端で折り返す) / Home / End で移動、Enter / Space で実行、Esc で閉じてボタンへ、Tab やメニューの外を押すと閉じる。
 * 項目を選ぶと、先にボタンへフォーカスを戻してから onSelect を呼ぶ。
 * そこでダイアログを開けば、ダイアログを閉じたあとのフォーカスもボタンに戻る。
 */
export function MenuButton({
  label,
  className,
  title,
  children,
  entries,
  menuLabel,
}: {
  /** ボタンの aria-label (中身の文字だけで足りるときは省略) */
  label?: string;
  className?: string;
  title?: string;
  children: ReactNode;
  entries: MenuEntry[];
  menuLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const items = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];

  // 開いたら、選ばれている項目 (無ければ先頭) にフォーカス
  useEffect(() => {
    if (!open) return;
    const list = items();
    (list.find((el) => el.getAttribute('aria-checked') === 'true') ?? list[0])?.focus();
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const close = (focusButton: boolean) => {
    setOpen(false);
    if (focusButton) btnRef.current?.focus();
  };

  const run = (entry: Extract<MenuEntry, {onSelect: unknown}>) => {
    close(true);
    entry.onSelect();
  };

  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const move = (i: number) => {
      e.preventDefault();
      list[(i + list.length) % list.length]?.focus();
    };
    if (e.key === 'ArrowDown') move(at + 1);
    else if (e.key === 'ArrowUp') move(at < 0 ? list.length - 1 : at - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(list.length - 1);
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'Tab') {
      // フォーカスはそのまま次の要素へ進める
      setOpen(false);
    }
  };

  return (
    <div className="menu-wrap" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className={className}
        title={title}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {children}
      </button>
      {open && (
        <div className="menu" role="menu" aria-label={menuLabel} ref={menuRef} onKeyDown={onMenuKey}>
          {entries.map((entry) =>
            entry.kind === 'separator' ? (
              <div key={entry.id} className="menu-sep" role="separator" />
            ) : (
              <button
                key={entry.id}
                type="button"
                tabIndex={-1}
                role={entry.checked === undefined ? 'menuitem' : 'menuitemradio'}
                aria-checked={entry.checked}
                className={cx('menu-item', entry.checked && 'is-on', entry.subtle && 'is-subtle')}
                onClick={() => run(entry)}
                onKeyDown={(e) => {
                  // Space は keyup で click になるので、押した時点で実行する
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    run(entry);
                  }
                }}
              >
                {entry.checked !== undefined && (
                  <span className="menu-check" aria-hidden="true">
                    {entry.checked && <Icon name="check" size={14} />}
                  </span>
                )}
                <span className="menu-text">
                  <span className="menu-label">{entry.label}</span>
                  {entry.sub && <small>{entry.sub}</small>}
                </span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

const ICONS: Record<string, string> = {
  x: 'M4 4l8 8M12 4l-8 8',
  edit: 'M3 13l.8-3.3L11 2.5l2.5 2.5-7.2 7.2L3 13zM9.5 4l2.5 2.5',
  plus: 'M8 3v10M3 8h10',
  undo: 'M6 4L3 7l3 3M3 7h6a4 4 0 010 8H7',
  redo: 'M10 4l3 3-3 3M13 7H7a4 4 0 000 8h2',
  trash: 'M3 5h10M6 5V3h4v2M5 5l.6 8h4.8L11 5',
  keyboard: 'M2 4.5h12v7H2zM4.5 7h.01M7 7h.01M9.5 7h.01M12 7h.01M5 9.5h6',
  chevron: 'M4 6l4 4 4-4',
  check: 'M3 8.5l3.2 3L13 4.5',
  warn: 'M8 2.5l6 10.5H2zM8 7v3M8 12h.01',
  copy: 'M5.5 5.5h7v7h-7zM3.5 10.5v-7h7',
  download: 'M8 2.5v7M5 7l3 3 3-3M3 13h10',
  upload: 'M8 10V3M5 5.5l3-3 3 3M3 13h10',
  search: 'M7 12A5 5 0 107 2a5 5 0 000 10zM11 11l3 3',
  link: 'M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 014.5 9l1-1',
  layers: 'M8 2.5l6 3-6 3-6-3zM2 8.5l6 3 6-3M2 11l6 3 6-3',
  gyro: 'M8 2.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM2.5 8h11M8 2.5c2 1.6 2 9.4 0 11M8 2.5c-2 1.6-2 9.4 0 11',
  usb: 'M8 13.5v-9M8 4.5L6 6.5M8 4.5l2 2M5 8.5v1.5l3 1.5M11 7.5V9l-3 1.5',
  play: 'M5 3.5v9l7-4.5z',
  stop: 'M4 4h8v8H4z',
  arrow: 'M3 8h10M9.5 4.5L13 8l-3.5 3.5',
  back: 'M13 8H3M6.5 4.5L3 8l3.5 3.5',
  settings: 'M3 4.5h10M3 8h10M3 11.5h10M5.5 3v3M10.5 6.5v3M7 10v3',
};

export function Icon({name, size = 16}: {name: keyof typeof ICONS | string; size?: number}) {
  return (
    <svg
      className="ico"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name] ?? ''} />
    </svg>
  );
}
