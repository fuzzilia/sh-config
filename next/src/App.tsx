import {useEffect, useRef, useState} from 'react';
import {
  beginEdit,
  discardEdits,
  endEdit,
  getState,
  hasUnsavedEdits,
  isUnsavedNewProfile,
  redo,
  saveEdits,
  selectProfile,
  undo,
  useHistory,
} from './model/store';
import type {AppState} from './model/types';
import {BASE} from './model/types';
import {disconnect, useConnection} from './transport/connection';
import {cx, Dialog, Icon} from './ui/bits';
import {AppProvider, useApp} from './ui/context';
import {DataDialog, type DataMode} from './ui/DataDialog';
import {DefsDialog} from './ui/DefsView';
import {DevicePanel} from './ui/DevicePanel';
import {DeviceDialog, FirmwareConfirm} from './ui/DeviceView';
import {LayoutDialog, onLayoutDialogRequest} from './ui/LayoutDialog';
import {MappingView, type MapUi} from './ui/MappingView';
import {ProfileDialog} from './ui/ProfileDialog';
import {ProfilesView} from './ui/ProfilesView';

type DialogId =
  'profile-device' | 'profile-assign' | 'profile-layout' | 'profile-create' | 'data' | 'device' | 'defs' | 'leave';

/** 従来の設定画面の場所 (このページからの相対パス) */
const LEGACY_URL = '../index.html';

export function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

