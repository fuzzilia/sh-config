// 組み合わせボタンを選ぶ部品とダイアログ。プロファイルを作るときと、「組み合わせボタンを選び直す」で使う。
// 割り当ての画面では組み合わせボタンを変えられないので、変えるときは必ずここを通る。

import {useMemo, useState} from 'react';
import {controlLabel, type DeviceDef} from '../model/devices';
import {setCombos} from '../model/store';
import {BASE, MAX_COMBOS, type Profile} from '../model/types';
import {Dialog} from './bits';
import {useApp} from './context';
import {DeviceCanvas} from './DeviceCanvas';

/** 図のボタンを押して組み合わせボタンを選ぶ。profile は図に出す割り当ての元 (combos は value で上書きする) */
export function ComboPicker({
  profile,
  device,
  value,
  onChange,
}: {
  profile: Profile;
  device: DeviceDef;
  value: string[];
  onChange: (combos: string[]) => void;
}) {
  const preview: Profile = useMemo(() => ({...profile, combos: value}), [profile, value]);
  const toggle = (id: string) => {
    if (!device.controls.some((c) => c.type === 'button' && c.id === id)) return;
    if (value.includes(id)) onChange(value.filter((c) => c !== id));
    else if (value.length < MAX_COMBOS) onChange([...value, id]);
  };
  return (
    <div className="combo-pick">
      <p>
        押している間だけ、ほかのボタンとスティックの割り当てを切り替えるボタンです。図のボタンを押して、
        {MAX_COMBOS} つまで選べます。選んだボタンは、単体では何も入力しなくなります。
      </p>
      <p className="combo-dlg-now">
        <b>選んでいるボタン:</b> {value.length > 0 ? value.map((id) => controlLabel(device, id)).join('・') : 'なし'}
      </p>
      <DeviceCanvas profile={preview} device={device} layerId={BASE} onSelect={toggle} />
    </div>
  );
}

export function ComboDialog({onClose}: {onClose: () => void}) {
  const {profile, device} = useApp();
  const [draft, setDraft] = useState<string[]>(profile.combos);

  const names = (ids: string[]) => ids.map((id) => controlLabel(device, id)).join('・');
  const removed = profile.combos.filter((id) => !draft.includes(id));
  const added = draft.filter((id) => !profile.combos.includes(id));
  const changed = removed.length > 0 || added.length > 0;

  return (
    <Dialog
      title="組み合わせボタンを選ぶ"
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            やめる
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setCombos(draft);
              onClose();
            }}
          >
            {changed ? 'この組み合わせボタンにする' : 'このまま使う'}
          </button>
        </>
      }
    >
      <div className="combo-dlg">
        <ComboPicker profile={profile} device={device} value={draft} onChange={setDraft} />
        {changed && (
          <p className="confirm">
            決定すると、
            {removed.length > 0 && `${names(removed)} を押している間の割り当て`}
            {removed.length > 0 && added.length > 0 && 'と、'}
            {added.length > 0 && `${names(added)} 自身にいまある割り当て`}
            が消えます。
          </p>
        )}
      </div>
    </Dialog>
  );
}
