// デバイスとの通信。仮想デバイス / WebHID / Web Bluetooth を同じインターフェースで扱う。
//
// !! 実機向けの通信手順 (レポートの形・UUID) はすべて仮のもの !!
// ファームウェアの仕様が決まったら、このファイルの定数とエンコード / デコードを合わせて直す。
// 実機が無いため WebHID / Web Bluetooth の経路は動作確認できていない。

import type {DeviceDef} from '../model/devices';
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
  /** 確認モード: デバイスがキー入力の代わりに「どのボタンが押されたか」を送ってくる状態にする */
  setDemoMode(on: boolean): Promise<void>;
  onInput(cb: (ev: DeviceInput) => void): () => void;
  onDisconnect(cb: () => void): void;
  disconnect(): Promise<void>;
}

// ---- 仮の通信仕様 -----------------------------------------------------------

/** ベンダー定義 Usage Page。実機の HID ディスクリプタに合わせる */
export const HID_USAGE_PAGE = 0xff00;
export const HID_USAGE = 0x01;
const HID_REPORT_SIZE = 63;
export const BLE_SERVICE = '4c480001-6b6d-4170-8a3e-6c6566746864';
const BLE_CHAR_WRITE = '4c480002-6b6d-4170-8a3e-6c6566746864';
const BLE_CHAR_NOTIFY = '4c480003-6b6d-4170-8a3e-6c6566746864';
const BLE_CHUNK = 180;
// バージョンは標準の Device Information Service から読む (こちらは仮ではなく、sh-controller-rs が実際に出している)
const BLE_DIS_SERVICE = 'device_information';
const BLE_DIS_FIRMWARE = 'firmware_revision_string';

const CMD_BEGIN = 0x01; // [cmd, 総バイト数 (u32 LE)]
const CMD_CHUNK = 0x02; // [cmd, 長さ, データ...]
const CMD_COMMIT = 0x03; // [cmd]
const CMD_DEMO = 0x10; // [cmd, 0 | 1]

const EV_BUTTON = 0x21; // [ev, control 番号, 0 | 1]
const EV_STICK = 0x22; // [ev, control 番号, x (i8), y (i8)]
const EV_STICK_PRESS = 0x23; // [ev, control 番号, 0 | 1]
const EV_TILT = 0x24; // [ev, roll (i8 度), pitch (i8 度), yaw (i8 度)]

function* frames(bytes: Uint8Array, chunkSize: number): Generator<Uint8Array<ArrayBuffer>> {
  const begin = new Uint8Array(5);
  begin[0] = CMD_BEGIN;
  new DataView(begin.buffer).setUint32(1, bytes.length, true);
  yield begin;
  for (let off = 0; off < bytes.length; off += chunkSize) {
    const part = bytes.subarray(off, off + chunkSize);
    const frame = new Uint8Array(2 + part.length);
    frame[0] = CMD_CHUNK;
    frame[1] = part.length;
    frame.set(part, 2);
    yield frame;
  }
  yield new Uint8Array([CMD_COMMIT]);
}

function decodeInput(data: DataView, device: DeviceDef): DeviceInput | null {
  if (data.byteLength < 3) return null;
  const id = device.controls[data.getUint8(1)]?.id;
  switch (data.getUint8(0)) {
    case EV_BUTTON:
      return id ? {type: 'button', id, down: data.getUint8(2) !== 0} : null;
    case EV_STICK:
      return id && data.byteLength >= 4
        ? {
            type: 'stick',
            id,
            x: data.getInt8(2) / 127,
            y: data.getInt8(3) / 127,
          }
        : null;
    case EV_STICK_PRESS:
      return id ? {type: 'stickPress', id, down: data.getUint8(2) !== 0} : null;
    case EV_TILT:
      return data.byteLength >= 4
        ? {
            type: 'tilt',
            roll: data.getInt8(1),
            pitch: data.getInt8(2),
            yaw: data.getInt8(3),
          }
        : null;
    default:
      return null;
  }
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

// ---- WebHID -----------------------------------------------------------------

export function hidAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'hid' in navigator;
}

