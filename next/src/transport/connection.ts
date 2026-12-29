// 接続状態 (アプリ全体で 1 つ)。保存はしない。

import {useSyncExternalStore} from 'react';
import type {DeviceDef} from '../model/devices';
import {gestureSupport, type Support} from '../model/firmware';
import {connectBle, connectHid, VirtualTransport, type Transport, type TransportKind} from './transport';

export interface Connection {
  transport: Transport | null;
  /** 接続したときのデバイス定義の id。プロファイルのデバイスと違ってしまったら切断する */
  deviceId: string | null;
  connecting: TransportKind | null;
  error: string;
  /** 書き込み中の進み具合 (0..1)。書き込んでいないときは null */
  writing: number | null;
  /** 最後に書き込んだ内容のハッシュと時刻 */
  written: {hash: string; at: number} | null;
  /** 最後に読んだファームウェアのバージョン。まだ読んでいなければ undefined、読めなかったら null */
  firmware: string | null | undefined;
  /** 書き込みの前に確かめること (ファームウェアが未対応の機能を使っている)。答えるまで書き込まない */
  confirm: WriteConfirm | null;
}

export interface WriteConfirm {
  bytes: Uint8Array;
  hash: string;
  /** 読んだバージョン (読めなかったら null) */
  version: string | null;
  support: Exclude<Support, 'yes'>;
  /** ジェスチャーを割り当てたボタン (「押し方 / ボタン」の形) */
  gestureButtons: string[];
}

const IDLE = {
  transport: null,
  deviceId: null,
  writing: null,
  written: null,
  firmware: undefined,
  confirm: null,
} as const;

let conn: Connection = {...IDLE, connecting: null, error: ''};
const listeners = new Set<() => void>();

function set(patch: Partial<Connection>) {
  conn = {...conn, ...patch};
  listeners.forEach((l) => l());
}

export function useConnection(): Connection {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => conn,
  );
}

function explain(err: unknown, kind: TransportKind): string {
  const e = err as {name?: string; message?: string};
  if (e?.name === 'NotFoundError') return 'デバイスが選ばれませんでした。';
  if (e?.name === 'SecurityError' || e?.name === 'NotAllowedError') {
    return `この表示環境では ${kind === 'hid' ? 'WebHID' : 'Web Bluetooth'} の利用が許可されていません。埋め込み表示ではなく、ページを直接ブラウザで開くと使えます。`;
  }
  return `接続できませんでした: ${e?.message ?? String(err)}`;
}

export async function connect(kind: TransportKind, device: DeviceDef) {
  await disconnect();
  set({connecting: kind, error: ''});
  try {
    const transport =
      kind === 'virtual'
        ? new VirtualTransport()
        : kind === 'hid'
          ? await connectHid(device)
          : await connectBle(device);
    transport.onDisconnect(() => {
      if (conn.transport === transport) set({...IDLE});
    });
    set({...IDLE, transport, deviceId: device.id, connecting: null});
  } catch (err) {
    set({connecting: null, error: explain(err, kind)});
  }
}

/** message を渡すと、切断した理由として接続欄に表示する */
export async function disconnect(message = '') {
  const t = conn.transport;
  if (!t) return;
  set({...IDLE, error: message});
  try {
    // 確認モードのまま切ると実機がキーを送らない状態で残るので、必ず解除してから切る (応答が無くても待ち続けない)
    await Promise.race([t.setDemoMode(false).catch(() => undefined), new Promise((r) => setTimeout(r, 500))]);
    await t.disconnect();
  } catch {
    // すでに切れている
  }
}

/** バージョンを読む。応答が無くても待ち続けない */
async function readFirmware(t: Transport): Promise<string | null> {
  const version = await Promise.race([
    t.firmwareVersion().catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), 3000)),
  ]);
  if (conn.transport === t) set({firmware: version});
  return version;
}

/**
 * 設定を書き込む。書き込み中にもう一度呼ばれても重ねて送らない。
 * 書き込む前にファームウェアのバージョンを読み、ジェスチャーを使っているのに未対応 (か、読めなかった) なら、
 * 書き込まずに確認 (conn.confirm) を出す。そのまま書き込むなら confirmWrite を呼ぶ
 */
export async function write(bytes: Uint8Array, hash: string, gestureButtons: string[] = []) {
  const t = conn.transport;
  if (!t || conn.writing !== null || conn.confirm) return;
  set({error: ''});
  const version = await readFirmware(t);
  if (conn.transport !== t) return;
  const support = gestureSupport(version);
  if (gestureButtons.length > 0 && support !== 'yes') {
    set({confirm: {bytes, hash, version, support, gestureButtons}});
    return;
  }
  await send(t, bytes, hash);
}

/** 確認に「このまま書き込む」と答えた */
export async function confirmWrite() {
  const t = conn.transport;
  const c = conn.confirm;
  set({confirm: null});
  if (t && c) await send(t, c.bytes, c.hash);
}

/** 確認に「書き込まない」と答えた */
export function cancelWrite() {
  set({confirm: null});
}

async function send(t: Transport, bytes: Uint8Array, hash: string) {
  if (conn.transport !== t || conn.writing !== null) return;
  set({writing: 0, error: ''});
  try {
    await t.write(bytes, (p) => conn.transport === t && set({writing: p}));
    if (conn.transport === t) set({written: {hash, at: Date.now()}});
  } catch (err) {
    if (conn.transport === t) {
      set({error: `書き込みに失敗しました: ${(err as Error)?.message ?? String(err)}`});
    }
  } finally {
    if (conn.transport === t) set({writing: null});
  }
}
