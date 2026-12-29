// 編集画面の上の帯。上の段がプロファイル (名前・デバイス・割り当て方・ブラウザへの保存)、
// 下の段がデバイス (接続・書き込み)。
// 細かい操作 (デバイスや割り当て方の変更・接続方法の選択・書き込まれない割り当ての一覧) はポップアップで行う。

import {LAYOUT_LABEL} from '../model/keys';
import {ASSIGN_LABEL} from '../model/assign';
import {DEFAULT_PROFILE_NAME, defaultProfileName, renameProfile, saveEdits, useUnsavedEdits} from '../model/store';
import {disconnect} from '../transport/connection';
import {cx, Icon} from './bits';
import {useApp} from './context';
import {KIND_LABEL, useWriteStatus} from './DeviceView';
import {DeviceThumb} from './ProfileDialog';

export function DevicePanel({
  onOpen,
  onChangeDevice,
  onChangeAssign,
  onChangeLayout,
}: {
  /** 接続と書き込みのポップアップを開く */
  onOpen: () => void;
  onChangeDevice: () => void;
  onChangeAssign: () => void;
  onChangeLayout: () => void;
}) {
  const {state, profile, device} = useApp();
  const unsaved = useUnsavedEdits();
  const {conn, compiled, progress, transport, text, tone, write} = useWriteStatus();
  const warnings = compiled.warnings.length;

  return (
    <div className="epanel">
      <section className="ppanel" aria-label="プロファイル">
        <label className="ppanel-name" htmlFor="profile-name">
          <span className="dpanel-label">プロファイル名</span>
          <input
            id="profile-name"
            value={profile.name}
            placeholder={DEFAULT_PROFILE_NAME}
            onChange={(e) => renameProfile(e.target.value)}
            // 空のままにしたら、ほかと重ならない初期名を入れる
            onBlur={() => profile.name.trim() === '' && renameProfile(defaultProfileName(state.profiles, profile.id))}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>

        <div className="ppanel-item">
          <span className="dpanel-label">デバイス</span>
          <span className="ppanel-value">
            <DeviceThumb device={device} />
            <b>{device.name}</b>
            <button type="button" className="btn btn-xs" onClick={onChangeDevice} aria-label="デバイスを変更">
              変更…
            </button>
          </span>
        </div>

        <div className="ppanel-item">
          <span className="dpanel-label">割り当て方</span>
          <span className="ppanel-value">
            <b>{ASSIGN_LABEL[profile.assign]}</b>
            <button type="button" className="btn btn-xs" onClick={onChangeAssign} aria-label="割り当て方を変更">
              変更…
            </button>
          </span>
        </div>

        <div className="ppanel-item">
          <span className="dpanel-label">キー配列</span>
          <span className="ppanel-value">
            <b>{LAYOUT_LABEL[profile.layout]}</b>
            <button type="button" className="btn btn-xs" onClick={onChangeLayout} aria-label="キー配列を変更">
              変更…
            </button>
          </span>
        </div>

        <div className="ppanel-save">
          <p className={cx('save-state', unsaved && 'is-unsaved')} role="status">
            {unsaved ? (
              <>
                <span className="dot" /> 未保存の変更があります
              </>
            ) : (
              <>
                <Icon name="check" size={13} /> 保存済み
              </>
            )}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!unsaved}
            onClick={saveEdits}
            title="このプロファイルの編集内容を、このブラウザに保存する"
          >
            ブラウザに保存
          </button>
        </div>
      </section>

      <section className="dpanel" aria-label="デバイス">
        <div className="dpanel-sec dpanel-conn">
          <p className={cx('conn-state', transport && 'is-on')}>
            <span className="dot" />
            {transport ? (
              <span>
                <b>{transport.name}</b> に接続中 <small>({KIND_LABEL[transport.kind]})</small>
              </span>
            ) : (
              'デバイスは未接続'
            )}
          </p>
          {transport ? (
            <button type="button" className="btn btn-sm" onClick={() => void disconnect()}>
              切断
            </button>
          ) : (
            <button type="button" className="btn btn-sm" onClick={onOpen}>
              接続…
            </button>
          )}
          {conn.error && (
            <p className="dpanel-error" role="alert">
              <Icon name="warn" size={13} /> {conn.error}
            </p>
          )}
        </div>

        <div className="dpanel-sec dpanel-write">
          <p className={tone}>
            <span className="dpanel-label">書き込み:</span> {text}
          </p>
          {warnings > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost dpanel-warn"
              onClick={onOpen}
              title="書き込まれない割り当てを見る"
              aria-label={`書き込まれない割り当て ${warnings} 件を見る`}
            >
              <Icon name="warn" size={13} /> {warnings} 件
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={!transport || progress !== null}
            onClick={() => void write()}
          >
            <Icon name="upload" size={14} />
            {progress !== null ? `書き込み中… ${Math.round(progress * 100)}%` : 'デバイスに書き込む'}
          </button>
        </div>
      </section>
    </div>
  );
}
