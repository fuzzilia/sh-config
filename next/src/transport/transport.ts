// デバイスとの通信。WebHID / Web Bluetooth (と、開発用の仮想デバイス) を同じインターフェースで扱う。
//
// 実機との手順は、従来の sh-config (src/models/KeyConfigHidService.ts・KeyConfigService.ts) と同じ。
// ファームウェア側の対になる実装は sh-controller-rs の shared/src/hid_config.rs と fw-xiao-nrf/src/config_mode.rs。
// 公開済みのファームウェアが受け付ける形なので、番号・UUID・並びは変えない。
//
// 確認モード (ボタンを押すと何が入力されるかを表示する) は、実機のファームウェアに無いので、
// 実機では何も起きない (setDemoMode は何もせず、onInput は呼ばれない)。仮想デバイスだけが入力を起こす。

import {GESTURE_MIN_FIRMWARE} from '../model/firmware';
import type {DeviceInput} from '../model/sim';

export type TransportKind = 'virtual' | 'hid' | 'ble';

export interface Transport {
  kind: TransportKind;
  name: string;
  write(bytes: Uint8Array, onProgress: (ratio: number) => void): Promise<void>;
  /**
   * ファームウェアのバージョン (例: '0.0.9')。読めない経路・読めなかったときは null。
   * 書き込む前に、設定がそのファームウェアで動くかを確かめるのに使う (model/firmware.ts)
   */
  firmwareVersion(): Promise<string | null>;
  /** 確認モード: デバイスがキー入力の代わりに「どのボタンが押されたか」を送ってくる状態にする (実機には無い) */
  setDemoMode(on: boolean): Promise<void>;
  onInput(cb: (ev: DeviceInput) => void): () => void;
  onDisconnect(cb: () => void): void;
  disconnect(): Promise<void>;
}

class Emitter {
  private inputs = new Set<(ev: DeviceInput) => void>();
  private disconnects = new Set<() => void>();
  onInput = (cb: (ev: DeviceInput) => void) => {
    this.inputs.add(cb);
    return () => this.inputs.delete(cb);
  };
  onDisconnect = (cb: () => void) => {
    this.disconnects.add(cb);
  };
  input(ev: DeviceInput) {
    this.inputs.forEach((cb) => cb(ev));
  }
  disconnected() {
    this.disconnects.forEach((cb) => cb());
  }
}

// ---- 仮想デバイス -----------------------------------------------------------

/** 仮想デバイスが名乗れるバージョン: いまの最新 (ジェスチャー未対応) と、ジェスチャーに対応した版 */
export const VIRTUAL_FIRMWARE_OLD = '0.0.9';
export const VIRTUAL_FIRMWARE_NEW = GESTURE_MIN_FIRMWARE;

/** 画面上の絵を操作して入力を起こす、実機の代わり。書き込みは待ち時間だけ再現する */
export class VirtualTransport extends Emitter implements Transport {
  kind = 'virtual' as const;
  name = '仮想デバイス';
  /** 名乗るバージョン。接続のポップアップで切り替えて、未対応のときの流れも試せる (初期値はいまの最新) */
  firmware = VIRTUAL_FIRMWARE_OLD;
  async firmwareVersion() {
    return this.firmware;
  }
  async write(bytes: Uint8Array, onProgress: (ratio: number) => void) {
    const steps = Math.max(4, Math.ceil(bytes.length / 400));
    for (let i = 1; i <= steps; i++) {
      await new Promise((r) => setTimeout(r, 90));
      onProgress(i / steps);
    }
  }
  async setDemoMode() {}
  /** 画面の操作から呼ぶ */
  feed(ev: DeviceInput) {
    this.input(ev);
  }
  async disconnect() {
    this.disconnected();
  }
}

// ---- WebHID (USB) ------------------------------------------------------------
//
// 設定用の HID レポート (レポート ID 0x66、どちら向きも 20 バイト) でやり取りする。
//   ホスト → デバイス: [0] = 2 (SaveSettings)
//     ヘッダー: [1] = 1、[2..4] = 設定全体のバイト数 (LE)
//     データ:   [1] = 0、[2] = 連番、[4..20] = 設定の 16 バイト
//   デバイス → ホスト: [0] = 2 (SaveSettingsReply)、[1] = 結果、[2] = エラーコード
// 1 パケット送るたびに「受け取った」の応答を待ってから次を送る。最後のデータのあとは「完了」が返る。

/** デバイス選択に出す対象。従来の sh-config と同じく、ベンダー ID だけで絞る */
const HID_VENDOR_ID = 0xcafe;
const HID_REPORT_ID = 0x66;
const HID_REPORT_SIZE = 20;
const HID_CHUNK_SIZE = 16;
const HID_REQUEST_SAVE = 2;
const HID_RESPONSE_SAVE_REPLY = 2;
/** 応答を待つ時間。最後のパケットのあとは、デバイスが設定を検証して保存するので長めに待つ */
const HID_REPLY_TIMEOUT = 1000;
const HID_SAVE_TIMEOUT = 5000;

