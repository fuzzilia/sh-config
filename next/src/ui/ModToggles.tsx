// 修飾キーを小さい領域でオン / オフする部品。図のラベルの中のような狭い場所で使う。
// 表記は Windows と Mac のどちらの利用者にも読めるようにする:
//   Ctrl と Shift はどちらのキーボードにも同じ刻印があるので 1 つ、
//   Alt / Option と Win / Command は共通の刻印が無いので、両方の印を 1 つのキーに並べる。

import {displayMods, modLabel, PROFILE_MOD_STYLE} from '../model/keys';
import type {Mod} from '../model/types';
import {cx} from './bits';

const ALL_MODS: Mod[] = ['ctrl', 'alt', 'shift', 'meta'];

type GlyphName = 'shift' | 'option' | 'command' | 'win';

const GLYPH_PATH: Record<Exclude<GlyphName, 'win'>, string> = {
  shift: 'M8 2.5 13.5 8H10.5V13H5.5V8H2.5Z',
  option: 'M2 4.5H5.5L10.5 11.5H14M10 4.5H14',
  command:
    'M6 6H10V10H6ZM6 6H4.25A1.75 1.75 0 1 1 6 4.25ZM10 6V4.25A1.75 1.75 0 1 1 11.75 6ZM10 10H11.75A1.75 1.75 0 1 1 10 11.75ZM6 10V11.75A1.75 1.75 0 1 1 4.25 10Z',
};

/** 記号。大きさは、キーの文字の大きさに対する倍率 (em) で決める */
function Glyph({name, size = 1.2}: {name: GlyphName; size?: number}) {
  const em = `${size}em`;
  if (name === 'win')
    return (
      <svg className="modt-g" width={em} height={em} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M2.5 2.5h5v5h-5zM8.5 2.5h5v5h-5zM2.5 8.5h5v5h-5zM8.5 8.5h5v5h-5z" />
      </svg>
    );
  return (
    <svg
      className="modt-g"
      width={em}
      height={em}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={GLYPH_PATH[name]} />
    </svg>
  );
}

/** 修飾キー 1 つ分の、小さい刻印 */
export function ModMark({mod}: {mod: Mod}) {
  if (mod === 'ctrl') return <span className="modt-t">Ctrl</span>;
  if (mod === 'shift') return <Glyph name="shift" size={1.3} />;
  if (mod === 'alt')
    return (
      <>
        <span className="modt-t">Alt</span>
        <Glyph name="option" />
      </>
    );
  return (
    <>
      <Glyph name="win" size={1.1} />
      <Glyph name="command" />
    </>
  );
}

export function ModToggles({
  mods,
  onToggle,
  label,
}: {
  mods: Mod[];
  onToggle: (mod: Mod) => void;
  /** 読み上げ用の、どの入力の修飾キーか */
  label: string;
}) {
  return (
    <span className="modts" role="group" aria-label={`${label} の修飾キー`}>
      {displayMods(ALL_MODS, PROFILE_MOD_STYLE).map((m) => {
        const name = modLabel(m, PROFILE_MOD_STYLE, true);
        return (
          <button
            key={m}
            type="button"
            className={cx('modt', `modt-${m}`, mods.includes(m) && 'is-on')}
            aria-pressed={mods.includes(m)}
            aria-label={name}
            title={name}
            onClick={() => onToggle(m)}
          >
            <ModMark mod={m} />
          </button>
        );
      })}
    </span>
  );
}
