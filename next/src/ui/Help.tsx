// 説明を読む「?」ボタン。押すと、ボタンのそばに説明のポップアップを出す。
// 画面に常に出しておくほどではない説明を、ここに移す。

import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {cx} from './bits';

export function HelpButton({label, children, small}: {label: string; children: ReactNode; small?: boolean}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{left: number; top: number} | null>(null);

  useLayoutEffect(() => {
    if (!open) return setPos(null);
    const a = button.current?.getBoundingClientRect();
    const h = pop.current?.offsetHeight ?? 260;
    if (!a) return;
    const w = Math.min(340, window.innerWidth - 16);
    const below = a.bottom + 6;
    setPos({
      left: Math.max(8, Math.min(a.left - 12, window.innerWidth - w - 8)),
      // 下に入りきらなければ上に出す
      top: below + h > window.innerHeight - 8 ? Math.max(8, a.top - 6 - h) : below,
    });
    pop.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 説明だけを閉じる (下にあるポップアップやダイアログは閉じない)
      e.stopPropagation();
      close();
      button.current?.focus();
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !button.current?.contains(t)) close();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={cx('help-btn', small && 'is-small', open && 'is-on')}
        aria-label={label}
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((o) => !o)}
      >
        ?
      </button>
      {open &&
        // 図のラベル (SVG の foreignObject) の中から開いても画面を基準に置けるように、body の直下に出す
        createPortal(
          <div
            ref={pop}
            className="help-pop"
            role="dialog"
            aria-label={label}
            tabIndex={-1}
            style={pos ? {left: pos.left, top: pos.top} : {visibility: 'hidden'}}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
