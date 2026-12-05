import { describe, expect, it } from 'vitest';
import { jerkTn, jerkFromSync } from './fishPose';
import { TACKLE_SYNC_KEYS, decodeTackleTn, encodeTackleTn, isTackleTn } from './fishTackleSync';

describe('FishSync tn 編餌種（不改伺服器）', () => {
  it('每種餌／假魚來回編解碼，且避開抽竿的 0.1～0.9', () => {
    expect(TACKLE_SYNC_KEYS.length).toBeGreaterThanOrEqual(20);
    for (const k of TACKLE_SYNC_KEYS) {
      const tn = encodeTackleTn(k);
      expect(tn, k).toBeGreaterThan(0);
      expect(tn, k).toBeLessThanOrEqual(1);
      expect(Math.round(tn * 100) / 100, k).toBeCloseTo(tn, 5); // 兩位小數
      expect(decodeTackleTn(tn), k).toBe(k);
      expect(isTackleTn(tn), k).toBe(true);
      // 不跟 jerkTn 撞車
      for (let n = 1; n <= 9; n++) expect(tn, `${k} vs jerk ${n}`).not.toBeCloseTo(jerkTn(n), 5);
    }
  });

  it('抽竿計數不會被當成餌種；餌種 tn 不會觸發抽竿', () => {
    for (let n = 1; n <= 9; n++) {
      expect(isTackleTn(jerkTn(n))).toBe(false);
      expect(jerkFromSync(4 | 16, 0, 4 | 16, jerkTn(n))).toBe(true);
    }
    const bait = encodeTackleTn('shrimp');
    expect(jerkFromSync(4 | 16, 0, 4 | 16, bait)).toBe(false);
    expect(jerkFromSync(4 | 16, bait, 4 | 16, jerkTn(1))).toBe(true);
  });
});
