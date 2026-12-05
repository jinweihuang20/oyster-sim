import { describe, expect, it } from 'vitest';
import { FISH, LURE_KEYS, isLure } from './fishLogic';
import { HANG_DROP_M, TACKLE_REAL_CM, TACKLE_VIEW_X, hangLineEnd, hangTackleKey, hangTackleScale, lineTackleKey, lineTackleScale, tackleLenM } from './lineTackle';
import { TACKLE_KEYS, tackleGeometry } from '../../shop/tackleModel';

describe('線頭假魚模型', () => {
  it('路亞用假魚 key；垂釣水面用浮標（null）', () => {
    expect(lineTackleKey('lure', 'minnow')).toBe('minnow');
    expect(lineTackleKey('lure', 'sunjig')).toBe('sunjig');
    expect(lineTackleKey('float', 'shrimp')).toBeNull();
    expect(lineTackleKey('float', 'minnow')).toBeNull();
    expect(lineTackleKey('lure', 'oyster')).toBeNull();
  });

  it('每種假魚縮放＝實長×可視倍率，而且雜貨店有對應幾何', () => {
    for (const k of LURE_KEYS) {
      expect(TACKLE_REAL_CM[k], k).toBeGreaterThan(5);
      expect(lineTackleScale(k)).toBeCloseTo((TACKLE_REAL_CM[k] / 100) * TACKLE_VIEW_X, 5);
      expect(tackleGeometry(k), k).toBeTruthy();
    }
    expect(FISH.lures.every(l => isLure(l.k) && lineTackleKey('lure', l.k) === l.k)).toBe(true);
  });
});

describe('實長換算', () => {
  it('大鉛筆／裙尾／鯖魚比米諾／鐵板長；蚵肉最短', () => {
    expect(tackleLenM('stickbait')).toBeGreaterThan(tackleLenM('minnow'));
    expect(tackleLenM('trollskirt')).toBeGreaterThan(tackleLenM('popper'));
    expect(tackleLenM('mackerel')).toBeGreaterThan(tackleLenM('shrimp'));
    expect(tackleLenM('oyster')).toBeLessThan(tackleLenM('shrimp'));
    expect(tackleLenM('jig')).toBeLessThan(tackleLenM('glowjig'));
  });

  it('米諾約 9cm×1.8 ≈ 0.162 m', () => {
    expect(TACKLE_REAL_CM.minnow).toBe(9);
    expect(TACKLE_VIEW_X).toBe(1.8);
    expect(tackleLenM('minnow')).toBeCloseTo(0.162, 5);
  });
});

describe('拋竿前垂落', () => {
  it('餌和假魚都能掛（跟雜貨店模型同一份）', () => {
    for (const k of TACKLE_KEYS) {
      expect(hangTackleKey(k), k).toBe(k);
      expect(hangTackleScale(k), k).toBeCloseTo(tackleLenM(k), 5);
      expect(tackleGeometry(k), k).toBeTruthy();
    }
  });

  it('線頭在竿尖正下方，蓄力晃比較大', () => {
    const a = hangLineEnd(1, 3, 2, 0, 0, { x: 0, y: 0, z: 0 });
    expect(a.y).toBeCloseTo(3 - HANG_DROP_M, 5);
    const b = hangLineEnd(1, 3, 2, Math.PI / 2, 0, { x: 0, y: 0, z: 0 });
    const c = hangLineEnd(1, 3, 2, Math.PI / 2, 1, { x: 0, y: 0, z: 0 });
    expect(Math.abs(c.x - 1)).toBeGreaterThan(Math.abs(b.x - 1));
  });
});
