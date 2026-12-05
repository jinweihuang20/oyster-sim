import { describe, expect, it } from 'vitest';
import { FISH, LURE_KEYS, isLure } from './fishLogic';
import { LINE_TACKLE_M, LURE_LINE_SIZE, lineTackleKey, lineTackleScale } from './lineTackle';
import { tackleGeometry } from '../../shop/tackleModel';

describe('線頭假魚模型', () => {
  it('路亞用假魚 key；垂釣用浮標（null）', () => {
    expect(lineTackleKey('lure', 'minnow')).toBe('minnow');
    expect(lineTackleKey('lure', 'sunjig')).toBe('sunjig');
    expect(lineTackleKey('float', 'shrimp')).toBeNull();
    expect(lineTackleKey('float', 'minnow')).toBeNull();
    expect(lineTackleKey('lure', 'oyster')).toBeNull();
  });

  it('每種假魚都有線頭縮放，而且雜貨店有對應幾何', () => {
    for (const k of LURE_KEYS) {
      expect(LURE_LINE_SIZE[k], k).toBeGreaterThan(0.5);
      expect(lineTackleScale(k)).toBeCloseTo(LURE_LINE_SIZE[k] * LINE_TACKLE_M, 5);
      expect(tackleGeometry(k), k).toBeTruthy();
    }
    expect(FISH.lures.every(l => isLure(l.k) && lineTackleKey('lure', l.k) === l.k)).toBe(true);
  });
});
