// 「デバイスへの接続と書き込み」のポップアップ: デバイスへの接続と、設定の書き込み。
// ボタンを押すと何が入力されるかの確認モード (DemoPanel) は作り込みを保留していて、いまは画面に出していない

import {useEffect, useMemo, useRef, useState} from 'react';
import {compileProfile, type CompileResult} from '../model/compile';
import {GESTURE_MIN_FIRMWARE} from '../model/firmware';
import {PROFILE_MOD_STYLE} from '../model/keys';
import {Simulator, type DeviceInput, type OutputEvent} from '../model/sim';
import {getState, activeProfile} from '../model/store';
import {BASE, type Chord, type LayerId} from '../model/types';
import {BUTTON_KIND_LABEL, layerClass, layerExists, layerName} from '../model/resolve';
import {
  cancelWrite,
  confirmWrite,
  connect,
  disconnect,
  useConnection,
  write as writeToDevice,
} from '../transport/connection';
import {
  bleAvailable,
  hidAvailable,
  VIRTUAL_FIRMWARE_NEW,
  VIRTUAL_FIRMWARE_OLD,
  VirtualTransport,
  type TransportKind,
} from '../transport/transport';
import {cx, Dialog, Icon, Keycaps} from './bits';
import {useApp} from './context';
import {DeviceCanvas} from './DeviceCanvas';

/** 仮想デバイス (実機の代わりに書き込みの流れだけを試すもの) は、開発用のサーバー (yarn dev:next) でだけ出す */
const SHOW_VIRTUAL = import.meta.env.DEV;

export const KIND_LABEL: Record<TransportKind, string> = {
  virtual: '仮想デバイス',
  hid: 'USB (WebHID)',
  ble: 'Bluetooth',
};

/**
 * 書き込みの状態。デバイスパネルとポップアップの両方で同じものを使う
 * (どちらで書き込んでも、接続の状態は connection.ts に 1 つだけなので両方に反映される)
 */
export function useWriteStatus() {
  const {profile, device} = useApp();
  const conn = useConnection();
  const compiled = useMemo(() => compileProfile(profile, device), [profile, device]);
  const progress = conn.writing;
  const transport = conn.transport;
  const dirty = !!transport && conn.written?.hash !== compiled.hash;
  const text = !transport
    ? '接続すると書き込めます'
    : progress !== null
      ? `書き込んでいます… ${Math.round(progress * 100)}%`
      : dirty
        ? conn.written
          ? '書き込んだあとに変更があります'
          : 'まだ書き込んでいません'
        : `書き込み済み (${new Date(conn.written!.at).toLocaleTimeString()})`;
  return {
    conn,
    compiled,
    progress,
    transport,
    dirty,
    /** 状態の文 */
    text,
    /** 状態の文に付ける class */
    tone: cx('write-state', transport && progress === null && (dirty ? 'is-dirty' : 'is-clean')),
    write: () => writeToDevice(compiled.bytes, compiled.hash, compiled.gestureButtons),
  };
}

/**
 * 書き込みの前の確認。ジェスチャーを使っているのに、つないでいるデバイスのファームウェアが未対応
 * (か、バージョンを読めなかった) ときに出る。どこから書き込んでも出せるよう、App で 1 つだけ描く
 */
