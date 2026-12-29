// キーを実際に押して組み合わせを決める入力 (キー入力での割り当て) の共通部分。
// フォーカスを持つ要素に keyProps を渡して使う。

import {useRef, useState} from 'react';
import {keyNameFromCode, modFromCode, normalizeMods} from '../model/keys';
import type {Chord, LayoutId, Mod} from '../model/types';

export function modsFromEvent(e: {ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean}): Mod[] {
  const mods: Mod[] = [];
  if (e.ctrlKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');
  if (e.metaKey) mods.push('meta');
  return mods;
}

export function useChordCapture({
  layout,
  onChord,
  onError,
  onCapturing,
}: {
  layout: LayoutId;
  onChord: (chord: Chord) => void;
  /** 対応していないキーを押されたとき。空文字で取り消し */
  onError?: (message: string) => void;
  /** 待ち受けを始めた / やめた */
  onCapturing?: (capturing: boolean) => void;
}) {
  const [capturing, setCapturing] = useState(false);
  /** 押している途中の修飾キー */
  const [pending, setPending] = useState<Mod[]>([]);
  const peak = useRef<Mod[]>([]);

  const stop = () => {
    if (capturing) onCapturing?.(false);
    setCapturing(false);
    setPending([]);
    peak.current = [];
  };
  const start = () => {
    onError?.('');
    setCapturing(true);
    onCapturing?.(true);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!capturing) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    // Esc は「やめる」。Esc そのものは選択欄から選んで割り当てる
    if (e.key === 'Escape') return stop();
    const mods = modsFromEvent(e);
    if (modFromCode(e.code)) {
      setPending(mods);
      if (mods.length >= peak.current.length) peak.current = mods;
      return;
    }
    const name = keyNameFromCode(e.code, layout);
    if (!name) {
      onError?.(`このキー (${e.code || e.key}) は割り当てに対応していません`);
      return;
    }
    onError?.('');
    onChord({mods: normalizeMods(mods), key: name});
    stop();
  };

  const onKeyUp = (e: React.KeyboardEvent) => {
    if (!capturing) return;
    e.preventDefault();
    // 修飾キーだけを押して離した場合は「修飾キーのみ」として確定する
    if (modFromCode(e.code) && modsFromEvent(e).length === 0 && peak.current.length > 0) {
      onChord({mods: normalizeMods(peak.current), key: ''});
      onError?.('');
      stop();
    }
  };

  return {
    capturing,
    pending,
    start,
    stop,
    toggle: () => (capturing ? stop() : start()),
    /** フォーカスを持つ要素に渡す。フォーカスが外れたらやめる */
    keyProps: {onKeyDown, onKeyUp, onBlur: stop},
  };
}
