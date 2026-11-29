import { describe, it, expect } from 'vitest';
import {
  FW, FW_TYPES, FW_COLORS, normFwShow, fwParticleCount, fillFwBuffers, newFwBuffers, sparksFor,
  fwBurstsBetween, fwEndSec, heartXY, isFwType, isFwColor, fwErrText, fwLocalStart, type FwShow,
} from './fwShow';

/** 照伺服器格式（PascalCase 或 camelCase 都收）做一場 */
function wire(type: string, color: string, bursts: number, n: number, kind = 0, extra: Record<string, unknown> = {}) {
  return {
    id: 7, by: '測試 #5636', type, color, startIn: 700, durationMs: 9000,
    bursts: Array.from({ length: bursts }, (_, i) => ({
      t: 1500 + i * 200, rise: 1500, lx: -190, lz: -30 + i * 4, x: -189, y: 50, z: -30 + i * 4,
      kind, hue: 30 * i, hue2: 200, n, r: 32,
    })),
    ...extra,
  };
}

describe('外海煙火：廣播內容', () => {
  it('種類／顏色白名單跟伺服器同一組', () => {
    expect([...FW_TYPES]).toEqual(['peony', 'willow', 'ring', 'heart', 'salvo', 'chrysanthemum', 'palm', 'crossette', 'kamuro', 'strobe', 'pistil', 'saturn', 'smiley']);
    expect([...FW_COLORS]).toEqual(['random', 'red', 'gold', 'green', 'blue', 'purple', 'pink']);
    expect(isFwType('heart')).toBe(true);
    expect(isFwType('nuke')).toBe(false);
    expect(isFwColor('rainbow')).toBe(false);
  });

  it('讀得懂伺服器的格式（含 PascalCase），帶回種類、顏色、開場時間', () => {
    const s = normFwShow({ Id: 3, By: 'A #1', Type: 'ring', Color: 'blue', StartIn: -2000, DurationMs: 8000, Bursts: [{ T: 2000, Rise: 1600, Lx: -180, Lz: 0, X: -181, Y: 50, Z: 1, Kind: 1, Hue: 205, Hue2: 25, N: 64, R: 30 }] })!;
    expect(s.type).toBe('ring');
    expect(s.color).toBe('blue');
    expect(s.startIn).toBe(-2000);
    expect(s.bursts[0]).toMatchObject({ kind: 1, n: 64, r: 30, x: -181, y: 50 });
    expect(fwLocalStart(100, s.startIn)).toBe(98);
  });

  it('壞資料：不認得的種類／顏色退回預設，數量夾在上限，沒有發就回 null', () => {
    expect(normFwShow(null)).toBeNull();
    expect(normFwShow({ bursts: [] })).toBeNull();
    const s = normFwShow(wire('<x>', 'rainbow', 40, 5000, 99))!;
    expect(s.type).toBe('peony');
    expect(s.color).toBe('random');
    expect(s.mode).toBe('single');
    expect(s.bursts.length).toBe(40);
    for (const b of s.bursts) { expect(b.n).toBe(FW.maxSparks); expect(b.kind).toBe(12); }
    expect(normFwShow(wire('peony', 'red', FW.maxBursts + 50, 10))!.bursts.length).toBe(FW.maxBursts);
  });

  it('每一種（含連發、灌爆的資料）粒子數都塞得進池子', () => {
    for (let kind = 0; kind < 13; kind++) {
      const s = normFwShow(wire('peony', 'random', 99, 999, kind))!;
      for (const low of [false, true]) {
        const buf = newFwBuffers();
        const used = fillFwBuffers(s, buf, low);
        expect(used).toBeLessThanOrEqual(FW.pool);
        expect(used).toBeLessThanOrEqual(fwParticleCount(s, low));
      }
      // 少量時整場都攤得下
      const small = normFwShow(wire('peony', 'random', 2, 999, kind))!;
      expect(fillFwBuffers(small, newFwBuffers(), false)).toBe(fwParticleCount(small, false));
    }
    // 正常連發（伺服器：最多 14 發 × 56 顆）
    const salvo = normFwShow(wire('salvo', 'random', 14, 56))!;
    expect(fwParticleCount(salvo, false)).toBe(14 * (56 + FW.trail));
  });

  it('手機／省電少畫火花，但不少發數', () => {
    expect(sparksFor(96, false)).toBe(96);
    expect(sparksFor(96, true)).toBeLessThan(96);
    expect(sparksFor(10, true)).toBeGreaterThanOrEqual(10);
  });

  it('同一場每台機器攤出一樣的粒子（方向、時間、顏色）', () => {
    const s = normFwShow(wire('peony', 'red', 5, 80))!;
    const a = newFwBuffers(), b = newFwBuffers();
    const n = fillFwBuffers(s, a, false);
    fillFwBuffers(s, b, false);
    expect(Array.from(a.p1.slice(0, n * 3))).toEqual(Array.from(b.p1.slice(0, n * 3)));
    expect(Array.from(a.tm.slice(0, n * 4))).toEqual(Array.from(b.tm.slice(0, n * 4)));
  });

  it('大朵：火花初速度讓最後半徑接近 r，點放大不加顆數', () => {
    const s = normFwShow(wire('peony', 'gold', 1, 96))!;
    const buf = newFwBuffers();
    fillFwBuffers(s, buf, false);
    const i = FW.trail; // 第一顆火花
    const v = Math.hypot(buf.p1[i * 3], buf.p1[i * 3 + 1], buf.p1[i * 3 + 2]);
    const drag = buf.tm[i * 4 + 3];
    expect(v / drag).toBeGreaterThan(32 * 0.8);
    expect(v / drag).toBeLessThan(32 * 1.1);
    expect(buf.size[i]).toBeGreaterThanOrEqual(3);
  });

  it('愛心：平面朝東，上下有形狀', () => {
    const top = heartXY(0), bottom = heartXY(Math.PI);
    expect(top[0]).toBeCloseTo(0);
    expect(bottom[1]).toBeLessThan(top[1]);
    const s = normFwShow(wire('heart', 'pink', 1, 72, 4))!;
    const buf = newFwBuffers();
    const n = fillFwBuffers(s, buf, false);
    let maxX = 0, maxZ = 0;
    for (let i = FW.trail; i < n; i++) { maxX = Math.max(maxX, Math.abs(buf.p1[i * 3])); maxZ = Math.max(maxZ, Math.abs(buf.p1[i * 3 + 2])); }
    expect(maxX).toBeLessThan(maxZ * 0.2);
  });

  it('爆炸聲：只回這段時間新炸開的發；整場結束時間涵蓋最後一發', () => {
    const s: FwShow = normFwShow(wire('salvo', 'random', 3, 40))!;
    expect(fwBurstsBetween(s, 0, 1.5).length).toBe(1);
    expect(fwBurstsBetween(s, 1.5, 1.9).length).toBe(2);
    expect(fwBurstsBetween(s, 1.9, 9).length).toBe(0);
    expect(fwEndSec(s)).toBeGreaterThan(1.9 + 2);
  });

  it('錯誤訊息（國語）', () => {
    expect(fwErrText('cooldown', 4200)).toContain('5 秒');
    expect(fwErrText('forbidden')).toContain('不能放');
    expect(fwErrText('bad_type')).toContain('不認得');
  });
});