export async function connectHid(device: DeviceDef): Promise<Transport> {
  const [hid] = await navigator.hid.requestDevice({
    filters: [{usagePage: HID_USAGE_PAGE, usage: HID_USAGE}],
  });
  if (!hid) throw new Error('デバイスが選ばれませんでした');
  if (!hid.opened) await hid.open();
  const em = new Emitter();
  const onReport = (e: HIDInputReportEvent) => {
    const ev = decodeInput(e.data, device);
    if (ev) em.input(ev);
  };
  hid.addEventListener('inputreport', onReport);
  const onGone = (e: HIDConnectionEvent) => {
    if (e.device === hid) em.disconnected();
  };
  navigator.hid.addEventListener('disconnect', onGone);
  const send = (frame: Uint8Array) => {
    const report = new Uint8Array(HID_REPORT_SIZE);
    report.set(frame);
    return hid.sendReport(0, report);
  };
  return {
    kind: 'hid',
    name: hid.productName || 'HID デバイス',
    // USB ではバージョンを読む手順が決まっていない
    firmwareVersion: async () => null,
    async write(bytes, onProgress) {
      const all = [...frames(bytes, HID_REPORT_SIZE - 2)];
      for (let i = 0; i < all.length; i++) {
        await send(all[i]);
        onProgress((i + 1) / all.length);
      }
    },
    setDemoMode: (on) => send(new Uint8Array([CMD_DEMO, on ? 1 : 0])),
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

export function bleAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export async function connectBle(device: DeviceDef): Promise<Transport> {
  const ble = await navigator.bluetooth.requestDevice({
    filters: [{services: [BLE_SERVICE]}],
    // バージョンを読むために、Device Information Service も使えるようにしておく
    optionalServices: [BLE_DIS_SERVICE],
  });
  if (!ble.gatt) throw new Error('このデバイスは GATT 接続に対応していません');
  const server = await ble.gatt.connect();
  const service = await server.getPrimaryService(BLE_SERVICE);
  const writeChar = await service.getCharacteristic(BLE_CHAR_WRITE);
  const notifyChar = await service.getCharacteristic(BLE_CHAR_NOTIFY);
  const em = new Emitter();
  const onValue = () => {
    const ev = notifyChar.value ? decodeInput(notifyChar.value, device) : null;
    if (ev) em.input(ev);
  };
  notifyChar.addEventListener('characteristicvaluechanged', onValue);
  await notifyChar.startNotifications();
  ble.addEventListener('gattserverdisconnected', () => em.disconnected());
  // GATT の書き込みは同時に 1 つしか受け付けられないので、順番に送る
  let queue: Promise<unknown> = Promise.resolve();
  const send = (frame: BufferSource): Promise<void> => {
    const sent = queue.catch(() => undefined).then(() => writeChar.writeValueWithResponse(frame));
    queue = sent;
    return sent;
  };
  return {
    kind: 'ble',
    name: ble.name || 'Bluetooth デバイス',
    async firmwareVersion() {
      try {
        const dis = await server.getPrimaryService(BLE_DIS_SERVICE);
        const ch = await dis.getCharacteristic(BLE_DIS_FIRMWARE);
        // GATT の読み書きは同時に 1 つなので、書き込みと同じ列に並べる
        const read = queue.catch(() => undefined).then(() => ch.readValue());
        queue = read;
        const text = new TextDecoder()
          .decode(await read)
          .replace(/\0+$/, '')
          .trim();
        return text || null;
      } catch {
        // サービスが無い・読めない (古いファームウェアや、許可されていない環境)
        return null;
      }
    },
    async write(bytes, onProgress) {
      const all = [...frames(bytes, BLE_CHUNK)];
      for (let i = 0; i < all.length; i++) {
        await send(all[i]);
        onProgress((i + 1) / all.length);
      }
    },
    setDemoMode: (on) => send(new Uint8Array([CMD_DEMO, on ? 1 : 0])),
    onInput: em.onInput,
    onDisconnect: em.onDisconnect,
    async disconnect() {
      notifyChar.removeEventListener('characteristicvaluechanged', onValue);
      server.disconnect();
    },
  };
}
