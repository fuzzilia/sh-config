import {keypads} from '../keypads';
import {convertLegacyCombinationOrder, SHButtonConfig, SHConConfig} from '../SHConConfig';
import {encodeSHConfig} from '../SHConfigEncoder';
import {decodeSHConfig} from '../SHConfigDecoder';
import {makeCombinations} from '../KeyConfig';

/** 組み合わせボタンの集合ごとに、違うキーを1つのボタンに割り当てた設定を作る */
function makeConfig(keypadName: SHConConfig['keypadName'], names: string[], target: string): SHConConfig {
  const configsByCombination: {[key: string]: {buttons: {[key: string]: SHButtonConfig}; sticks: {}}} = {};
  makeCombinations(names.length).forEach((combination, index) => {
    const key = names.map((name, i) => (combination[i] ? name : '')).join('-');
    configsByCombination[key] = {buttons: {[target]: {key: {key: 0x04 + index}}}, sticks: {}};
  });
  return {keypadName, combinationButtonNames: names, configsByCombination};
}

/** 「押している組み合わせボタンの集合 → キー」の対応。名前の並び順に依存しない形で比べる */
function keysByHeldButtons(config: SHConConfig, target: string): Record<string, number | undefined> {
  const result: Record<string, number | undefined> = {};
  Object.entries(config.configsByCombination).forEach(([key, {buttons}]) => {
    const button = buttons[target];
    const held = key.split('-').filter(Boolean).sort().join('+');
    result[held] = button?.type === 'motion' ? undefined : button?.key?.key;
  });
  return result;
}

function bytes(config: SHConConfig): number[] {
  return [...new Uint8Array(encodeSHConfig(keypads, config))];
}

describe('組み合わせボタンの並び順', () => {
  it('上1とZを選んだとき、上1の設定が上1の組み合わせとして書き込まれること', () => {
    // 右手用のボタン番号は、上1 = 3、Z = 2
    const config = makeConfig('sh-controller-nrf52-v2-r', ['u1', 'z'], 'l1');
    const encoded = bytes(config);
    expect(encoded.slice(4, 7)).toEqual([2, 3, 0xff]);
    // 先頭からなし、Zのみ、上1のみ、両方の順。下1は組み合わせ以外のボタンで3番目(R、L、下1)
    const block = (key: number) => [0x01, 0x10, 0x01, key, 0x40];
    expect(encoded.slice(7)).toEqual([...block(0x04), ...block(0x06), ...block(0x05), ...block(0x07)]);
  });

  it('どのボタンを選んでも、書き込んだ内容が画面の割り当てと一致すること', () => {
    for (const keypad of keypads) {
      const names = keypad.buttons.filter((button) => !button.isUnused).map(({name}) => name);
      for (const selected of makeCombinations(names.length)) {
        const combinationNames = names.filter((_, i) => selected[i]);
        if (combinationNames.length > 3) {
          continue;
        }
        const target = names.find((name) => !combinationNames.includes(name))!;
        const config = makeConfig(keypad.name, combinationNames, target);
        const decoded = decodeSHConfig(keypads, encodeSHConfig(keypads, config));
        expect(keysByHeldButtons(decoded, target)).toEqual(keysByHeldButtons(config, target));
      }
    }
  });
});

describe('convertLegacyCombinationOrder', () => {
  it('不具合があった版での実際の動きに読み替えること', () => {
    const config = makeConfig('sh-controller-nrf52-v2-r', ['u1', 'z'], 'l1');
    const converted = convertLegacyCombinationOrder(config)!;
    expect(keysByHeldButtons(config, 'l1')).toEqual({'': 0x04, u1: 0x05, z: 0x06, 'u1+z': 0x07});
    expect(keysByHeldButtons(converted, 'l1')).toEqual({'': 0x04, u1: 0x06, z: 0x05, 'u1+z': 0x07});
  });

  it('3つ選んだときも、不具合があった版と同じバイト列になること', () => {
    const config = makeConfig('sh-controller-nrf52-v2-r', ['u1', 'l', 'z'], 'l1');
    const encoded = bytes(convertLegacyCombinationOrder(config)!);
    // 不具合があった版は、画面での並びの順(キーが0x04から連番)にそのまま書いていた
    expect(encoded.filter((_, i) => i >= 7 && (i - 7) % 5 === 3)).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('影響のない設定と、修正後に保存した設定は対象外になること', () => {
    const rlz = makeConfig('sh-controller-nrf52-v2-r', ['r', 'l', 'z'], 'u1');
    expect(convertLegacyCombinationOrder(rlz)).toBeUndefined();
    const affected = makeConfig('sh-controller-nrf52-v2-r', ['u1', 'z'], 'l1');
    expect(convertLegacyCombinationOrder({...affected, combinationOrderIsFixed: true})).toBeUndefined();
  });

  it('並び順がずれていても、割り当てが同じなら対象外になること', () => {
    const config = makeConfig('sh-controller-nrf52-v2-r', ['u1', 'z'], 'l1');
    const same = {buttons: {}, sticks: {}};
    const configsByCombination = Object.fromEntries(Object.keys(config.configsByCombination).map((key) => [key, same]));
    expect(convertLegacyCombinationOrder({...config, configsByCombination})).toBeUndefined();
  });
});
