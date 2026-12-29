// ショートカット一覧からボタンの欄へのドラッグ&ドロップと、一覧の中での並べ替え。
// 一覧の項目が ROLE_MIME でショートカットの id を運び、RoleDrop (割り当て) か useRoleReorder (並べ替え) がそれを受け取る。

import {createElement, useEffect, useRef, useState, type DragEvent, type HTMLAttributes, type ReactNode} from 'react';
import {cx} from './bits';

const ROLE_MIME = 'application/x-lefthand-role';
/** ドラッグ中、落とせる場所を目立たせるために body に付けるクラス */
const DRAGGING_CLASS = 'is-role-dragging';

/**
 * 一覧の項目に付ける。ドラッグでショートカットの id を運ぶ。
 * image を渡すと、つかんだ要素の代わりにその要素 (行全体など) をドラッグ中の絵にする
 */
export function roleDragProps(roleId: string, image?: () => Element | null) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(ROLE_MIME, roleId);
      // 欄へ落とせば割り当て (copy)、一覧の中へ落とせば並べ替え (move)
      e.dataTransfer.effectAllowed = 'copyMove';
      const el = image?.();
      if (el) {
        const box = el.getBoundingClientRect();
        e.dataTransfer.setDragImage(el, e.clientX - box.left, e.clientY - box.top);
      }
      document.body.classList.add(DRAGGING_CLASS);
    },
    onDragEnd: () => document.body.classList.remove(DRAGGING_CLASS),
  };
}

const carriesRole = (e: DragEvent) => e.dataTransfer.types.includes(ROLE_MIME);

/**
 * ショートカットを落とせる場所。onRole を渡さなければ、ただの要素になる。
 * 上に来ている間は is-drop が付く
 */
export function RoleDrop({
  tag = 'div',
  onRole,
  className,
  children,
  ...rest
}: {
  tag?: 'div' | 'td' | 'label' | 'g';
  onRole?: (roleId: string) => void;
  children?: ReactNode;
} & HTMLAttributes<HTMLElement>) {
  const [over, setOver] = useState(false);
  // 中の要素をまたぐたびに enter / leave が来るので、数えて外に出たときだけ外す
  const depth = useRef(0);
  const drop = onRole
    ? {
        onDragEnter: (e: DragEvent) => {
          if (!carriesRole(e)) return;
          depth.current += 1;
          setOver(true);
        },
        onDragOver: (e: DragEvent) => {
          if (!carriesRole(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        },
        onDragLeave: (e: DragEvent) => {
          if (!carriesRole(e)) return;
          depth.current = Math.max(0, depth.current - 1);
          if (depth.current === 0) setOver(false);
        },
        onDrop: (e: DragEvent) => {
          const id = e.dataTransfer.getData(ROLE_MIME);
          depth.current = 0;
          setOver(false);
          if (!id) return;
          e.preventDefault();
          // 欄の外側にある、もっと広い落とし先 (ボタンの枠全体など) には渡さない
          e.stopPropagation();
          onRole(id);
        },
      }
    : {};
  return createElement(
    tag,
    {...rest, ...drop, className: cx(className, onRole && 'role-drop', over && 'is-drop')},
    children,
  );
}

/**
 * 一覧の中での並べ替え。項目に item(id) を付けると、ドラッグ中のショートカットをその項目の上半分に落とせば前へ、
 * 下半分に落とせば後ろへ動かす。落とす位置の項目には is-drop-before / is-drop-after が付く。
 * order は並び全体の id (絞り込みで一部しか出していない一覧でも、全体の並びの中で動かす)
 */
export function useRoleReorder(order: string[], onMove: (roleId: string, beforeId: string | null) => void) {
  const [mark, setMark] = useState<{id: string; after: boolean} | null>(null);
  // ドラッグが終わったら (一覧の外に落とした・やめた)、印を消す
  useEffect(() => {
    if (!mark) return;
    const clear = () => setMark(null);
    document.addEventListener('dragend', clear);
    document.addEventListener('drop', clear);
    return () => {
      document.removeEventListener('dragend', clear);
      document.removeEventListener('drop', clear);
    };
  }, [mark]);

  const isAfter = (e: DragEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    return e.clientY > box.top + box.height / 2;
  };
  const item = (id: string) => ({
    className: mark?.id === id ? (mark.after ? 'is-drop-after' : 'is-drop-before') : undefined,
    onDragOver: (e: DragEvent) => {
      if (!carriesRole(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const after = isAfter(e);
      setMark((m) => (m && m.id === id && m.after === after ? m : {id, after}));
    },
    onDrop: (e: DragEvent) => {
      const dragged = e.dataTransfer.getData(ROLE_MIME);
      setMark(null);
      if (!dragged) return;
      e.preventDefault();
      e.stopPropagation();
      onMove(dragged, isAfter(e) ? (order[order.indexOf(id) + 1] ?? null) : id);
    },
  });
  /** 一覧そのものに付ける。一覧の外へ出たら印を消す */
  const list = {
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMark(null);
    },
  };
  return {item, list};
}
