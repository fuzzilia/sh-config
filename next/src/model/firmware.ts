// ファームウェアのバージョンと、機能への対応。
//
// バージョンは、書き込むときに BLE の Device Information Service (0x180A) の
// Firmware Revision String (0x2A26) から読む (fuzzilia/sh-controller-rs が '0.0.9' や '0.0.9-dev' の形で出している)。
// C++ 版のファームウェア (sh-controller-nrf52 / sh-controller-xiao) は独自のバージョンを出していないので、
// 番号の形で読めない文字列は「古いファームウェア」とみなす。

/**
 * ジェスチャーに対応する最初のバージョン。
 * !! 仮の値 !! ファームウェアにジェスチャーを実装する版の番号が決まったら直す (いまの最新は 0.0.9 で、未実装)
 */
export const GESTURE_MIN_FIRMWARE = '0.1.0';

/** 'yes' 対応 / 'no' 未対応 / 'unknown' バージョンを読めなかった */
export type Support = 'yes' | 'no' | 'unknown';

/** '0.1.2' や '0.1.2-dev' の先頭の番号。番号の形でなければ null */
export function parseFirmwareVersion(text: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(text.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function atLeast(version: [number, number, number], min: [number, number, number]): boolean {
  for (let i = 0; i < 3; i++) {
    if (version[i] !== min[i]) return version[i] > min[i];
  }
  return true;
}

/** version は読み取った文字列。読めなかったときは null */
export function gestureSupport(version: string | null): Support {
  if (version === null) return 'unknown';
  const v = parseFirmwareVersion(version);
  // 番号の形でない文字列を返すのは、独自のバージョンを出していない古いファームウェア
  if (!v) return 'no';
  return atLeast(v, parseFirmwareVersion(GESTURE_MIN_FIRMWARE)!) ? 'yes' : 'no';
}
