import { describe, expect, it } from 'vitest';
import { PB } from './boatLogic';
import { CHUTE, chuteLanded, chuteOffshore, distToShore, newChute, planeAt, stepChute } from './chuteLogic';

describe('外海跳傘', () => {
  it('碼頭旁邊不能跳，外海才可以', () => {
    expect(chuteOffshore(-32, 0)).toBe(false);
    expect(distToShore(-90, 0)).toBeGreaterThan(CHUTE.deepR);
    expect(chuteOffshore(-90, 0)).toBe(true);
    expect(chuteOffshore(-90, 0, false)).toBe(true);
  });

  it('飛機一直在海面範圍內，高度固定', () => {
    for (let t = 0; t < CHUTE.period * 1000; t += 400) {
      const p = planeAt(t);
      expect(p.y).toBe(CHUTE.planeY);
      expect(p.x).toBeGreaterThanOrEqual(PB.sea.x0);
      expect(p.x).toBeLessThanOrEqual(PB.sea.x1);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(PB.sea.z1);
    }
    const a = planeAt(0), b = planeAt(CHUTE.period * 1000);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.05);
  });

  it('用伺服器現在的時間，朝向仍在一圈內，而且一圈後回到原位', () => {
    const now = 1_766_000_000_000;
    const p = planeAt(now);
    expect(Math.abs(p.h)).toBeLessThanOrEqual(Math.PI);
    const q = planeAt(now + CHUTE.period * 1000);
    expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.05);
    expect(Math.abs(p.h - q.h)).toBeLessThan(0.02);
  });

  it('自由落體後開傘，轉向會改落點，最後落到水面', () => {
    const p = planeAt(0);
    const s = newChute(p.x, p.y, p.z, p.h);
    const straight = newChute(p.x, p.y, p.z, p.h);
    let now = 0;
    for (let i = 0; i < 30 * 24 && !chuteLanded(s); i++) {
      now += 1000 / 30;
      stepChute(s, 0, i > 60 ? 1 : 0, 1 / 30, now);
      stepChute(straight, 0, 0, 1 / 30, now);
    }
    expect(s.open).toBe(true);
    expect(s.t).toBeGreaterThan(CHUTE.freeFallS);
    expect(chuteLanded(s)).toBe(true);
    expect(s.y).toBeLessThanOrEqual(PB.waterY + 0.3);
    expect(Math.hypot(s.x - straight.x, s.z - straight.z)).toBeGreaterThan(4);
  });
});
