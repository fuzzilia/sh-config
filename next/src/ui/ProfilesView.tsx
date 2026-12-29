// プロファイル選択の画面。最初に出る画面で、プロファイルを開く・作る・コピーする・消す、
// データを読み込む・書き出すのはここで行う
// (現行の sh-config の初期画面「デバイスを選択して設定を作成」「ブラウザに保存された設定をロード」に当たる)

import {useMemo, useState} from 'react';
import {ASSIGN_SHORT} from '../model/assign';
import {controlLabel, getDevice} from '../model/devices';
import {readShConfigStorage} from '../model/shconfig';
import {DEFAULT_PROFILE_NAME, deleteProfile, duplicateProfile, redo, undo, useHistory} from '../model/store';
import type {Profile} from '../model/types';
import {Icon} from './bits';
import {useApp} from './context';
import type {DataMode} from './DataDialog';
import {DeviceThumb} from './ProfileDialog';

function profileMeta(p: Profile): string {
  const device = getDevice(p.deviceId);
  const combos = p.combos.length > 0 ? p.combos.map((id) => controlLabel(device, id)).join('・') : 'なし';
  return `${device.name} ・ ${ASSIGN_SHORT[p.assign]} ・ 組み合わせボタン: ${combos}`;
}

const two = (n: number) => String(n).padStart(2, '0');
/** 2026/12/29 18:05 の形。日時を持たない古いデータは「不明」 */
export function formatStamp(ms: number | undefined): string {
  if (ms === undefined) return '不明';
  const d = new Date(ms);
  return `${d.getFullYear()}/${two(d.getMonth() + 1)}/${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function ProfilesView({
  onOpen,
  onCreate,
  onData,
}: {
  onOpen: (id: string) => void;
  onCreate: () => void;
  /** データの読み込み・書き出しを開く。profileId は 1 件だけ書き出すプロファイル */
  onData: (mode: DataMode, profileId?: string) => void;
}) {
  const {state} = useApp();
  const history = useHistory();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const none = state.profiles.length === 0;
  // 従来の SH-Config でこのブラウザに保存した設定 (あれば、取り込めることを案内する)
  const legacy = useMemo(() => (none ? readShConfigStorage().length : 0), [none]);

  return (
    <main className="main profiles">
      <div className="profiles-inner">
        <section className="card">
          <h2>新しいプロファイルを作る</h2>
          <p className="hint">
            デバイス、割り当て方、組み合わせボタンを順に選んで作ります。名前は作ったあとの編集画面で付けられます。
          </p>
          <div>
            <button type="button" className="btn btn-primary" onClick={onCreate}>
              <Icon name="plus" size={14} /> 新しいプロファイルを作る…
            </button>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>保存されているプロファイルを開く</h2>
            <span className="history-tools" role="group" aria-label="この画面での操作の取り消し">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={!history.canUndo}
                title="この画面でのコピー・削除・読み込みを 1 つ戻す"
                onClick={undo}
              >
                <Icon name="undo" size={14} /> 元に戻す
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={!history.canRedo}
                title="戻した操作をやり直す"
                onClick={redo}
              >
                <Icon name="redo" size={14} /> やり直す
              </button>
            </span>
          </div>
          <p className="hint">
            プロファイルの編集内容は、編集画面で「ブラウザに保存」を押したときに、このブラウザへ保存されます。
          </p>
          <ul className="profile-list">
            {state.profiles.map((p) => {
              const name = p.name || DEFAULT_PROFILE_NAME;
              return (
                <li key={p.id} className="profile-row">
                  <button type="button" className="profile-open" onClick={() => onOpen(p.id)}>
                    <DeviceThumb device={getDevice(p.deviceId)} />
                    <span className="profile-open-text">
                      <b>{name}</b>
                      <small>{profileMeta(p)}</small>
                      <small className="profile-dates">
                        作成 <time>{formatStamp(p.createdAt)}</time> ・ 更新 <time>{formatStamp(p.updatedAt)}</time>
                      </small>
                    </span>
                    <span className="profile-open-go">
                      開く <Icon name="arrow" size={13} />
                    </span>
                  </button>
                  {confirmId === p.id ? (
                    <span className="inline-confirm">
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => {
                          deleteProfile(p.id);
                          setConfirmId(null);
                        }}
                      >
                        「{name}」を削除する
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        autoFocus
                        onClick={() => setConfirmId(null)}
                      >
                        やめる
                      </button>
                    </span>
                  ) : (
                    <span className="profile-row-tools">
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        aria-label={`「${name}」をコピーする`}
                        onClick={() => duplicateProfile(p.id)}
                      >
                        <Icon name="copy" size={14} /> コピー
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        aria-label={`「${name}」を書き出す`}
                        onClick={() => onData({tab: 'export', scope: 'profile'}, p.id)}
                      >
                        <Icon name="download" size={14} /> 書き出し…
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        aria-label={`「${name}」を削除する`}
                        onClick={() => setConfirmId(p.id)}
                      >
                        <Icon name="trash" size={14} /> 削除…
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {none && (
            <div className="empty-card profiles-empty">
              <b>プロファイルがまだありません。</b>
              <span>上の「新しいプロファイルを作る…」から作ってください。</span>
              {legacy > 0 && (
                <span className="profiles-empty-legacy">
                  このブラウザには、従来の SH-Config で保存した設定が {legacy} 件あります。
                  <button type="button" className="btn btn-sm" onClick={() => onData({tab: 'import'})}>
                    <Icon name="upload" size={14} /> 取り込む…
                  </button>
                </span>
              )}
            </div>
          )}
        </section>
        <section className="card">
          <h2>データの読み込みと書き出し</h2>
          <p className="hint">
            JSON のファイルで、控えを取る、別の PC に移す、現行の SH-Config の設定を取り込む、ができます。1
            件だけ書き出すときは、上の一覧の「書き出し」を使います。
          </p>
          <div className="data-entry">
            <button type="button" className="btn" onClick={() => onData({tab: 'import'})}>
              <Icon name="upload" size={14} /> 読み込む…
            </button>
            <button
              type="button"
              className="btn"
              disabled={none}
              title={none ? '書き出すプロファイルがありません' : undefined}
              onClick={() => onData({tab: 'export', scope: 'all'})}
            >
              <Icon name="download" size={14} /> すべてのプロファイルを書き出す…
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