const SaveReply = {
  InvalidState: 1,
  PacketReceived: 2,
  Complete: 3,
  InvalidPacketData: 4,
  InvalidPacketOrder: 5,
  InvalidSetting: 6,
  Unknown: 7,
} as const;

/** 設定をデバイスが受け付けなかったとき (InvalidSetting) のエラーコード */
const SETTING_ERROR: Record<number, string> = {
  2: '設定データの形式のバージョンに、このファームウェアが対応していません',
  3: 'つないだデバイスが、プロファイルで選んだデバイスの種類と違います',
  4: 'このファームウェアが対応していないボタンの割り当て (ジャイロの割り当てなど) が含まれています',
  5: 'このファームウェアが対応していないスティックの割り当てが含まれています',
  6: '設定データが途中で切れています',
};

/** 設定のバイト列を、設定用レポートの中身 (ヘッダー + データ) に分ける */
export function hidSavePackets(bytes: Uint8Array): Uint8Array<ArrayBuffer>[] {
  const header = new Uint8Array(HID_REPORT_SIZE);
  header[0] = HID_REQUEST_SAVE;
  header[1] = 1;
  new DataView(header.buffer).setUint16(2, bytes.length, true);
  const packets = [header];
  for (let i = 0; i * HID_CHUNK_SIZE < bytes.length; i++) {
    const packet = new Uint8Array(HID_REPORT_SIZE);
    packet[0] = HID_REQUEST_SAVE;
    packet[1] = 0;
    packet[2] = i;
    packet.set(bytes.subarray(i * HID_CHUNK_SIZE, (i + 1) * HID_CHUNK_SIZE), 4);
    packets.push(packet);
  }
  return packets;
}

function saveReplyError(result: number, code: number): Error {
  switch (result) {
    case SaveReply.InvalidState:
      return new Error('デバイスが書き込みを受け付けられる状態ではありません。もう一度書き込んでください。');
    case SaveReply.InvalidPacketData:
    case SaveReply.InvalidPacketOrder:
      return new Error(`デバイスがデータを正しく受け取れませんでした (応答 ${result})。もう一度書き込んでください。`);
    case SaveReply.InvalidSetting:
      return new Error(
        `デバイスが設定を受け付けませんでした: ${SETTING_ERROR[code] ?? '設定の内容を読み取れませんでした'} (コード ${code})`,
      );
    default:
      return new Error(`デバイスが設定を保存できませんでした (応答 ${result}、コード ${code})`);
  }
}

export function hidAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'hid' in navigator;
}

/** 設定用レポートを持つインターフェースか (キーボード用と設定用で HID インターフェースが分かれているファームウェアがある) */
function hasConfigReport(d: HIDDevice): boolean {
  return d.collections.some((c) => c.outputReports?.some((r) => r.reportId === HID_REPORT_ID));
}