function Shell() {
  const {profile, device} = useApp();
  const undoState = useHistory();
  const conn = useConnection();
  const [dialog, setDialog] = useState<DialogId | null>(null);
  const [dataMode, setDataMode] = useState<DataMode>({tab: 'import'});
  // 最初に出すのはプロファイル選択の画面 (現行の sh-config の初期画面と同じ流れ)。開くと編集画面になる
  const [screen, setScreen] = useState<'profiles' | 'edit'>('profiles');
  const editing = screen === 'edit';
  const [mapUi, setMapUi] = useState<MapUi>({
    layerId: BASE,
    selectedId: 'sw1',
  });

  // 配列に無いキーの警告など、画面のあちこちから「キー配列を変更」を開けるようにする
  useEffect(() => onLayoutDialogRequest(() => editing && setDialog('profile-layout')), [editing]);

  // つないだデバイスと違う機種のプロファイルに切り替えたら、別機種の設定を書き込まないよう切断する
  useEffect(() => {
    if (conn.transport && conn.deviceId !== device.id) {
      void disconnect(
        'プロファイルのデバイスが変わったため、接続を切りました。このプロファイルのデバイスで接続し直してください。',
      );
    }
  }, [conn.transport, conn.deviceId, device.id]);

  // 新しいプロファイルを作り始める前の状態。作ったプロファイルは「ブラウザに保存」を押すまで保存しないので、
  // 編集画面ではこの状態を保存済みとして扱う
  const beforeCreate = useRef<AppState | undefined>(undefined);

  // 編集画面では、変更は「ブラウザに保存」を押すまで保存しない。
  // 画面を移るたびに履歴も消す。「元に戻す」が効くのは、その画面に来てからの操作だけにする
  // (編集画面ではこのプロファイルを開いてからの編集、選択の画面ではコピー・削除・読み込み)
  const enterEdit = (savedAs?: AppState) => {
    beginEdit(savedAs);
    setMapUi((ui) => ({...ui, layerId: BASE}));
    setScreen('edit');
  };
  const open = (id: string) => {
    selectProfile(id);
    enterEdit();
  };
  const leaveEdit = () => {
    endEdit();
    setDialog(null);
    setScreen('profiles');
  };
  // 保存していない変更があれば、戻る前に確かめる
  const backToProfiles = () => (hasUnsavedEdits() ? setDialog('leave') : leaveEdit());

  return (
    <div className={cx('app', !editing && 'is-profiles')}>
      <header className="top">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            SH
          </span>
          <h1>
            SH-Controller 設定ツール
            <small>新バージョン (試験公開)</small>
          </h1>
        </div>
        {editing ? (
          <>
            <button type="button" className="btn profile-back" onClick={backToProfiles}>
              <Icon name="back" size={14} /> プロファイル選択に戻る
            </button>
            <div className="history-tools" role="group" aria-label="編集の取り消し">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={!undoState.canUndo}
                onClick={undo}
                title="このプロファイルを開いてからの編集を 1 つ戻す"
              >
                <Icon name="undo" size={14} /> 元に戻す
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={!undoState.canRedo}
                onClick={redo}
                title="戻した編集をやり直す"
              >
                <Icon name="redo" size={14} /> やり直す
              </button>
            </div>
          </>
        ) : (
          <h2 className="screen-title">プロファイル選択</h2>
        )}
        {/* 従来の設定画面は 1 つ上のパスにある (docs/index.html と docs/next/index.html) */}
        <a
          className="legacy-link"
          href={LEGACY_URL}
          title="これまでの設定画面を開きます。保存済みの設定はそのまま残っています"
        >
          従来のバージョンを開く
        </a>
      </header>

      {editing ? (
        <>
          <DevicePanel
            onOpen={() => setDialog('device')}
            onChangeDevice={() => setDialog('profile-device')}
            onChangeAssign={() => setDialog('profile-assign')}
            onChangeLayout={() => setDialog('profile-layout')}
          />

          {/* ショートカットの一覧と編集は、割り当ての画面の中 (右ペインと、その上に重ねる編集画面) にある */}
          <main className="main">
            <MappingView ui={mapUi} setUi={setMapUi} onOpenDefs={() => setDialog('defs')} />
          </main>
        </>
      ) : (
        <ProfilesView
          onOpen={open}
          onCreate={() => {
            beforeCreate.current = getState();
            setDialog('profile-create');
          }}
          onData={(mode, profileId) => {
            // 1 件だけの書き出しは、そのプロファイルを開いている扱いにしてから行う
            if (profileId) selectProfile(profileId);
            setDataMode(mode);
            setDialog('data');
          }}
        />
      )}

      {dialog === 'profile-device' && <ProfileDialog mode="device" onClose={() => setDialog(null)} />}
      {dialog === 'profile-assign' && <ProfileDialog mode="assign" onClose={() => setDialog(null)} />}
      {dialog === 'profile-layout' && <LayoutDialog onClose={() => setDialog(null)} />}
      {dialog === 'profile-create' && (
        <ProfileDialog
          mode="create"
          onClose={() => setDialog(null)}
          onCreated={() => {
            setDialog(null);
            enterEdit(beforeCreate.current);
          }}
        />
      )}
      {dialog === 'data' && <DataDialog onClose={() => setDialog(null)} mode={dataMode} />}
      {/* 書き込みの前の確認が出ている間は、下のポップアップを外す (Esc が両方に効かないように) */}
      {conn.confirm ? <FirmwareConfirm /> : dialog === 'device' && <DeviceDialog onClose={() => setDialog(null)} />}
      {dialog === 'defs' && <DefsDialog onClose={() => setDialog(null)} />}
      {dialog === 'leave' && (
        <Dialog
          title="保存していない変更があります"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>
                編集に戻る
              </button>
              <span className="grow" />
              <button
                type="button"
                className="btn leave-discard"
                onClick={() => {
                  discardEdits();
                  leaveEdit();
                }}
              >
                保存せずに戻る
              </button>
              <button
                type="button"
                className="btn btn-primary"
                autoFocus
                onClick={() => {
                  saveEdits();
                  leaveEdit();
                }}
              >
                保存して戻る
              </button>
            </>
          }
        >
          <p>
            「{profile.name.trim() || '名前の無いプロファイル'}」には、ブラウザに保存していない変更があります。
            保存せずに戻ると、
            {isUnsavedNewProfile() ? 'このプロファイルは残りません' : '最後に保存したあとの変更は消えます'}。
          </p>
        </Dialog>
      )}
    </div>
  );
}