export function FirmwareConfirm() {
  const {confirm} = useConnection();
  if (!confirm) return null;
  const unknown = confirm.support === 'unknown';
  return (
    <Dialog
      title={
        unknown
          ? 'ファームウェアのバージョンを確認できませんでした'
          : `ファームウェアが「${BUTTON_KIND_LABEL.gesture}」に未対応です`
      }
      onClose={cancelWrite}
      footer={
        <>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => void confirmWrite()}>
            このまま書き込む
          </button>
          <button type="button" className="btn btn-primary" autoFocus onClick={cancelWrite}>
            書き込まない
          </button>
        </>
      }
    >
      <div className="fw-confirm">
        {unknown ? (
          <p>
            デバイスからファームウェアのバージョンを読めなかったので、「{BUTTON_KIND_LABEL.gesture}
            」に対応しているか分かりません。「{BUTTON_KIND_LABEL.gesture}」は {GESTURE_MIN_FIRMWARE} 以降で使えます。
          </p>
        ) : (
          <p>
            つないでいるデバイスのファームウェアは <b className="num">{confirm.version}</b> です。「
            {BUTTON_KIND_LABEL.gesture}」は <b className="num">{GESTURE_MIN_FIRMWARE}</b> 以降で使えます。
          </p>
        )}
        <p>
          {unknown ? '未対応のファームウェアに書き込むと' : 'このまま書き込むと'}
          、「{BUTTON_KIND_LABEL.gesture}」にした次のボタンは何も入力しません。ほかの割り当てはそのまま使えます。
        </p>
        <ul className="fw-confirm-list">
          {confirm.gestureButtons.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

/** 最後に読んだファームウェアのバージョン。仮想デバイスでは、名乗るバージョンを切り替えられる */
function FirmwareInfo() {
  const {transport, firmware} = useConnection();
  const [, redraw] = useState(0);
  if (!transport) return null;
  if (transport instanceof VirtualTransport) {
    return (
      <label className="fw-info" htmlFor="virtual-firmware">
        <span>仮想デバイスのファームウェア</span>
        <select
          id="virtual-firmware"
          className="select"
          value={transport.firmware}
          onChange={(e) => {
            transport.firmware = e.target.value;
            redraw((n) => n + 1);
          }}
        >
          <option value={VIRTUAL_FIRMWARE_OLD}>
            {VIRTUAL_FIRMWARE_OLD} ({BUTTON_KIND_LABEL.gesture} 未対応)
          </option>
          <option value={VIRTUAL_FIRMWARE_NEW}>
            {VIRTUAL_FIRMWARE_NEW} ({BUTTON_KIND_LABEL.gesture} 対応)
          </option>
        </select>
      </label>
    );
  }
  if (firmware === undefined) return null;
  return (
    <p className="fw-info">
      <span>ファームウェア</span>
      {firmware === null ? (
        <span className="faint">バージョンを読めませんでした</span>
      ) : (
        <b className="num">{firmware}</b>
      )}
    </p>
  );
}

/** ポップアップ「デバイスへの接続と書き込み」。閉じても接続は切らない */
export function DeviceDialog({onClose}: {onClose: () => void}) {
  return (
    <Dialog title="デバイスへの接続と書き込み" onClose={onClose} wide>
      <DeviceView />
    </Dialog>
  );
}

/** デバイスに送るデータの中身。確かめるための表示で、どこかに読み込ませるデータではない */
function SentData({compiled}: {compiled: CompileResult}) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const text = useMemo(() => {
    if (!open) return '';
    const hex = Array.from(compiled.bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
    return JSON.stringify({...compiled.keymap, bytes: hex}, null, 2);
  }, [open, compiled]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('コピーしました。');
    } catch {
      setNotice('コピーできませんでした。欄を選択して手動でコピーしてください。');
    }
  };
  return (
    <details className="sent-data" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>送るデータを見る</summary>
      <p className="hint">
        確認のための表示です。bytes がデバイスに送るバイト列 (16 進)
        で、それ以外は同じ内容を押し方ごとに読める形にしたものです。 キーは [修飾キーのビット, HID のコード]
        で表しています。
      </p>
      <textarea className="code" readOnly aria-label="デバイスに送るデータ" value={text} />
      <div className="sent-data-bar">
        <button type="button" className="btn btn-sm" onClick={() => void copy()}>
          <Icon name="copy" size={14} /> コピー
        </button>
        <span className="hint" role="status">
          {notice}
        </span>
      </div>
    </details>
  );
}

export function DeviceView() {
  const {device} = useApp();
  const {conn, compiled, progress, transport, text, tone, write} = useWriteStatus();

  const hid = hidAvailable();
  const ble = bleAvailable();

  return (
    <div className="dev">
      <div className="dev-side">
        <section className="card">
          <p className="eyebrow">STEP 1</p>
          <h2>接続</h2>
          {transport ? (
            <>
              <p className="conn-state is-on">
                <span className="dot" />
                <b>{transport.name}</b> に接続中 <small>({KIND_LABEL[transport.kind]})</small>
              </p>
              <FirmwareInfo />
              <button type="button" className="btn" onClick={() => void disconnect()}>
                切断する
              </button>
            </>
          ) : (
            <>
              <p className="conn-state">
                <span className="dot" />
                未接続
              </p>
              <div className="conn-buttons">
                {SHOW_VIRTUAL && (
                  <button
                    type="button"
                    className="btn"
                    disabled={conn.connecting !== null}
                    onClick={() => void connect('virtual', device)}
                  >
                    <Icon name="play" size={14} /> 仮想デバイスで試す (開発用)
                  </button>
                )}
                {device.transports.includes('hid') && (
                  <button
                    type="button"
                    className="btn"
                    disabled={!hid || conn.connecting !== null}
                    onClick={() => void connect('hid', device)}
                  >
                    <Icon name="usb" size={14} /> USB (WebHID) で接続
                  </button>
                )}
                {device.transports.includes('ble') && (
                  <button
                    type="button"
                    className="btn"
                    disabled={!ble || conn.connecting !== null}
                    onClick={() => void connect('ble', device)}
                  >
                    <Icon name="link" size={14} /> Bluetooth で接続
                  </button>
                )}
              </div>
              {((device.transports.includes('hid') && !hid) || (device.transports.includes('ble') && !ble)) && (
                <p className="hint">
                  このブラウザは WebHID / Web Bluetooth の一部に対応していません (Chrome / Edge で使えます)。
                </p>
              )}
            </>
          )}
          {conn.error && (
            <p className="hint hint-warn" role="alert">
              {conn.error}
            </p>
          )}
        </section>

        <section className="card">
          <p className="eyebrow">STEP 2</p>
          <h2>書き込み</h2>
          <dl className="facts">
            <div>
              <dt>押し方</dt>
              <dd>{compiled.keymap.layers.length}</dd>
            </div>
            <div>
              <dt>割り当て</dt>
              <dd>{compiled.count}</dd>
            </div>
            <div>
              <dt>データ量</dt>
              <dd>{compiled.bytes.length.toLocaleString()} B</dd>
            </div>
          </dl>
          <p className="hint">
            書き込むのはキーの割り当てだけで、現行の SH-Config
            と同じ形式です。ショートカットの名前、OS、キー配列はデバイスには入らず、このブラウザの中にだけ保存されます。
          </p>
          {compiled.gestureButtons.length > 0 && (
            <p className="hint">
              「{BUTTON_KIND_LABEL.gesture}」のボタンが {compiled.gestureButtons.length} 個あります。「
              {BUTTON_KIND_LABEL.gesture}」はファームウェアが {GESTURE_MIN_FIRMWARE}{' '}
              以降のデバイスで使えます。書き込むときにバージョンを確かめます。
            </p>
          )}
          {compiled.warnings.length > 0 && (
            <details className="warnings">
              <summary>
                <Icon name="warn" size={14} /> 書き込まれない割り当てが {compiled.warnings.length} 件あります
              </summary>
              <ul>
                {compiled.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </details>
          )}
          <button
            type="button"
            className="btn btn-primary btn-wide"
            disabled={!transport || progress !== null}
            onClick={() => void write()}
          >
            <Icon name="upload" size={14} />
            {progress !== null ? `書き込み中… ${Math.round(progress * 100)}%` : 'デバイスに書き込む'}
          </button>
          {progress !== null && <progress className="bar" value={progress} max={1} />}
          <p className={tone}>{text}</p>
          <SentData compiled={compiled} />
        </section>
      </div>
    </div>
  );
}

interface LogItem extends OutputEvent {
  id: number;
}

/** 確認モード。作り込みを保留していて、いまはどこからも出していない */
export function DemoPanel() {
  const {profile, device} = useApp();
  const conn = useConnection();
  const transport = conn.transport;
  const connectedId = conn.deviceId;
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<LogItem[]>([]);
  const [held, setHeld] = useState<Chord[]>([]);
  const [pressed, setPressed] = useState<Set<string>>(new Set());
  const [layerId, setLayerId] = useState<LayerId>(BASE);
  const [stickPos, setStickPos] = useState<Record<string, {x: number; y: number}>>({});
  const [tilt, setTilt] = useState({roll: 0, pitch: 0, yaw: 0});
  const [latch, setLatch] = useState(false);
  const simRef = useRef<Simulator | null>(null);
  const logSeq = useRef(0);
  const isVirtual = transport?.kind === 'virtual';

  // 確認は常に編集中の最新設定で判定する
  useEffect(() => {
    // つないでいるデバイスがプロファイルのものと違うときは、すぐ切断されるので始めない
    if (!running || !transport || connectedId !== device.id) return;
    const sim = new Simulator(
      () => activeProfile(getState()),
      device,
      // 記録の id は画面側で振る (判定器を作り直しても重ならないように)
      (e) => setLog((prev) => [{...e, id: ++logSeq.current}, ...prev].slice(0, 60)),
    );
    simRef.current = sim;
    const off = transport.onInput((ev) => {
      sim.input(ev);
      setHeld(sim.heldChords());
      setPressed(sim.pressedButtons());
      setLayerId(sim.activeLayer);
      if (ev.type === 'stick') setStickPos((p) => ({...p, [ev.id]: {x: ev.x, y: ev.y}}));
      if (ev.type === 'tilt') setTilt({roll: ev.roll, pitch: ev.pitch, yaw: ev.yaw});
    });
    void transport.setDemoMode(true).catch(() => undefined);
    return () => {
      off();
      void transport.setDemoMode(false).catch(() => undefined);
      simRef.current = null;
      setHeld([]);
      setPressed(new Set());
      setLayerId(BASE);
      setStickPos({});
      setTilt({roll: 0, pitch: 0, yaw: 0});
    };
  }, [running, transport, device, connectedId]);

  useEffect(() => {
    if (!transport) setRunning(false);
  }, [transport]);

  // 確認中にプロファイルを切り替えたら、押しっぱなしの状態を持ち越さない
  useEffect(() => {
    simRef.current?.reset();
    setHeld([]);
    setPressed(new Set());
    setLayerId(BASE);
    setStickPos({});
    setTilt({roll: 0, pitch: 0, yaw: 0});
  }, [profile.id]);

  const feed = (ev: DeviceInput) => {
    if (transport instanceof VirtualTransport) transport.feed(ev);
  };

  const onButton = (id: string, down: boolean) => {
    const sticky = latch || profile.combos.includes(id);
    if (!sticky) return feed({type: 'button', id, down});
    // 押しっぱなし固定: クリックのたびに押す / 離すを切り替える
    if (down) feed({type: 'button', id, down: !pressed.has(id)});
  };

  const setTiltAxis = (axis: 'roll' | 'pitch' | 'yaw', value: number) => {
    const next = {...tilt, [axis]: value};
    feed({type: 'tilt', ...next});
  };

  const sticks = device.controls.filter((c) => c.type === 'stick');
  // 元に戻す等で押し方が無くなっていたら通常を表示する
  const shownLayer = running && layerExists(profile, layerId) ? layerId : BASE;

  return (
    <section className="card demo">
      <header className="demo-head">
        <div>
          <p className="eyebrow">STEP 3</p>
          <h2>確認モード</h2>
          <p className="hint">
            デバイスのボタンを押すと、どのキーが入力されるかを表示します。実際のキー入力は PC
            に送られません。判定には編集中の設定を使います。
          </p>
        </div>
        <button
          type="button"
          className={cx('btn', running ? 'btn-danger' : 'btn-primary')}
          disabled={!transport}
          onClick={() => {
            setRunning(!running);
            if (!running) setLog([]);
          }}
        >
          <Icon name={running ? 'stop' : 'play'} size={14} /> {running ? '確認モードを終了' : '確認モードを開始'}
        </button>
      </header>

      {!transport && <p className="demo-off">先に「接続」でデバイスにつないでください。</p>}

      {transport && (
        <div className={cx('demo-body', !running && 'is-idle')}>
          <div className="demo-canvas">
            <p className={cx('layer-tag', layerClass(profile, shownLayer))}>
              <Icon name="layers" size={13} /> いま有効な割り当て: {layerName(profile, shownLayer)}
            </p>
            <DeviceCanvas
              profile={profile}
              device={device}
              layerId={shownLayer}
              demo={
                running && isVirtual
                  ? {
                      onButton,
                      onStick: (id, x, y) => feed({type: 'stick', id, x, y}),
                    }
                  : undefined
              }
              pressed={pressed}
              stickPos={stickPos}
            />
            {running && isVirtual && (
              <div className="virtual">
                <p className="eyebrow">仮想デバイスの操作</p>
                <p className="hint">
                  図のボタンを押す・スティックをドラッグして回す。組み合わせボタンはクリックで押しっぱなしになります。
                </p>
                <div className="virtual-row">
                  <label className="check" htmlFor="demo-latch">
                    <input
                      id="demo-latch"
                      type="checkbox"
                      checked={latch}
                      onChange={(e) => setLatch(e.target.checked)}
                    />
                    ほかのボタンもクリックで押しっぱなしにする (回す操作の確認用)
                  </label>
                  {sticks.map(
                    (s) =>
                      s.type === 'stick' &&
                      s.hasPress && (
                        <button
                          key={s.id}
                          type="button"
                          className="btn btn-sm"
                          onPointerDown={() => feed({type: 'stickPress', id: s.id, down: true})}
                          onPointerUp={() => feed({type: 'stickPress', id: s.id, down: false})}
                          onPointerLeave={() => feed({type: 'stickPress', id: s.id, down: false})}
                        >
                          {s.label} を押し込む
                        </button>
                      ),
                  )}
                </div>
                {device.gyro && (
                  <div className="tilt-sliders">
                    {(
                      [
                        ['roll', '左ひねり', '右ひねり'],
                        ['pitch', '後転', '前転'],
                        ['yaw', '反時計回り', '時計回り'],
                      ] as const
                    ).map(([axis, neg, pos]) => (
                      <label key={axis} className="tilt-slider" htmlFor={`demo-${axis}`}>
                        <span>{neg}</span>
                        <input
                          id={`demo-${axis}`}
                          type="range"
                          min={-180}
                          max={180}
                          value={tilt[axis]}
                          aria-label={`回転 ${neg} / ${pos}`}
                          onChange={(e) => setTiltAxis(axis, Number(e.target.value))}
                        />
                        <span>{pos}</span>
                        <b className="num">{tilt[axis]}°</b>
                      </label>
                    ))}
                    <p className="hint">
                      「{BUTTON_KIND_LABEL.tilt}
                      」のボタンを押しっぱなしにしてから、スライダーを動かします。押した瞬間の向きから、
                      設定した角度ぶん回るたびに 1 回入力します。
                    </p>
                  </div>
                )}
              </div>
            )}
            {running && !isVirtual && (
              <p className="hint">実機のボタンを押してください。図と右のログに反映されます。</p>
            )}
          </div>

          <div className="demo-out">
            <p className="eyebrow">いま押されているキー</p>
            <div className="held">
              {held.length > 0 ? (
                held.map((c, i) => <Keycaps key={i} chord={c} os={PROFILE_MOD_STYLE} />)
              ) : (
                <span className="faint">なし</span>
              )}
            </div>
            <p className="eyebrow">入力の記録</p>
            {log.length === 0 ? (
              <p className="demo-off">
                {running ? 'ボタンを押すとここに記録されます。' : '確認モードを開始すると記録が始まります。'}
              </p>
            ) : (
              <ol className="log">
                {log.map((e) => (
                  <li key={e.id} className={cx('log-item', `log-${e.phase}`)}>
                    <span className="log-src">
                      {e.source}
                      {e.layerId !== BASE && <small> ・ {e.layerLabel}</small>}
                    </span>
                    <span className="log-out">
                      {e.chord ? (
                        <>
                          <span className="log-phase">
                            {e.phase === 'down' ? '押す' : e.phase === 'up' ? '離す' : '1 回入力'}
                          </span>
                          {e.roleName && <span className="as-role">{e.roleName}</span>}
                          <Keycaps chord={e.chord} os={PROFILE_MOD_STYLE} />
                        </>
                      ) : (
                        <span className="faint">{e.note ?? '出力なし'}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