export async function connectHid(): Promise<Transport> {
  const found = await navigator.hid.requestDevice({filters: [{vendorId: HID_VENDOR_ID}]});
  // 1 台のデバイスが複数の HID インターフェースを持つと、選んだ 1 台ぶんが複数返ってくる
  const hid = found.find(hasConfigReport) ?? found[0];
  if (!hid) throw new Error('デバイスが選ばれませんでした');
  if (!hid.opened) await hid.open();
  const em = new Emitter();

  // 届いた応答。待っている側がいればすぐ渡し、いなければためておく
  type Reply = {result: number; code: number};
  let pending: Reply[] = [];
  let waiter: ((r: Reply) => void) | null = null;
  const onReport = (e: HIDInputReportEvent) => {
    if (e.reportId !== HID_REPORT_ID || e.data.byteLength < 3) return;
    if (e.data.getUint8(0) !== HID_RESPONSE_SAVE_REPLY) return;
    const reply = {result: e.data.getUint8(1), code: e.data.getUint8(2)};
    if (waiter) {
      const w = waiter;
      waiter = null;
      w(reply);
    } else pending.push(reply);
  };
  hid.addEventListener('inputreport', onReport);
  const nextReply = (timeout: number): Promise<Reply> => {
    const queued = pending.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiter = null;
        reject(new Error('デバイスから応答がありません。USB でつながっているか確かめて、もう一度書き込んでください。'));
      }, timeout);
      waiter = (r) => {
        clearTimeout(timer);
        resolve(r);
      };
    });
  };
  const request = async (packet: Uint8Array<ArrayBuffer>, timeout: number): Promise<Reply> => {
    await hid.sendReport(HID_REPORT_ID, packet);
    return nextReply(timeout);
  };

  const onGone = (e: HIDConnectionEvent) => {
    if (e.device === hid) em.disconnected();
  };
  navigator.hid.addEventListener('disconnect', onGone);

  return {
    kind: 'hid',
    name: hid.productName || 'HID デバイス',
    // USB ではバージョンを読む手順が無い
    firmwareVersion: async () => null,
    async write(bytes, onProgress) {
      const [header, ...data] = hidSavePackets(bytes);
      pending = [];
      let reply = await request(header, HID_REPLY_TIMEOUT);
      if (reply.result === SaveReply.InvalidState) {
        // 前の書き込みが途中で止まっていた。デバイスはこの応答とともに受信をやり直せる状態に戻るので、もう一度だけ送る
        reply = await request(header, HID_REPLY_TIMEOUT);
      }
      if (reply.result !== SaveReply.PacketReceived) throw saveReplyError(reply.result, reply.code);
      for (let i = 0; i < data.length; i++) {
        const last = i === data.length - 1;
        reply = await request(data[i], last ? HID_SAVE_TIMEOUT : HID_REPLY_TIMEOUT);
        // 最後のパケットに「受け取った」を返してから「完了」を返すファームウェアにも合わせる
        if (last && reply.result === SaveReply.PacketReceived) reply = await nextReply(HID_SAVE_TIMEOUT);
        if (reply.result !== (last ? SaveReply.Complete : SaveReply.PacketReceived)) {
          throw saveReplyError(reply.result, reply.code);
        }
        onProgress((i + 1) / data.length);
      }
    },
    setDemoMode: async () => undefined,
    onInput: em.onInput,
    onDisconnect: em.onDisconnect,
    async disconnect() {
      hid.removeEventListener('inputreport', onReport);
      navigator.hid.removeEventListener('disconnect', onGone);
      await hid.close();
      em.disconnected();
    },
  };
}

// ---- Web Bluetooth ----------------------------------------------------------
//
// 設定データ全体を、設定用のキャラクタリスティックに 1 回で書き込む (最大 512 バイト。長い分はブラウザが分けて送る)。
// デバイスは、読み取れない設定を保存しないだけで、書き込み自体はエラーにしない。

const BLE_CONFIG_SERVICE = '20fddc1c-6b54-4523-a8dd-728b79f7525f';
const BLE_CONFIG_CHAR = 'ae96f2ae-7485-4b8c-8e79-b353546a47ee';
// バージョンは標準の Device Information Service から読む (sh-controller-rs のファームウェアが出している)
const BLE_DIS_SERVICE = 'device_information';
const BLE_DIS_FIRMWARE = 'firmware_revision_string';

export function bleAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export async function connectBle(): Promise<Transport> {
  // 従来の sh-config と同じ選び方 (設定用のサービスを広告に載せていないファームウェアがあるので、広告では絞らない)
  const ble = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: [BLE_CONFIG_SERVICE, BLE_DIS_SERVICE],
  });
  if (!ble.gatt) throw new Error('このデバイスは GATT 接続に対応していません');
  const server = await ble.gatt.connect();
  let config: BluetoothRemoteGATTCharacteristic;
  try {
    const service = await server.getPrimaryService(BLE_CONFIG_SERVICE);
    config = await service.getCharacteristic(BLE_CONFIG_CHAR);
  } catch (err) {
    server.disconnect();
    throw new Error(
      `設定用の Bluetooth サービスが見つかりません。SH-Controller を選んだか確かめてください。(${(err as Error)?.message ?? String(err)})`,
    );
  }
  const em = new Emitter();
  ble.addEventListener('gattserverdisconnected', () => em.disconnected());
  // GATT の読み書きは同時に 1 つしか受け付けられないので、順番に行う
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(job: () => Promise<T>): Promise<T> => {
    const done = queue.catch(() => undefined).then(job);
    queue = done;
    return done;
  };
  return {
    kind: 'ble',
    name: ble.name || 'Bluetooth デバイス',
    async firmwareVersion() {
      try {
        const dis = await server.getPrimaryService(BLE_DIS_SERVICE);
        const ch = await dis.getCharacteristic(BLE_DIS_FIRMWARE);
        const text = new TextDecoder()
          .decode(await inOrder(() => ch.readValue()))
          .replace(/\0+$/, '')
          .trim();
        return text || null;
      } catch {
        // サービスが無い・読めない (古いファームウェアや、許可されていない環境)
        return null;
      }
    },
    async write(bytes, onProgress) {
      await inOrder(() => config.writeValueWithResponse(new Uint8Array(bytes)));
      onProgress(1);
    },
    setDemoMode: async () => undefined,
    onInput: em.onInput,
    onDisconnect: em.onDisconnect,
    async disconnect() {
      server.disconnect();
    },
  };
}
