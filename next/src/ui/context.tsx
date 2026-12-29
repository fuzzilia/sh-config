import {createContext, useContext, useMemo, type ReactNode} from 'react';
import {getDevice, type DeviceDef} from '../model/devices';
import {buildUsageIndex, refDefs, type Usage} from '../model/resolve';
import {activeProfile, useAppState} from '../model/store';
import type {AppState, Profile, ShortcutDef} from '../model/types';

export interface AppCtx {
  state: AppState;
  profile: Profile;
  device: DeviceDef;
  /** このプロファイルが重なりを調べる標準のショートカット定義 */
  refs: ShortcutDef[];
  /** キーの組み合わせ → 標準のショートカット */
  usage: Map<string, Usage[]>;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({children}: {children: ReactNode}) {
  const state = useAppState();
  const profile = activeProfile(state);
  const value = useMemo<AppCtx>(() => {
    const refs = refDefs(profile, state.defs);
    return {
      state,
      profile,
      device: getDevice(profile.deviceId),
      refs,
      usage: buildUsageIndex(refs),
    };
  }, [state, profile]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('AppProvider の外で useApp が呼ばれました');
  return ctx;
}
